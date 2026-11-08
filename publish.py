"""One step from Neon's export zips to the website: no graphics, nothing to place by hand.

    1. Import   the newest basic zip from Downloads (league data), and every stats zip that hasn't been
                used yet, oldest first, each filed as the next week that's been played but has no stats
                (a zip whose numbers match a week already saved is recognized and skipped)
    2. Save     what the weekly run saves for the season, minus the pictures: each new week's power
                rankings, the week's teams / games snapshot, and the permanent league records
    3. Build    the site's data (build_data.py: odds, awards, news, everything)
    4. Publish  commit and push: this folder (the site) and Side Scripts' Data/ folder

Usage (or double-click Publish.cmd):
    python publish.py              # import, build, commit, push
    python publish.py --no-push    # commit but don't push
    python publish.py --local      # import and build only (look at it with npm run dev), no git

Download the exports from Neon first: the basic zip (once, after the games are in) and one stats zip per
week, each exported for just that week (playoff rounds too: the wild card round is week 19). Stats zips
are filed in the order they were downloaded, so download week 16 before week 17. Playoff stats are kept
apart from the season totals.
"""
import glob
import hashlib
import json
import os
import subprocess
import sys
import time
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SIDE = Path(os.environ.get("MADDEN_SIDE_SCRIPTS", HERE.parent / "Side Scripts")).resolve()
if not (SIDE / "project.py").exists():
    sys.exit(f"Can't find the Side Scripts folder at {SIDE} (set MADDEN_SIDE_SCRIPTS).")
os.chdir(SIDE)
sys.path.insert(0, str(SIDE))
import project  # noqa: E402,F401
import pandas as pd  # noqa: E402

import datafiles  # noqa: E402
import statsdata  # noqa: E402

PUSH = "--no-push" not in sys.argv
LOCAL = "--local" in sys.argv          # import and build only: no commit, no push
LOG = SIDE / "Data" / "history" / "published_zips.json"     # stats zips already used (by content)


def say(msg):
    print(msg, flush=True)


def sha(path):
    return hashlib.sha1(Path(path).read_bytes()).hexdigest()


# ---------- 1. IMPORT ----------
def import_basic():
    """The newest basic zip (datafiles' own import: Data/, old copies kept, imported once)."""
    keep = datafiles.ZIPS
    datafiles.ZIPS = ("MC_neonsportz_basic*.zip",)
    try:
        done = datafiles.import_downloads(verbose=False)
    finally:
        datafiles.ZIPS = keep
    datafiles.tidy(verbose=False)
    return bool(done)


def read_stats(path):
    zf = zipfile.ZipFile(path)
    frames = {}
    for m in zf.infolist():
        name = os.path.basename(m.filename)
        kind = name[3:-4].lower() if name.startswith("MC_") and name.endswith(".csv") else ""
        if kind in statsdata.KINDS:
            with zf.open(m) as f:
                frames[kind] = pd.read_csv(f)
    return frames


def played_weeks(season):
    """Every week (regular season and playoffs) with most of its games played, in order."""
    g = pd.read_csv(os.path.join("Data", "MC_games.csv"))
    g = g[(g["seasonIndex"] == season) & (g["stageIndex"] == 1)]
    share = g.groupby("weekIndex")["status"].agg(lambda s: (s >= 2).mean())
    return [int(w) + 1 for w, v in share.items() if v >= 0.5]


