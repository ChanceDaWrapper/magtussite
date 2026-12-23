"""Hand-collected stats the EA export doesn't carry (data/manual/<season dir>/, see data/manual/README.md).

    tfl(season)        {rosterId: tackles for loss}, or None when the season has no MC_tfl.csv. Only the
                       leaders are listed: a player who isn't in it is unknown, not zero.
    blocking(season)   {rosterId: {"team", "g", "dp", "sa"}} from MC_blocking.csv (regular season), or None
    team_ybc(season)   {team: rushing yards before contact per carry} from the season's weekly rushing files
"""
import csv
from pathlib import Path

import edition

HERE = Path(__file__).resolve().parent
MANUAL = HERE / "data" / "manual"
REG_WEEKS = 18


def _rows(season, name):
    path = MANUAL / edition.season_dir(season) / name
    if not path.exists():
        return None
    with path.open(encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def _int(x):
    try:
        return int(float(x))
    except (TypeError, ValueError):
        return None


def tfl(season):
    rows = _rows(season, "MC_tfl.csv")
    if rows is None:
        return None
    out = {}
    for r in rows:
        rid, n = _int(r.get("player__rosterId")), _int(r.get("defTotalTFL"))
        if rid is not None and n is not None:
            out[rid] = max(n, out.get(rid, 0))
    return out


def blocking(season):
    rows = _rows(season, "MC_blocking.csv")
    if rows is None:
        return None
    out = {}
    for r in rows:
        rid = _int(r.get("rosterId"))
        if rid is None:
            continue
        out[rid] = {"team": r.get("team"), "g": _int(r.get("gamesPlayed")) or 0,
                    "dp": _int(r.get("downsPlayed")) or 0, "sa": _int(r.get("sacksAllowed")) or 0}
    return out


def team_ybc(season, week_frame):
    """Per team, over the regular season: (rushing yards - yards after contact) / carries, each week counted for
    the team on that row. week_frame(kind, season, week) is statsdata.week_frame (passed in so this file stays
    importable without Side Scripts)."""
    yds, att = {}, {}
    for w in range(1, REG_WEEKS + 1):
        df = week_frame("rushing", season, w)
        if df is None:
            continue
        for r in df.to_dict("records"):
            team = r.get("team__displayName")
            a = r.get("rushTotalAtt")
            y, yac = r.get("rushTotalYds"), r.get("rushTotalYdsAfterContact")
            try:
                a, y, yac = float(a), float(y), float(yac)
            except (TypeError, ValueError):
                continue
            if a != a or y != y or yac != yac:                   # NaN
                continue
            yds[team] = yds.get(team, 0.0) + (y - yac)
            att[team] = att.get(team, 0.0) + a
    return {t: yds[t] / att[t] for t in yds if att.get(t)}
