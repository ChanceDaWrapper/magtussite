"""EA's raw franchise data -> the same MC_*.csv files Neon Sportz exports, so the rest of the pipeline
(Side Scripts, build_data.py, the Discord bot) reads them unchanged.

Basic files (in Side Scripts/Data/):
  MC_teams.csv    teams export + standings, one row per team
  MC_games.csv    every week's schedule for the current season; older seasons' rows are kept as they are
  MC_players.csv  every roster + free agents; players EA no longer lists (retired) are kept as they were
Weekly stats (Side Scripts/Data/history/season_N/weekly/stats_weekWW/MC_<kind>.csv): one folder per played week.
Everything else EA sends is kept as well (see "keeping everything EA sends" below), and week_status() is the
current week for the Discord bot (exports/week.json).

Columns only Neon has (its spreads, Game of the Week picks, trade values, archetype ratings, Discord ids...)
are carried over from the current file row by row, so nothing Neon added is lost; new rows leave them blank.
Neon's own adjustments to EA's numbers are applied the same way here (checked field by field against a Neon
export of the same week): draft round/pick -1, cap hit/penalty in EA's 10,000s scaled up, rookie years of
franchise-era players -2, LEDG/REDG spelled LEDGE/REDGE, wrapped negative cap numbers unwrapped.
"""
import csv
import json
import os
import re
from pathlib import Path

# ---------- reading the raw pull ----------
class Raw:
    def __init__(self, folder):
        self.dir = Path(folder)

    def get(self, name, key=None, default=None):
        p = self.dir / f"{name}.json"
        if not p.exists():
            return default
        js = json.loads(p.read_text(encoding="utf-8"))
        return js.get(key, default) if key else js

    def weeks(self, kind="passing"):
        """[(stage, weekIndex)] with a file for this kind."""
        out = []
        for f in self.dir.glob(f"s*_w*_{kind}.json"):
            s, w, _ = f.stem.split("_", 2)
            out.append((int(s[1:]), int(w[1:])))
        return sorted(out)

    def rosters(self):
        out = []
        for f in sorted(self.dir.glob("roster_*.json")):
            out += json.loads(f.read_text(encoding="utf-8")).get("rosterInfoList") or []
        return out


def _read(path):
    if not os.path.exists(path):
        return [], []
    with open(path, encoding="utf-8", newline="") as f:
        r = csv.DictReader(f)
        rows = list(r)
        return rows, list(r.fieldnames or [])


def _write(path, rows, cols):
    """Write a CSV, leaving the file alone when nothing in it changed (so the stats totals, which rebuild
    from file times, and the commit only move when the data does). Returns True when written."""
    import io
    buf = io.StringIO(newline="")
    w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore")
    w.writeheader()
    for r in rows:
        w.writerow({c: _fmt(r.get(c, "")) for c in cols})
    text = buf.getvalue()
    try:
        with open(path, encoding="utf-8", newline="") as f:
            if f.read() == text:
                return False
    except OSError:
        pass
    tmp = str(path) + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="") as f:
        f.write(text)
    os.replace(tmp, path)
    return True


def _fmt(v):
    if isinstance(v, bool):
        return "True" if v else "False"
    if v is None:
        return ""
    return v


def _u32(v):
    """EA sends some negative numbers wrapped as unsigned 32-bit."""
    return v - 2 ** 32 if isinstance(v, int) and v >= 2 ** 31 else v


POS = {"LEDG": "LEDGE", "REDG": "REDGE"}


# ---------- teams ----------
def teams_rows(raw, old_rows):
    teams = raw.get("teams", "leagueTeamInfoList", [])
    st = {s["teamId"]: s for s in raw.get("standings", "teamStandingInfoList", [])}
    old = {r.get("teamId"): r for r in old_rows}
    out = []
    for t in teams:
        r = dict(old.get(str(t["teamId"]), {}))
        r.update({k: _u32(v) for k, v in st.get(t["teamId"], {}).items()})
        r.update(t)
        if isinstance(r.get("winPct"), float):
            r["winPct"] = round(r["winPct"], 2)
        out.append(r)
    return out


def team_names(raw):
    return {t["teamId"]: t["displayName"] for t in raw.get("teams", "leagueTeamInfoList", [])}


# ---------- games ----------
def truthy(v):
    """A flag read back from a CSV: True / "True" / "true" / 1 / "1" (not "False", which bool() calls true)."""
    return v is True or str(v).strip().lower() in ("true", "1", "1.0")


