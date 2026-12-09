"""The league's fixed odds for games with a CPU side, in the data build (the same rule the site applies in
app/src/lib/data.ts applyCpuOdds, with the out rule from app/server/outs.js).

A side is a CPU team for a game when the team has no owner, or its owner is out for that game's week. The home win
chance is then fixed: human vs CPU 0.9 / 0.1, CPU vs CPU 0.5. Human vs human keeps the model's number. The spread,
projected scores and totals stay the model's.

Out for a week: the owner is on the out list and return_week is missing, or return_week is later than the game's week.

Where the build gets the out list: the site's public endpoint (https://magtussite.pages.dev/api/outs, 10 second
timeout), or a local JSON file named by MAGTUS_OUTS_FILE (tests, offline). Any failure logs one warning and carries on
with no outs: teams with no owner still count as CPU.

install() sets the shared simulator's optional hook, GAME_PROB_OVERRIDE (a callable (home, away, week) -> home win
chance or None), in Side Scripts' predictmadden and vegas, so everything built on the per-game chance inherits the rule:
  vegas.predict_week      each unplayed game's home_win_prob (game lines, Game of the Week hwp, props)
  predictmadden.simulate  each remaining game's spread (a fixed chance becomes the spread that gives it) and the Super
                          Bowl, so playoff / seed / division / draft / awards odds and projected wins all see it
  predictmadden.game_prob playoff games (week 19 on)
  clinch.outcome_prob     the clinch / elimination scenario chances (it reads predictmadden's hook)
A Side Scripts without the hook gets one warning and runs unpatched (model chances).
"""
import json
import os
import sys
import urllib.request
from statistics import NormalDist

OUTS_URL = "https://magtussite.pages.dev/api/outs"
OUTS_FILE_ENV = "MAGTUS_OUTS_FILE"
TIMEOUT = 10
HUMAN_VS_CPU = 0.9
CPU_VS_HUMAN = 0.1
CPU_VS_CPU = 0.5
PLAYOFF_WEEK = 19          # the first playoff week; an owner out "until week N" (1-18) is back by then

_ctx = {"outs": None, "owners": None}      # the out list and the owners, read once per build
_warned = False


def _warn(msg):
    global _warned
    if not _warned:
        _warned = True
        print(f"    cpu odds: {msg}; continuing with no outs (teams without an owner are still CPU)", file=sys.stderr)


def _clean(rows):
    """[{team, return_week}] from either shape: the bot's {team, since_week, return_week} or the endpoint's
    {team, since, back}. A missing / non-numeric return week stays None (out until marked back in)."""
    out = []
    for r in rows if isinstance(rows, list) else []:
        team = r.get("team") if isinstance(r, dict) else None
        if not isinstance(team, str) or not team.strip():
            continue
        back = r.get("return_week", r.get("back"))
        out.append({"team": team.strip(), "return_week": back if isinstance(back, int) and not isinstance(back, bool) else None})
    return out


def fetch_outs(url=OUTS_URL, timeout=TIMEOUT, opener=urllib.request.urlopen):
    """The out list: MAGTUS_OUTS_FILE if set, else the public endpoint. [] (and one warning) on any failure."""
    try:
        path = os.environ.get(OUTS_FILE_ENV)
        if path:
            with open(path, encoding="utf-8") as f:
                doc = json.load(f)
        else:
            req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "league-site-build"})
            with opener(req, timeout=timeout) as r:
                doc = json.loads(r.read().decode("utf-8"))
        return _clean(doc.get("outs") if isinstance(doc, dict) else None)
    except Exception as e:                                  # noqa: BLE001
        _warn(f"couldn't read the out list ({type(e).__name__}: {e})")
        return []


def outs():
    if _ctx["outs"] is None:
        _ctx["outs"] = fetch_outs()
    return _ctx["outs"]


def set_outs(rows):
    """Use this out list (cleaned) instead of fetching one; None forgets it so the next call fetches again."""
    _ctx["outs"] = None if rows is None else _clean(rows)


def is_cpu(team, week, outs_, owners):
    """CPU for this week (1-based): no owner, or out with no return week / a return week after this one."""
    if not owners.get(team):
        return True
    for o in outs_:
        if o["team"] == team:
            return o["return_week"] is None or o["return_week"] > week
    return False


def override(home, away, week, outs_, owners):
    """The home team's win chance when either side is a CPU that week, else None (the model's number stands)."""
    h, a = is_cpu(home, week, outs_, owners), is_cpu(away, week, outs_, owners)
    if h and a:
        return CPU_VS_CPU
    if h:
        return CPU_VS_HUMAN
    if a:
        return HUMAN_VS_CPU
    return None


def fingerprint():
    """A short text for cache keys: changes when the out list does."""
    return ";".join(f"{o['team']}:{o['return_week']}" for o in sorted(outs(), key=lambda o: o["team"]))


# ---------- the hook ----------
_installed = False


def _owners_of(pm):
    import pandas as pd
    df = pd.read_csv(pm.TEAMS_FILE)
    df = df[df["seasonIndex"] == df["seasonIndex"].max()]
    return {t: (u.strip() if isinstance(u, str) else "") for t, u in zip(df["displayName"], df["userName"])}


def owners(pm=None):
    """{team: owner name ("" = none)} for the latest season, read once per build."""
    if _ctx.get("owners") is None:
        if pm is None:
            import predictmadden as pm
        _ctx["owners"] = _owners_of(pm)
    return _ctx["owners"]


def game_prob(home, away, week):
    """The hook the model calls: the home team's fixed win chance, or None to keep the model's."""
    return override(home, away, week, outs(), owners())


def _skipped(what, why):
    print(f"    cpu_odds: {what} patch skipped, {why}", file=sys.stderr)


def install():
    """Set the model's GAME_PROB_OVERRIDE hook (idempotent). Fail-soft: one warning, never an exception."""
    global _installed
    if _installed:
        return
    _installed = True
    try:
        import predictmadden as pm
        import vegas
    except Exception:                                       # noqa: BLE001
        _skipped("all", "odds use model chances")
        return
    mods = [m for m in (pm, vegas) if hasattr(m, "GAME_PROB_OVERRIDE")]
    if len(mods) < 2:
        _skipped("all", "this Side Scripts has no GAME_PROB_OVERRIDE hook; odds use model chances")
        return
    for m in mods:
        m.GAME_PROB_OVERRIDE = game_prob


def sb_chance(league, a, b, model_p):
    """Super Bowl (neutral site): a's chance, fixed when a side is a CPU team."""
    try:
        p = override(league.teams[a], league.teams[b], PLAYOFF_WEEK + 4, outs(), owners())
    except Exception:                                       # noqa: BLE001
        return model_p
    return model_p if p is None else p
