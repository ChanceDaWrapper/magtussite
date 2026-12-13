"""Checks for trade_values.py. Needs the Side Scripts folder beside this one (or MADDEN_SIDE_SCRIPTS): the builder's
pick chart is read from its core/pick_ledger.py.

    python test_trade_values.py        (also collected by pytest: python -m pytest test_trade_values.py)

The players below are frozen copies of m27 season 2 rows (week 13), with that season's rating levels and position
ranks, so the commissioner's anchors don't move when the weekly data does.
"""
import glob
import json
import math
import os
import sys
from pathlib import Path

import trade_values as tv

HERE = Path(__file__).resolve().parent
ONLINE = tv.TABLES["pick_online_by_overall"]

# rating_levels() of m27 s2 (week 13): {group: {rating: (average level, elite level)}}
LEVELS = {"TE": {"speed": (83.0, 84.0), "strength": (74.0, 74.5)}, "OL": {"strength": (87.0, 88.0)},
          "WR": {"speed": (91.0, 91.0), "accel": (91.0, 92.0)}, "CB": {"speed": (90.0, 91.0), "accel": (92.0, 92.0)},
          "DT": {"strength": (86.0, 87.0), "accel": (77.0, 80.0)}, "S": {"speed": (88.0, 89.0), "accel": (90.0, 91.0)},
          "LB": {"speed": (85.0, 85.0)}, "HB": {"speed": (89.0, 90.0), "accel": (91.0, 91.0)},
          "EDGE": {"speed": (82.0, 83.0), "accel": (86.0, 87.0), "strength": (79.0, 81.0)},
          "QB": {"throwPower": (89.0, 90.0), "speed": (83.0, 85.0)}}

# (player, position rank) from m27 s2 week 13
DJ_JOHNSON = ({"id": 555222353, "name": "DJ Johnson", "team": "Broncos", "pos": "REDGE", "ovr": 68, "age": 29, "dev": "Normal",
               "left": 1, "capHit": 2460000, "ratings": {"speed": 88, "accel": 87, "strength": 80}}, 66)
WILL_HELDT = ({"id": 555224274, "name": "Will Heldt", "team": "Broncos", "pos": "REDGE", "ovr": 67, "age": 24, "dev": "Normal",
               "left": 0, "capHit": 0, "ratings": {"speed": 81, "accel": 86, "strength": 84}}, 70)        # no contract
DT_TEMPLATE = {"id": 555223657, "name": "Anterio Thompson", "team": "Vikings", "pos": "DT", "ovr": 70, "age": 25, "dev": "Normal",
               "left": 1, "capHit": 4530000, "ratings": {"speed": 69, "accel": 77, "strength": 88}}
# 80+ players with the value the calculator gave them before the low-OVR rules (players.json "tv" before this change)
EIGHTY_PLUS = [
    ({"id": 555222703, "name": "Drake Maye", "team": "Bears", "pos": "QB", "ovr": 94, "age": 26, "dev": "X-Factor", "left": 3,
      "capHit": 46680000, "ratings": {"speed": 86, "throwPower": 95}}, 3, 7357.2),
    ({"id": 555222021, "name": "Breece Hall", "team": "Jets", "pos": "HB", "ovr": 88, "age": 27, "dev": "Superstar", "left": 3,
      "capHit": 8520000, "ratings": {"speed": 92, "accel": 93}}, 12, 1403.3),
    ({"id": 555223477, "name": "DeVonta Smith", "team": "Eagles", "pos": "WR", "ovr": 87, "age": 29, "dev": "Star", "left": 2,
      "capHit": 22900000, "ratings": {"speed": 91, "accel": 94}}, 15, 718.1),
    ({"id": 555222463, "name": "George Karlaftis", "team": "Panthers", "pos": "LEDGE", "ovr": 81, "age": 27, "dev": "Star",
      "left": 1, "capHit": 18750000, "ratings": {"speed": 80, "accel": 86, "strength": 81}}, 15, 403.4),
    ({"id": 555223122, "name": "Eddy Pineiro", "team": "Titans", "pos": "K", "ovr": 80, "age": 32, "dev": "Normal", "left": 1,
      "capHit": 3860000, "ratings": {}}, 10, 0.0),
]

ORD = ["th", "st", "nd", "rd", "th", "th", "th", "th"]


def pick_label(value, chart):
    """The site's pick label (app/src/lib/pickequiv.ts) on a chart: the builder's (224 picks, under the last = below a
    7th) or the calculator's (256, nearest past 224 = below a 7th, as the site read it before)."""
    if value <= 0:
        return "not worth a pick"
    if len(chart) == tv.PICKS and value < chart[-1]:
        return "below a 7th"
    o = min(range(len(chart)), key=lambda k: (abs(chart[k] - value), k)) + 1
    if o == 1:
        return "No. 1 pick"
    if o > tv.PICKS:
        return "below a 7th"
    rnd = math.ceil(o / 32)
    slot = o - (rnd - 1) * 32
    return f"{'early' if slot <= 10 else 'mid' if slot <= 21 else 'late'} {rnd}{ORD[rnd]}"


def value(p, rank):
    return tv.player_value(p, rank, LEVELS)


def synthetic_dt(age, ovr, strength):
    return {**DT_TEMPLATE, "id": -1, "name": "Synthetic DT", "age": age, "ovr": ovr,
            "ratings": {**DT_TEMPLATE["ratings"], "strength": strength}}


# ---------- the builder's chart ----------
def test_builder_chart_is_pick_ledgers():
    jj = tv.builder_chart()
    pick_ledger = sys.modules["pick_ledger"]            # loaded by builder_chart, from Side Scripts
    assert len(jj) == 224 and jj == [float(v) for v in pick_ledger._CHART]
    assert jj[0] == 3000 and jj[-1] == 1.8
    site_copy = json.loads((HERE / "app" / "src" / "lib" / "pick_chart.json").read_text(encoding="utf-8"))
    assert site_copy == jj                              # the site's label chart is the same one