def game_id(g):
    """The `id` for a game that has no Neon id (one EA added after the switch from Neon exports, like the playoffs).
    Every row needs one: a blank id turns the whole column into decimals when pandas reads it, so 27999540 reads
    back as 27999540.0, the new-Madden guard finds none of the saved games, and the record book keys games on it.
    EA's scheduleId repeats across seasons and stays under 10^10, so the season goes in front: unique, still a
    whole number, and far above Neon's ids (~28 million)."""
    return int(g["seasonIndex"]) * 10**10 + int(g["scheduleId"])


def games_rows(raw, old_rows, flags):
    """This season's games from EA; earlier seasons' rows untouched. flags: {scheduleId: {...}} captured from
    the league hub over time (who was human, force wins, simmed)."""
    names = team_names(raw)
    sched = []
    for stage, week in raw.weeks("schedules"):
        sched += raw.get(f"s{stage}_w{week:02d}_schedules", "gameScheduleInfoList", []) or []
    if not sched:
        return old_rows
    season = max(g["seasonIndex"] for g in sched)
    fetched = {(str(g["stageIndex"]), str(g["weekIndex"])) for g in sched}
    # gameIds repeat across seasons, so rows are matched on (season, gameId); only the weeks pulled are replaced
    old = {(str(r.get("seasonIndex")), str(r.get("gameId"))): r for r in old_rows}
    keep = [r for r in old_rows if not (str(r.get("seasonIndex")) == str(season) and (str(r.get("stageIndex")), str(r.get("weekIndex"))) in fetched)]
    out = []
    seen = set()
    for g in sched:
        if g["scheduleId"] in seen or g.get("homeTeamId") not in names or g.get("awayTeamId") not in names:
            continue                                   # playoff games whose teams aren't decided yet: Neon leaves them out too
        seen.add(g["scheduleId"])
        r = dict(old.get((str(g["seasonIndex"]), str(g["scheduleId"])), {}))
        played = g["status"] != 1
        r.update({"gameId": g["scheduleId"], "league": r.get("league") or "Magtus", "homeTeam": names.get(g["homeTeamId"], ""),
                  "awayTeam": names.get(g["awayTeamId"], ""), "homeScore": g["homeScore"], "awayScore": g["awayScore"],
                  "seasonIndex": g["seasonIndex"], "stageIndex": g["stageIndex"], "weekIndex": g["weekIndex"], "status": g["status"]})
        if str(r.get("id") or "").strip() in ("", "nan"):
            r["id"] = game_id(g)                       # a game Neon never exported (the first EA playoffs): see game_id
        # once a Game of the Week, always (a saved True is kept even if EA's flag drops), and EA's flag going on
        # later is picked up (it used to be read once and never again, so a week could never become "posted")
        r["isGameOfTheWeek"] = truthy(r.get("isGameOfTheWeek")) or bool(g.get("isGameOfTheWeek"))
        f = flags.get(str(g["scheduleId"]))
        if f:
            r["home_is_user"], r["away_is_user"] = f.get("homeHuman", r.get("home_is_user")), f.get("awayHuman", r.get("away_is_user"))
            if played and "simmed" in f:
                r["simmed"] = f["simmed"]
                r["home_fw"] = f.get("home_fw", False)
                r["away_fw"] = f.get("away_fw", False)
        for k, v in (("simmed", False), ("home_fw", False), ("away_fw", False), ("is_superseded", False), ("manual_gotw", False)):
            if r.get(k) in ("", None):
                r[k] = v
        out.append(r)
    allrows = keep + out
    allrows.sort(key=lambda r: (int(r.get("seasonIndex") or 0), int(r.get("stageIndex") or 0), int(r.get("weekIndex") or 0)))
    return allrows


def capture_flags(raw, flags):
    """Remember, per game, what the league hub says while that week is current: who's human, and once
    played, whether it was simmed or force-won. EA only shows the current week, so this builds up run by run."""
    hub = raw.get("league_hub") or {}
    for item in (hub.get("gameScheduleHubInfo") or {}).get("leagueSchedule") or []:
        gi = item.get("seasonGameInfo") or {}
        key = str(item.get("seasonGameKey"))
        f = flags.setdefault(key, {})
        f.update(homeHuman=bool(gi.get("isHomeHuman")), awayHuman=bool(gi.get("isAwayHuman")), forceWin=gi.get("forceWin"),
                 timesPlayed=gi.get("numberTimesPlayed"), result=gi.get("result"))
        if gi.get("isGamePlayed"):
            fw = gi.get("forceWin") not in (None, 2)            # 2 = no force win (seen on games played normally)
            f["simmed"] = bool(gi.get("numberTimesPlayed", 1) == 0 and not fw)
            f["fw"] = fw
    return flags


