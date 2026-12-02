"""Pull the connected franchise straight from EA and save the raw replies.

    python ea/ea_pull.py                 # everything: league info, every week's schedule, played weeks' stats, rosters
    python ea/ea_pull.py --weeks 7       # stats for regular-season week 7 only (schedules still for every week)
    python ea/ea_pull.py --no-rosters    # skip the 33 roster calls
    python ea/ea_pull.py --refresh-only  # just renew the token (the keep-alive)

Raw JSON goes to ea/_raw/<time>/ (git-ignored). The token is renewed first and saved before anything else,
because EA replaces the refresh token on every renewal.
"""
import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ea_client as ea  # noqa: E402

HERE = Path(__file__).resolve().parent
PRESEASON = [(0, w) for w in range(4)]
SEASON = [(1, w) for w in range(23) if w != 21]          # week index 21 is the Pro Bowl
KINDS = ("passing", "rushing", "receiving", "defense", "kicking", "punting", "teamstats")


def played_weeks(hub):
    """(stage, weekIndex) of regular-season and playoff weeks where EA has box scores for at least one game.

    Any game, not most of the week: the scores of a week's first games go up as soon as they're played, so their
    stats have to as well (EA's stats are per game, so a week with only some games in is just those games; the
    rest are added when they're played and the week is pulled again)."""
    out = []
    for w in hub.get("availableWeekInfoList") or []:
        if w.get("stageIndex") == 1 and ((w.get("gamesPlayerStatsCount") or 0) or (w.get("gamesPlayedCount") or 0)):
            out.append((1, w["weekIndex"]))
    return out


def pull_all(mad, lid, out, stats_weeks=None, rosters=True, hub=None, log=print):
    """Everything the converter needs, saved as JSON files in `out`. Returns the league hub."""
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    save = lambda name, obj: (out / f"{name}.json").write_text(json.dumps(obj), encoding="utf-8")
    hub = hub or mad.league_hub(lid)
    save("league_hub", hub)
    save("teams", mad.teams(lid))
    save("standings", mad.standings(lid))
    for stage, week in PRESEASON + SEASON:
        save(f"s{stage}_w{week:02d}_schedules", mad.weekly("schedules", lid, stage, week))
    log("  teams, standings, every week's schedule")
    weeks = played_weeks(hub) if stats_weeks is None else stats_weeks
    for stage, week in weeks:
        for kind in KINDS:
            save(f"s{stage}_w{week:02d}_{kind}", mad.weekly(kind, lid, stage, week))
    if weeks:
        log(f"  stats for {len(weeks)} played weeks")
    if rosters:
        # Rosters are the heavy calls, and EA's server often turns them away under load. Without every roster
        # the players file is left as it was (scores and stats still go out) and the next run tries again.
        got = {}
        try:
            for i, t in enumerate(hub.get("teamIdInfoList") or []):
                got[f"roster_{t['teamId']}"] = mad.roster(lid, t["teamId"], i)
                time.sleep(1)
            got["roster_freeagents"] = mad.free_agents(lid)
        except ea.EAError as e:
            log(f"  rosters skipped this run ({len(got)} of {len(hub.get('teamIdInfoList') or []) + 1} came back): {str(e)[:160]}")
            got = {}
        for name, obj in got.items():
            save(name, obj)
        if got:
            log(f"  rosters: {len(got) - 1} teams + free agents")
    return hub


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weeks", help="regular-season weeks to pull stats for, e.g. 7 or 1-7 (default: every played week)")
    ap.add_argument("--no-rosters", action="store_true")
    ap.add_argument("--refresh-only", action="store_true")
    a = ap.parse_args()

    tok = ea.load_token()
    if not tok:
        raise ea.EAError("Not connected yet: run python ea/ea_link.py first.")
    tok, changed = ea.refresh(tok, force=a.refresh_only)
    if changed:
        ea.persist_token(tok)
        print("Token renewed and saved.")
    if a.refresh_only:
        return
    mad = ea.Madden(tok)
    weeks = None
    if a.weeks:
        lo, _, hi = a.weeks.partition("-")
        weeks = [(1, w - 1) for w in range(int(lo), int(hi or lo) + 1)]
    out = HERE / "_raw" / time.strftime("%Y%m%d-%H%M%S")
    hub = pull_all(mad, tok["league_id"], out, weeks, rosters=not a.no_rosters)
    si = hub.get("careerHubInfo", {}).get("seasonInfo", {})
    print(f"League {tok.get('league_name')}: {si.get('calendarYear')} {si.get('weekTitle', '')}. Saved to {out}")


if __name__ == "__main__":
    try:
        main()
    except ea.EAError as e:
        print(f"Stopped: {e}")
        sys.exit(1)
