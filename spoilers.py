"""Playing spoiler, for the Discord bot: this week's spoiler games exactly as Side Scripts' posts/spoiler.py
values them. Nothing is calculated here: spoiler.opportunities(week) does it all (kickoff simulations, impact
tier, record multiplier, MC), and this only turns its result into JSON for odds.json's "spoilers".

Run inside build_data.py, so the simulations use the league's CPU odds (cpu_odds.install()).
"""
import vegas

REG_WEEKS = 18                   # regular-season weeks (predictmadden counts weekIndex < 18)


def _ref():
    import spoiler               # Side Scripts/posts/spoiler.py: the commissioner's spoiler calculations
    return spoiler


def _num(x, nd=4):
    try:
        x = float(x)
    except (TypeError, ValueError):
        return None
    return None if x != x else round(x, nd)


def payload(season=None, week=None):
    """odds.json's "spoilers": the current week's spoiler games per spoiler.py (none outside its spoiler weeks)."""
    ref = _ref()
    games = vegas.load_games(season=season)
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
    week = week or vegas.current_week(reg)
    weeks = ref.spoiler_window(games)
    out = {"week": week, "window": weeks, "sims": ref.SIMS, "games": []}
    if week is None or week not in weeks:
        return out
    league, opps = ref.opportunities(week)
    for o in opps:
        s, c = league.teams[o["spoiler"]], league.teams[o["contender"]]
        imp = o["impact"]
        out["games"].append({
            "spoiler": s, "contender": c, "home": league.teams[o["home"]],
            "spoilerRecord": ref.pm.current_record(league, o["spoiler"]),
            "contenderRecord": ref.pm.current_record(league, o["contender"]),
            "locked": bool(o["locked"]),
            "tier": imp["key"], "label": imp["label"], "base": imp["base"], "mult": o["mult"], "mc": o["mc"],
            "spoilerWin": _num(o["spoiler_win"], 3),
            "detail": ref.impact_detail(o, c),            # spoiler.py's own line: "playoff odds 55% with a win → 35% with a loss"
            "made": [_num(x) for x in imp["made"]],
        })
    out["games"].sort(key=lambda e: -e["mc"])
    return out