def resolve_fw(games, flags):
    """A force-won game's winner is the side that was given the win."""
    for r in games:
        f = flags.get(str(r.get("gameId")))
        if f and f.get("fw") and str(r.get("status")) != "1":
            home_won = int(r.get("homeScore") or 0) > int(r.get("awayScore") or 0)
            r["home_fw"], r["away_fw"], r["simmed"] = home_won, not home_won, False
    return games


# ---------- players ----------
def _who(first, last, born):
    """Who a row is, loosely: name (case and punctuation ignored) and birth year."""
    try:
        born = int(float(born))
    except (TypeError, ValueError):
        born = None
    return re.sub(r"[^a-z]", "", f"{first or ''}{last or ''}".lower()), born


def players_rows(raw, old_rows):
    names = team_names(raw)
    old = {r.get("rosterId"): r for r in old_rows}
    injuries = {}
    for r in old_rows:                       # injury names Neon used, by EA's injury type
        if r.get("injury") and r.get("injuryType"):
            injuries.setdefault(str(r["injuryType"]), r["injury"])
    seen = set()
    out = []
    for p in raw.rosters():
        rid = str(p["rosterId"])
        if rid in seen:
            continue
        seen.add(rid)
        # Fields EA doesn't send carry over from the saved row, but only if it's the same person: EA hands a departed
        # player's rosterId to a new rookie, who'd otherwise inherit his trade value, custom photo, notes and so on.
        prev = old.get(rid, {})
        same = (_who(prev.get("firstName"), prev.get("lastName"), prev.get("birthYear"))
                == _who(p.get("firstName"), p.get("lastName"), p.get("birthYear")))
        r = dict(prev) if same else {}
        q = {k: v for k, v in p.items() if k not in ("signatureSlotList", "rosterGoalList")}
        q["position"] = POS.get(p.get("position"), p.get("position"))
        for k in ("draftRound", "draftPick"):
            if isinstance(p.get(k), int):
                q[k] = p[k] - 1
        for k in ("capHit", "capReleasePenalty"):
            v = p.get(k)
            if isinstance(v, int) and 0 < v < 100000:
                q[k] = v * 10000
        if isinstance(p.get("rookieYear"), int) and p["rookieYear"] >= 2026:
            q["rookieYear"] = p["rookieYear"] - 2
        r.update(q)
        r["rosterId"] = rid
        r["team"] = names.get(p.get("teamId"), "") if not p.get("isFreeAgent") else ""
        r["fullName"] = f"{p.get('firstName', '')} {p.get('lastName', '')}".strip()
        r["cleanName"] = re.sub(r"[^A-Za-z0-9 ]", "", r["fullName"])          # Neon drops punctuation: "Dumas-Johnson" -> "DumasJohnson"
        r["isRetired"] = False
        r["signatureSlotList"] = repr(p.get("signatureSlotList") or [])
        r["rosterGoalList"] = repr(p.get("rosterGoalList") or [])
        r["injury"] = injuries.get(str(p.get("injuryType")), r.get("injury", "")) if p.get("injuryLength") else ""
        r["league"] = r.get("league") or "Magtus"
        out.append(r)
    for rid, r in old.items():               # players EA no longer lists: retired
        if rid not in seen:
            out.append(r)
    return out


# ---------- weekly stats ----------
META = ["team__displayName", "team__abbrName", "team__logoId", "team__logo", "player__position", "player__rosterId",
        "player__fullName", "player__yearsPro", "player__injuryLength", "player__portraitId", "player__custom_portrait_url", "player__jerseyNum"]
