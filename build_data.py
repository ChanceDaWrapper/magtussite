"""Builds the league website's data: app/public/data/*.json, read by the site in app/ (see README.md).
The numbers come from the league exports and models in the Side Scripts folder next to this one
(Madden/Side Scripts: its Data/, power rankings, playoff odds, game lines, award odds, stats), so that
folder has to be there; set MADDEN_SIDE_SCRIPTS to point somewhere else.

Usage (from this folder):
    python build_data.py            # every season the games file has
    python build_data.py --quick    # skip the slow parts (playoff odds history, award odds: the
                                    # files from the last full build stay)

Set MAGTUS_SITE_PUBLIC to write somewhere other than app/public (its data/, logos/, portraits/), and
MAGTUS_BUILD_CACHE for another .cache/ (scripts/dry_run_new_season.py does both).

Past weeks' playoff odds are simulated once and kept in .cache/ (they only change if an export
rewrites an old result), so a weekly rebuild takes about 20 seconds.
"""
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SIDE_SCRIPTS = Path(os.environ.get("MADDEN_SIDE_SCRIPTS", HERE.parent / "Side Scripts")).resolve()
if not (SIDE_SCRIPTS / "project.py").exists():
    sys.exit(f"Can't find the Side Scripts folder at {SIDE_SCRIPTS} (set MADDEN_SIDE_SCRIPTS).")
sys.path.insert(0, str(SIDE_SCRIPTS))
import project  # noqa: E402,F401  (Side Scripts' folders importable by name; works from its folder)
import contextlib
import hashlib
import io
import json
import math
import re
import shutil
import time

import numpy as np
import pandas as pd

import drives
import league_records
import poster
import predictmadden as pm
import rankings
import seasondata
import edition  # noqa: E402  (League Website/edition.py: which Madden, and where its seasons' files go)
import player_ids  # noqa: E402  (League Website/player_ids.py: one id per person across seasons and Maddens)
import site_extras  # noqa: E402  (League Website/site_extras.py)
import manual_stats  # noqa: E402  (League Website/manual_stats.py: hand-collected TFL and blocking, data/manual/)
import statsdata
import team_value
import vegas
import cpu_odds  # noqa: E402  (League Website/cpu_odds.py: the fixed odds for games with a CPU side)
import spoilers  # noqa: E402  (League Website/spoilers.py: this week's spoiler games, for the bot)

cpu_odds.install()

# MAGTUS_SITE_PUBLIC / MAGTUS_BUILD_CACHE: build somewhere else (scripts/dry_run_new_season.py builds into a scratch folder)
APP = Path(os.environ.get("MAGTUS_SITE_PUBLIC") or HERE / "app" / "public").resolve()
OUT = APP / "data"
LOGOS = APP / "logos"
CACHE = Path(os.environ.get("MAGTUS_BUILD_CACHE") or HERE / ".cache").resolve()
VERSION = 1                     # bump to throw away the cached odds history
HISTORY_SIMS = 2000             # playoff odds after each past week
NOW_SIMS = 10000                # this week's playoff odds (seeds, Super Bowl, win totals)
REG_WEEKS = 18
QUICK = "--quick" in sys.argv

# Stat columns kept, export name -> short name (the site's names).
STATS = {
    "passing": {"passTotalAtt": "att", "passTotalComp": "cmp", "passTotalYds": "yds", "passTotalTDs": "td",
                "passTotalInts": "int", "passTotalSacks": "sk", "passTotalLongest": "lng"},
    "rushing": {"rushTotalAtt": "att", "rushTotalYds": "yds", "rushTotalTDs": "td", "rushTotalFum": "fum",
                "rushTotalBrokenTackles": "btk", "rushTotalYdsAfterContact": "yac", "rushTotal20PlusYds": "x20",
                "rushTotalLongest": "lng"},
    "receiving": {"recTotalCatches": "rec", "recTotalYds": "yds", "recTotalTDs": "td", "recTotalDrops": "drp",
                  "recTotalYdsAfterCatch": "yac", "recTotalLongest": "lng", "targets": "tgt"},
    "defense": {"defTotalTackles": "tkl", "defTotalSacks": "sk", "defTotalInts": "int", "defTotalDeflections": "pd",
                "defTotalForcedFum": "ff", "defTotalFumRec": "fr", "defTotalTDs": "td", "defTotalSafeties": "sfty",
                "defTotalIntReturnYds": "iry", "defTotalCatchAllowed": "ca"},
    "kicking": {"fGTotalMade": "fgm", "fGTotalAtt": "fga", "fGTotal50PlusMade": "f50m", "fGTotal50PlusAtt": "f50a",
                "fGTotalLongest": "lng", "xPTotalMade": "xpm", "xPTotalAtt": "xpa", "kickoffTotalTBs": "ktb",
                "kickoffTotalAtt": "koa"},
    "punting": {"puntTotalAtt": "pnt", "puntTotalYds": "yds", "puntTotalNetYds": "net", "puntsTotalIn20": "i20",
                "puntTotalTBs": "tb", "puntTotalLongest": "lng"},
}
MAX_COLS = {"lng"}              # season value is the best game, not the sum

# Ratings shown on a player's page, by position group.
RATINGS = {
    "QB": ["throwPowerRating", "throwAccShortRating", "throwAccMidRating", "throwAccDeepRating",
           "throwOnRunRating", "throwUnderPressureRating", "playActionRating", "breakSackRating", "speedRating",
           "awareRating"],
    "HB": ["speedRating", "accelRating", "agilityRating", "carryRating", "breakTackleRating", "jukeMoveRating",
           "spinMoveRating", "truckRating", "stiffArmRating", "bCVRating", "catchRating"],
    "WR": ["speedRating", "accelRating", "catchRating", "cITRating", "specCatchRating", "routeRunShortRating",
           "routeRunMedRating", "routeRunDeepRating", "releaseRating", "jumpRating"],
    "TE": ["speedRating", "catchRating", "cITRating", "specCatchRating", "routeRunShortRating",
           "routeRunMedRating", "runBlockRating", "passBlockRating", "strengthRating", "breakTackleRating"],
    "OL": ["passBlockRating", "passBlockPowerRating", "passBlockFinesseRating", "runBlockRating",
           "runBlockPowerRating", "runBlockFinesseRating", "impactBlockRating", "strengthRating", "awareRating"],
    "DL": ["powerMovesRating", "finesseMovesRating", "blockShedRating", "strengthRating", "speedRating",
           "accelRating", "pursuitRating", "tackleRating", "hitPowerRating", "playRecRating"],
    "LB": ["speedRating", "tackleRating", "hitPowerRating", "pursuitRating", "playRecRating", "blockShedRating",
           "zoneCoverRating", "manCoverRating", "powerMovesRating", "finesseMovesRating"],
    "DB": ["speedRating", "accelRating", "manCoverRating", "zoneCoverRating", "pressRating", "playRecRating",
           "catchRating", "jumpRating", "tackleRating", "changeOfDirectionRating"],
    "K": ["kickPowerRating", "kickAccRating", "awareRating"],
}
GROUP = {"QB": "QB", "HB": "HB", "FB": "HB", "WR": "WR", "TE": "TE", "LT": "OL", "LG": "OL", "C": "OL",
         "RG": "OL", "RT": "OL", "LEDGE": "DL", "REDGE": "DL", "DT": "DL", "MIKE": "LB", "WILL": "LB",
         "SAM": "LB", "CB": "DB", "FS": "DB", "SS": "DB", "K": "K", "P": "K"}
DEV = {0: "Normal", 1: "Star", 2: "Superstar", 3: "X-Factor"}


# ---------- SMALL HELPERS ----------
def num(x, digits=1):
    """JSON-friendly number: ints stay ints, NaN -> None."""
    if x is None:
        return None
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return int(round(f)) if abs(f - round(f)) < 1e-9 else round(f, digits)


def unlink(name):
    """Remove an out-of-date file of the site's data, if it's there."""
    path = OUT / name
    if path.exists():
        path.unlink()
        print(f"  {name:32}  removed")


