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


# Offensive line. With the season's blocking sheet (data/manual/<season dir>/MC_blocking.csv, from the game's stat
# screens) a lineman is graded like every other position, on one production number:
#   olProduction = downs played x team rushing yards before contact per carry / 100  -  sacks allowed
# (run blocking credit for the snaps he played, a point off per sack he gave up). Without the sheet he falls back to
# his team's rushing yards per carry, at about a quarter of his score.
OL_FALLBACK_STAT = "teamRushYpc"
OL_FALLBACK_WEIGHT = 0.19
OL_RUN, OL_SACKS = "olRunCredit", "sacksAllowed"
MANUAL = HERE.parent / "data" / "manual"


def manual_file(season, name):
    """data/manual/<season dir>/<name>, or None."""
    try:
        import edition
        path = MANUAL / edition.season_dir(season) / name
    except Exception:                                   # noqa: BLE001
        return None
    return path if path.exists() else None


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


def settings(season=None, targets=None):
    path = HERE / "league_settings.json"
    s = json.loads(path.read_text()) if path.exists() else {}
    derived = derived_stats()
    specs = {g: dict(v) for g, v in (s.get("STAT_SPECS") or C.STAT_SPECS).items()}
    gw = {g: dict(v) for g, v in C.GROUP_WEIGHTS.items()}
    if season is not None and manual_file(season, "MC_blocking.csv"):
        derived["olProduction"] = {OL_RUN: 1.0, OL_SACKS: -1.0}
        specs["OL"] = {"olProduction": 1.0}
        gw["OL"] = {"age": 0}                           # stat / OVR / team weighted like every other position
    else:
        specs["OL"] = {OL_FALLBACK_STAT: 1.0}
        gw["OL"] = {"stat": OL_FALLBACK_WEIGHT, "age": 0}
    s.update(WEIGHTS=dict(WEIGHTS), DERIVED_STATS=derived, CAPPED_SLOTS_SPREAD=True,
             STAT_SPECS=specs, GROUP_WEIGHTS=gw, STATLESS_GROUPS=set(C.STATLESS_GROUPS) - {"OL"},
             GROUP_PRIMARY_SOURCE={**C.GROUP_PRIMARY_SOURCE, "OL": "blocking"},
             MAX_TIER={**C.MAX_TIER, "OL": 2, "K": 2})   # Madden never gives OL or kickers X-Factor: Superstar at most
    apply_targets(s, targets)
    return s


def apply_targets(s, targets):
    """The commissioner's per-position tier targets ({"xfactor": {group: count}, "superstar": {...}}) onto the
    settings dict, in place. A tier given becomes a manual expected share (the counts themselves: they normalise),
    the league target for that tier becomes their sum, and the float is shut so the counts land near-exact. OL and K
    X-Factor are forced to 0 (they can't hold it). Tiers not given keep league_settings.json's values."""
    if not targets:
        return
    shares = {t: dict(s.get("EXPECTED_SHARES") or {}) for t in ("xfactor", "superstar")}
    league, floats = dict(s.get("LEAGUE_TARGETS") or {}), dict(s.get("FLOAT_FRACTION") or {})
    for tier in ("xfactor", "superstar"):
        counts = (targets or {}).get(tier)
        if not isinstance(counts, dict):
            continue
        counts = {g: max(0, int(counts.get(g, 0) or 0)) for g in C.POSITION_GROUPS}
        if tier == "xfactor":
            counts["OL"] = counts["K"] = 0
        if not sum(counts.values()):
            continue
        shares[tier] = {"enabled": True, "shares": counts}
        league[tier] = sum(counts.values())
        floats[tier] = 0
    s.update(EXPECTED_SHARES={**(s.get("EXPECTED_SHARES") or {}), **{t: v for t, v in shares.items() if v}},
             LEAGUE_TARGETS=league, FLOAT_FRACTION=floats)


def team_rushing(season):
    """{team: (yards per carry, yards before contact per carry)} over the regular season, each week's carries counted
    for the team they were for that week (a back traded mid-season counts for both)."""
    import statsdata
    yds, yac, att = {}, {}, {}
    for w in statsdata.available_weeks(season, "rushing"):
        if w > statsdata.REG_WEEKS:
            continue
        df = statsdata.week_frame("rushing", season, w)
        if df is None or "rushTotalAtt" not in df:
            continue
        for team, g in df.groupby("team__displayName"):
            num = lambda c: pd.to_numeric(g[c], errors="coerce").sum() if c in g else 0
            yds[team] = yds.get(team, 0) + num("rushTotalYds")
            yac[team] = yac.get(team, 0) + num("rushTotalYdsAfterContact")
            att[team] = att.get(team, 0) + num("rushTotalAtt")
    return {t: (round(yds[t] / att[t], 2), round((yds[t] - yac[t]) / att[t], 2)) for t in yds if att.get(t)}


