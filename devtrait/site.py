"""Dev trait projections for the site: the regression engine run on this season's stats, as suggestions.

    payload(season, players) -> dict for app/public/data/<season dir>/dev_projections.json

Inputs are the same Neon-layout frames the Regression System app grades on: statsdata.load() gives the
regular-season totals (TFL merged in as defTotalTFL when the season has a typed-in MC_tfl.csv), seasondata gives
the roster and standings. Settings are the commissioner's saved ones (league_settings.json). Beyond that these are
only suggestions, except for the calls the commissioner makes on the Admin page's Dev traits tab (dev_overrides in
Supabase: pin / hold / release one player), which load_overrides() reads and payload() hands to the engine.
"""
import json
import os
import time
import urllib.error
import urllib.request
from pathlib import Path

import pandas as pd

from . import config as C
from .regression import perform_regression

HERE = Path(__file__).resolve().parent
TIERS = ("normal", "star", "superstar", "xfactor")       # engine tier 0-3
TIER_INDEX = {t: i for i, t in enumerate(TIERS)}
TFL_ALIASES = ("defTotalTFL", "defTotalTfl", "TFL", "tfl")


# Offensive line: graded on its team's rushing yards per carry, alongside OVR and team record. The engine treats OL as
# statless (no export has a lineman stat); these settings give it one, fed in as an extra stat sheet (ol_sheet).
OL_STAT = "teamRushYpc"
OL_STAT_WEIGHT = 0.19       # raw weight beside WEIGHTS' ovr 0.505 / team 0.058: about a quarter of an OL score


# Site tuning on top of the commissioner's saved settings (2026-12-22): stats count for more than OVR, touchdowns are
# worth half again as much, and the X-Factor slots OL and K can't hold go to the other positions (so the league can
# reach its X-Factor target) instead of becoming extra OL/K Superstars.
WEIGHTS = {"stat": 0.55, "age": 0.0, "ovr": 0.40, "team": 0.05}
TD_SCALE = 1.5


def derived_stats():
    out = {k: dict(v) for k, v in C.DERIVED_STATS.items()}
    for formula in out.values():
        for col in formula:
            if col.endswith("TDs") and not col.startswith("def"):
                formula[col] = round(formula[col] * TD_SCALE, 3)
    return out


def settings():
    path = HERE / "league_settings.json"
    s = json.loads(path.read_text()) if path.exists() else {}
    s.update(WEIGHTS=dict(WEIGHTS), DERIVED_STATS=derived_stats(), CAPPED_SLOTS_SPREAD=True)
    specs = {g: dict(v) for g, v in (s.get("STAT_SPECS") or C.STAT_SPECS).items()}
    specs["OL"] = {OL_STAT: 1.0}
    gw = {g: dict(v) for g, v in C.GROUP_WEIGHTS.items()}
    gw["OL"] = {"stat": OL_STAT_WEIGHT, "age": 0}
    s.update(STAT_SPECS=specs, GROUP_WEIGHTS=gw, STATLESS_GROUPS=set(C.STATLESS_GROUPS) - {"OL"},
             GROUP_PRIMARY_SOURCE={**C.GROUP_PRIMARY_SOURCE, "OL": "blocking"},
             MAX_TIER={**C.MAX_TIER, "OL": 2, "K": 2})   # Madden never gives OL or kickers X-Factor: Superstar at most
    return s


def team_ypc(season):
    """{team: rushing yards per carry} over the regular season, each week's carries counted for the team they were
    for that week (a back traded mid-season counts for both)."""
    import statsdata
    yds, att = {}, {}
    for w in statsdata.available_weeks(season, "rushing"):
        if w > statsdata.REG_WEEKS:
            continue
        df = statsdata.week_frame("rushing", season, w)
        if df is None or "rushTotalAtt" not in df:
            continue
        for team, g in df.groupby("team__displayName"):
            yds[team] = yds.get(team, 0) + pd.to_numeric(g["rushTotalYds"], errors="coerce").sum()
            att[team] = att.get(team, 0) + pd.to_numeric(g["rushTotalAtt"], errors="coerce").sum()
    return {t: round(yds[t] / att[t], 2) for t in yds if att.get(t)}


def ol_sheet(players, teams, ypc):
    """The extra stat sheet the engine grades OL on: every rostered lineman, his team's YPC, and his team's games."""
    ol = players[players["position"].isin(C.POSITION_GROUPS["OL"]) & players["team"].notna()]
    games = {}
    if {"displayName", "totalWins", "totalLosses"} <= set(teams.columns):
        for t in teams.itertuples():
            games[t.displayName] = int(t.totalWins) + int(t.totalLosses) + int(getattr(t, "totalTies", 0) or 0)
    return pd.DataFrame({"player__rosterId": ol["rosterId"].to_numpy(), "player__fullName": ol["fullName"].to_numpy(),
                         "gamesPlayed": [games.get(t) for t in ol["team"]], OL_STAT: [ypc.get(t) for t in ol["team"]]})


