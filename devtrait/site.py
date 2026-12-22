"""Dev trait projections for the site: the regression engine run on this season's stats, as suggestions.

    payload(season, players) -> dict for app/public/data/<season dir>/dev_projections.json

Inputs are the same Neon-layout frames the Regression System app grades on: statsdata.load() gives the
regular-season totals (TFL merged in as defTotalTFL when the season has a typed-in MC_tfl.csv), seasondata gives
the roster and standings. Settings are the commissioner's saved ones (league_settings.json). No overrides or holds:
those are calls the commissioner makes in the app, and these are only suggestions.
"""
import json
import time
from pathlib import Path

import pandas as pd

from . import config as C
from .regression import perform_regression

HERE = Path(__file__).resolve().parent
TIERS = ("normal", "star", "superstar", "xfactor")       # engine tier 0-3
TIER_INDEX = {t: i for i, t in enumerate(TIERS)}
TFL_ALIASES = ("defTotalTFL", "defTotalTfl", "TFL", "tfl")


def settings():
    path = HERE / "league_settings.json"
    return json.loads(path.read_text()) if path.exists() else {}


def frames(season):
    """(passing, rushing, receiving, defense, players, teams) for the engine, or None if a stat kind is missing."""
    import seasondata
    import statsdata
    stats = {k: statsdata.load(k, season) for k in ("passing", "rushing", "receiving", "defense")}  # regular season
    if any(v is None or not len(v) for v in stats.values()):
        return None
    d = stats["defense"]
    if "tacklesforloss" not in d:                       # the engine reads TFL as tacklesforloss (ingest.py's alias)
        for alias in TFL_ALIASES:
            if alias in d:
                d["tacklesforloss"] = d[alias]
                break
    players = seasondata.players_df(season)
    teams = seasondata.teams_df(season)
    if "seasonIndex" in teams:
        teams = teams[teams["seasonIndex"] == teams["seasonIndex"].max()]
    return stats["passing"], stats["rushing"], stats["receiving"], d, players, teams


def _num(v, nd=1):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if f != f:
        return None
    return round(f, nd) if nd else int(round(f))


def _held(r):
    for col, why in (("TeamHeld", "CPU team"), ("RookieHeld", "rookie"), ("Overridden", "commissioner"),
                     ("ManualHeld", "commissioner")):
        if bool(r.get(col)):
            return why
    if bool(r.get("Held")):
        return "injured" if bool(r.get("Injured")) else "too few games"
    return None


def payload(season, site_players=None):
    """The projections, or None when there's nothing to grade yet."""
    f = frames(season)
    if f is None:
        return None
    passing, rushing, receiving, defense, roster, teams = f
    results, diag = perform_regression(passing, rushing, receiving, defense, roster, teams=teams, settings=settings())

    # Results carry portraitId + name, not rosterId: map back to the site's player id (this season's rosterId).
    key = roster[["rosterId", "portraitId", "fullName", "team"]].copy()
    key["portraitId"] = pd.to_numeric(key["portraitId"], errors="coerce").astype("Int64").astype(str)
    by_full = {(p, n, t): int(r) for r, p, n, t in key.itertuples(index=False, name=None)}
    by_name = {}
    for r, p, n, t in key.itertuples(index=False, name=None):
        by_name.setdefault((p, n), []).append(int(r))
    site_ids = {int(p["id"]) for p in site_players} if site_players else None

    groups = []
    for gkey in C.POSITION_GROUPS:
        df = results.get(gkey)
        if df is None or not len(df):
            continue
        stat_cols = [C.DISPLAY_NAMES[c] for c in C.DISPLAY_STATS.get(gkey, [])]
        rows = []
        for r in df.to_dict("records"):
            pid = by_full.get((r["portraitId"], r["Full Name"], r["Team"]))
            if pid is None:
                cands = by_name.get((r["portraitId"], r["Full Name"]), [])
                pid = cands[0] if len(cands) == 1 else None
            if site_ids is not None and pid not in site_ids:
                pid = None
            prev, proj = TIER_INDEX.get(r["Prev. Dev"], 0), TIER_INDEX.get(r["Proj. Dev"], 0)
            rows.append([pid, r["Full Name"], r["Team"], r["Position"], _num(r["Age"], 0), _num(r["OVR"], 0),
                         prev, proj, _num(r["Score"]), _num(r["Stat %"]), _num(r["Ovr %"]), _num(r["Team %"]),
                         _num(r["Games"], 0), _held(r)] + [_num(r.get(c)) for c in stat_cols])
        groups.append({"key": gkey, "label": C.GROUP_LABELS.get(gkey, gkey), "stats": stat_cols,
                       "up": sum(1 for x in rows if x[7] > x[6]), "down": sum(1 for x in rows if x[7] < x[6]),
                       "rows": rows})

    s = settings()
    return {
        "built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "mode": s.get("REGRESSION_MODE", C.REGRESSION_MODE),
        "weights": s.get("WEIGHTS", C.WEIGHTS),
        "tiers": [C.TIER_NAMES[t] for t in TIERS],
        "games": diag.get("season_length"),
        "minGames": diag.get("min_games"),
        "tfl": "tacklesforloss" in defense and pd.to_numeric(defense["tacklesforloss"], errors="coerce").notna().any(),
        "counts": diag.get("league_counts", {}),
        "targets": diag.get("league_targets", {}),
        "rising": diag.get("progressions", 0), "falling": diag.get("regressions", 0),
        "unchanged": diag.get("unchanged", 0), "held": diag.get("held", 0),
        "cols": ["id", "name", "team", "pos", "age", "ovr", "prev", "proj", "score", "statPct", "ovrPct",
                 "teamPct", "g", "held"],
        "groups": groups,
    }