def ol_sheet(players, teams, rush, season):
    """The extra stat sheet the engine grades OL on. With the blocking sheet: each lineman who played, his games,
    downs, sacks allowed and run credit (downs x his team's YBC/carry / 100). Without it: every rostered lineman with
    his team's YPC and his team's games."""
    path = manual_file(season, "MC_blocking.csv")
    if path:
        b = pd.read_csv(path)
        ybc = [rush.get(t, (None, None))[1] for t in b["team"]]
        return pd.DataFrame({"player__rosterId": b["rosterId"], "player__fullName": b["fullName"],
                             "gamesPlayed": b["gamesPlayed"], "downsPlayed": b["downsPlayed"],
                             OL_SACKS: b["sacksAllowed"], "teamYbc": ybc,
                             OL_RUN: [None if y is None else round(d * y / 100, 2) for d, y in zip(b["downsPlayed"], ybc)]})
    ol = players[players["position"].isin(C.POSITION_GROUPS["OL"]) & players["team"].notna()]
    games = {}
    if {"displayName", "totalWins", "totalLosses"} <= set(teams.columns):
        for t in teams.itertuples():
            games[t.displayName] = int(t.totalWins) + int(t.totalLosses) + int(getattr(t, "totalTies", 0) or 0)
    return pd.DataFrame({"player__rosterId": ol["rosterId"].to_numpy(), "player__fullName": ol["fullName"].to_numpy(),
                         "gamesPlayed": [games.get(t) for t in ol["team"]],
                         OL_FALLBACK_STAT: [rush.get(t, (None,))[0] for t in ol["team"]]})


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


def load_targets(season):
    """The commissioner's per-position tier targets for this EA season index ({"xfactor": {...}, "superstar": {...}})
    from the dev_targets table (supabase/schema.sql), or None without SUPABASE_URL / SUPABASE_SECRET_KEY, without a
    saved row, or if the read fails: the projections must build either way."""
    url, key = os.environ.get("SUPABASE_URL", "").rstrip("/"), os.environ.get("SUPABASE_SECRET_KEY", "")
    if not (url and key):
        return None
    req = urllib.request.Request(f"{url}/rest/v1/dev_targets?season=eq.{int(season)}&select=targets",
                                 headers={"apikey": key, "Authorization": f"Bearer {key}"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            rows = json.loads(r.read().decode() or "[]")
    except (urllib.error.URLError, OSError, ValueError) as e:
        print(f"   (dev trait targets not read, projections built with the defaults: {e})", flush=True)
        return None
    t = rows[0].get("targets") if isinstance(rows, list) and rows and isinstance(rows[0], dict) else None
    return t if isinstance(t, dict) and t else None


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
    tfl = manual_file(season, "MC_tfl.csv")
    if tfl and not any(a in d for a in TFL_ALIASES + ("tacklesforloss",)):
        # the season's hand-collected TFL (statsdata.load adds Side Scripts' own MC_tfl.csv when it has one).
        # One row per player here (load() adds a traded player's stints up), so a plain join; blank = not listed.
        t = pd.read_csv(tfl)[["player__rosterId", "defTotalTFL"]]
        d = d.merge(t, on="player__rosterId", how="left")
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
    rush = team_rushing(season)
    sheet = ol_sheet(roster, teams, rush, season) if rush else None
    blocking = sheet is not None and OL_RUN in sheet
    pins, hold, release, n_overrides, skipped = apply_overrides(load_overrides(season), roster)
    targets = load_targets(season)
    results, diag = perform_regression(passing, rushing, receiving, defense, roster, teams=teams, settings=settings(season, targets),
                                       extra_sources={"blocking": sheet} if sheet is not None else None,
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
        extra = []
        if gkey == "OL" and blocking:
            extra = ["Downs", "Sacks allowed", "Team YBC/carry", "OL production"]
            by_rid = {int(x.player__rosterId): x for x in sheet.itertuples()}
            ol_cols = lambda pid: (lambda x: [_num(x.downsPlayed, 0), _num(x.sacksAllowed, 0), _num(x.teamYbc, 2),
                                              _num(None if x.olRunCredit is None or x.olRunCredit != x.olRunCredit
                                                   else x.olRunCredit - x.sacksAllowed)])(by_rid[pid]) \
                if pid in by_rid else [None] * 4
        elif gkey == "OL" and rush:
            extra = ["Team YPC"]
            ol_cols = lambda pid, team=None: [None]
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
                        + ((ol_cols(pid) if blocking else [_num(rush.get(r["Team"], (None,))[0], 2)]) if extra else []))
        groups.append({"key": gkey, "label": C.GROUP_LABELS.get(gkey, gkey), "stats": stat_cols + extra,
                       "up": sum(1 for x in rows if x[7] > x[6]), "down": sum(1 for x in rows if x[7] < x[6]),
                       "rows": rows})

    s = settings(season, targets)
    return {
        "olBasis": "blocking" if blocking else ("teamYpc" if rush else None),
        "built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "mode": s.get("REGRESSION_MODE", C.REGRESSION_MODE),
        "weights": s.get("WEIGHTS", C.WEIGHTS),
        "tiers": [C.TIER_NAMES[t] for t in TIERS],
        "games": diag.get("season_length"),
        "minGames": diag.get("min_games"),
        "tfl": bool("tacklesforloss" in defense and pd.to_numeric(defense["tacklesforloss"], errors="coerce").notna().any()),
        "counts": diag.get("league_counts", {}),
        "targets": diag.get("league_targets", {}),
        "slots": {t: {g: int(n) for g, n in v.items()} for t, v in (diag.get("slots") or {}).items()},
        "targetsSet": targets or None,
        "rising": diag.get("progressions", 0), "falling": diag.get("regressions", 0),
        "unchanged": diag.get("unchanged", 0), "held": diag.get("held", 0), "overrides": n_overrides, "overridesSkipped": skipped,
        "cols": ["id", "name", "team", "pos", "age", "ovr", "prev", "proj", "score", "statPct", "ovrPct",
                 "teamPct", "g", "held"],
        "groups": groups,
    }