STATS = {
    "passing": ("playerPassingStatInfoList", "passPts", [("passTotalAtt", "passAtt"), ("passTotalComp", "passComp"), ("passAvgCompPct", "passCompPct"),
                ("passTotalInts", "passInts"), ("passTotalLongest", "passLongest"), ("passerAvgRating", "passerRating"), ("passTotalSacks", "passSacks"),
                ("passTotalTDs", "passTDs"), ("passTotalYds", "passYds"), ("passAvgYdsPerAtt", "passYdsPerAtt"), ("passAvgYdsPerGame", "passYdsPerGame")]),
    "rushing": ("playerRushingStatInfoList", "rushPts", [("rushTotalAtt", "rushAtt"), ("rushTotalBrokenTackles", "rushBrokenTackles"), ("rushTotalFum", "rushFum"),
                ("rushTotalLongest", "rushLongest"), ("rushTotalTDs", "rushTDs"), ("rushTotal20PlusYds", "rush20PlusYds"), ("rushTotalYdsAfterContact", "rushYdsAfterContact"),
                ("rushTotalYds", "rushYds"), ("rushAvgYdsAfterContact", None), ("rushAvgYdsPerAtt", "rushYdsPerAtt"), ("rushAvgYdsPerGame", "rushYdsPerGame")]),
    "receiving": ("playerReceivingStatInfoList", "recPts", [("recTotalCatches", "recCatches"), ("recAvgCatchPct", "recCatchPct"), ("recTotalDrops", "recDrops"),
                  ("recTotalLongest", "recLongest"), ("recTotalTDs", "recTDs"), ("recTotalYdsAfterCatch", "recYdsAfterCatch"), ("recTotalYds", "recYds"),
                  ("recAvgYacPerCatch", "recYacPerCatch"), ("recAvgYdsPerCatch", "recYdsPerCatch"), ("recAvgYdsPerGame", "recYdsPerGame")]),
    "defense": ("playerDefensiveStatInfoList", "defPts", [("defTotalCatchAllowed", "defCatchAllowed"), ("defTotalDeflections", "defDeflections"),
                ("defTotalForcedFum", "defForcedFum"), ("defTotalFumRec", "defFumRec"), ("defTotalInts", "defInts"), ("defTotalIntReturnYds", "defIntReturnYds"),
                ("defTotalSacks", "defSacks"), ("defTotalSafeties", "defSafeties"), ("defTotalTDs", "defTDs"), ("defTotalTackles", "defTotalTackles")]),
    "kicking": ("playerKickingStatInfoList", "kickPts", [("fGTotalAtt", "fGAtt"), ("fGTotal50PlusAtt", "fG50PlusAtt"), ("fGTotal50PlusMade", "fG50PlusMade"),
                ("fGTotalLongest", "fGLongest"), ("fGTotalMade", "fGMade"), ("fGAvgCompPct", "fGCompPct"), ("kickoffTotalAtt", "kickoffAtt"),
                ("kickoffTotalTBs", "kickoffTBs"), ("xPTotalAtt", "xPAtt"), ("xPTotalMade", "xPMade"), ("xPAvgCompPct", "xPCompPct")]),
    "punting": ("playerPuntingStatInfoList", None, [("puntsTotalBlocked", "puntsBlocked"), ("puntsTotalIn20", "puntsIn20"), ("puntTotalLongest", "puntLongest"),
                ("puntTotalTBs", "puntTBs"), ("puntAvgNetYdsPerAtt", "puntNetYdsPerAtt"), ("puntTotalNetYds", "puntNetYds"), ("puntTotalAtt", "puntAtt"),
                ("puntAvgYdsPerAtt", "puntYdsPerAtt"), ("puntTotalYds", "puntYds")]),
}


# Neon's fantasy scoring (fitted exactly on 4,720 player-weeks of its exports): one total per player per week,
# repeated on each of his stat rows. Receptions and extra points score nothing.
FANTASY = {"passing": {"passYds": 0.04, "passTDs": 4, "passInts": -2}, "rushing": {"rushYds": 0.1, "rushTDs": 6, "rushFum": -2},
           "receiving": {"recYds": 0.1, "recTDs": 6}, "kicking": {"fGMade": 3, "fG50PlusMade": 2},
           "defense": {"defTotalTackles": 1, "defSacks": 2, "defInts": 3, "defForcedFum": 3, "defTDs": 6, "defSafeties": 2}}


def fantasy_points(raw, stage, week):
    pts = {}
    for kind, weights in FANTASY.items():
        for s in raw.get(f"s{stage}_w{week:02d}_{kind}", STATS[kind][0], []) or []:
            rid = str(s.get("rosterId"))
            pts[rid] = pts.get(rid, 0) + sum(w * float(s.get(k) or 0) for k, w in weights.items())
    return {k: round(v, 2) for k, v in pts.items()}


def _r(x, n):
    v = round(x, n)
    return int(v) if v == int(v) and n == 0 else v


def _averages(kind, r):
    """Per-game and rate columns for one game, worked out the way Neon writes them."""
    f = lambda c: float(r.get(c) or 0)
    if kind == "passing":
        a, c, y, td, i = f("passTotalAtt"), f("passTotalComp"), f("passTotalYds"), f("passTotalTDs"), f("passTotalInts")
        r["passAvgCompPct"] = round(100 * c / a, 2) if a else 0.0
        r["passAvgYdsPerAtt"] = round(y / a, 2) if a else 0.0
        r["passAvgYdsPerGame"] = round(y, 1)
        if a:
            k = lambda v: max(0.0, min(2.375, v))
            r["passerAvgRating"] = round((k((c / a - 0.3) * 5) + k((y / a - 3) * 0.25) + k(td / a * 20) + k(2.375 - i / a * 25)) / 6 * 100, 2)
    elif kind == "rushing":
        r["rushAvgYdsPerGame"] = round(f("rushTotalYds"), 1)
        r["rushAvgYdsAfterContact"] = f("rushTotalYdsAfterContact")
    elif kind == "receiving":
        r["recAvgYdsPerGame"] = round(f("recTotalYds"), 1)


