"""Dry run of the season turning over: builds the site's data for the offseason and the start of a new season (same
Madden) from a copy of Side Scripts, into a scratch folder, and checks what came out. Nothing in this repo or in
Side Scripts is touched: Side Scripts is exported from git (or copied), the games are made up there, and build_data.py
writes to the scratch folder (MAGTUS_SITE_PUBLIC / MAGTUS_BUILD_CACHE / MADDEN_SIDE_SCRIPTS).

    python scripts/dry_run_new_season.py                 # every scenario, Side Scripts as on origin/main
    python scripts/dry_run_new_season.py --quick         # build_data --quick (no odds history / award odds)
    python scripts/dry_run_new_season.py preseason       # just one scenario (or several)
    python scripts/dry_run_new_season.py --side-ref worktree    # Side Scripts' working tree instead of a git ref
    python scripts/dry_run_new_season.py --out D:/tmp/dry       # where it goes (default: %TEMP%/magtus-dry-run)

The scenarios, all from the newest season in the games file (N, year Y) with its regular season finished and its
playoffs played (Side Scripts' core/make_test_season.py simulates what's left):
    offseason   the Super Bowl is played and there's no season N+1 yet: phase "offseason", trade.json starts at
                MC_draft's next draft with that draft's real order
    drafted     offseason, plus the Y+1 draft class on the rosters (224 made-up draftees in MC_players.csv) while
                MC_draft.csv still ends at Y (no Neon import): trade.json moves to Y+2..Y+4, every slot mid-round
    preseason   drafted, plus season N+1 with only its preseason games (stageIndex 0) and the teams export moved to
                N+1 (as EA shows it): the new season builds with no games, phase "preseason", every team 0-0, and
                season N stays as it was in "offseason"
    schedule    preseason, plus season N+1's full regular-season schedule, nothing played

Exits 1 if a build fails or a check doesn't hold; build logs and the built files stay in the scratch folder.
"""
import argparse
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent.parent                 # the site repo
SIDE = Path(os.environ.get("MADDEN_SIDE_SCRIPTS", HERE.parent / "Side Scripts")).resolve()
SCENARIOS = ("offseason", "drafted", "preseason", "schedule")
SKIP = ("graphs", "clips", "archive", ".git", "__pycache__")   # Side Scripts folders the build doesn't read
REG_WEEKS = 18
SB_WEEK_INDEX = 22                                            # weekIndex of the Super Bowl (site week 23)
SEASON_FILES = ("league", "power", "players", "cards", "abilities", "stats", "gamelogs", "lastweek", "value", "teams",
                "schedule", "odds", "trade", "matchups", "news", "offseason")
FULL_FILES = ("odds_history", "awards")                       # not written by --quick


def say(msg=""):
    print(msg, flush=True)


# ---------- Side Scripts, copied ----------
def export_side(ref, dest):
    """Side Scripts at `ref` (a git ref, or "worktree" for the folder as it is) into dest, without its output folders."""
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)
    if ref == "worktree":
        for item in SIDE.iterdir():
            if item.name in SKIP:
                continue
            if item.is_dir():
                shutil.copytree(item, dest / item.name, ignore=shutil.ignore_patterns("__pycache__", "*.lock"))
            else:
                shutil.copy2(item, dest / item.name)
    else:
        spec = [f":(exclude){s}" for s in SKIP if s != ".git"]
        raw = subprocess.run(["git", "-C", str(SIDE), "archive", "--format=tar", ref, "--", ".", *spec],
                             capture_output=True, check=True).stdout
        with tarfile.open(fileobj=io.BytesIO(raw)) as tar:
            tar.extractall(dest, filter="data") if hasattr(tarfile, "data_filter") else tar.extractall(dest)
    (dest / "graphs").mkdir(exist_ok=True)


def run_side(side, script, env_extra=None, log=None):
    env = {**os.environ, **(env_extra or {})}
    out = subprocess.run([sys.executable, "-B", str(side / script)], cwd=side, env=env, capture_output=True, text=True,
                         encoding="utf-8", errors="replace")
    if log:
        Path(log).write_text(out.stdout + "\n--- stderr ---\n" + out.stderr, encoding="utf-8")
    if out.returncode:
        raise SystemExit(f"{script} failed ({out.returncode}):\n{out.stderr[-3000:]}")
    return out.stdout


