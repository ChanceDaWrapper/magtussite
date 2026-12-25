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
    python publish.py "--gotw=2-1-10|Raiders|Chiefs"   # the bot's /gotw pick: mark it, build, push (no import)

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

import bot_exports  # noqa: E402  (the bot's export list, index.json)
import datafiles  # noqa: E402
import live_log  # noqa: E402  (the Admin page's Activity log; does nothing without its settings)
import statsdata  # noqa: E402

PUSH = "--no-push" not in sys.argv
LOCAL = "--local" in sys.argv          # import and build only: no commit, no push
EA = "--ea" in sys.argv                # pull straight from EA instead of the Downloads zips (ea/)
FORCE = "--force" in sys.argv          # with --ea: rebuild even if EA shows nothing new
# the Discord bot's /gotw pick, "<week id>|<away>|<home>": mark that game and rebuild, with no import (publish_gotw)
GOTW = next((a.split("=", 1)[1] for a in sys.argv if a.startswith("--gotw=")), "").strip()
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


# ---------- 1b. IMPORT FROM EA ----------
EA_STATE = SIDE / "Data" / "history" / "ea_state.json"      # what EA showed last time (to skip runs with nothing new)
EA_FLAGS = SIDE / "Data" / "history" / "ea_flags.json"      # per game: human / simmed / force win, from the league hub


SEEN = None      # what EA showed on a run that found nothing new (logged by run())


def import_ea():
    """Renew the EA token (saved straight away), check whether the league moved, and if it did pull everything
    and write it as Neon-style files into Side Scripts/Data. Returns a summary, or None when nothing is new."""
    sys.path.insert(0, str(HERE / "ea"))
    import ea_client as ea
    import ea_pull
    import convert
    import tempfile
    tok = ea.load_token()
    if not tok:
        sys.exit("STOPPED: EA isn't connected (run python ea/ea_link.py, or set EA_TOKEN_JSON).")
    try:
        tok, renewed = ea.refresh(tok)
    except ea.EAError as e:
        sys.exit(f"STOPPED: EA refused to renew the connection ({str(e)[:200]}).\n"
                 "   Re-link it: run python ea/ea_link.py on your PC, paste the result into the EA_TOKEN_JSON secret, "
                 "then run the EA sync workflow again (or /sitepull in Discord).")
    if renewed:
        ea.persist_token(tok)
        say("   EA token renewed and saved")
    mad = ea.Madden(tok)
    hub = mad.league_hub(tok["league_id"])
    si = (hub.get("careerHubInfo") or {}).get("seasonInfo") or {}
    advanced = int(time.time() - (hub.get("secsSinceLastAdvancedTime") or 0)) // 900      # to the quarter hour
    # "rules": bump it whenever what a run pulls changes, so the first run after the change pulls again instead of
    # comparing equal to what EA showed last time (2: stats for any played game, not only weeks half played).
    state = {"rules": 2, "year": si.get("calendarYear"), "week": si.get("seasonWeek"), "type": si.get("seasonWeekType"), "advanced": advanced,
             "weeks": [[w.get("stageIndex"), w.get("weekIndex"), w.get("gamesPlayedCount"), w.get("gamesPlayerStatsCount")]
                       for w in hub.get("availableWeekInfoList") or []]}
    try:
        last = json.loads(EA_STATE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        last = None
    same = last and {k: v for k, v in last.items() if k != "advanced"} == {k: v for k, v in state.items() if k != "advanced"} \
        and abs((last.get("advanced") or 0) - advanced) <= 1
    if same and not FORCE:
        global SEEN
        SEEN = state                                   # for the activity log's "nothing new" line
        return None
    import edition
    with tempfile.TemporaryDirectory() as raw:
        ea_pull.pull_all(mad, tok["league_id"], raw, hub=hub, log=say)
        try:
            res = convert.convert(raw, SIDE / "Data", EA_FLAGS, log=say)
        except edition.NewLeague as e:
            sys.exit(f"STOPPED: {e}")
    # The state file ("what EA showed last time") is only written once this run has been published (main()):
    # written here, a run that then failed to build or push would make every later run say "nothing new".
    res["ea_state"] = state
    wk = (res.get("week_status") or {}).get("label") or f"week {si.get('displayWeek')}"   # "Wild Card", not "week 0"
    res["label"] = f"{si.get('calendarYear')} season, {wk}"
    return res


def write_bot_exports(season):
    """Neon-style zips the Discord bot can read for /gotw settle: app/public/data/exports/s<season>_week<WW>.zip
    (this season's MC_games.csv + MC_teams.csv + that week's stat files) and index.json listing them. The list
    keeps every earlier season's zips too (bot_exports.build_index), so a new season with no weeks yet doesn't
    hide last season's from the bot."""
    out = HERE / "app" / "public" / "data" / "exports"
    out.mkdir(parents=True, exist_ok=True)
    games = pd.read_csv(SIDE / "Data" / "MC_games.csv", dtype=str)
    games = games[games["seasonIndex"] == str(season)].to_csv(index=False)
    teams = (SIDE / "Data" / "MC_teams.csv").read_text(encoding="utf-8")
    weeks = []
    for w in statsdata.available_weeks(season):
        folder = Path(statsdata.week_dir(season, w))
        name = f"s{season}_week{w:02d}.zip"
        buf = __import__("io").BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("MC_games.csv", games)
            zf.writestr("MC_teams.csv", teams)
            for kind in (*statsdata.KINDS, "teamstats"):
                p = folder / f"MC_{kind}.csv"
                if p.exists():
                    zf.writestr(f"MC_{kind}.csv", p.read_bytes())
        data = buf.getvalue()
        path = out / name
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)
        weeks.append({"week": w, "file": name})
    index = bot_exports.build_index(out, season, weeks, time.strftime("%Y-%m-%d %H:%M"))
    (out / "index.json").write_text(json.dumps(index, indent=1), encoding="utf-8")