def import_stats():
    """Every unused stats zip in Downloads, oldest first, each into the next played week without stats.
    Returns [(zip name, week)]."""
    try:
        log = json.loads(LOG.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        log = {}
    zips = sorted(glob.glob(os.path.join(datafiles.DOWNLOADS, "MC_neonsportz_stats*.zip")), key=os.path.getmtime)
    season, latest = datafiles.latest_week()
    filed = []
    for z in zips:
        key = sha(z)
        if key in log:
            continue
        name = os.path.basename(z)
        try:
            frames = read_stats(z)
        except zipfile.BadZipFile:
            say(f"   skipped {name}: not a valid zip")
            continue
        if "passing" not in frames:
            continue
        have = set(statsdata.available_weeks(season))
        same = datafiles.same_as_saved_week(frames, season, 0)
        if same:
            log[key] = {"zip": name, "week": same, "note": "already saved"}
            continue
        missing = [w for w in played_weeks(season) if w not in have]
        if not missing:
            sys.exit(f"STOPPED: {name} is a new stats export, but every played week (through week {latest}) already has stats.\n"
                     f"   Is the basic export behind? Download MC_neonsportz_basic again once the new week's scores show in Neon.")
        week = missing[0]
        statsdata.file_week(frames, season, week)
        log[key] = {"zip": name, "week": week, "filed": time.strftime("%Y-%m-%d %H:%M")}
        filed.append((name, week))
    LOG.parent.mkdir(parents=True, exist_ok=True)
    LOG.write_text(json.dumps(log, indent=1), encoding="utf-8")
    # tell the weekly run these are done, so python weekly.py won't file the newest one again
    if zips:
        imp = Path(datafiles.IMPORT_LOG)
        try:
            data = json.loads(imp.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            data = {}
        newest = zips[-1]
        data["MC_neonsportz_stats"] = {"zip": os.path.basename(newest), "mtime": os.path.getmtime(newest),
                                       "imported": time.strftime("%Y%m%d-%H%M%S"), "files": [], "week": filed[-1][1] if filed else None}
        imp.write_text(json.dumps(data, indent=1), encoding="utf-8")
    return filed


# ---------- 2. SAVE ----------
def save_season():
    import league_records
    import rankings
    import vegas
    import weekly
    games = vegas.load_games()
    season = int(games["seasonIndex"].max())
    latest = rankings.latest_week(games)
    teams = sorted(set(games["homeTeam"]) | set(games["awayTeam"]))
    saved = rankings.load_saved(season)
    start = int(saved["week"].max()) + 1 if len(saved) else 0
    played = games[games["status"] >= vegas.PLAYED]
    for w in range(start, latest + 1):                 # each new week's rankings, as they stood then
        remaining = games[games["status"] < vegas.PLAYED] if w == latest else None
        df = rankings.build_rankings(played[played["weekIndex"] < w], teams, remaining)
        rankings.save_week(df, season, w)
    if latest >= start:
        say(f"   power rankings saved through week {latest}")
    weekly.snapshot_seeding(games, latest)
    league_records.update()
    return latest


# ---------- 4. PUBLISH ----------
def git(folder, *args):
    return subprocess.run(["git", *args], cwd=folder, capture_output=True, text=True)


def commit_push(folder, paths, message):
    git(folder, "add", *paths)
    if not git(folder, "diff", "--cached", "--quiet").returncode:
        return "no changes"
    r = git(folder, "commit", "-m", message + "\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>")
    if r.returncode:
        return "commit failed: " + (r.stderr or r.stdout).strip()[:300]
    if not PUSH:
        return "committed (not pushed: --no-push)"
    r = git(folder, "push", "origin", "HEAD")
    return "pushed" if not r.returncode else "push failed: " + r.stderr.strip()[:300]


def main():
    t0 = time.time()
    say("1. Importing from Downloads")
    basic = import_basic()
    say(f"   basic export: {'imported' if basic else 'nothing new'}")
    filed = import_stats()
    for name, week in filed:
        say(f"   {name} -> week {week} stats")
    if not filed:
        say("   stats: nothing new")
    season, latest = datafiles.latest_week()
    have = statsdata.available_weeks(season)
    if have and max(have) > latest:
        sys.exit(f"STOPPED: stats are in for week {max(have)}, but the games only go through week {latest}. Download the basic export again.")
    gaps = [w for w in played_weeks(season) if w not in have]
    if gaps:
        say(f"   heads up: no stats yet for week {', '.join(map(str, gaps))} (export those weeks from Neon and run this again)")

    say("2. Saving the season (rankings, snapshot, league records)")
    week = save_season()

    say("3. Building the site's data (about a minute)")
    r = subprocess.run([sys.executable, str(HERE / "build_data.py")], cwd=HERE, capture_output=True, text=True)
    if r.returncode:
        say(r.stdout[-2000:] + r.stderr[-3000:])
        sys.exit("STOPPED: the site build failed (above). Nothing was committed.")

    if LOCAL:
        say(f"Done in {time.time() - t0:.0f}s (local only: nothing committed). The site data runs through week {week}.")
        return
    say("4. Publishing")
    label = f"Week {week}" if week else "Update"
    say(f"   site:         {commit_push(HERE, ['-A'], f'{label}: site data')}")
    say(f"   Side Scripts: {commit_push(SIDE, ['Data'], f'{label}: league data')}")
    say(f"Done in {time.time() - t0:.0f}s. The site now runs through week {week}.")


if __name__ == "__main__":
    main()