def finished_games(base, work):
    """The games file with the newest season finished and its playoffs played, plus a made-up next-season schedule
    (make_test_season.py, run in the copy). Returns (games, newest season index)."""
    real = pd.read_csv(base / "Data" / "MC_games.csv", dtype={"discord_channel_id": str})
    season = int(real["seasonIndex"].max())
    run_side(base, "core/make_test_season.py", {"MADDEN_GAMES": "Data/MC_games.csv"}, work / "make_test_season.log")
    filled = pd.read_csv(base / "Data" / "test" / "MC_games.csv", dtype={"discord_channel_id": str})
    if int(filled["seasonIndex"].max()) != season + 1:
        raise SystemExit(f"make_test_season.py didn't add season {season + 1}")
    # make_test_season.py plays its Super Bowl at weekIndex 21; the real exports have it at 22 (21 is the Pro Bowl
    # week, no game), and the site looks for it there
    sb = (filled["seasonIndex"] == season) & (filled["stageIndex"] == 1) & (filled["weekIndex"] == SB_WEEK_INDEX - 1)
    if sb.any() and not ((filled["seasonIndex"] == season) & (filled["weekIndex"] == SB_WEEK_INDEX)).any():
        filled.loc[sb, "weekIndex"] = SB_WEEK_INDEX
    return filled, season


def preseason_rows(games, season):
    """Season `season`'s preseason (stageIndex 0, weeks 1-3, 16 games each, nothing played), shaped like the last
    season's preseason rows."""
    tmpl = games[(games["seasonIndex"] == season - 1) & (games["stageIndex"] == 0)].copy()
    if tmpl.empty:
        raise SystemExit(f"no preseason rows in season {season - 1} to copy")
    start = int(max(games["id"].max(), games["gameId"].max())) + 1
    tmpl["id"] = range(start, start + len(tmpl))
    tmpl["gameId"] = tmpl["id"]
    tmpl["seasonIndex"] = season
    tmpl["status"] = 1
    tmpl[["homeScore", "awayScore"]] = 0
    for col in ("simmed", "isGameOfTheWeek", "manual_gotw", "home_fw", "away_fw", "is_superseded"):
        if col in tmpl:
            tmpl[col] = False
    return tmpl


def add_draftees(side, year, n=224):
    """n made-up draftees of the `year` class on the rosters (copies of the newest class with new rosterIds and names,
    no pro seasons): what the EA pull shows right after the Madden draft."""
    path = side / "Data" / "MC_players.csv"
    p = pd.read_csv(path, low_memory=False)
    rnd = pd.to_numeric(p["draftRound"], errors="coerce")
    newest = p[rnd.between(1, 7) & (p["rookieYear"] == p.loc[rnd.between(1, 7), "rookieYear"].max())]
    rows = newest.sample(n=n, replace=len(newest) < n, random_state=2029).copy()
    start = int(p["rosterId"].max()) + 1
    rows["rosterId"] = range(start, start + n)
    rows["firstName"] = [f"Draftee{i}" for i in range(n)]
    rows["lastName"] = "DryRun"
    rows["fullName"] = rows["firstName"] + " " + rows["lastName"]
    if "cleanName" in rows:
        rows["cleanName"] = rows["fullName"]
    rows["rookieYear"] = year
    rows["yearsPro"] = 0
    for col in ("birthYear",):
        if col in rows:
            rows[col] = year - 22
    for col in ("presentationId", "portraitId"):
        if col in rows:
            rows[col] = None
    pd.concat([p, rows], ignore_index=True).to_csv(path, index=False)


def new_teams_export(side, season):
    """The teams export as EA shows it once the new season is there: the new season index and year, records cleared.
    Last season's copy must already be in Data/history (the EA sync saves it every week)."""
    path = side / "Data" / "MC_teams.csv"
    t = pd.read_csv(path)
    old = int(t["seasonIndex"].max())
    hist = side / "Data" / "history" / f"season_{old}" / "MC_teams.csv"
    if not hist.exists():
        t.to_csv(hist, index=False)
    t["calendarYear"] = t["calendarYear"] + (season - old)
    t["seasonIndex"] = season
    for c in t.columns:
        if c.endswith(("Wins", "Losses", "Ties")) or c in ("seed", "netPts", "ptsFor", "ptsAgainst", "tODiff"):
            t[c] = 0
    t.to_csv(path, index=False)


def make_scenario(name, base, filled, season, dest):
    side = dest / "side"
    if side.exists():
        shutil.rmtree(side)
    shutil.copytree(base, side)
    games = filled[filled["seasonIndex"] <= season]
    year = int(pd.read_csv(side / "Data" / "MC_teams.csv")["calendarYear"].max())
    if name != "offseason":
        add_draftees(side, year + 1)
    if name in ("preseason", "schedule"):
        extra = [preseason_rows(filled, season + 1)]
        if name == "schedule":
            extra.append(filled[filled["seasonIndex"] == season + 1])
        games = pd.concat([games, *extra], ignore_index=True)
        new_teams_export(side, season + 1)
    games.to_csv(side / "Data" / "MC_games.csv", index=False)
    shutil.rmtree(side / "Data" / "test", ignore_errors=True)      # the real file is the scenario now
    return side, year