def write_week_status(status):
    """app/public/data/exports/week.json: the week EA is on and every game's status (who's human, played,
    force win, sim, ready to advance). The Discord bot reads it to run the game channels."""
    if not status:
        return
    out = HERE / "app" / "public" / "data" / "exports"
    out.mkdir(parents=True, exist_ok=True)
    (out / "week.json").write_text(json.dumps(status, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    ready = status.get("ready") or {}
    say(f"   week status: {status.get('label')}, {ready.get('ready')}/{ready.get('games')} games ready to advance")


# ---------- 1c. THE BOT'S GAME OF THE WEEK PICK ----------
def mark_gotw(value):
    """The Discord bot's /gotw pick, "<season>-<stage>-<week>|<away>|<home>" (week.json's week id and team names).
    Marks that game manual_gotw in Data/MC_games.csv, which the site reads as the week's posted Game of the Week
    (site_extras.is_gotw), and clears the mark from the week's other games, so a new pick replaces the old one.
    EA imports keep the mark: ea/convert.py only fills manual_gotw in when it's empty.
    Returns (changed, week label, "Away @ Home")."""
    sys.path.insert(0, str(HERE / "ea"))
    import convert
    parts = [p.strip() for p in value.split("|")]
    wid = parts[0].split("-")
    if len(parts) != 3 or len(wid) != 3 or not all(x.isdigit() for x in wid):
        sys.exit(f"STOPPED: the game of the week pick {value!r} isn't \"<season>-<stage>-<week>|<away>|<home>\".")
    (season, stage, week), away, home = (int(x) for x in wid), parts[1], parts[2]
    path = SIDE / "Data" / "MC_games.csv"
    rows, cols = convert._read(path)
    if "manual_gotw" not in cols:
        cols.append("manual_gotw")

    def same(a, b):
        return str(a or "").strip().lower() == b.lower()

    def picked(r):
        return same(r.get("awayTeam"), away) and same(r.get("homeTeam"), home)
    in_week = [r for r in rows if (convert._num(r.get("seasonIndex")), convert._num(r.get("stageIndex")),
                                   convert._num(r.get("weekIndex"))) == (season, stage, week)]
    hit = [r for r in in_week if picked(r)]
    if not hit:
        sys.exit(f"STOPPED: {away} @ {home} isn't in Data/MC_games.csv for week {parts[0]}. Nothing was changed.")
    changed = False
    for r in in_week:
        if convert.truthy(r.get("manual_gotw")) != picked(r):
            r["manual_gotw"] = picked(r)
            changed = True
    if changed:
        convert._write(path, rows, cols)
    label = convert.PLAYOFF_LABELS.get(week, f"Week {week + 1}") if stage == 1 else f"Preseason Week {week + 1}"
    return changed, label, f"{hit[0]['awayTeam']} @ {hit[0]['homeTeam']}"


def publish_gotw(t0):
    """--gotw: mark the bot's pick, rebuild the site's data and push it. Nothing is imported (about 2-3 minutes,
    most of it the build); the workflow then publishes the site as after any run."""
    say("1. Marking the game of the week picked in Discord")
    changed, label, title = mark_gotw(GOTW)
    if not changed:
        say(f"   {label}: {title} was already the game of the week. Nothing to rebuild.")
        live_log.log(f"Game of the week from Discord: {title} ({label}), already on the site")
        return
    say(f"   {label}: {title}")
    season, _ = datafiles.latest_week()
    say("2. Building the site's data (about a minute)")
    build_site()
    write_bot_exports(season)
    if LOCAL:
        say(f"Done in {time.time() - t0:.0f}s (local only: nothing committed).")
        return
    say("3. Publishing")
    message = f"{label} game of the week: {title}"
    try:
        site_result = commit_push(HERE, ['-A'], f"{message} (site data)")
        say(f"   site:         {site_result}")
        side_result = commit_push(SIDE, ['Data'], message)
        say(f"   Side Scripts: {side_result}")
    except PublishError as e:
        sys.exit(f"STOPPED: the game of the week wasn't published ({e}). Pick it again in Discord to retry.")
    say(f"Done in {time.time() - t0:.0f}s.")
    live_log.log(f"Game of the week from Discord: {title} ({label}), on the site", {
        "site": site_result, "Side Scripts": side_result, "seconds": round(time.time() - t0)})


def build_site():
    """build_data.py; stops the run (nothing committed) when it fails."""
    r = subprocess.run([sys.executable, str(HERE / "build_data.py")], cwd=HERE, capture_output=True, text=True)
    if r.returncode:
        say(r.stdout[-2000:] + r.stderr[-3000:])
        live_log.log("Site build failed", {"output (end)": (r.stdout[-600:] + r.stderr[-1400:]).strip()}, level="error")
        sys.exit("STOPPED: the site build failed (above). Nothing was committed.")


def wrong_edition_guard():
    """Stop when the games in hand aren't the saved edition's (a Neon export from a new Madden dropped in before
    rollover.py was run): its season 0 has played games, the saved edition's season 0 does too, and they share none."""
    import league_records
    import vegas
    saved = league_records.load_games()
    mine = saved[(saved["madden"] == league_records.MADDEN) & (saved["season_index"] == 0)]
    if mine.empty:
        return
    live = pd.read_csv(vegas.REAL_GAMES_FILE, usecols=["id", "seasonIndex", "stageIndex", "status"])
    live = live[(live["seasonIndex"] == 0) & (live["stageIndex"] == 1) & (live["status"] >= vegas.PLAYED)]
    ids = lambda col: {str(int(float(v))) for v in col.dropna() if str(v).strip() not in ("", "nan")}   # 27999540.0 == 27999540
    if not live.empty and not ids(live["id"]) & ids(mine["game_id"]):
        sys.exit(f"STOPPED: these games aren't the saved {league_records.MADDEN} franchise (its first season's games don't match).\n"
                 "   That's a new Madden. Put the old export back, then start the new edition with\n"
                 '       python rollover.py "Madden NN"\n'
                 "   and import again.")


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
    import draft_history                               # draft picks and season ratings, logged for good
    draft_history.update(log=say)
    return latest


# ---------- 4. PUBLISH ----------
def git(folder, *args):
    return subprocess.run(["git", *args], cwd=folder, capture_output=True, text=True)


class PublishError(Exception):
    pass


def push(folder):
    """Push HEAD. If the remote moved while this run was working (someone pushed code), put this run's commit on
    top of it and try again; a real conflict, or a working folder with other uncommitted edits in it, fails
    loudly instead of being forced."""
    for attempt in (1, 2, 3):
        r = git(folder, "push", "origin", "HEAD")
        if not r.returncode:
            return "pushed" if attempt == 1 else "pushed (on top of new commits from the remote)"
        if not any(w in r.stderr for w in ("rejected", "fetch first", "non-fast-forward")):
            raise PublishError("push failed: " + r.stderr.strip()[:300])
        branch = git(folder, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
        if git(folder, "fetch", "origin", branch).returncode:
            raise PublishError("push was rejected and the remote couldn't be fetched")
        rb = git(folder, "rebase", f"origin/{branch}")
        if rb.returncode:
            git(folder, "rebase", "--abort")
            raise PublishError("push was rejected (the remote has new commits) and this run's commit couldn't be put on top "
                               "of them automatically: " + (rb.stderr or rb.stdout).strip()[:300])
    raise PublishError("push kept being rejected (the remote keeps moving)")


def commit_push(folder, paths, message):
    """Commit `paths` and push. Returns what happened; raises PublishError when the commit or the push fails."""
    git(folder, "add", *paths)
    if not git(folder, "diff", "--cached", "--quiet").returncode:
        ahead = git(folder, "rev-list", "--count", "@{u}..HEAD")       # an earlier run's commit that never got out
        if PUSH and not ahead.returncode and ahead.stdout.strip() not in ("", "0"):
            return "no changes; " + push(folder) + " an earlier unpushed commit"
        return "no changes"
    r = git(folder, "commit", "-m", message + "\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>")
    if r.returncode:
        raise PublishError("commit failed: " + (r.stderr or r.stdout).strip()[:300])
    if not PUSH:
        return "committed (not pushed: --no-push)"
    return push(folder)


def main():
    t0 = time.time()
    if GOTW:
        return publish_gotw(t0)
    if EA:
        say("1. Importing from EA")
        res = import_ea()
        if res is None:
            say(f"   nothing new in the league since the last run. Done in {time.time() - t0:.0f}s.")
            st = SEEN or {}
            wk = next((w for w in st.get("weeks", []) if w[0] == 1 and w[1] == st.get("week")), None)
            live_log.log("Checked EA: nothing new", {"season": st.get("year"), "week": (st.get("week") or 0) + 1,
                         "games played this week": f"{wk[2]} (stats for {wk[3]})" if wk else None, "seconds": round(time.time() - t0)})
            return
        say(f"   {res['label']}")
        ws = res.get("week_status") or {}
        games = ws.get("games") or []
        live_log.log(f"Imported from EA: {res['label']}", {
            "stats weeks saved": res.get("weeks"), "stats weeks new or changed": res.get("updated"),
            "this week": ws.get("label"), "games this week": len(games), "games played": sum(1 for g in games if g.get("played")),
            "seconds so far": round(time.time() - t0)})
    else:
        say("1. Importing from Downloads")
        basic = import_basic()
        say(f"   basic export: {'imported' if basic else 'nothing new'}")
        filed = import_stats()
        for name, week in filed:
            say(f"   {name} -> week {week} stats")
        if not filed:
            say("   stats: nothing new")
    wrong_edition_guard()
    season, latest = datafiles.latest_week()
    have = statsdata.available_weeks(season)
    # Downloads only: there the stats zip and the scores are separate files, and stats for a week the scores don't
    # have yet mean the scores export is behind. From EA both come from the same pull, so a week's first few
    # games having stats before most of the week is played (which is what "latest" counts) is just normal.
    if not EA and have and max(have) > latest:
        sys.exit(f"STOPPED: stats are in for week {max(have)}, but the games only go through week {latest}. Download the basic export again.")
    gaps = [w for w in played_weeks(season) if w not in have]
    if gaps:
        say(f"   heads up: no stats yet for week {', '.join(map(str, gaps))} (export those weeks from Neon and run this again)")

    say("2. Saving the season (rankings, snapshot, league records)")
    week = save_season()

    say("3. Building the site's data (about a minute)")
    build_site()
    live_log.log(f"Built the site's data through week {week}", {"seconds so far": round(time.time() - t0)})
    write_bot_exports(season)
    if EA:
        write_week_status(res.get("week_status"))

    if LOCAL:
        if EA and res.get("ea_state"):                 # nothing to publish in this mode: the import itself is the result
            EA_STATE.write_text(json.dumps(res["ea_state"], indent=1), encoding="utf-8")
        say(f"Done in {time.time() - t0:.0f}s (local only: nothing committed). The site data runs through week {week}.")
        return
    say("4. Publishing")
    label = f"Week {week}" if week else "Update"
    # The site goes out first. Only then is "what EA showed last time" saved (it rides in the Side Scripts commit):
    # if the site push fails, the marker is never written, so the next run sees the same news and tries again
    # instead of deciding there's nothing new and leaving the site a week behind.
    try:
        site_result = commit_push(HERE, ['-A'], f'{label}: site data')
        say(f"   site:         {site_result}")
    except PublishError as e:
        sys.exit(f"STOPPED: the site wasn't published ({e}).\n"
                 "   Nothing was marked as done, so the next run will pick this week up again.")
    if EA and res.get("ea_state"):
        EA_STATE.write_text(json.dumps(res["ea_state"], indent=1), encoding="utf-8")
    try:
        side_result = commit_push(SIDE, ['Data'], f'{label}: league data')
        say(f"   Side Scripts: {side_result}")
    except PublishError as e:
        sys.exit(f"STOPPED: the site is published, but Side Scripts' data wasn't pushed ({e}).\n"
                 "   The next run will redo this week's import (harmless) and push it again.")
    say(f"Done in {time.time() - t0:.0f}s. The site now runs through week {week}.")
    live_log.log(f"Saved and pushed: the site now runs through week {week}", {
        "site": site_result, "site commit": git(HERE, "rev-parse", "--short", "HEAD").stdout.strip(),
        "Side Scripts": side_result, "seconds": round(time.time() - t0)})


def run():
    """main(), with the start, any stop and any crash written to the Admin page's Activity log."""
    how = {"schedule": "scheduled run", "workflow_dispatch": "started by hand"}.get(os.environ.get("GITHUB_EVENT_NAME", ""), "run on a PC")
    who = os.environ.get("REQUESTED_BY", "").strip()
    if who == "the timer":                   # the database's two-hourly timer (supabase/ea_timer.sql)
        how, who = "scheduled run", ""
    if GOTW:
        live_log.log(f"Game of the week pick from Discord{f' by {who}' if who else ''}: {GOTW}", level="info")
    elif EA:
        live_log.log(f"EA sync started ({how}{f' by {who}' if who else ''}{', forced rebuild' if FORCE else ''})", level="info")
        live_log.note_pull(os.environ.get("HOLD_UNTIL"))   # the bot's next 24 hour mark, for the timer
        # Discord links are the Discord bot's now (its team_stint records; it writes team_links itself), so the
        # league file (Side Scripts/Data/discord_ids.csv) is no longer sent: it would only bring old links back.
    try:
        main()
    except SystemExit as e:
        if e.code not in (None, 0):
            live_log.log(str(e.code).splitlines()[0][:300], {"full message": str(e.code)}, level="error")
        raise
    except Exception as e:                             # an unexpected crash: log it, then fail the run as before
        import traceback
        live_log.log(f"EA sync crashed: {type(e).__name__}: {str(e)[:200]}", {"traceback (end)": traceback.format_exc()[-1800:]}, level="error")
        raise


if __name__ == "__main__":
    run()