def write(name, data):
    path = OUT / name
    path.parent.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
    tmp = path.with_suffix(f".{os.getpid()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)
    print(f"  {name:32} {len(text) / 1024:8.1f} KB")


def quiet(fn, *args, **kwargs):
    """Run a model function without its Discord-style printing."""
    with contextlib.redirect_stdout(io.StringIO()):
        return fn(*args, **kwargs)


def slug(team):
    return str(team).lower().replace(" ", "-")


def hex_of(value, fallback):
    try:
        return f"#{int(value):06x}"
    except (TypeError, ValueError):
        return fallback


def stamp(*parts):
    h = hashlib.sha1(str(VERSION).encode())
    for p in parts:
        h.update(str(p).encode())
    return h.hexdigest()[:16]


# ---------- TEAMS ----------
def logos(teams):
    """Team logos, shrunk for the web: public/logos/<team>.png."""
    from PIL import Image
    LOGOS.mkdir(parents=True, exist_ok=True)
    for team in teams:
        out = LOGOS / f"{slug(team)}.png"
        hits = sorted(poster.LOGO_DIR.glob(f"*-{team.lower()}_big_circle.png")) or [Path("Teams") / f"{team}.png"]
        src = hits[0]
        if not src.exists() or (out.exists() and out.stat().st_mtime >= src.stat().st_mtime):
            continue
        im = Image.open(src).convert("RGBA")
        im.thumbnail((160, 160), Image.LANCZOS)
        im.save(out, optimize=True)


def team_rows(season):
    df = seasondata.teams_df(season)
    df = df[df["seasonIndex"] == df["seasonIndex"].max()] if "seasonIndex" in df else df
    names = owner_names()                                    # gamertag -> the name the league uses
    rows = []
    for t in df.itertuples():
        tag = t.userName if isinstance(t.userName, str) else ""
        name = t.displayName
        city, primary, secondary = poster.TEAMS.get(name, poster.DEFAULT_TEAM)
        rows.append({
            "name": name, "abbr": t.abbrName, "city": t.cityName or city, "conf": t.conferenceName,
            "div": t.divName, "owner": names.get(tag, tag), "ownerTag": tag,
            "ovr": num(t.ovrRating), "color": primary, "color2": secondary, "bright": poster.bright(primary, 110),
            "logo": f"logos/{slug(name)}.png", "seed": num(getattr(t, "seed", None)),
            "offYds": num(t.offTotalYds), "offPass": num(t.offPassYds), "offRush": num(t.offRushYds),
            "defYds": num(t.defTotalYds), "defPass": num(t.defPassYds), "defRush": num(t.defRushYds),
            "offYdsRank": num(t.offTotalYdsRank), "defYdsRank": num(t.defTotalYdsRank),
            "offPassRank": num(t.offPassYdsRank), "offRushRank": num(t.offRushYdsRank),
            "defPassRank": num(t.defPassYdsRank), "defRushRank": num(t.defRushYdsRank),
            "toDiff": num(t.tODiff), "capSpent": num(t.capSpent), "capRoom": num(t.capRoom),
            "capAvail": num(t.capAvailable),
        })
    return sorted(rows, key=lambda r: r["name"])


# ---------- GAMES ----------
def game_status(g):
    if g.status < vegas.PLAYED:
        return "upcoming"
    how = vegas.how_played(g)
    return {"played": "final", "simmed": "simmed", "force win": "fw"}[how]


def game_rows(season):
    """Every game of the season with its pregame line (from the games before that week)."""
    games = vegas.load_games(season=season)
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
    lines = {}
    for w in sorted(reg["weekIndex"].unique()):
        for p in quiet(vegas.predict_week, reg, int(w)):
            lines[(int(w), p["home"], p["away"])] = p
    stage = games[games["stageIndex"] == 1]
    for w in sorted(stage.loc[stage["weekIndex"] >= REG_WEEKS, "weekIndex"].unique()):     # the playoff games
        try:
            for p in quiet(vegas.predict_week, stage, int(w)):
                lines[(int(w), p["home"], p["away"])] = p
        except Exception as e:                          # noqa: BLE001
            print(f"    playoff lines week {int(w) + 1}: {e}")
    rows = []
    for g in games.itertuples():
        week = int(g.weekIndex) + 1
        status = game_status(g)
        p = lines.get((int(g.weekIndex), g.homeTeam, g.awayTeam))
        row = {"id": int(g.gameId), "week": week, "label": league_records.week_label(week),
               "playoff": week > REG_WEEKS, "home": g.homeTeam, "away": g.awayTeam, "status": status,
               "hs": int(g.homeScore) if status != "upcoming" else None,
               "as": int(g.awayScore) if status != "upcoming" else None,
               "gotw": site_extras.is_gotw(g),
               "rivalry": g.rivalry_label if isinstance(getattr(g, "rivalry_label", None), str) else None}
        if p is not None:
            row["line"] = {"spread": round(float(p["spread"]), 1), "hp": round(float(p["home_pts"]), 1),
                           "ap": round(float(p["away_pts"]), 1), "hwp": round(float(p["home_win_prob"]), 3)}
            if p.get("fixed_prob"):
                row["line"]["cpu"] = True
        rows.append(row)
    return games, rows


# ---------- POWER RANKINGS ----------
def power_rows(season, games):
    path = rankings.saved_path(season)
    if os.path.exists(path) and path.endswith(".csv"):
        saved = pd.read_csv(path)
    else:
        saved = None
    if saved is None or saved.empty:
        # Not saved weekly (an older season): work every week out again.
        reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
        teams = sorted(seasondata.teams_df(season)["displayName"])
        frames = []
        for w in range(0, rankings.latest_week(reg) + 1):
            played = reg[(reg["status"] >= vegas.PLAYED) & (reg["weekIndex"] < w)]
            remaining = reg[~reg.index.isin(played.index)]
            try:
                df = quiet(rankings.build_rankings, played, teams, remaining)
            except Exception as e:                              # noqa: BLE001
                print(f"    power rankings week {w}: {e}")
                continue
            df = df.reset_index() if "team" not in df else df
            df["week"] = w
            frames.append(df)
        saved = pd.concat(frames) if frames else pd.DataFrame()
    out = []
    for r in saved.to_dict("records"):
        out.append({"week": int(r["week"]), "rank": int(r["rank"]), "team": r["team"],
                    "power": num(r.get("power"), 2), "off": num(r.get("offense"), 2),
                    "def": num(r.get("defense"), 2), "record": r.get("record")})
    return out


# ---------- TEAM STYLE (the style / league boards' numbers, per team) ----------
def team_style_payload(season, games, games_out, teams):
    """Per team, regular season only: luck (actual minus Pythagorean wins, from rankings), schedule
    strength, one-score and blowout records (graphs.CLOSE_GAME / BLOWOUT), home/away, division and
    conference splits, records against our lines (week 2 on, as style_boards does) and the run/pass mix
    by week (dropbacks = attempts + sacks, carries) from the weekly stat files."""
    import graphs
    names = [t["name"] for t in teams]
    conf = {t["name"]: t["conf"] for t in teams}
    div = {t["name"]: t["div"] for t in teams}
    split_keys = ("home", "away", "div", "nondiv", "conf", "nonconf")
    out = {n: {"close": [0, 0], "blowout": [0, 0], "splits": {k: [0, 0, 0] for k in split_keys},
               "ats": [0, 0, 0], "ou": [0, 0, 0], "mix": []} for n in names}
    for g in games_out:
        if g["playoff"] or g["status"] == "upcoming":
            continue
        m = g["hs"] - g["as"]
        line = g.get("line")
        for team, other, sign, where in ((g["home"], g["away"], 1, "home"), (g["away"], g["home"], -1, "away")):
            if team not in out:
                continue
            o = out[team]
            slot = 0 if m * sign > 0 else 1 if m * sign < 0 else 2
            for k in (where, "div" if div.get(team) == div.get(other) else "nondiv",
                      "conf" if conf.get(team) == conf.get(other) else "nonconf"):
                o["splits"][k][slot] += 1
            if m and abs(m) <= graphs.CLOSE_GAME:
                o["close"][slot] += 1
            elif m and abs(m) >= graphs.BLOWOUT:
                o["blowout"][slot] += 1
            if line and g["week"] >= 2:                     # our lines start in week 2
                diff = (m - vegas.half_point(line["spread"])) * sign
                o["ats"][0 if diff > 0 else 1 if diff < 0 else 2] += 1
                total, total_line = g["hs"] + g["as"], vegas.half_point(line["hp"] + line["ap"])
                o["ou"][0 if total > total_line else 1 if total < total_line else 2] += 1

    # Luck and schedule strength: the power rankings' own numbers over the played regular season.
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
    played = reg[reg["status"] >= vegas.PLAYED]
    if len(played):
        try:
            df = quiet(rankings.build_rankings, played, names)
            df = df.reset_index() if "team" not in df else df
            for r in df.to_dict("records"):
                if r["team"] in out:
                    rec = [int(x) for x in str(r["record"]).split("-")]
                    wins = rec[0] + 0.5 * (rec[2] if len(rec) > 2 else 0)
                    out[r["team"]].update({"luck": num(r.get("luck"), 2), "wins": num(wins),
                                           "xw": num(wins - float(r.get("luck") or 0), 2),
                                           "sos": num(r.get("sos"), 2)})
        except Exception as e:                              # noqa: BLE001
            print(f"    team luck skipped: {e}")

    # Run / pass mix per game, from the weekly stat files (the team each player played for that week).
    for w in statsdata.available_weeks(season):
        if w > REG_WEEKS:
            continue
        pa, ru = statsdata.week_frame("passing", season, w), statsdata.week_frame("rushing", season, w)
        drop = {} if pa is None else (pa.groupby("team__displayName")["passTotalAtt"].sum()
                                      + pa.groupby("team__displayName")["passTotalSacks"].sum()).to_dict()
        car = {} if ru is None else ru.groupby("team__displayName")["rushTotalAtt"].sum().to_dict()
        for team in set(drop) | set(car):
            if team in out:
                out[team]["mix"].append([w, num(drop.get(team, 0)), num(car.get(team, 0))])
    return {"close": graphs.CLOSE_GAME, "blowout": graphs.BLOWOUT, "teams": out}


# ---------- PLAYOFF ODDS ----------
def _locks(league):
    locks = pm.lock_status(league)
    out = {}
    for t, team in enumerate(league.teams):
        s = locks[t]
        out[team] = {k: (1 if s[k][0] else -1 if s[k][1] else 0) for k in ("playoffs", "division") if k in s}
    return out


def odds_week(season, w, games):
    """Playoff and division odds as they stood after week w (cached: past weeks don't change)."""
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
    shown = reg[reg["weekIndex"] < w][["weekIndex", "homeTeam", "awayTeam", "homeScore", "awayScore", "status"]]
    key = stamp(season, w, shown.to_csv(index=False), len(reg), HISTORY_SIMS, cpu_odds.fingerprint())
    path = CACHE / f"odds_s{season}_w{w:02d}_{key}.json"
    if path.exists():
        return json.loads(path.read_text())
    league = pm.League(season=season, through_week=w)
    if not len(league.rem_home):
        return None
    rng = np.random.default_rng([season, w])     # the same draws every rebuild
    counts, avg = pm.simulate(league, HISTORY_SIMS, rng, playoffs=False)
    locks = _locks(league)
    res = {team: {"po": round(counts["playoffs"][t] / HISTORY_SIMS, 4),
                  "div": round(counts["division"][t] / HISTORY_SIMS, 4),
                  "bye": round(counts["seed1"][t] / HISTORY_SIMS, 4),
                  "wins": round(float(avg[t]), 2), "lock": locks[team]}
           for t, team in enumerate(league.teams)}
    CACHE.mkdir(parents=True, exist_ok=True)
    for old in CACHE.glob(f"odds_s{season}_w{w:02d}_*.json"):
        old.unlink()
    path.write_text(json.dumps(res))
    return res


def odds_history(season, games):
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
    latest = min(rankings.latest_week(reg), REG_WEEKS)
    weeks = []
    for w in range(0, latest + 1):
        res = quiet(odds_week, season, w, games)
        if res is None:
            break
        weeks.append({"week": w, "teams": res})
    return weeks


def odds_now(season):
    """The full picture right now: playoffs, division, bye, conference, Super Bowl, seeds, win totals."""
    league = pm.League(season=season)
    n = len(league.teams)
    if not len(league.rem_home):                    # regular season over: the playoff picture until the Super Bowl
        games = vegas.load_games(season=season)
        sb = games[(games["stageIndex"] == 1) & (games["weekIndex"] == 22) & (games["status"] >= vegas.PLAYED)]
        if sb.empty:
            try:
                return site_extras.playoff_odds(season)
            except Exception as e:                      # noqa: BLE001
                print(f"    playoff odds skipped: {e}")
        return {"done": True, "teams": {}}
    rng = np.random.default_rng(pm.RANDOM_SEED)
    counts, avg, d = quiet(pm.simulate, league, NOW_SIMS, rng, detail=True, playoffs=True)
    locks = _locks(league)
    try:
        picks = site_extras.draft_odds(league, d, rng, vegas.load_games(season=season), season)
    except Exception as e:                                      # noqa: BLE001
        print(f"    draft odds skipped: {e}")
        picks = {}
    seed, wins, exit_ = d["seed"], d["wins"], d["exit"]
    teams = {}
    for t, team in enumerate(league.teams):
        w = np.rint(wins[:, t] * 2) / 2
        lo, hi = int(np.floor(w.min())), int(np.ceil(w.max()))
        dist = {str(k): round(float(np.mean((w >= k - 0.25) & (w < k + 0.75))), 4) for k in range(lo, hi + 1)}
        teams[team] = {
            "po": round(counts["playoffs"][t] / NOW_SIMS, 4), "div": round(counts["division"][t] / NOW_SIMS, 4),
            "bye": round(counts["seed1"][t] / NOW_SIMS, 4), "sb": round(counts["superbowl"][t] / NOW_SIMS, 4),
            "conf": round(float(np.mean(exit_[:, t] >= 4)), 4),
            "rd2": round(float(np.mean((exit_[:, t] >= 2) | (seed[:, t] == 1))), 4),
            "seeds": [round(float(np.mean(seed[:, t] == s)), 4) for s in range(1, 8)],
            "wins": round(float(avg[t]), 2), "winDist": dist, "lock": locks[team],
            "draft": picks.get(team),
        }
    out = {"done": False, "sims": NOW_SIMS, "teams": teams, "n": n}
    try:                                            # the bot's spoiler games (empty outside the last weeks)
        out["spoilers"] = quiet(spoilers.payload, season)
    except Exception as e:                          # noqa: BLE001
        print(f"    spoiler games skipped: {e}")
    return out


def matchups(season, games):
    """The game model's projected score for every possible matchup (row = home team), as of now."""
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
    played = reg[reg["status"] >= vegas.PLAYED]
    stats = vegas.team_stats(played)
    ppg = vegas.league_ppg_of(stats, season, played)
    teams = sorted(seasondata.teams_df(season)["displayName"])
    pts = [[None if h == a else [round(x, 1) for x in quiet(vegas.predict_game, h, a, stats, played, ppg, season)]
            for a in teams] for h in teams]
    return {"teams": teams, "pts": pts, "sd": vegas.MARGIN_STDEV}


# ---------- PLAYERS AND STATS ----------
def portrait(p):
    rid = p.get("rosterId")
    try:
        override = poster.OVERRIDE_DIR / f"{int(rid)}.png"
        # a hand-picked photo goes with the player it was made for, not with his rosterId (EA hands that to a rookie)
        owner = re.sub(r"[^a-z]", "", poster.image_owner(rid, "portrait").lower())
        his = not owner or owner == re.sub(r"[^a-z]", "", str(p.get("fullName") or "").lower())
        if override.exists() and his:
            dest = APP / "portraits" / f"{int(rid)}.png"
            dest.parent.mkdir(parents=True, exist_ok=True)
            if not dest.exists() or dest.stat().st_mtime < override.stat().st_mtime:   # a swapped photo gets copied again
                from PIL import Image
                im = Image.open(override).convert("RGBA")
                im.thumbnail((256, 256), Image.LANCZOS)
                im.save(dest, optimize=True)
            return f"/portraits/{int(rid)}.png"
    except (TypeError, ValueError):
        pass
    url = p.get("custom_portrait_url")
    try:
        pid = int(float(p.get("portraitId")))
    except (TypeError, ValueError):
        pid = None
    if isinstance(url, str) and url.startswith("http") and pid not in poster.MADDEN_FACE:
        return url
    return poster.PORTRAIT_URL.format(pid) if pid is not None else None


def player_rows(season, stat_ids):
    roster = seasondata.players_df(season)
    roster = roster[roster["team"].notna() | roster["rosterId"].isin(stat_ids)]
    uids = player_ids.uid_map(vegas.season_year(season))
    out = []
    for p in roster.to_dict("records"):
        pos = p["position"]
        group = GROUP.get(pos, "")
        ratings = {c.replace("Rating", ""): num(p.get(c)) for c in RATINGS.get(group, []) if c in p}
        out.append({
            # id: EA's rosterId, unique within this season only (it's handed to a rookie after he leaves).
            # uid: the same person in every season and every Madden (player_ids.py); join seasons on this.
            "id": int(p["rosterId"]), "uid": uids.get(int(p["rosterId"])), "name": p["fullName"], "first": p.get("firstName"), "last": p.get("lastName"),
            "team": p["team"] if isinstance(p["team"], str) else None, "pos": pos, "group": group,
            "ovr": num(p.get("playerBestOvr")), "dev": DEV.get(num(p.get("devTrait")), "Normal"),
            "age": num(p.get("age")), "yrs": num(p.get("yearsPro")), "num": num(p.get("jerseyNum")),
            "ht": num(p.get("height")), "wt": num(p.get("weight")),
            "college": p.get("college") if isinstance(p.get("college"), str) else None,
            "draft": [num(p.get("draftRound")), num(p.get("draftPick"))], "rookieYear": num(p.get("rookieYear")),
            "salary": num(p.get("contractSalary")), "years": num(p.get("contractLength")),
            "left": num(p.get("contractYearsLeft")), "capHit": num(p.get("capHit")),
            "injury": p.get("injuryType") if num(p.get("injuryLength")) else None,
            "injuryWeeks": num(p.get("injuryLength")) or None,
            "img": portrait(p), "ratings": ratings,
        })
    return out


def team_week_opponents(game_rows_):
    """(week, team) -> game facts for the game logs."""
    opp = {}
    for g in game_rows_:
        if g["status"] == "upcoming":
            continue
        for side, other, pf, pa in (("home", "away", g["hs"], g["as"]), ("away", "home", g["as"], g["hs"])):
            res = "W" if pf > pa else "L" if pf < pa else "T"
            opp[(g["week"], g[side])] = {"opp": g[other], "home": side == "home", "pf": pf, "pa": pa,
                                         "res": res, "game": g["id"]}
    return opp


def with_targets(df):
    """Targets aren't exported, but catch % is: targets = catches / catch %."""
    df = df.copy()
    pct = pd.to_numeric(df.get("recAvgCatchPct"), errors="coerce")
    rec = pd.to_numeric(df.get("recTotalCatches"), errors="coerce").fillna(0)
    df["targets"] = (rec * 100 / pct.where(pct > 0)).round().fillna(rec)
    return df


def stats_payload(season, game_rows_):
    """Season totals and every player's game log, per stat kind, as compact tables."""
    weeks = statsdata.available_weeks(season)
    opp = team_week_opponents(game_rows_)
    totals, logs, ids = {}, {}, set()
    for kind, cols in STATS.items():
        names = list(cols.values())
        rows = []
        for w in weeks:
            df = statsdata.week_frame(kind, season, w)
            if df is None:
                continue
            if kind == "receiving":
                df = with_targets(df)
            for r in df.to_dict("records"):
                rid = int(r["player__rosterId"])
                team = r["team__displayName"]
                g = opp.get((w, team))
                vals = [num(r.get(c), 2) or 0 for c in cols]
                # EA now and then hands a non-passer "1 completion, 0 attempts" and nothing else: not a pass
                if kind == "passing":
                    line = dict(zip(names, vals))
                    if not any(line[n] for n in ("att", "yds", "td", "int", "sk")):
                        continue
                rows.append([rid, w, team, g["opp"] if g else None] + vals)
                ids.add(rid)
        logs[kind] = {"cols": ["id", "week", "team", "opp"] + names, "rows": rows}
        # Totals from the logs (sum; longest = best game), with games played.
        agg = {}
        for row in rows:
            if row[1] > REG_WEEKS:                              # playoff weeks: game logs only, not season totals
                continue
            rid, team = row[0], row[2]
            a = agg.setdefault(rid, {"team": team, "g": 0, **{n: 0 for n in names}})
            a["g"] += 1
            a["team"] = team
            for n, v in zip(names, row[4:]):
                a[n] = max(a[n], v) if n in MAX_COLS else a[n] + v
        if not rows:                                            # no week folders: the saved season file
            df = statsdata.load(kind, season, weeks="all")
            if df is not None and kind == "receiving":
                df = with_targets(df)
            for r in ([] if df is None else df.reset_index().to_dict("records")):
                rid = int(r["player__rosterId"])
                ids.add(rid)
                agg[rid] = {"team": r["team__displayName"], "g": num(r.get("gamesPlayed")) or 0,
                            **{n: num(r.get(c), 2) or 0 for c, n in cols.items()}}
        totals[kind] = {"cols": ["id", "team", "g"] + names,
                        "rows": [[rid, a["team"], a["g"]] + [num(a[n], 2) for n in names] for rid, a in agg.items()]}
    add_manual_stats(season, totals)
    return weeks, totals, logs, ids


def add_manual_stats(season, totals):
    """data/manual/<season>/: tackles for loss onto the defense totals, and the "blocking" kind. A season without
    the files changes nothing. Totals hold one row per player (traded players too), so his TFL lands on that one row
    and a team's rows never double count it. The TFL list is leaders only: a defender who isn't on it gets None
    (unknown), not 0."""
    tfl = manual_stats.tfl(season)
    if tfl is not None and "defense" in totals:
        t = totals["defense"]
        t["cols"].append("tfl")
        for r in t["rows"]:
            r.append(tfl.get(r[0]))
        print(f"    manual TFL: {sum(1 for r in t['rows'] if r[-1] is not None)} of {len(tfl)} listed players matched a defense row")
    blk = manual_stats.blocking(season)
    if blk is not None:
        ybc = manual_stats.team_ybc(season, statsdata.week_frame)
        totals["blocking"] = {"cols": ["id", "team", "g", "dp", "sa", "ybc"],
                              "rows": [[rid, b["team"], b["g"], b["dp"], b["sa"], num(ybc.get(b["team"]), 2)]
                                       for rid, b in blk.items()]}


# ---------- AWARDS ----------
def award_payload(season, is_current, scheduled=True):
    """Award odds: the saved weekly history, and (current season, full build, a regular-season schedule in) now."""
    hist_path = Path("Data/history") / f"season_{season}" / "award_races.json"
    history = json.loads(hist_path.read_text()) if hist_path.exists() else {}
    hist = [{"week": int(w), "races": {k: {str(r): round(p, 4) for r, p in v.items() if p >= 0.002}
                                       for k, v in races.items()}}
            for w, races in sorted(history.items(), key=lambda kv: int(kv[0]))]
    now = None
    if is_current and not QUICK and scheduled:
        try:
            import award_odds
            res = quiet(award_odds.compute)
            races = []
            for r in res["races"]:
                odds = sorted(((str(k), float(v)) for k, v in r["odds"].items() if v >= 0.002),
                              key=lambda kv: -kv[1])[:15]
                races.append({"key": r["key"], "title": r["title"],
                              "odds": [{"id": k, "p": round(v, 4)} for k, v in odds]})
            try:                                                # the weekly history (award_races.py's file)
                import award_races
                games = vegas.load_games(season=season)
                wk = rankings.latest_week(games)
                if wk:
                    award_races.save_history(season, wk, [r for r in res["races"] if r["key"] in award_races.RACES])
                    history = json.loads(hist_path.read_text()) if hist_path.exists() else {}
                    hist = [{"week": int(w), "races": {k: {str(r): round(p, 4) for r, p in v.items() if p >= 0.002}
                                                       for k, v in races_.items()}}
                            for w, races_ in sorted(history.items(), key=lambda kv: int(kv[0]))]
            except Exception as e:                              # noqa: BLE001
                print(f"    award history not saved: {e}")
            case = {str(k): {f: round(v, 3) for f, v in c.items()} for k, c in (res.get("mvp_case") or {}).items()}
            now = {"note": res.get("note"), "races": races, "mvpCase": case}
        except (Exception, SystemExit) as e:                    # noqa: BLE001  (Side Scripts can sys.exit)
            print(f"    award odds skipped: {e}")
    return {"history": hist, "now": now}


# ---------- MVP VALUE ----------
def value_payload(season):
    """core/team_value.py for every offensive player: production, value over replacement, share of his team."""
    try:
        t = quiet(team_value.season_table, season)
    except Exception as e:                                      # noqa: BLE001
        print(f"    team value skipped: {e}")
        return []
    t = t[t["games"] > 0]
    return [{"id": int(rid), "team": r["team"], "group": r["group"], "g": num(r["games"]),
             "prod": num(r["production"]), "repl": num(r["replacement"]), "value": num(r["value"]),
             "share": num(r["share"], 4), "z": num(r["value_z"], 2), "teamProd": num(r["team_prod"])}
            for rid, r in t.iterrows()]


# ---------- DRIVES ----------
DRIVE_COLS = ["drives", "td", "fga", "fgm", "turnovers", "downs", "punts", "safeties", "points", "yards", "plays",
              "pass_att", "pass_yds", "sacks", "rush_att", "rush_yds", "ints"]


def drive_payload(season):
    """How every possession ended (core/drives.py): one row per team per played game, and season totals."""
    try:
        games = quiet(drives.game_rows, season)
    except Exception as e:                                      # noqa: BLE001
        print(f"    drives skipped: {e}")
        return None
    if games is not None:
        rows = [[int(r["week"]), r["team"], r["opp"]] + [num(r[c], 1) for c in DRIVE_COLS]
                for r in games.to_dict("records")]
        return {"exact": True, "cols": ["week", "team", "opp"] + DRIVE_COLS, "rows": rows,
                "downsWeeks": [int(w) for w in games.attrs.get("downs_weeks", [])]}
    totals = quiet(drives.season_rows, season)
    if totals is None:
        return None
    rows = [[None, r["team"], None] + [num(r.get(c), 1) for c in DRIVE_COLS[:-1]] + [num(r.get("ints"), 1)]
            for r in totals.to_dict("records")]
    return {"exact": False, "cols": ["week", "team", "opp"] + DRIVE_COLS, "rows": rows, "downsWeeks": []}


# ---------- ALL-TIME ----------
def records_payload():
    games = league_records.load_games()
    careers = league_records.load_careers()
    drafts = league_records.load_drafts()
    own = lambda x: x if isinstance(x, str) and x else None     # noqa: E731
    g = [{"year": num(r["year"]), "week": num(r["week"]), "home": r.get("home"), "away": r.get("away"),
          "hs": num(r.get("home_score")), "as": num(r.get("away_score")), "madden": r.get("madden"),
          "ho": own(r.get("home_owner")), "ao": own(r.get("away_owner")), "how": r.get("how")}
         for r in games.to_dict("records")]
    # uid: the permanent id (player_ids.py). The page joins a player's seasons on it, not on rosterId, which EA
    # hands to a rookie once its player is gone. Seasons from before the registry have none (null).
    if "madden" in careers.columns and len(careers):
        look = player_ids.uid_lookup()
        careers = careers.assign(uid=[look.get((m, int(y), int(r))) for m, y, r in zip(careers["madden"], careers["year"], careers["rosterId"])])
    # madden and uid go last so the columns readers find by position (year, rosterId first) stay put
    keep = [c for c in careers.columns if c not in ("madden", "season_index", "uid")] + [c for c in ("madden", "uid") if c in careers.columns]
    c = {"cols": keep, "rows": [[num(v, 1) if isinstance(v, (int, float, np.number)) else v for v in row]
                                for row in careers[keep].itertuples(index=False)]}
    d = {"cols": list(drafts.columns),
         "rows": [[num(v, 1) if isinstance(v, (int, float, np.number)) else v for v in row]
                  for row in drafts.itertuples(index=False)]}
    champs = champions_payload(games)
    return {"games": g, "careers": c, "drafts": d, "champions": champs,
            "brackets": brackets_payload(games, champs), "awards": awards_payload(champs), "owners": owner_names()}


# ---------- HISTORY: BRACKETS, AWARDS, OWNERS ----------
ROUND = {19: "Wild Card", 20: "Divisional", 21: "Conference", 23: "Super Bowl"}


def owner_names():
    """{gamertag: league name} from Data/league_records/owners.csv (kept by hand)."""
    path = Path("Data/league_records/owners.csv")
    if not path.exists():
        return {}
    df = pd.read_csv(path)
    return {str(r.gamertag): str(r.name) for r in df.itertuples()}


def season_owners(games, seeds, madden, year):
    """(owner by team, teams whose owner was borrowed, seed by team) for one saved season. This season's games
    first, then the same Madden's other seasons, nearest first; the saved seeds' owners win over both."""
    own = lambda x: x if isinstance(x, str) and x else None   # noqa: E731
    g = games[(games["madden"] == madden) & (games["year"] == year)]
    known, inferred = {}, set()
    for r in g.itertuples():
        for t, o in ((r.home, r.home_owner), (r.away, r.away_owner)):
            if own(o):
                known.setdefault(t, o)
    same = games[(games["madden"] == madden) & (games["year"] != year)]
    for other_year in sorted(same["year"].unique(), key=lambda y: abs(y - year)):
        for r in same[same["year"] == other_year].itertuples():
            for t, o in ((r.home, r.home_owner), (r.away, r.away_owner)):
                if own(o) and t not in known:
                    known[t] = o
                    inferred.add(t)
    sd = seeds[(seeds["madden"] == madden) & (seeds["year"] == year)]
    seed = {r.team: int(r.seed) for r in sd.itertuples()}
    for r in sd.itertuples():
        if own(r.owner):
            known[r.team] = r.owner
            inferred.discard(r.team)
    return known, inferred, seed


def brackets_payload(games, champions=None):
    """Every saved season's playoffs: the games round by round, each team's seed (when saved),
    conference and owner. A season whose games were saved without owners borrows them from another
    season of the same Madden (owners keep their team within one Madden) and is marked inferred."""
    seeds = league_records.load_seeds()
    champs = {(c["madden"], c["year"]): c
              for c in (champions if champions is not None else champions_payload(games)) if c.get("madden") and c.get("year")}
    conf = {}
    for t in seasondata.teams_df(seasondata.newest_season()).itertuples():
        conf[t.displayName] = t.conferenceName               # a team's conference never changes
    out = []
    for (madden, year), g in games.groupby(["madden", "year"], sort=True):
        po = g[g["week"] > REG_WEEKS].sort_values(["week", "game_id"])
        if po.empty:
            continue
        known, inferred, seed = season_owners(games, seeds, madden, year)   # who owned each team
        teams = sorted(set(po["home"]) | set(po["away"]))
        bowl = champs.get((madden, int(year)))
        out.append({
            "madden": madden, "year": int(year), "bowl": bowl["bowl"] if bowl else None,
            "teams": {t: {"conf": conf.get(t), "seed": seed.get(t), "owner": known.get(t), "inferred": t in inferred}
                      for t in teams},
            "games": [{"round": ROUND.get(int(r.week), f"Week {int(r.week)}"), "week": int(r.week), "home": r.home,
                       "away": r.away, "hs": int(r.home_score), "as": int(r.away_score), "how": r.how}
                      for r in po.itertuples()],
        })
    return out


AWARDS_FILE = Path("Data/league_records/awards.csv")


def awards_payload(champions=None):
    """Every season's award winners (Data/league_records/awards.csv, kept by hand), with the season's
    Madden and year when the champions list knows them."""
    if not AWARDS_FILE.exists():
        return []
    df = pd.read_csv(AWARDS_FILE, keep_default_na=False)
    when = {c["bowl"]: (c.get("madden"), c.get("year"))
            for c in (champions if champions is not None else champions_payload())}
    return [{"season": int(r.season), "award": r.award, "pos": r.position, "player": r.player, "line": r.line,
             "madden": when.get(int(r.season), (None, None))[0], "year": when.get(int(r.season), (None, None))[1]}
            for r in df.itertuples()]


CHAMPIONS_FILE = Path("Data/league_records/champions.csv")


def roman(n):
    out = ""
    for v, sym in ((1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"), (90, "XC"), (50, "L"),
                   (40, "XL"), (10, "X"), (9, "IX"), (5, "V"), (4, "IV"), (1, "I")):
        while n >= v:
            out += sym
            n -= v
    return out


def _season_order(madden, year):
    """Chronological sort key of a (madden, year) season: Madden 25 before Madden 27, then by year."""
    m = re.search(r"\d+", str(madden))
    return (int(m.group()) if m else 0, int(year))


def champions_payload(games=None):
    """Every Magtus Bowl: as the league posted it (Data/league_records/champions.csv, kept by hand; it can
    carry extras like the MVP and the posted date), plus any season whose Super Bowl was played (week 23 in
    the saved games) but has no row yet. Those are numbered right after the latest earlier bowl, with the
    teams, scores and owners read off the game, and no MVP or posted date."""
    if not CHAMPIONS_FILE.exists():
        return []
    df = pd.read_csv(CHAMPIONS_FILE, dtype=str).fillna("")
    out = []
    for r in df.to_dict("records"):
        out.append({k: (num(v) if k in ("bowl", "winner_score", "loser_score", "year") and v else (v or None))
                    for k, v in r.items()})
    out = sorted(out, key=lambda r: r["bowl"] or 0)
    return sorted(out + _unposted_champions(out, games), key=lambda r: r["bowl"] or 0)


def _unposted_champions(rows, games=None):
    """Champion rows for played Super Bowls that champions.csv has no row for, oldest season first. A season's
    number is the highest posted bowl of any earlier season, plus one; if that number is already taken (the
    csv and the games disagree about the order) the season is left out with a warning, never guessed."""
    if not rows:
        return []
    if games is None:
        games = league_records.load_games()
    sb = games[(games["week"] == 23) & games["home_score"].notna() & games["away_score"].notna()]
    have = {(r["madden"], r["year"]) for r in rows if r.get("madden") and r.get("year")}
    todo = sorted({(m, int(y)) for m, y in zip(sb["madden"], sb["year"])} - have, key=lambda k: _season_order(*k))
    if not todo:
        return []
    seeds = league_records.load_seeds()
    names = {t.lower(): n for t, n in owner_names().items()}
    taken = {r["bowl"] for r in rows if r.get("bowl")}
    dated = [(_season_order(r["madden"], r["year"]), r["bowl"]) for r in rows if r.get("madden") and r.get("year") and r.get("bowl")]
    out = []
    for madden, year in todo:
        g = sb[(sb["madden"] == madden) & (sb["year"] == year)].sort_values("game_id").iloc[0]
        hs, as_ = int(g["home_score"]), int(g["away_score"])
        if hs == as_:
            continue                                               # no champion from a tie
        bowl = max([b for o, b in dated if o < _season_order(madden, year)], default=0) + 1
        if bowl in taken:
            print(f"    champions: {madden} {year} has a played Super Bowl but Magtus Bowl {roman(bowl)} is "
                  f"already in champions.csv; add its row by hand")
            continue
        known = season_owners(games, seeds, madden, year)[0]
        win, lose = (g["home"], g["away"]) if hs > as_ else (g["away"], g["home"])
        who = lambda t: (names.get(str(known[t]).lower(), known[t]) if known.get(t) else None)   # noqa: E731
        out.append({"bowl": bowl, "name": f"Magtus Bowl {roman(bowl)}", "posted": None,
                    "winner_team": win, "winner_owner": who(win), "winner_score": max(hs, as_),
                    "loser_team": lose, "loser_owner": who(lose), "loser_score": min(hs, as_),
                    "mvp_position": None, "mvp": None, "madden": madden, "year": int(year)})
        taken.add(bowl)
        dated.append((_season_order(madden, year), bowl))
    return out


# ---------- LEAGUE TRENDS ----------
def trends_payload(index):
    """Every team's style and results per season, for the league trends page. Scores for every saved season
    of every Madden (Data/league_records/games.csv); box-score style for the seasons this site built stats for
    (s<N>/stats.json + players.json + league.json, read back from what build_season just wrote)."""
    games = league_records.load_games()
    seasons = []
    madden_now = league_records.MADDEN
    by_year = {(e["madden"], e["year"]): e["dir"] for e in index}      # every edition's built seasons
    for (madden, year), g in games.groupby(["madden", "year"], sort=False):
        reg = g[(g["week"] <= REG_WEEKS) & g["home_score"].notna()]
        if reg.empty:
            continue
        teams = {}
        for t in sorted(set(reg["home"]) | set(reg["away"])):
            rows = []
            for r in reg.itertuples():
                if r.home == t:
                    rows.append((int(r.home_score), int(r.away_score), True))
                elif r.away == t:
                    rows.append((int(r.away_score), int(r.home_score), False))
            n = len(rows)
            if not n:
                continue
            win = lambda x: 1 if x[0] > x[1] else 0.5 if x[0] == x[1] else 0      # noqa: E731
            close = [x for x in rows if abs(x[0] - x[1]) <= 8]
            blow = [x for x in rows if abs(x[0] - x[1]) >= 21]
            home = [x for x in rows if x[2]]
            away = [x for x in rows if not x[2]]
            teams[t] = {"g": n, "ppg": sum(x[0] for x in rows) / n, "papg": sum(x[1] for x in rows) / n,
                        "margin": sum(x[0] - x[1] for x in rows) / n, "winPct": sum(win(x) for x in rows) / n,
                        "closeShare": len(close) / n, "closeWin": sum(win(x) for x in close) / len(close) if close else None,
                        "blowShare": len(blow) / n, "blowWin": sum(win(x) for x in blow) / len(blow) if blow else None,
                        "homeWin": sum(win(x) for x in home) / len(home) if home else None,
                        "awayWin": sum(win(x) for x in away) / len(away) if away else None}
        full = (madden, int(year)) in by_year
        if full:
            add_box_style(teams, by_year[(madden, int(year))])
        seasons.append({"madden": madden, "year": int(year), "games": int(len(reg)), "full": full, "teams": teams})
    seasons.sort(key=lambda s: (int("".join(c for c in s["madden"] if c.isdigit()) or 0), s["year"]))
    return {"current": madden_now, "seasons": seasons}


def add_box_style(teams, folder):
    """Fold one built season's player totals into per-team style numbers (positions from that season's roster).
    folder: that season's data folder ('m27/s1')."""
    base = OUT / folder
    try:
        stats = json.loads((base / "stats.json").read_text(encoding="utf-8"))
        players = json.loads((base / "players.json").read_text(encoding="utf-8"))
        league = json.loads((base / "league.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return
    pos = {p["id"]: p["pos"] for p in players}
    acc = {}
    for kind, t in stats.items():
        ci = {c: i for i, c in enumerate(t["cols"])}
        for r in t["rows"]:
            team = r[ci["team"]]
            if team not in teams:
                continue
            a = acc.setdefault(team, {})
            p = pos.get(r[ci["id"]], "")
            v = lambda c: float(r[ci[c]] or 0)                  # noqa: E731
            add = lambda k, x: a.__setitem__(k, a.get(k, 0) + x)  # noqa: E731
            if kind == "passing":
                for c in ("att", "cmp", "yds", "td", "int", "sk"):
                    add("p_" + c, v(c))
            elif kind == "rushing":
                for c in ("att", "yds", "btk", "yac", "x20"):
                    add("r_" + c, v(c))
                if p == "QB":
                    add("qb_att", v("att")); add("qb_yds", v("yds"))
            elif kind == "receiving":
                for c in ("rec", "yds", "yac", "tgt", "drp"):
                    add("c_" + c, v(c))
                grp = "wr" if p == "WR" else "te" if p == "TE" else "rb" if p in ("HB", "FB") else None
                if grp:
                    add(grp + "_tgt", v("tgt")); add(grp + "_yds", v("yds"))
                a["top_tgt"] = max(a.get("top_tgt", 0), v("tgt"))
            elif kind == "defense":
                for c in ("tkl", "sk", "int", "pd", "ff", "fr", "ca"):
                    add("d_" + c, v(c))
                if p in ("LEDGE", "REDGE", "DT"):
                    add("dl_sk", v("sk")); add("front_tkl", v("tkl"))
                elif p in ("MIKE", "WILL", "SAM"):
                    add("front_tkl", v("tkl")); add("lb_ca", v("ca"))
                elif p == "CB":
                    add("cb_ca", v("ca"))
    tm = {t["name"]: t for t in league.get("teams", [])}
    div = lambda a, b: (a / b) if b else None                  # noqa: E731
    for team, a in acc.items():
        out = teams[team]
        n = out["g"]
        drop, car, att = a.get("p_att", 0) + a.get("p_sk", 0), a.get("r_att", 0), a.get("p_att", 0)
        if att:
            c_, y_, t_, i_ = (min(max(x, 0), 2.375) for x in (
                (a["p_cmp"] / att - 0.3) * 5, (a["p_yds"] / att - 3) * 0.25, a["p_td"] / att * 20, 2.375 - a["p_int"] / att * 25))
            rating = (c_ + y_ + t_ + i_) / 6 * 100
        else:
            rating = None
        t = tm.get(team, {})
        out.update({
            "passRate": div(drop, drop + car), "ypd": div(a.get("p_yds", 0), drop), "cmp": div(a.get("p_cmp", 0), att), "rating": rating,
            "sackRate": div(a.get("p_sk", 0), drop), "intRate": div(a.get("p_int", 0), att),
            "ypc": div(a.get("r_yds", 0), car), "qbRun": div(a.get("qb_att", 0), car), "qbYpc": div(a.get("qb_yds", 0), a.get("qb_att", 0)),
            "btk": div(a.get("r_btk", 0), car), "contact": div(a.get("r_yac", 0), car), "xRun": div(a.get("r_x20", 0), car),
            "air": div(a.get("c_yds", 0) - a.get("c_yac", 0), a.get("c_rec", 0)), "yacShare": div(a.get("c_yac", 0), a.get("c_yds", 0)),
            "dropRate": div(a.get("c_drp", 0), a.get("c_tgt", 0)),
            "wrShare": div(a.get("wr_tgt", 0), a.get("c_tgt", 0)), "teShare": div(a.get("te_tgt", 0), a.get("c_tgt", 0)),
            "rbShare": div(a.get("rb_tgt", 0), a.get("c_tgt", 0)), "topShare": div(a.get("top_tgt", 0), a.get("c_tgt", 0)),
            "teYpt": div(a.get("te_yds", 0), a.get("te_tgt", 0)), "rbYpt": div(a.get("rb_yds", 0), a.get("rb_tgt", 0)),
            "playsPg": div(drop + car, n),
            "sacksPg": div(a.get("d_sk", 0), n), "blitzShare": div(a.get("d_sk", 0) - a.get("dl_sk", 0), a.get("d_sk", 0)),
            "pdPg": div(a.get("d_pd", 0), n), "takePg": div(a.get("d_int", 0) + a.get("d_fr", 0), n),
            "cbCov": div(a.get("cb_ca", 0), a.get("d_ca", 0)), "lbCov": div(a.get("lb_ca", 0), a.get("d_ca", 0)),
            "frontTkl": div(a.get("front_tkl", 0), a.get("d_tkl", 0)),
            "oPassPg": div(t.get("defPass", 0), n) if t.get("defPass") else None, "oRushPg": div(t.get("defRush", 0), n) if t.get("defRush") else None,
        })
        for k, x in list(out.items()):
            if isinstance(x, float):
                out[k] = round(x, 4)



# ---------- ROSTER MODEL ----------
# Which ratings, at which position groups, go with winning in this league. Each group's starters are scored on a
# few football-relevant ratings; ridge regression on every finished season (group z-scores -> the power model's
# opponent-adjusted offense and defense ratings) turns that into points a game per standard deviation.
ROSTER_GROUPS = {
    "QB": (["QB"], 1, ["throwAccShort", "throwAccMid", "throwOnRun", "throwUnderPressure"], "off"),
    "RB": (["HB"], 1, ["speed", "accel"], "off"),
    "WR": (["WR"], 3, ["speed", "release", "routeRunShort"], "off"),
    "TE": (["TE"], 1, ["speed", "catch"], "off"),
    "OL": (["LT", "LG", "C", "RG", "RT"], 5, ["passBlock", "passBlockFinesse", "passBlockPower"], "off"),
    "EDGE": (["LEDGE", "REDGE"], 2, ["finesseMoves", "powerMoves", "speed"], "def"),
    "DT": (["DT"], 2, ["strength", "blockShed"], "def"),
    "LB": (["MIKE", "WILL", "SAM"], 3, ["speed", "zoneCover", "pursuit"], "def"),
    "CB": (["CB"], 3, ["manCover", "press", "speed"], "def"),
    "S": (["FS", "SS"], 2, ["changeOfDirection", "manCover", "accel"], "def"),
}
ROSTER_LAMBDA = 15


def _group_table(folder):
    """Per team: each group's starters' key-rating average and OVR average, plus end-of-season power.
    folder: that season's data folder ('m27/s1')."""
    base = OUT / folder
    try:
        players = json.loads((base / "players.json").read_text(encoding="utf-8"))
        power = json.loads((base / "power.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    reg = [r for r in power if r["week"] <= REG_WEEKS]
    if not reg or max(r["week"] for r in reg) < REG_WEEKS - 2:
        return None                                           # season not (nearly) finished: no results to learn from
    last = max(r["week"] for r in reg)
    pw = {r["team"]: r for r in reg if r["week"] == last}
    by = {}
    for p in players:
        if p.get("team"):
            by.setdefault(p["team"], []).append(p)
    teams = sorted(t for t in by if t in pw)
    out = {"teams": teams, "off": np.array([pw[t]["off"] for t in teams]), "def": np.array([pw[t]["def"] for t in teams])}
    for g, (pos, n, keys, _) in ROSTER_GROUPS.items():
        key, ovr = [], []
        for t in teams:
            st = sorted((p for p in by[t] if p["pos"] in pos), key=lambda p: -p["ovr"])[:n]
            key.append(np.mean([np.mean([(p.get("ratings") or {}).get(k, 50) for k in keys]) for p in st]) if st else 50)
            ovr.append(np.mean([p["ovr"] for p in st]) if st else 60)
        for name, v in (("key", key), ("ovr", ovr)):
            v = np.array(v, dtype=float)
            out[(g, name)] = (v - v.mean()) / (v.std() or 1)
    return out


def _ridge(X, y, lam):
    xm, ym = X.mean(0), y.mean()
    b = np.linalg.solve((X - xm).T @ (X - xm) + lam * np.eye(X.shape[1]), (X - xm).T @ (y - ym))
    return b, ym - xm @ b


def _r2(y, p):
    return float(1 - ((y - p) ** 2).sum() / ((y - y.mean()) ** 2).sum())


def roster_model_payload(index):
    tables = [(e["year"], t) for e in index if (t := _group_table(e["dir"])) is not None]   # every edition: more to learn from
    if not tables:
        return None
    fit = {}
    weights = {}
    for side in ("off", "def"):
        gs = [g for g, v in ROSTER_GROUPS.items() if v[3] == side]
        def X(t, kind):
            return np.column_stack([t[(g, kind)] for g in gs])
        Xa = np.vstack([X(t, "key") for _, t in tables])
        ya = np.concatenate([t[side] for _, t in tables])
        b, a = _ridge(Xa, ya, ROSTER_LAMBDA)
        b = np.clip(b, 0, None)                               # a better group never costs points; a negative fit is noise
        for g, w in zip(gs, b):
            weights[g] = round(float(w), 2)
        holdout, base = [], []
        if len(tables) > 1:                                   # fit on every other season, score the one left out
            for i, (_, t) in enumerate(tables):
                rest = [x for j, (_, x) in enumerate(tables) if j != i]
                for kind, sink in (("key", holdout), ("ovr", base)):
                    bb, aa = _ridge(np.vstack([X(x, kind) for x in rest]), np.concatenate([x[side] for x in rest]), ROSTER_LAMBDA)
                    sink.append(_r2(t[side], X(t, kind) @ bb + aa))
        fit[side] = {"r2": round(_r2(ya, Xa @ b + (ya.mean() - Xa.mean(0) @ b)), 3),
                     "holdout": round(float(np.mean(holdout)), 3) if holdout else None,
                     "ovrHoldout": round(float(np.mean(base)), 3) if base else None,
                     "sd": round(float(ya.std()), 2)}
    return {"seasons": [y for y, _ in tables], "lambda": ROSTER_LAMBDA, "fit": fit,
            "groups": [{"key": g, "pos": v[0], "n": v[1], "ratings": v[2], "side": v[3], "w": weights[g]} for g, v in ROSTER_GROUPS.items()]}



# ---------- USAGE: WHO GETS THE BALL ----------
# Each skill player's projected share of his team's work (dropbacks for QBs, carries + targets for backs, targets for
# receivers) and a production rate for defenders. Three ways in, best evidence first:
#   season     he has played this season: his actual share so far
#   returning  he was on this team last season: last season's share, nudged toward his current depth slot
#   slot       a rookie or new arrival: the depth slot he now holds (by OVR), and how much this team fed that slot
#              last season, scaled by how his key trait (speed) compares with the player who had the role
USAGE_GROUPS = {
    "QB": (["QB"], "dropbacks", 0.42), "RB": (["HB", "FB"], "touches", 0.62),
    "WR": (["WR"], "targets", 0.85), "TE": (["TE"], "targets", 0.8),
}
USAGE_DEFAULT_VOL = {"dropbacks": 36, "touches": 58, "targets": 33}   # per team game, when a team has no history
DEF_GROUPS = {"EDGE": ["LEDGE", "REDGE"], "DT": ["DT"], "LB": ["MIKE", "WILL", "SAM"], "CB": ["CB"], "S": ["FS", "SS"]}
SLOT_NAMES = {"QB": "QB1", "RB": "lead back", "WR": "WR{}", "TE": "TE{}"}


def _season_files(season):
    base = OUT / edition.season_dir(season)
    try:
        players = json.loads((base / "players.json").read_text(encoding="utf-8"))
        stats = json.loads((base / "stats.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None, None
    return players, stats


def _work(stats):
    """{(team, id): {dropbacks, touches, targets, impact, g}} and team totals, from a season's player totals."""
    w, team = {}, {}
    def add(t, pid, k, v, g=0):
        e = w.setdefault((t, pid), {"dropbacks": 0, "touches": 0, "targets": 0, "impact": 0, "g": 0})
        e[k] += v
        e["g"] = max(e["g"], g)
        tt = team.setdefault(t, {"dropbacks": 0, "touches": 0, "targets": 0, "g": 0})
        if k in tt:
            tt[k] += v
        tt["g"] = max(tt["g"], g)
    for kind, tab in (stats or {}).items():
        ci = {c: i for i, c in enumerate(tab["cols"])}
        for r in tab["rows"]:
            t, pid, g = r[ci["team"]], r[ci["id"]], r[ci["g"]] or 0
            v = lambda c: float(r[ci[c]] or 0)                  # noqa: E731
            if kind == "passing":
                add(t, pid, "dropbacks", v("att") + v("sk"), g)
            elif kind == "rushing":
                add(t, pid, "touches", v("att"), g)
            elif kind == "receiving":
                add(t, pid, "targets", v("tgt"), g)
                add(t, pid, "touches", v("tgt"), g)
            elif kind == "defense":
                add(t, pid, "impact", v("tkl") * 0.4 + v("sk") * 4 + v("int") * 5 + v("pd") * 1.2 + v("ff") * 3 + v("fr") * 2 + v("td") * 6, g)
    return w, team


def usage_payload(season):
    players, stats = _season_files(season)
    if not players:
        return None
    prev_players, prev_stats = _season_files(season - 1) if season > 0 else (None, None)
    now_w, now_team = _work(stats)
    old_w, old_team = _work(prev_stats)
    # Last season's ids say who that was *last season*; EA may have handed a departed player's id to a rookie since.
    # So last season's players are re-keyed to this season's id of the same person (by uid), and anyone who isn't
    # here any more gets an id no current player has (minus his old one).
    now_by_uid = {p["uid"]: p["id"] for p in players if p.get("uid")}
    to_now = {p["id"]: now_by_uid.get(p.get("uid"), -p["id"]) for p in (prev_players or [])}
    old_w = {(t, to_now.get(pid, -pid)): e for (t, pid), e in old_w.items()}
    old_pos = {to_now[p["id"]]: {**p, "id": to_now[p["id"]]} for p in (prev_players or [])}
    by_team, hurt = {}, {}
    for p in players:
        if p.get("team"):
            # an injured player isn't one to watch: he's left out, and whoever takes his place takes his share
            (hurt if p.get("injuryWeeks") else by_team).setdefault(p["team"], []).append(p)
    out = {}
    for team, roster in by_team.items():
        picks = []
        for grp, (poss, metric, weight) in USAGE_GROUPS.items():
            # the group's main position first (a halfback is the lead back before a fullback), then by OVR
            depth = sorted((p for p in roster if p["pos"] in poss), key=lambda p: (p["pos"] != poss[0], -p["ovr"]))
            tot_now = now_team.get(team, {}).get(metric, 0)
            out_now = sorted(((ip, now_w[(team, ip["id"])][metric] / tot_now) for ip in hurt.get(team, [])
                              if ip["pos"] in poss and tot_now and (team, ip["id"]) in now_w), key=lambda x: -x[1])
            # last season's distribution at this group for this team: who had each slot, and how much they got
            last = sorted(((old_pos.get(pid), e[metric]) for (t, pid), e in old_w.items()
                           if t == team and old_pos.get(pid) and old_pos[pid]["pos"] in poss and e[metric] > 0), key=lambda x: -x[1])
            tot_last = old_team.get(team, {}).get(metric, 0) or 1
            slot_share = [s / tot_last for _, s in last]
            # the work that left: last season's players at this group who aren't on the roster now, biggest share first.
            # Newcomers (best OVR first) inherit it in that order, so a rookie WR takes over the departed WR1's targets.
            here = {p["id"] for p in roster}
            vacated = [(pp, sh / tot_last) for pp, sh in last if pp["id"] not in here]
            newcomers = [p for p in depth[:5] if not old_w.get((team, p["id"]))]
            for k, p in enumerate(depth[:5]):
                tot_now = now_team.get(team, {}).get(metric, 0)
                cur = now_w.get((team, p["id"]))
                ret = old_w.get((team, p["id"]))
                slot = (SLOT_NAMES[grp].format(k + 1) if "{}" in SLOT_NAMES[grp] else SLOT_NAMES[grp]) if (k == 0 or "{}" in SLOT_NAMES[grp]) else f"{grp}{k + 1}"
                old_any = next(((t, e) for (t, pid), e in old_w.items() if pid == p["id"] and e[metric] > 0 and t != team), None)
                if cur and tot_now and cur["g"] >= 2:
                    share, basis = cur[metric] / tot_now, "season"
                    reason = f"{share:.0%} of the {metric} this season"
                elif grp == "QB" and k > 0:
                    continue                                    # a backup quarterback isn't a player to watch
                elif ret and ret[metric] > 0:
                    own = ret[metric] / tot_last
                    hold = slot_share[k] if k < len(slot_share) else own
                    share, basis = 0.75 * own + 0.25 * hold, "returning"
                    reason = f"Back for more: {own:.0%} of the {metric} last season"
                else:
                    j = newcomers.index(p) if p in newcomers else len(vacated)
                    if j < len(vacated):
                        prior, base_share = vacated[j]
                    elif k < len(slot_share):
                        prior, base_share = last[k][0], slot_share[k] * 0.5      # no work left behind: a share of a depth role
                    else:
                        continue
                    if old_any:
                        ot, oe = old_any
                        own = oe[metric] / (old_team.get(ot, {}).get(metric) or 1)
                        share, basis = 0.5 * own + 0.5 * base_share, "slot"
                        reason = f"New from the {ot} ({own:.0%} of their {metric}): takes over {prior['name']}'s {base_share:.0%} here"
                        q = 0.7 + 0.3 * max(0, p["ovr"] - 60) / 39
                        hist = old_team.get(team, {})
                        vol = (hist.get(metric, 0) / hist["g"]) if hist.get("g") else USAGE_DEFAULT_VOL[metric]
                        picks.append({"id": p["id"], "grp": grp, "slot": slot, "metric": metric, "share": round(share, 3), "basis": basis,
                                      "perGame": round(share * vol, 1), "reason": reason, "score": round(share * vol * weight * q, 2)})
                        continue
                    spd, pspd = (p.get("ratings") or {}).get("speed"), (prior.get("ratings") or {}).get("speed")
                    fit = 1.0
                    if spd and pspd and grp != "QB":
                        fit = max(0.8, min(1.2, 1 + (spd - pspd) / 50))
                    share, basis = base_share * fit, "slot"
                    who = "Rookie" if p.get("yrs") == 0 else "New"
                    trait = ""
                    if spd and pspd and grp != "QB":
                        trait = f" · {spd} speed vs his {pspd}" if abs(spd - pspd) >= 3 else f" · same {spd} speed profile"
                    reason = f"{who}: takes over {prior['name']}'s role ({base_share:.0%} of the {metric} last season){trait}"
                if k < len(out_now) and out_now[k][1] > share:    # stands in for an injured player with more of the work
                    ip, share = out_now[k]
                    basis, reason = "season", f"In for the injured {ip['name']} ({share:.0%} of the {metric} this season)"
                q = 0.7 + 0.3 * max(0, p["ovr"] - 60) / 39
                hist = old_team.get(team, {})
                vol = (hist.get(metric, 0) / hist["g"]) if hist.get("g") else USAGE_DEFAULT_VOL[metric]
                picks.append({"id": p["id"], "grp": grp, "slot": slot, "metric": metric, "share": round(share, 3), "basis": basis,
                              "perGame": round(share * vol, 1), "reason": reason, "score": round(share * vol * weight * q, 2)})
        # defenders: production per game (this season, else last season with any team, else a slot-weighted guess by OVR)
        for grp, poss in DEF_GROUPS.items():
            for p in sorted((p for p in roster if p["pos"] in poss), key=lambda p: -p["ovr"])[:3]:
                cur = now_w.get((team, p["id"]))
                old = next((e for (t, pid), e in old_w.items() if pid == p["id"]), None)
                if cur and cur["g"] >= 2:
                    rate, basis, reason = cur["impact"] / cur["g"], "season", "Playmaking pace this season"
                elif old and old["g"]:
                    rate, basis = old["impact"] / old["g"], "returning"
                    reason = "Playmaking last season" + ("" if old_pos.get(p["id"], {}).get("team") == team else " (new to the team)")
                else:
                    rate, basis, reason = max(0, p["ovr"] - 70) / 10, "slot", "Rookie or new: rated by OVR"
                picks.append({"id": p["id"], "grp": grp, "slot": grp, "metric": "impact", "share": round(rate, 2), "basis": basis,
                              "perGame": round(rate, 1), "reason": reason, "score": round(min(rate, 9) * 1.1 * (0.7 + 0.3 * max(0, p["ovr"] - 60) / 39), 2)})
        picks.sort(key=lambda x: -x["score"])
        out[team] = picks[:24]
    return {"season": season, "teams": out}


# ---------- MAIN ----------
def build_season(season, current, ordinal):
    """season: EA's season index within this Madden. ordinal: its number on the site, counting every Madden's
    seasons in order (the site's `season`); the two are the same until a second edition exists."""
    t0 = time.time()
    year = vegas.season_year(season)
    print(f"Season {year} (index {season}){' - current' if season == current else ''}")
    teams = team_rows(season)
    games, games_out = game_rows(season)
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
    # A new season can show up with only its preseason games (stageIndex 0, which the game model leaves out): it's
    # built with no games, and what needs a schedule (odds, schedule strength, the GOTW slate, props) waits for one.
    scheduled = not reg.empty
    played = bool((reg["status"] >= vegas.PLAYED).any())
    week = rankings.latest_week(reg)
    weeks, totals, logs, ids = stats_payload(season, games_out)
    players = player_rows(season, ids)
    try:                                                        # the league's trade value (trade_values.py)
        import trade_values
        tv = trade_values.player_values(players)
        for p in players:
            if str(p["id"]) in tv:
                p["tv"] = round(tv[str(p["id"])], 1)
    except Exception as e:                                      # noqa: BLE001
        print(f"    trade values skipped: {e}")
    base = edition.season_dir(season) + "/"
    phase = site_extras.phase_of(games_out)
    if not scheduled:
        print("    no regular-season schedule yet: odds, schedule strength, GOTW and props wait for it")
    write(base + "league.json", {"season": ordinal, "idx": season, "key": edition.season_key(season),
                                 "year": year, "madden": league_records.MADDEN, "week": week,
                                 "statWeeks": weeks, "phase": phase,
                                 "teams": teams, "games": games_out, "built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())})
    write(base + "power.json", power_rows(season, games))
    write(base + "players.json", players)
    try:
        cards = site_extras.cards_payload(season, {p["id"] for p in players})
        write(base + "cards.json", cards)
        try:                                                    # who qualifies for which ability (abilities.py)
            import abilities
            write(base + "abilities.json", abilities.build_payload(players, json.loads(json.dumps(cards))))
        except Exception as e:                                  # noqa: BLE001
            print(f"\n    !!! WARNING: abilities.json NOT rebuilt, the site shows LAST build's abilities: {e!r}\n", flush=True)
            if os.environ.get("GITHUB_ACTIONS"):                # also flag it on the Actions run page
                print(f"::warning title=abilities.json not rebuilt::{e!r}")
    except Exception as e:                                      # noqa: BLE001
        print(f"    player cards skipped: {e}")
    write(base + "stats.json", totals)
    write(base + "gamelogs.json", logs)
    # the latest week's lines on their own (the home page's top performers and players of the week need only these)
    played_wks = sorted({r[1] for t in logs.values() for r in t["rows"]})
    last_wk = max([w for w in played_wks if w <= REG_WEEKS] or played_wks or [0])
    write(base + "lastweek.json", {"week": last_wk, **{k: {"cols": t["cols"], "rows": [r for r in t["rows"] if r[1] == last_wk]} for k, t in logs.items()}})
    write(base + "value.json", value_payload(season) if played else [])       # nothing played: nobody has a value yet
    if season == current and played:                           # dev trait suggestions (devtrait/: the regression app)
        try:
            from devtrait import site as devtrait_site
            dev = devtrait_site.payload(season, players)
            if dev is not None:
                write(base + "dev_projections.json", dev)
        except Exception as e:                                  # noqa: BLE001
            print(f"    dev trait projections skipped: {e!r}")
    try:                                                        # All-Pro first and second teams (allpro_site.py -> Side Scripts' allpro.py)
        import allpro_site
        ap = allpro_site.payload(season, players) if played else None
        if ap is not None:
            write(base + "allpro.json", allpro_site._clean(ap))
    except (Exception, SystemExit) as e:                        # noqa: BLE001  (Side Scripts can sys.exit)
        print(f"    all-pro skipped: {e!r}")
    try:                                                        # QB awareness adjustments (qb_awareness_site.py -> Side Scripts' qb_awareness.py)
        import qb_awareness_site
        qa = qb_awareness_site.payload(season, players) if played else None
        if qa is not None:
            write(base + "qb_awareness.json", qb_awareness_site._clean(qa))
    except (Exception, SystemExit) as e:                        # noqa: BLE001
        print(f"    qb awareness skipped: {e!r}")
    dr = drive_payload(season)
    if dr is not None:
        write(base + "drives.json", dr)
    try:
        write(base + "teams.json", team_style_payload(season, games, games_out, teams))
    except Exception as e:                                      # noqa: BLE001
        print(f"    team style skipped: {e}")
    if not QUICK:
        write(base + "odds_history.json", odds_history(season, games) if scheduled else [])
    if weeks:
        write(base + "weeks.json", site_extras.weeks_payload(season, weeks))
    if scheduled:
        try:
            write(base + "schedule.json", site_extras.schedule_payload(season))
        except Exception as e:                                  # noqa: BLE001
            print(f"    schedule strength skipped: {e}")
    else:
        unlink(base + "schedule.json")
    if season == current:
        odds = odds_now(season) if scheduled else None
        if odds is not None:
            write(base + "odds.json", odds)
        else:
            unlink(base + "odds.json")                          # the pages show no odds until there's a schedule
        try:
            write(base + "trade.json", site_extras.trade_payload(season, odds, players, year, scheduled=scheduled))
        except Exception as e:                                  # noqa: BLE001
            print(f"    trade values skipped: {e}")
        write(base + "matchups.json", matchups(season, games))
        extras(season, year, weeks, phase, scheduled)
    if not QUICK:                                   # --quick keeps the saved award odds
        write(base + "awards.json", award_payload(season, season == current, scheduled))
    print(f"  ({time.time() - t0:.0f}s)")
    # prev: the season before it in the same Madden (None for an edition's first: a new Madden is a new franchise,
    # so there's no "last season" to compare with)
    return {"season": ordinal, "key": edition.season_key(season), "madden": league_records.MADDEN, "idx": season,
            "year": year, "week": week, "phase": phase, "dir": edition.season_dir(season),
            "prev": ordinal - 1 if season > 0 else None}


def extras(season, year, weeks, phase, scheduled=True):
    """The current season's news, props, GOTW slate, clinch scenarios and offseason pages. scheduled: False while
    the season has no regular-season games yet (no GOTW slate or props)."""
    base = edition.season_dir(season) + "/"
    hist = OUT / (base + "odds_history.json")
    odds = {h["week"]: h["teams"] for h in json.loads(hist.read_text(encoding="utf-8"))} if hist.exists() else {}
    write(base + "news.json", site_extras.news_payload(season, year, weeks, APP, CACHE, VERSION, odds))
    upcoming = phase["name"] in ("preseason", "regular") and scheduled
    built = {}
    # the GOTW slate first: props mark each week's Game of the Week with its pick
    for name, fn, when in (("gotw", site_extras.gotw_payload, upcoming),
                           ("props", lambda s: site_extras.props_payload(s, built.get("gotw")), upcoming or phase["name"] == "playoffs"),
                           ("clinch", site_extras.clinch_payload,
                            phase["name"] == "regular" and (phase["next"] or 0) >= site_extras.CLINCH_FROM)):
        path = OUT / (base + name + ".json")
        data = None
        if when:
            try:
                data = built[name] = fn(season)
            except Exception as e:                              # noqa: BLE001
                print(f"    {name} skipped: {e}")
        if data is not None:
            write(base + name + ".json", data)
        elif path.exists():
            path.unlink()                                       # out of date: the page says so instead
    write(base + "offseason.json", site_extras.offseason_payload())


def main():
    games = pd.read_csv(vegas.GAMES_FILE, usecols=["seasonIndex"])
    seasons = sorted(int(s) for s in games["seasonIndex"].unique())
    current = seasons[-1]
    logos(sorted(poster.TEAMS))
    player_ids.update(log=lambda m: print(m))                   # permanent ids first: everything below joins seasons on them
    # Earlier Maddens' seasons stay on the site as they were left (their folders are never rebuilt): carried over
    # from the index already there, oldest edition first, and this Madden's seasons are numbered after them.
    archived = archived_seasons()
    index = archived + [build_season(s, current, len(archived) + i) for i, s in enumerate(seasons)]
    current = index[-1]["season"]
    rec = records_payload()
    write("careers.json", {"careers": rec.pop("careers"), "drafts": rec.pop("drafts")})   # player page + record book only
    write("records.json", rec)
    try:
        import draft_history                                    # every draft class, graded then and now
        drafts = draft_history.payload()
        if drafts:
            write("drafts.json", drafts)
    except Exception as e:                                      # noqa: BLE001
        print(f"    drafts skipped: {e}")
    write("trends.json", trends_payload(index))
    for e in index[len(archived):]:                             # who gets the ball: needs last season's files too
        u = usage_payload(e["idx"])
        if u:
            write(f"{e['dir']}/usage.json", u)
    model = roster_model_payload(index)
    if model:
        write("roster_model.json", model)
    write("index.json", {"seasons": index, "current": current, "madden": league_records.MADDEN,
                         "built": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "league": "Magtus"})
    for old in OUT.glob("s[0-9]*"):                             # the layout before editions had their own folders
        if old.is_dir() and re.fullmatch(r"s\d+", old.name):
            shutil.rmtree(old)


def archived_seasons():
    """Index entries of every earlier Madden, as the last build of that edition left them, renumbered from 0."""
    try:
        old = json.loads((OUT / "index.json").read_text(encoding="utf-8"))["seasons"]
    except (OSError, ValueError, KeyError):
        return []
    keep = [e for e in old if e.get("madden") and e["madden"] != league_records.MADDEN and e.get("dir")
            and (OUT / e["dir"] / "league.json").exists()]
    keep.sort(key=lambda e: (edition.number(e["madden"]), e.get("idx", 0)))
    out, first = [], {}
    for i, e in enumerate(keep):
        first.setdefault(e["madden"], i)
        out.append({**e, "season": i, "prev": i - 1 if i > first[e["madden"]] else None})
    return out


if __name__ == "__main__":
    main()