def stat_rows(raw, kind, stage, week, players, teams, fp):
    """One kind of one week's stats in Neon's layout. players: the merged MC_players rows by rosterId."""
    key, pts, cols = STATS[kind]
    out = []
    for s in raw.get(f"s{stage}_w{week:02d}_{kind}", key, []) or []:
        t = teams.get(s.get("teamId"), {})
        rid = str(s.get("rosterId"))
        p = players.get(rid, {})
        r = {"team__displayName": t.get("displayName", ""), "team__abbrName": t.get("abbrName", ""), "team__logoId": t.get("logoId", ""), "team__logo": "",
             "player__position": p.get("position", ""), "player__rosterId": s.get("rosterId"),
             "player__fullName": p.get("fullName") or s.get("fullName", ""),
             "player__yearsPro": p.get("yearsPro", ""), "player__injuryLength": p.get("injuryLength", ""), "player__portraitId": p.get("portraitId", ""),
             "player__custom_portrait_url": p.get("custom_portrait_url", ""), "player__jerseyNum": p.get("jerseyNum", ""), "gamesPlayed": 1}
        if pts:
            r["fantasy_points"] = fp.get(rid, 0)
        for neon, ea in cols:
            r[neon] = s.get(ea, "") if ea else ""
        _averages(kind, r)
        out.append(r)
    head = META + ["gamesPlayed"] + (["fantasy_points"] if pts else []) + [c for c, _ in cols]
    return out, head


# ---------- keeping everything EA sends ----------
# The CSVs above keep Neon's columns. Everything else EA sends is kept here too, so nothing is lost:
#   history/season_N/weekly/stats_weekWW/ea/<kind>.json   that week's raw rows, every field, one row per game
#   history/season_N/weekly/stats_weekWW/MC_teamstats.csv that week's team box scores (3rd/4th downs, red zone,
#                                                         penalties, turnovers...), one row per team per game
#   history/season_N/ea_weeks/<week>/                     the league as it stood that week: hub.json (schedule
#                                                         status, who's human, force wins, users), standings.json,
#                                                         teams.json, and rosters.json.gz (every player: ratings,
#                                                         contract, XP, skill points; written once, at the start
#                                                         of that week)
# EA's weekly stats are per game, never season totals, so no week is worked out by subtracting another.
RAW_KINDS = ("passing", "rushing", "receiving", "defense", "kicking", "punting", "teamstats", "schedules")
RAW_KEYS = {"passing": "playerPassingStatInfoList", "rushing": "playerRushingStatInfoList",
            "receiving": "playerReceivingStatInfoList", "defense": "playerDefensiveStatInfoList",
            "kicking": "playerKickingStatInfoList", "punting": "playerPuntingStatInfoList",
            "teamstats": "teamStatInfoList", "schedules": "gameScheduleInfoList"}
WEEK_TYPES = {0: "pre", 1: "reg", 2: "post", 3: "off"}
# The logged-in account's own notifications: not league data.
HUB_PRIVATE = ("requestInfoList",)


def _rows_text(rows):
    """One row per line, keys sorted: small diffs in git when only a few rows change."""
    return "[\n" + ",\n".join(json.dumps(r, sort_keys=True, ensure_ascii=False) for r in rows) + "\n]\n"


def _save_text(path, text):
    """Write when different; True when written."""
    path = Path(path)
    try:
        if path.read_text(encoding="utf-8") == text:
            return False
    except OSError:
        pass
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)
    return True


def season_info(raw):
    hub = raw.get("league_hub") or {}
    return (hub.get("careerHubInfo") or {}).get("seasonInfo") or {}


def week_tag(si):
    """"reg_w08": the week EA is on, as a folder name (numbered the way the league counts weeks)."""
    kind = WEEK_TYPES.get(si.get("seasonWeekType"), f"t{si.get('seasonWeekType')}")
    return f"{kind}_w{int(si.get('seasonWeek') or 0) + 1:02d}"


def teamstats_rows(raw, stage, week):
    names = team_names(raw)
    rows = raw.get(f"s{stage}_w{week:02d}_teamstats", RAW_KEYS["teamstats"], []) or []
    out = [{"team__displayName": names.get(r.get("teamId"), ""), **r} for r in rows]
    cols = ["team__displayName"] + sorted({k for r in rows for k in r})
    return out, cols


