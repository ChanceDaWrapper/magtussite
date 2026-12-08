"""The league's fixed odds for games with a CPU side, in the data build (the same rule the site applies in
app/src/lib/data.ts applyCpuOdds, with the out rule from app/server/outs.js).

A side is a CPU team for a game when the team has no owner, or its owner is out for that game's week. The home win
chance is then fixed: human vs CPU 0.9 / 0.1, CPU vs CPU 0.5. Human vs human keeps the model's number. The spread,
projected scores and totals stay the model's.

Out for a week: the owner is on the out list and return_week is missing, or return_week is later than the game's week.

Where the build gets the out list: the site's public endpoint (https://magtussite.pages.dev/api/outs, 10 second
timeout), or a local JSON file named by MAGTUS_OUTS_FILE (tests, offline). Any failure logs one warning and carries on
with no outs: teams with no owner still count as CPU.

install() hooks the places the model makes a per-game chance, so everything built on them inherits the rule:
  vegas.predict_week      each unplayed game's home_win_prob (game lines, Game of the Week hwp, props)
  predictmadden.League    rem_spread: the spread the simulations use for each remaining game (a fixed chance becomes
                          the spread that gives it), so playoff / seed / division / draft / awards odds and projected
                          wins all see it; with_results keeps it in step
  predictmadden.game_prob and the Super Bowl line in simulate: playoff games (week 19 on)
  clinch.outcome_prob     the clinch / elimination scenario chances
"""
import inspect
import json
import os
import sys
import textwrap
import urllib.request
from statistics import NormalDist

OUTS_URL = "https://magtussite.pages.dev/api/outs"
OUTS_FILE_ENV = "MAGTUS_OUTS_FILE"
TIMEOUT = 10
HUMAN_VS_CPU = 0.9
CPU_VS_HUMAN = 0.1
CPU_VS_CPU = 0.5
PLAYOFF_WEEK = 19          # the first playoff week; an owner out "until week N" (1-18) is back by then

_ctx = {"outs": None}      # the out list, fetched once per build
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


def spread_for(p, margin_sd):
    """The spread whose normal-model win chance is p (margin_sd: the model's total margin spread)."""
    return margin_sd * NormalDist().inv_cdf(p)


# ---------- the hooks ----------
_installed = False


def _owners_of(pm):
    import pandas as pd
    df = pd.read_csv(pm.TEAMS_FILE)
    df = df[df["seasonIndex"] == df["seasonIndex"].max()]
    return {t: (u.strip() if isinstance(u, str) else "") for t, u in zip(df["displayName"], df["userName"])}


def _arrays(pm, league):
    """Give the league rem_hwp (fixed chance per remaining game, nan = the model's) and rem_spread."""
    import numpy as np
    o, own = outs(), league.cpu_owners
    league.rem_hwp = np.array([np.nan if (p := override(league.teams[h], league.teams[a], int(w), o, own)) is None else p
                               for h, a, w in zip(league.rem_home, league.rem_away, league.rem_week)], dtype=float)
    base = league.spread[league.rem_home, league.rem_away]
    import vegas
    sd = vegas.MARGIN_STDEV
    league.rem_spread = np.array([b if np.isnan(p) else spread_for(p, sd) for b, p in zip(base, league.rem_hwp)], dtype=float)


def _skipped(what, why):
    print(f"    cpu_odds: {what} patch skipped, {why}", file=sys.stderr)


def patch_simulate(pm, source=None):
    """Re-compile pm.simulate so remaining games use rem_spread and the Super Bowl honors the rule. Never raises:
    if the source doesn't match (Side Scripts is edited by others) it warns once and leaves simulate as it was."""
    a_old = "spreads = league.spread[home, away]"
    b_old = "a_wins = rng.random() < 0.5 * (1 + math.erf(neutral / (GAME_SD * math.sqrt(2))))"
    try:
        src = textwrap.dedent(source if source is not None else inspect.getsource(pm.simulate))
        if a_old not in src or b_old not in src:
            raise ValueError("source changed")
        src = src.replace(a_old, "spreads = getattr(league, 'rem_spread', league.spread[home, away])")
        src = src.replace(b_old, "a_wins = rng.random() < _cpu_odds.sb_chance(league, a, b, 0.5 * (1 + math.erf(neutral / (GAME_SD * math.sqrt(2)))))")
        ns = dict(pm.__dict__)
        ns["_cpu_odds"] = sys.modules[__name__]
        exec(compile(src, "<cpu_odds: predictmadden.simulate>", "exec"), ns)
        pm.simulate = ns["simulate"]
        pm.__dict__["_cpu_odds"] = ns["_cpu_odds"]
        return True
    except Exception:                                       # noqa: BLE001
        _skipped("simulate", "playoff odds use model chances")
        return False


def install():
    """Hook the model (idempotent). Every patch is fail-soft: one warning, never an exception."""
    global _installed
    if _installed:
        return
    _installed = True
    import numpy as np
    try:
        import predictmadden as pm
        import vegas
    except Exception:                                       # noqa: BLE001
        _skipped("all", "odds use model chances")
        return

    def attempt(what, why, fn):
        try:
            fn()
        except Exception:                                   # noqa: BLE001
            _skipped(what, why)

    def league():
        init = pm.League.__init__

        def league_init(self, *a, **kw):
            init(self, *a, **kw)
            self.cpu_owners = _owners_of(pm)
            _arrays(pm, self)
        pm.League.__init__ = league_init
        with_results = pm.with_results

        def results(lg, res):
            fixed = with_results(lg, res)
            _arrays(pm, fixed)
            return fixed
        pm.with_results = results
    attempt("league", "simulations use model chances", league)
    if hasattr(pm.League, "__init__") and getattr(pm.League.__init__, "__name__", "") == "league_init":
        patch_simulate(pm)

    def playoffs():
        game_prob = pm.game_prob

        def playoff_prob(lg, home, away, shocks):
            p = override(lg.teams[home], lg.teams[away], PLAYOFF_WEEK, outs(), lg.cpu_owners)
            return game_prob(lg, home, away, shocks) if p is None else p
        pm.game_prob = playoff_prob
    attempt("playoff game", "playoff games use model chances", playoffs)

    def lines():
        predict_week = vegas.predict_week

        def week_lines(games, week_index, *a, **kw):
            preds = predict_week(games, week_index, *a, **kw)
            owners = None
            for p in preds:
                g = p.get("game")
                if g is None or g.status >= vegas.PLAYED:
                    continue
                if owners is None:
                    owners = _owners_of(pm)
                q = override(p["home"], p["away"], int(week_index) + 1, outs(), owners)
                if q is not None:
                    p["home_win_prob"], p["cpu"] = q, True
            return preds
        vegas.predict_week = week_lines
    attempt("game lines", "game lines use model chances", lines)

    def clinch_hook():
        import clinch
        outcome = clinch.outcome_prob

        def outcome_prob(lg, g, home_wins):
            q = getattr(lg, "rem_hwp", None)
            q = np.nan if q is None else q[g]
            if np.isnan(q):
                return outcome(lg, g, home_wins)
            return q if home_wins else 1 - q
        clinch.outcome_prob = outcome_prob
    attempt("clinch", "clinch scenarios use model chances", clinch_hook)


def sb_chance(league, a, b, model_p):
    """Super Bowl (neutral site): a's chance, fixed when a side is a CPU team."""
    try:
        p = override(league.teams[a], league.teams[b], PLAYOFF_WEEK + 4, outs(), league.cpu_owners)
    except AttributeError:
        return model_p
    return model_p if p is None else p
