"""All-Pro teams for the site: Side Scripts' season/allpro.py picks them (the same scoring as the Discord post),
this reshapes one season's picks into app/public/data/<edition>/sN/allpro.json.

allpro.py is imported, not copied: its picks and its stat lines stay the league's one source of truth.
It imports graphs (matplotlib) only for the Discord post's week lookup, so a machine without matplotlib
gets an empty stand-in for it.
"""
import math
import sys
import types

try:
    import allpro
except ImportError:                                  # no matplotlib: graphs is only used by allpro.main()
    sys.modules.setdefault("graphs", types.ModuleType("graphs"))
    import allpro

SIDES = ("Offense", "Defense", "Special Teams")
TEAMS = ("First Team", "Second Team")


def payload(season, players):
    """{sides: [{side, spots: [{spot, first: [pick], second: [pick]}]}]} or None when the season has no stats.
    A pick is {id, name, team, pos, score, line}; id is EA's rosterId, the same as players.json "id"."""
    ranked = allpro.rank_all(season)
    if all(r.empty for r in ranked.values()):
        return None
    by_id = {p["id"]: p for p in players}

    def pick(spot, rid, r):
        p = by_id.get(int(rid))
        return {"id": int(rid), "uid": p.get("uid") if p else None, "name": r["fullName"],
                "team": r["team"] if isinstance(r["team"], str) else None, "pos": r["position"],
                "score": round(float(r["score"]), 1), "line": allpro.SPOTS[spot]["line"](r)}

    sides = []
    for side in SIDES:
        spots = []
        for spot, s in allpro.SPOTS.items():
            if s["side"] != side:
                continue
            k, df = s["slots"], ranked[spot]
            teams = [[pick(spot, rid, r) for rid, r in df.iloc[t * k:(t + 1) * k].iterrows()] for t in range(len(TEAMS))]
            spots.append({"spot": spot, "slots": k, "first": teams[0], "second": teams[1]})
        sides.append({"side": side, "spots": spots})
    return {"sides": sides, "labels": list(TEAMS),
            "note": ("Every position is scored in one shared currency (roughly fantasy points). Offensive linemen: "
                     "sacks allowed per snap plus the team's run blocking. Defense: tackles, sacks, tackles for loss, "
                     "takeaways, pass breakups and TDs. Kickers: field goals made (+ a 50+ bonus) minus misses. "
                     "Punters: net average above the league's, plus punts inside the 20.")}


def _clean(o):
    """NaN-free copy (JSON has no NaN)."""
    if isinstance(o, float) and not math.isfinite(o):
        return None
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_clean(v) for v in o]
    return o