def archive_week_stats(raw, dest, stage, week):
    """Every raw kind for one played week, plus its team box scores as MC_teamstats.csv. True if anything changed."""
    changed = False
    for kind in RAW_KINDS:
        rows = raw.get(f"s{stage}_w{week:02d}_{kind}", RAW_KEYS[kind])
        if rows:
            changed |= _save_text(Path(dest) / "ea" / f"{kind}.json", _rows_text(rows))
    out, cols = teamstats_rows(raw, stage, week)
    if out:
        changed |= _write(Path(dest) / "MC_teamstats.csv", out, cols)
    return changed


def archive_current_week(raw, data, log=print):
    """The league as EA shows it right now, filed under the week it's on. The hub, standings and teams are
    refreshed every pull while the week is current; rosters are written once, at the week's first full pull
    (a roster snapshot is 700 KB, so rewriting it every pull would bloat the repo)."""
    import gzip
    si = season_info(raw)
    if not si:
        return None
    data = Path(data)
    hub = dict(raw.get("league_hub") or {})
    hub["careerHubInfo"] = {k: v for k, v in (hub.get("careerHubInfo") or {}).items() if k not in HUB_PRIVATE}
    hub.pop("exportSizeEstimateInfo", None)
    folder = data / "history" / f"season_{si.get('currentYear')}" / "ea_weeks" / week_tag(si)
    saved = []
    if _save_text(folder / "hub.json", json.dumps(hub, indent=1, sort_keys=True, ensure_ascii=False) + "\n"):
        saved.append("hub")
    for name in ("standings", "teams"):
        js = raw.get(name)
        if js and _save_text(folder / f"{name}.json", json.dumps(js, indent=1, sort_keys=True, ensure_ascii=False) + "\n"):
            saved.append(name)
    rosters = folder / "rosters.json.gz"
    players = raw.rosters()
    if players and not rosters.exists():
        body = json.dumps(sorted(players, key=lambda p: p.get("rosterId") or 0), sort_keys=True, separators=(",", ":"))
        rosters.write_bytes(gzip.compress(body.encode("utf-8"), mtime=0))
        saved.append(f"rosters ({len(players)} players)")
    if saved:
        log(f"  kept {folder.relative_to(data).as_posix()}: {', '.join(saved)}")
    return folder


# ---------- the week, for the Discord bot ----------
_RESULT = re.compile(r"(\d+)\s*-\s*(\d+)")
PHASE_FLAGS = {"reSign": "isReSignPeriodActive", "freeAgency": "isFreeAgentPeriodActive", "draftScouting": "isDraftScoutingActive",
               "draft": "isDraftActive", "practiceSquad": "isPracticeSquadPeriodActive", "goals": "isGoalsPeriodActive",
               "trading": "isTradingActive", "weeklyAwards": "isWeeklyAwardsPeriodActive", "annualAwards": "isAnnualAwardsPeriodActive"}


def how_played(gi, away_score=None, home_score=None):
    """How a played game was decided: "played", "sim" (nobody played it), "fw_home" / "fw_away" (a force win,
    to the side that won). None while it's unplayed."""
    if not gi.get("isGamePlayed"):
        return None
    if gi.get("forceWin") not in (None, 2):                  # 2 = no force win
        if away_score is not None and home_score is not None and away_score != home_score:
            return "fw_home" if home_score > away_score else "fw_away"
        return "fw"
    return "sim" if not gi.get("numberTimesPlayed") else "played"