def load_overrides(season):
    """The commissioner's saved calls for this EA season index: [{player_id, mode, tier, note}, ...] from the
    dev_overrides table (supabase/schema.sql), or [] without SUPABASE_URL / SUPABASE_SECRET_KEY or if the read
    fails: the projections must build either way."""
    url, key = os.environ.get("SUPABASE_URL", "").rstrip("/"), os.environ.get("SUPABASE_SECRET_KEY", "")
    if not (url and key):
        return []
    req = urllib.request.Request(f"{url}/rest/v1/dev_overrides?season=eq.{int(season)}&select=*",
                                 headers={"apikey": key, "Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            rows = json.loads(r.read().decode() or "[]")
    except (urllib.error.URLError, OSError, ValueError) as e:
        print(f"   (dev trait overrides not read, projections built without them: {e})", flush=True)
        return []
    return rows if isinstance(rows, list) else []


def apply_overrides(rows, roster):
    """Turn saved overrides into perform_regression's arguments: (overrides {key: tier}, hold [key], release [key],
    applied count, skipped [rosterId]). player_id is this season's rosterId, handed to the engine as "pid:<rosterId>"
    (the engine's join key; portraitIds are shared between players). A row for a player not on the roster is skipped
    and said so. OL and K pins are capped at Superstar, like the engine's own cap."""
    rids = set(pd.to_numeric(roster["rosterId"], errors="coerce").dropna().astype(int))
    group = {pos: g for g, poss in C.POSITION_GROUPS.items() for pos in poss}
    pos_of = dict(zip(roster["rosterId"].astype(int), roster["position"]))
    pins, hold, release, n, skipped = {}, [], [], 0, []
    for o in rows:
        try:
            rid = int(o["player_id"])
        except (KeyError, TypeError, ValueError):
            continue
        if rid not in rids:
            print(f"   dev override skipped: player {rid} is not on this season's roster", flush=True)
            skipped.append(rid)
            continue
        key = f"pid:{rid}"
        mode = o.get("mode")
        if mode == "pin" and o.get("tier") is not None:
            cap = 2 if group.get(pos_of.get(rid)) in ("OL", "K") else 3
            pins[key] = max(0, min(int(o["tier"]), cap))
        elif mode == "hold":
            hold.append(key)
        elif mode == "release":
            release.append(key)
        else:
            continue
        n += 1
    return pins, hold, release, n, skipped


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
    players = seasondata.players_df(season).copy()
    # EA's yearsPro doesn't advance for many players (hundreds drafted in this Madden's first year still read 0 or
    # 1 two seasons later), so rookie grace would hold veterans. Seasons in the league from rookieYear instead:
    # 0 = this season's rookie.
    import vegas
    year = vegas.season_year(season)
    rookie = pd.to_numeric(players.get("rookieYear"), errors="coerce")
    if year is not None and rookie is not None and rookie.notna().any():
        players["yearsPro"] = (int(year) - rookie).clip(lower=0).where(rookie.notna(), players.get("yearsPro"))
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
    if not bool(r.get("Held")):                         # scored: a released rookie / CPU-team player still carries the flag
        return None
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
    ypc = team_ypc(season)
    pins, hold, release, n_overrides, skipped = apply_overrides(load_overrides(season), roster)
    results, diag = perform_regression(passing, rushing, receiving, defense, roster, teams=teams, settings=settings(),
                                       extra_sources={"blocking": ol_sheet(roster, teams, ypc)} if ypc else None,
                                       overrides=pins or None, forced_hold=hold or None, forced_release=release or None)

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
        extra = ["Team YPC"] if gkey == "OL" and ypc else []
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
                         _num(r["Games"], 0), _held(r)] + [_num(r.get(c)) for c in stat_cols]
                        + ([_num(ypc.get(r["Team"]), 2)] if extra else []))
        groups.append({"key": gkey, "label": C.GROUP_LABELS.get(gkey, gkey), "stats": stat_cols + extra,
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
        "unchanged": diag.get("unchanged", 0), "held": diag.get("held", 0), "overrides": n_overrides, "overridesSkipped": skipped,
        "cols": ["id", "name", "team", "pos", "age", "ovr", "prev", "proj", "score", "statPct", "ovrPct",
                 "teamPct", "g", "held"],
        "groups": groups,
    }
