"""QB awareness adjustments for the site: Side Scripts' season/qb_awareness.py picks them (the same scoring as the
Discord post), this reshapes one season's picks into app/public/data/<edition>/sN/qb_awareness.json.

qb_awareness.py is imported, not copied: its production score, the OVR fit and the pick rules stay the league's one
source of truth. Its loader reads only the newest season's files, so each season's own stat totals and roster are
pointed at through its two path constants; nothing is posted or printed (main() is never called).
It imports vegas/props, which pull graphs (matplotlib) in on some machines; without matplotlib it gets an empty stand-in.
"""
import contextlib
import math
import sys
import types
from pathlib import Path

try:
    import qb_awareness
except ImportError:                                  # no matplotlib: graphs is only used by the Discord posts
    sys.modules.setdefault("graphs", types.ModuleType("graphs"))
    import qb_awareness

import seasondata

N_EACH = 3              # qb_awareness.py's defaults (its argparse defaults, repeated: main() is not called)
AMOUNT = 5
DOWN_MIN_OVR = 80
AWR_FLOOR = 75
MIN_ATT = 200


@contextlib.contextmanager
def _season_files(season):
    """qb_awareness reading that season's stat totals and roster; its paths are put back afterwards."""
    saved = qb_awareness.PASSING_PATH, qb_awareness.PLAYERS_PATH
    qb_awareness.PASSING_PATH = Path(seasondata.stat_file("passing", season))
    qb_awareness.PLAYERS_PATH = Path(
        seasondata.history_file(season, "MC_players.csv") if season != seasondata.export_season()
        else saved[1])
    try:
        yield
    finally:
        qb_awareness.PASSING_PATH, qb_awareness.PLAYERS_PATH = saved


def payload(season, players):
    """{params, qbs: [row]} (best over-performer first) or None when the season has no passing stats.
    A row is {id, uid, name, team, ovr, awr, newAwr, change, pick, ...stat line}; id is EA's rosterId, the same as
    players.json "id". pick is "up" / "down" for the QBs the Discord post would adjust, else None."""
    with _season_files(season):
        try:
            qbs = qb_awareness.load_qbs(MIN_ATT)
        except (OSError, ValueError, KeyError):
            return None
    params = {"n": N_EACH, "amount": AMOUNT, "downMinOvr": DOWN_MIN_OVR, "awrFloor": AWR_FLOOR, "minAtt": MIN_ATT}
    if len(qbs) < 2:                                 # nothing to fit yet (early in the season)
        return {"params": params, "qbs": []}
    qbs = qb_awareness.score(qbs)
    up = qbs.head(N_EACH)
    eligible = (qbs["playerBestOvr"] >= DOWN_MIN_OVR) & (qbs["awareRating"] > AWR_FLOOR)
    down = qbs[eligible].tail(N_EACH).iloc[::-1]
    change = {int(i): AMOUNT for i in up["rosterId"]}
    change.update({int(i): -int(min(AMOUNT, a - AWR_FLOOR)) for i, a in zip(down["rosterId"], down["awareRating"])})
    kind = {int(i): "up" for i in up["rosterId"]} | {int(i): "down" for i in down["rosterId"]}
    by_id = {p["id"]: p for p in players}
    rows = []
    for r in qbs.itertuples():
        rid = int(r.rosterId)
        p = by_id.get(rid)
        d = change.get(rid, 0)
        rows.append({"id": rid, "uid": p.get("uid") if p else None, "name": r.name,
                     "team": r.team if isinstance(r.team, str) else None, "ovr": int(r.playerBestOvr),
                     "age": int(r.age), "awr": int(r.awareRating), "newAwr": int(min(99, max(0, r.awareRating + d))),
                     "change": d, "pick": kind.get(rid),
                     "games": int(r.games), "att": int(r.att), "comp": int(r.comp), "yds": int(r.yds),
                     "tds": int(r.tds), "ints": int(r.ints), "ypa": round(float(r.ypa), 2),
                     "tdPct": round(float(r.td_pct), 2), "intPct": round(float(r.int_pct), 2),
                     "rating": round(float(r.rating), 1), "production": round(float(r.production), 3),
                     "expected": round(float(r.expected), 3), "overUnder": round(float(r.over_under), 3),
                     "capHit": int(r.capHit), "yearsLeft": int(r.contractYearsLeft)})
    return {"params": params, "qbs": rows}


def _clean(o):
    """NaN-free copy (JSON has no NaN)."""
    if isinstance(o, float) and not math.isfinite(o):
        return None
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_clean(v) for v in o]
    return o
