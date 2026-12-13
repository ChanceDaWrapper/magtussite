"""Checks for the offseason turn in site_extras.py: trade.json's draft year moves on by itself once the Madden draft is
done (its class shows on the rosters the EA pull brings), before MC_draft.csv catches up with a Neon basic import.
Needs the Side Scripts folder beside this one (or MADDEN_SIDE_SCRIPTS): the pick ledger is Side Scripts' own
core/pick_ledger.py, replayed over its Data/MC_trades.csv.

    python test_offseason.py        (also collected by pytest: python -m pytest test_offseason.py)

The players are made up: only "draft" ([round, pick]) and "rookieYear" matter here.
"""
import contextlib
import os
import sys

import site_extras as se
import trade_values as tv


def draftees(year, n, rnd=1):
    """n league draftees of the `year` class."""
    return [{"id": 10_000 + i, "team": "Bears", "draft": [rnd, i % 32 + 1], "rookieYear": year} for i in range(n)]


def undrafted(year, n):
    return [{"id": 20_000 + i, "team": "Bears", "draft": [63, -1], "rookieYear": year} for i in range(n)]


def roster(*classes):
    out = []
    for c in classes:
        out += c
    return out


# ---------- spotting a class on the rosters ----------
def test_newest_class_held():
    assert se.newest_class_held([]) is None and se.newest_class_held(None) is None
    assert se.newest_class_held(draftees(2028, 224)) == 2028
    assert se.newest_class_held(roster(draftees(2027, 218), draftees(2028, 223))) == 2028
    assert se.newest_class_held(roster(draftees(2028, 223), draftees(2029, 99))) == 2028      # a few odd records: no
    assert se.newest_class_held(roster(draftees(2028, 223), draftees(2029, 100))) == 2029     # the threshold
    assert se.newest_class_held(roster(draftees(2028, 223), undrafted(2029, 300))) == 2028    # undrafted rookies don't count
    assert se.newest_class_held(draftees(2029, 150, rnd=8)) is None                           # starting-roster numbers (8+)
    odd = [{"draft": None, "rookieYear": 2029}, {"draft": [], "rookieYear": 2029}, {"draft": [1, 1]},
           {"draft": [None, None], "rookieYear": None}, {"draft": [1.0, 3.0], "rookieYear": 2029.0}]
    assert se.newest_class_held(odd * 100) == 2029                                            # only the last one counts


def test_next_draft():
    before = roster(draftees(2027, 218), draftees(2028, 223))
    after = before + draftees(2029, 224)
    assert se.next_draft(2029, before) == 2029                 # today: the 2029 draft hasn't been held
    assert se.next_draft(2029, after) == 2030                  # the Madden draft is done, MC_draft.csv still says 2028
    assert se.next_draft(2030, after) == 2030                  # the Neon import caught up: nothing to move
    assert se.next_draft(2031, after) == 2031                  # never goes back
    assert se.next_draft(2029, []) == 2029


# ---------- trade.json, on Side Scripts' real pick ledger ----------
@contextlib.contextmanager
def ledger(next_year, final_order):
    """Side Scripts' pick_ledger with its next draft and final order pinned, run from Side Scripts' folder (it reads
    Data/ relative to it)."""
    tv.builder_chart()                                          # loads pick_ledger from Side Scripts, cwd kept
    pl = sys.modules["pick_ledger"]
    keep, cwd = (pl.next_draft_year, pl.final_order), os.getcwd()
    pl.next_draft_year, pl.final_order = (lambda: next_year), final_order
    os.chdir(tv.SIDE_SCRIPTS)
    try:
        yield pl
    finally:
        pl.next_draft_year, pl.final_order = keep
        os.chdir(cwd)


def check_file(t, first, pl):
    years = [first, first + 1, first + 2]
    teams = pl.teams()
    assert t["draftYear"] == first
    assert sorted({p["year"] for p in t["picks"]}) == years
    assert len(t["picks"]) == 3 * pl.ROUNDS * len(teams)
    assert len({(p["year"], p["rnd"], p["orig"]) for p in t["picks"]}) == len(t["picks"])           # one row per pick
    for p in t["picks"]:
        share = se.TRADE_YEAR_SHARE[p["year"] - first]
        assert p["value"] == se.num(pl.chart_value(p["rnd"], p["slot"]) * share, 1), p
    return years


def test_trade_file_before_the_draft():
    order = {t: i + 1 for i, t in enumerate(sorted(tv_teams()))}
    with ledger(2029, lambda season: order) as pl:
        t = se.trade_payload(2, None, roster(draftees(2027, 218), draftees(2028, 223)), year=2028)
        check_file(t, 2029, pl)
    first = [p for p in t["picks"] if p["year"] == 2029]
    assert {p["orig"]: p["slot"] for p in first} == order                        # the next draft at its real order
    assert all(p["slot"] == se.FUTURE_SLOT for p in t["picks"] if p["year"] > 2029)


def test_trade_file_after_the_draft():
    """The 2029 class is on the rosters but MC_draft.csv still ends at 2028: trade.json moves to 2030-2032, the 2029
    picks are gone, every slot is mid-round (2030's order isn't known), and 2032 (new) has every team's own picks."""
    def no_order(season):
        raise AssertionError("the held draft's order isn't needed")
    players = roster(draftees(2027, 218), draftees(2028, 223), draftees(2029, 224))
    with ledger(2029, no_order) as pl:
        t = se.trade_payload(2, {"teams": {"Bears": {"draft": {"avg": 1.0}}}}, players, year=2028)   # old race ignored
        years = check_file(t, 2030, pl)
        moved = {(m[4], m[5], m[2]) for m in pl.approved_moves()}
    assert 2029 not in {p["year"] for p in t["picks"]}
    assert all(p["slot"] == se.FUTURE_SLOT for p in t["picks"])
    assert [p["value"] for p in t["picks"] if p["year"] == 2030 and p["rnd"] == 1][0] == pl.chart_value(1, se.FUTURE_SLOT)
    for p in t["picks"]:
        if p["year"] == years[-1] and not any(y == years[-1] for y, _, _ in moved):
            assert p["owner"] == p["orig"], p                                   # a new third year: all original owners


def test_trade_file_next_season_before_the_import():
    """Season 2029 has started and MC_draft.csv still ends at 2028: the 2030 draft is the one this season decides, so
    its projected order is back (from the simulations' draft.avg)."""
    teams = sorted(tv_teams())
    odds = {"teams": {t: {"draft": {"avg": 32 - i}} for i, t in enumerate(teams)}}
    players = roster(draftees(2028, 223), draftees(2029, 224))
    with ledger(2029, lambda season: None) as pl:                          # the season isn't over: no final order
        t = se.trade_payload(3, odds, players, year=2029)
        check_file(t, 2030, pl)
    assert {p["orig"]: p["slot"] for p in t["picks"] if p["year"] == 2030} == {t_: 32 - i for i, t_ in enumerate(teams)}
    assert all(p["slot"] == se.FUTURE_SLOT for p in t["picks"] if p["year"] > 2030)


def tv_teams():
    cwd = os.getcwd()
    tv.builder_chart()
    os.chdir(tv.SIDE_SCRIPTS)
    try:
        return sys.modules["pick_ledger"].teams()
    finally:
        os.chdir(cwd)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