def test_builder_chart_keeps_the_working_directory():
    """Loading pick_ledger the first time (in a fresh Python) leaves the working directory where it was."""
    import subprocess
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        code = ("import os, sys; sys.path.insert(0, sys.argv[1]); import trade_values as t; t.builder_chart(); "
                "print(os.getcwd())")
        out = subprocess.run([sys.executable, "-B", "-c", code, str(HERE)], cwd=tmp, capture_output=True, text=True, check=True)
        assert os.path.samefile(out.stdout.strip().splitlines()[-1], tmp), out.stdout


def test_mapping_edges():
    jj = tv.builder_chart()
    on = tv.on_builder_chart
    assert on(0) == 0 and on(-5) == 0
    assert on(3000) == 3000 and on(7357.2) == 7357.2            # the No. 1 pick and up: unchanged
    for k in range(224):                                         # every pick lands on the same pick
        assert abs(on(ONLINE[k]) - jj[k]) < 1e-9, k
    assert abs(on((ONLINE[0] + ONLINE[1]) / 2) - (jj[0] + jj[1]) / 2) < 1e-9   # halfway stays halfway
    assert on(79.5) == 1.8                                       # the last pick
    assert abs(on(39.75) - 0.9) < 1e-12 and abs(on(1) - 1.8 / 79.5) < 1e-12   # under it: a line from 0
    grid = [x / 10 for x in range(0, 32000)]
    mapped = [on(x) for x in grid]
    assert all(b >= a for a, b in zip(mapped, mapped[1:]))       # never goes down as the value goes up


def test_labels_keep_their_pick():
    """A value keeps its label: the calculator's label on its chart = the builder's on its (every pick 1-224)."""
    jj = tv.builder_chart()
    for k in range(224):
        assert pick_label(ONLINE[k], ONLINE) == pick_label(round(tv.on_builder_chart(ONLINE[k]), 1), jj), k


# ---------- the commissioner's anchors ----------
def test_anchor_dts():
    a = value(synthetic_dt(22, 66, 93), 117)        # young, low OVR, elite strength
    b = value(synthetic_dt(25, 72, 90), 73)
    assert abs(a - 39.0) <= 0.5 and abs(b - 41.8) <= 0.5, (a, b)
    assert pick_label(a, tv.builder_chart()) == "early 5th" and pick_label(b, tv.builder_chart()) == "early 5th"
    assert abs(a / b - 1) <= 0.15                   # within ~15% of each other


def test_dj_johnson_and_will_heldt():
    dj, wh = value(*DJ_JOHNSON), value(*WILL_HELDT)
    assert abs(dj - 5.9) <= 0.3 and abs(wh - 10.2) <= 0.3, (dj, wh)
    assert pick_label(dj, tv.builder_chart()) == "late 7th" and pick_label(wh, tv.builder_chart()) == "mid 7th"


def test_eighty_plus_unchanged():
    for p, rank, old in EIGHTY_PLUS:
        assert tv.calculator_value(p, rank, LEVELS) == old, p["name"]          # the low-OVR rules don't touch 80+
        assert pick_label(value(p, rank), tv.builder_chart()) == pick_label(old, ONLINE), p["name"]
    maye, rank, old = EIGHTY_PLUS[0]
    assert value(maye, rank) == old                                           # past the No. 1 pick: the same number


def test_physicals_only_under_80():
    """At 80 the effective-OVR terms are gone: a better athlete is worth the same as long as rank etc. match."""
    p = {**DT_TEMPLATE, "ovr": 80}
    q = {**p, "ratings": {**p["ratings"], "strength": 99}}
    assert tv.calculator_value(p, 20, LEVELS) == tv.calculator_value(q, 20, LEVELS)
    lo = {**DT_TEMPLATE, "ovr": 70}
    hi = {**lo, "ratings": {**lo["ratings"], "strength": 99}}
    assert tv.calculator_value(hi, 96, LEVELS) > tv.calculator_value(lo, 96, LEVELS)


# ---------- never negative ----------
def test_never_negative():
    positions = ["QB", "HB", "FB", "WR", "TE", "LT", "LG", "C", "RG", "RT", "LEDGE", "REDGE", "DT", "MIKE", "SAM", "WILL",
                 "CB", "FS", "SS", "K", "P", "LS"]
    for pos in positions:
        for ovr in (40, 45, 55, 60, 66, 67, 70, 72, 74, 76, 79, 80, 85, 99):
            for age in (20, 24, 27, 33, 40):
                for dev in ("Normal", "Star", "X-Factor"):
                    for r, (left, cap) in ((40, (1, 30e6)), (99, (0, 0))):
                        p = {"id": 1, "team": "X", "pos": pos, "ovr": ovr, "age": age, "dev": dev, "left": left, "capHit": cap,
                             "ratings": {"speed": r, "accel": r, "strength": r, "throwPower": r}}
                        for rank in (1, 40, 200):
                            v = value(p, rank)
                            assert v >= 0 and v == round(v, 1), (p, rank, v)


def test_never_negative_on_the_sites_data():
    """Every season on the site, worked out fresh: a value for every rostered player, none negative."""
    files = glob.glob(str(HERE / "app" / "public" / "data" / "m*" / "s*" / "players.json"))
    for f in files:
        players = json.loads(Path(f).read_text(encoding="utf-8"))
        values = tv.player_values(players)
        assert len(values) == sum(1 for p in players if p.get("team")), f
        assert all(v >= 0 for v in values.values()), f


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