# ---------- the build ----------
def build(side, dest, quick, cache_from):
    public, cache = dest / "public", dest / "cache"
    for d in (public, cache):
        if d.exists():
            shutil.rmtree(d)
    if cache_from and cache_from.exists():
        shutil.copytree(cache_from, cache)                          # past weeks' odds: same games, same cache keys
    outs = dest / "outs.json"
    outs.write_text(json.dumps({"outs": []}), encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if k not in ("MADDEN_GAMES", "MADDEN_WEEKS", "MADDEN_THROUGH_WEEK",
                                                            "GITHUB_ACTIONS")}
    env.update(MADDEN_SIDE_SCRIPTS=str(side), MAGTUS_SITE_PUBLIC=str(public), MAGTUS_BUILD_CACHE=str(cache),
               MAGTUS_OUTS_FILE=str(outs), PYTHONIOENCODING="utf-8")
    t0 = time.time()
    out = subprocess.run([sys.executable, "-B", str(HERE / "build_data.py"), *(["--quick"] if quick else [])],
                         cwd=HERE, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
    log = out.stdout + "\n--- stderr ---\n" + out.stderr
    (dest / "build.log").write_text(log, encoding="utf-8")
    return out.returncode, log, time.time() - t0


# ---------- checks ----------
class Checks:
    def __init__(self, name):
        self.name, self.failed, self.notes = name, [], []

    def ok(self, cond, what):
        if not cond:
            self.failed.append(what)
        return cond

    def note(self, what):
        self.notes.append(what)


def load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def standings(league):
    rec = {t["name"]: [0, 0, 0] for t in league["teams"]}
    for g in league["games"]:
        if g["playoff"] or g["status"] == "upcoming" or g["hs"] is None:
            continue
        for team, us, them in ((g["home"], g["hs"], g["as"]), (g["away"], g["as"], g["hs"])):
            rec.setdefault(team, [0, 0, 0])[0 if us > them else 1 if us < them else 2] += 1
    return rec


def check(name, dest, season, year, quick, log, baseline=None):
    c = Checks(name)
    data = dest / "public" / "data"
    bad = []
    for f in data.rglob("*.json"):
        try:
            load(f)
        except ValueError as e:
            bad.append(f"{f.relative_to(data)}: {e}")
    c.ok(not bad, f"invalid JSON: {bad}")
    c.ok("Traceback" not in log, "a traceback in the build log")
    for line in log.splitlines():
        low = line.lower()
        if "skipped" in low or "warning" in low or "error" in low or "not rebuilt" in low:
            c.note(line.strip())
    idx = load(data / "index.json")
    cur_idx = season + (1 if name in ("preseason", "schedule") else 0)
    entries = {e["idx"]: e for e in idx["seasons"]}
    c.ok(sorted(entries) == list(range(cur_idx + 1)), f"index.json seasons {sorted(entries)}")
    cur = entries.get(cur_idx)
    if not cur:
        return c
    cdir = data / cur["dir"]
    unscheduled = ("odds", "schedule", "gotw", "props", "clinch")   # need a regular-season schedule
    want = [f for f in SEASON_FILES + (() if quick else FULL_FILES) if name != "preseason" or f not in unscheduled]
    missing = [f for f in want if not (cdir / f"{f}.json").exists()]
    c.ok(not missing, f"{cur['dir']} missing {missing}")
    if name == "preseason":
        there = [f for f in unscheduled if (cdir / f"{f}.json").exists()]
        c.ok(not there, f"{cur['dir']} has {there} with no schedule")
    if name == "schedule":
        c.ok(all((cdir / f"{f}.json").exists() for f in ("gotw", "props")), "the new schedule has no GOTW slate / props")
    league = load(cdir / "league.json")
    expect_phase = "offseason" if name in ("offseason", "drafted") else "preseason"
    c.ok(league["phase"]["name"] == expect_phase, f"phase {league['phase']} (want {expect_phase})")
    rec = standings(league)
    if name == "preseason":
        c.ok(league["games"] == [], f"{len(league['games'])} games in a preseason-only season")
    if name == "schedule":
        c.ok(len(league["games"]) == 272 and all(g["status"] == "upcoming" for g in league["games"]),
             "the new schedule isn't 272 unplayed games")
    if name in ("preseason", "schedule"):
        c.ok(len(rec) == 32 and all(r == [0, 0, 0] for r in rec.values()), f"standings not all 0-0: {rec}")
        c.ok(league["year"] == year + 1, f"league.json year {league['year']} (want {year + 1})")
        c.ok(len(league["teams"]) == 32, f"{len(league['teams'])} teams")
        players = load(cdir / "players.json")
        c.ok(len(players) > 1500, f"{len(players)} players")
        if name == "schedule":
            odds = load(cdir / "odds.json")
            c.ok(len(odds.get("teams", {})) == 32 and not odds.get("done"), "odds.json isn't the new season's")
        prev = entries.get(season)
        if c.ok(prev is not None, f"season {season} missing from index.json"):
            pl = load(data / prev["dir"] / "league.json")
            c.ok(pl["phase"]["name"] == "offseason", f"season {season} phase {pl['phase']} (want offseason)")
            c.ok(not [f for f in ("league", "players", "stats", "power") if not (data / prev["dir"] / f"{f}.json").exists()],
                 f"season {season}'s files missing")
            if baseline:
                bl = load(baseline / "public" / "data" / prev["dir"] / "league.json")
                c.ok(standings(pl) == standings(bl) and len(pl["games"]) == len(bl["games"]),
                     f"season {season}'s games/standings differ from the offseason build")
    # trade.json: the draft year turns over with the draftees (site_extras.next_draft)
    trade = load(cdir / "trade.json")
    first = year + 1 if name == "offseason" else year + 2
    years = sorted({p["year"] for p in trade["picks"]})
    c.ok(trade["draftYear"] == first, f"trade.json draftYear {trade['draftYear']} (want {first})")
    c.ok(years == [first, first + 1, first + 2], f"trade.json years {years}")
    c.ok(len(trade["picks"]) == 3 * 7 * 32, f"{len(trade['picks'])} picks")
    slots = sorted(p["slot"] for p in trade["picks"] if p["year"] == first and p["rnd"] == 1)
    if name in ("drafted", "preseason"):                       # no season to set or project the order from
        c.ok(set(slots) == {16}, f"{first} slots {set(slots)} (want all 16: its order isn't known)")
    else:
        c.ok(slots == list(range(1, 33)), f"{first} round-1 slots aren't 1-32: {slots}")
    third = [p for p in trade["picks"] if p["year"] == first + 2]
    c.note(f"trade.json: draftYear {trade['draftYear']}, {sum(p['owner'] != p['orig'] for p in third)} of {len(third)} "
           f"{first + 2} picks traded")
    return c


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("scenarios", nargs="*", help=f"any of {', '.join(SCENARIOS)} (default: all)")
    ap.add_argument("--out", default=os.path.join(tempfile.gettempdir(), "magtus-dry-run"))
    ap.add_argument("--side-ref", default="origin/main", help='a Side Scripts git ref, or "worktree"')
    ap.add_argument("--quick", action="store_true", help="build_data.py --quick")
    ap.add_argument("--no-cache", action="store_true", help="don't start from this repo's .cache (slower)")
    args = ap.parse_args()
    wanted = args.scenarios or list(SCENARIOS)
    for s in wanted:
        if s not in SCENARIOS:
            ap.error(f"unknown scenario {s!r} (one of {', '.join(SCENARIOS)})")
    root = Path(args.out).resolve()
    root.mkdir(parents=True, exist_ok=True)
    say(f"Dry run into {root}  (Side Scripts {args.side_ref}{', --quick' if args.quick else ''})")
    base = root / "side_base"
    export_side(args.side_ref, base)
    filled, season = finished_games(base, root)
    say(f"  season {season} finished and season {season + 1} scheduled by make_test_season.py")
    results, failed = [], False
    for name in SCENARIOS:
        if name not in wanted:
            continue
        dest = root / name
        dest.mkdir(exist_ok=True)
        side, year = make_scenario(name, base, filled, season, dest)
        say(f"\n[{name}] building ...")
        code, log, secs = build(side, dest, args.quick, None if args.no_cache else HERE / ".cache")
        if code:
            failed = True
            say(f"  BUILD FAILED ({code}) after {secs:.0f}s; log: {dest / 'build.log'}")
            say("  " + "\n  ".join(log.strip().splitlines()[-25:]))
            continue
        baseline = root / "offseason" if (root / "offseason" / "public").exists() else None
        c = check(name, dest, season, year, args.quick, log, baseline)
        failed |= bool(c.failed)
        say(f"  built in {secs:.0f}s; {'OK' if not c.failed else 'FAILED'}")
        for f in c.failed:
            say(f"  FAIL  {f}")
        for n in c.notes:
            say(f"  note  {n}")
        results.append(c)
    say(f"\n{'Some checks FAILED' if failed else 'All scenarios OK'} (files under {root})")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
