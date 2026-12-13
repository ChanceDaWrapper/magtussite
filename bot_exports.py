"""The Discord bot's list of weekly export zips: app/public/data/exports/index.json (publish.write_bot_exports
writes the zips, this builds the list). No Side Scripts needed, so test_bot_exports.py can check it on its own.

    {"season": 3, "weeks": [...],                     # the season being published and its weeks (older bots read these)
     "seasons": {"2": [{"week": 1, "file": "s2_week01.zip"}, ...], "3": [...]},   # every season with zips
     "latest": {"season": 2, "week": 22, "file": "s2_week22.zip"},                 # newest season that has a week
     "updated": "2026-12-13 10:00"}

A new season has no weeks until its Week 1 stats are in. Its zips aren't there yet but the old season's still
are (they're never deleted, only cleared by rollover.py for a new Madden), so the old season stays listed and
"latest" keeps pointing at it: the bot can still settle a game from the end of last season.
"""
import re
from pathlib import Path

ZIP_NAME = re.compile(r"^s(\d+)_week(\d+)\.zip$")


def zip_name(season, week):
    return f"s{int(season)}_week{int(week):02d}.zip"


def zips_on_disk(folder):
    """{season: {week, ...}} from the s<season>_week<NN>.zip files in `folder`."""
    found = {}
    for p in Path(folder).glob("s*_week*.zip"):
        m = ZIP_NAME.match(p.name)
        if m and p.is_file():
            found.setdefault(int(m.group(1)), set()).add(int(m.group(2)))
    return found


def build_index(folder, season, weeks, updated):
    """index.json's contents. `weeks` is what was just written for `season` ([{"week", "file"}]): that season's
    list is exactly it (as the top-level "weeks" always was); every other season comes from the zips in `folder`."""
    season = int(season)
    by_season = {s: w for s, w in zips_on_disk(folder).items() if s != season}
    by_season[season] = {int(w["week"]) for w in weeks}
    seasons = {str(s): [{"week": w, "file": zip_name(s, w)} for w in sorted(by_season[s])]
               for s in sorted(by_season) if by_season[s]}
    newest = max((int(s) for s in seasons), default=None)
    latest = None
    if newest is not None:
        last = seasons[str(newest)][-1]
        latest = {"season": newest, "week": last["week"], "file": last["file"]}
    return {"season": season, "weeks": list(weeks), "seasons": seasons, "latest": latest, "updated": updated}