def week_status(raw, now=None):
    """The current week as the bot reads it (exports/week.json): every game, who's human, played or not, how it
    was decided, and whether it's ready to advance (a game with a CPU side always is; user vs user once it's
    played or force-won). None when the pull has no league hub."""
    import time as _time
    now = int(now or _time.time())
    hub = raw.get("league_hub") or {}
    si = season_info(raw)
    if not si:
        return None
    week_type, week = si.get("seasonWeekType"), int(si.get("seasonWeek") or 0)
    stage = 0 if week_type == 0 else 1
    sched = {g.get("scheduleId"): g for g in raw.get(f"s{stage}_w{week:02d}_schedules", "gameScheduleInfoList", []) or []}
    title = (si.get("weekTitle") or "Week").strip()
    label = f"{title} {si.get('displayWeek')}" if title.lower() == "week" else title
    if week_type == 0:
        label = f"Preseason {label}"
    games = []
    for item in (hub.get("gameScheduleHubInfo") or {}).get("leagueSchedule") or []:
        gi = item.get("seasonGameInfo") or {}
        if gi.get("isByeWeek"):
            continue
        sid = item.get("seasonGameKey")
        s = sched.get(sid, {})
        away_h, home_h = bool(gi.get("isAwayHuman")), bool(gi.get("isHomeHuman"))
        kind = "uvu" if away_h and home_h else "cvc" if not (away_h or home_h) else "uvc"
        a = h = None
        if gi.get("isGamePlayed"):
            m = _RESULT.search(gi.get("result") or "")
            a, h = (int(m.group(1)), int(m.group(2))) if m else (s.get("awayScore"), s.get("homeScore"))
        games.append({
            "id": sid, "away": gi.get("awayName") or "", "home": gi.get("homeName") or "",
            "awayTeamId": gi.get("awayTeam"), "homeTeamId": gi.get("homeTeam"),
            "awayUser": (gi.get("awayUserName") or "") if away_h else "",
            "homeUser": (gi.get("homeUserName") or "") if home_h else "",
            "awayHuman": away_h, "homeHuman": home_h, "kind": kind,
            "played": bool(gi.get("isGamePlayed")), "awayScore": a, "homeScore": h, "how": how_played(gi, a, h),
            "forceWin": gi.get("forceWin"), "timesPlayed": gi.get("numberTimesPlayed"),
            "gameTime": " ".join((gi.get("gameTime") or "").split()),
            "gotw": bool(s.get("isGameOfTheWeek")), "ready": kind != "uvu" or bool(gi.get("isGamePlayed")),
        })
    users = []
    for u in ((hub.get("userAdminHubInfo") or {}).get("userInfoMap") or {}).values():
        users.append({"team": u.get("teamName") or "", "user": u.get("userName") or "", "readyToAdvance": bool(u.get("readyToAdvance")),
                      "online": bool(u.get("isOnline")), "autoPilot": bool(u.get("autoPilot")), "game": u.get("gameInfo") or ""})
    nxt = next_week(raw, si, {u.get("team") for u in ((hub.get("userAdminHubInfo") or {}).get("userInfoMap") or {}).values()})
    career = hub.get("careerHubInfo") or {}
    phase = {k: bool(si.get(v)) for k, v in PHASE_FLAGS.items()}
    phase.update(advancing=bool(career.get("isLeagueAdvancing")), autoSimming=bool(career.get("isLeagueAutoSimming")))
    return {
        "version": 1, "pulled": now, "advancedAt": now - int(hub.get("secsSinceLastAdvancedTime") or 0),
        "id": f"{si.get('currentYear')}-{week_type}-{week}", "season": si.get("currentYear"), "year": si.get("calendarYear"),
        "weekType": week_type, "week": week, "display": si.get("displayWeek"), "label": label,
        "phase": phase, "games": games, "users": sorted(users, key=lambda u: u["team"]),
        "ready": {"games": len(games), "ready": sum(g["ready"] for g in games)},
        "next": nxt,
    }


PLAYOFF_LABELS = {18: "Wild Card", 19: "Divisional", 20: "Conference Championship", 22: "Super Bowl"}


def next_week(raw, si, human_team_ids):
    """The week after the current one, from the season schedule, so the bot can set it up before EA's
    hub shows it (/advance right after a sim). Who's human comes from the league's users today.
    None when there's no next week with games (the offseason, or playoff teams not decided yet)."""
    week_type, week = si.get("seasonWeekType"), int(si.get("seasonWeek") or 0)
    if week_type == 0:
        stage, idx, ntype = (0, week + 1, 0) if week + 1 < int(si.get("preseasonWeekCount") or 4) else (1, 0, 1)
    elif week_type == 1 or (week_type and 18 <= week < 22):
        # EA gives each playoff round its own week type, one up per round (Wild Card 2, Divisional 3, ...): a guess
        # for the next round's, but the bot matches a week it set up early by its games, not this id
        stage, idx = 1, week + 1
        if idx == 21:                                   # the Pro Bowl week has no league games
            idx = 22
        ntype = 1 if idx < 18 else 2 if week_type == 1 else week_type + (idx - week)
    else:
        return None
    names = team_names(raw)
    rows = raw.get(f"s{stage}_w{idx:02d}_schedules", "gameScheduleInfoList", []) or []
    games = []
    for g in rows:
        a, h = g.get("awayTeamId"), g.get("homeTeamId")
        if a not in names or h not in names:
            continue
        away_h, home_h = a in human_team_ids, h in human_team_ids
        kind = "uvu" if away_h and home_h else "cvc" if not (away_h or home_h) else "uvc"
        games.append({"id": g.get("scheduleId"), "away": names[a], "home": names[h], "awayTeamId": a, "homeTeamId": h,
                      "awayUser": "", "homeUser": "", "awayHuman": away_h, "homeHuman": home_h, "kind": kind,
                      "played": False, "awayScore": None, "homeScore": None, "how": None, "forceWin": None,
                      "timesPlayed": 0, "gameTime": "", "gotw": bool(g.get("isGameOfTheWeek")), "ready": kind != "uvu"})
    if not games:
        return None
    if stage == 0:
        label = f"Preseason Week {idx + 1}"
    else:
        label = PLAYOFF_LABELS.get(idx, f"Week {idx + 1}")
    return {"id": f"{si.get('currentYear')}-{ntype}-{idx}", "season": si.get("currentYear"), "year": si.get("calendarYear"),
            "weekType": ntype, "week": idx, "display": idx + 1, "label": label, "games": games}


# ---------- the whole conversion ----------
def _num(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def check_same_league(raw, data):
    """Raises edition.NewLeague, before anything is written, when EA's franchise is behind the saved one (an earlier
    season or calendar year): that's a new Madden, and rollover.py has to archive the old files first."""
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
    import edition
    sched = []
    for stage, week in raw.weeks("schedules"):
        sched += raw.get(f"s{stage}_w{week:02d}_schedules", "gameScheduleInfoList", []) or []
    incoming = max((_num(g.get("seasonIndex")) for g in sched if _num(g.get("seasonIndex")) is not None), default=None)
    rows = (raw.get("teams", "leagueTeamInfoList", []) or []) + (raw.get("standings", "teamStandingInfoList", []) or [])
    in_year = max((_num(t.get("calendarYear")) for t in rows if _num(t.get("calendarYear")) is not None), default=None)
    games, _ = _read(Path(data) / "MC_games.csv")
    teams, _ = _read(Path(data) / "MC_teams.csv")
    saved = max((_num(r.get("seasonIndex")) for r in games if _num(r.get("seasonIndex")) is not None), default=None)
    saved_year = max((_num(r.get("calendarYear")) for r in teams if _num(r.get("calendarYear")) is not None), default=None)
    edition.guard(saved, incoming, saved_year, in_year)


def convert(raw_dir, data_dir, flags_path=None, log=print):
    raw, data = Raw(raw_dir), Path(data_dir)
    flags = {}
    if flags_path and os.path.exists(flags_path):
        flags = json.loads(Path(flags_path).read_text(encoding="utf-8"))
    check_same_league(raw, data)                       # a new Madden's export never lands on the old Madden's files
    flags = capture_flags(raw, flags)

    rows, cols = _read(data / "MC_teams.csv")
    new = teams_rows(raw, rows)
    _write(data / "MC_teams.csv", new, cols or list(new[0].keys()))
    log(f"  MC_teams.csv: {len(new)} teams")

    rows, cols = _read(data / "MC_games.csv")
    new = resolve_fw(games_rows(raw, rows, flags), flags)
    _write(data / "MC_games.csv", new, cols or list(new[0].keys()))
    log(f"  MC_games.csv: {len(new)} games")

    rows, cols = _read(data / "MC_players.csv")
    new = players_rows(raw, rows)
    _write(data / "MC_players.csv", new, cols or list(new[0].keys()))
    log(f"  MC_players.csv: {len(new)} players")

    players = {str(p["rosterId"]): p for p in new}
    teams = {t["teamId"]: t for t in raw.get("teams", "leagueTeamInfoList", [])}
    season = None
    filed, updated = [], []
    for stage, week in raw.weeks("passing"):
        if stage != 1:
            continue                                   # preseason stats aren't kept
        games = raw.get(f"s{stage}_w{week:02d}_schedules", "gameScheduleInfoList", []) or []
        if not games:
            continue
        season = games[0]["seasonIndex"]
        dest = data / "history" / f"season_{season}" / "weekly" / f"stats_week{week + 1:02d}"
        dest.mkdir(parents=True, exist_ok=True)
        fp = fantasy_points(raw, stage, week)
        changed = False
        for kind in STATS:
            out, head = stat_rows(raw, kind, stage, week, players, teams, fp)
            changed |= _write(dest / f"MC_{kind}.csv", out, head)
        changed |= archive_week_stats(raw, dest, stage, week)
        filed.append(week + 1)
        if changed:
            updated.append(week + 1)
    if filed:
        log(f"  stats for season {season}, weeks {filed[0]}-{filed[-1]}" + (f" (new or changed: {', '.join(map(str, updated))})" if updated else " (no changes)"))
    archive_current_week(raw, data, log=log)
    if flags_path:
        Path(flags_path).write_text(json.dumps(flags, indent=1), encoding="utf-8")
    return {"season": season, "weeks": filed, "updated": updated, "week_status": week_status(raw)}
