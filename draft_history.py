"""Every draft class and every player's ratings, kept forever (Side Scripts/Data/league_records/).

    draft_log.csv               one row per league draft pick: who, where, and his ratings the first time he showed
                                up on a roster after the draft (written once, never changed)
    ratings/<edition>_<year>_<stage>.csv
                                every active player's ratings at the start of a season (first run of the new year)
                                and at its end (the last roster before the Super Bowl went final, then frozen)
    ratings/snapshots.json      what's in that folder and when each file was taken

update() runs from publish.py on every import (the scheduled EA sync included), so new classes and new seasons
log themselves. payload() turns it all into the site's drafts.json: every class with a draft-day grade (ratings
and dev vs the slot) that turns into a live grade (production and ratings now vs the slot) as games get played.

    python draft_history.py --backfill    one-time: seed the log from drafts.csv and the old roster saves
"""
import io
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
SIDE = Path(os.environ.get("MADDEN_SIDE_SCRIPTS", HERE.parent / "Side Scripts")).resolve()
DATA = SIDE / "Data"
FOLDER = DATA / "league_records"
RATINGS = FOLDER / "ratings"
DRAFT_LOG = FOLDER / "draft_log.csv"
MANIFEST = RATINGS / "snapshots.json"
PLAYERS = DATA / "MC_players.csv"
CAREERS = FOLDER / "careers.csv"

ID_COLS = ["rosterId", "fullName", "position", "team", "age", "yearsPro", "rookieYear", "draftRound", "draftPick",
           "devTrait", "playerBestOvr", "isFreeAgent"]
LOG_COLS = ["madden", "year", "round", "pick", "rosterId", "name", "position", "team", "age", "dev", "ovr", "captured", "source"]
DEV = {0: "Normal", 1: "Star", 2: "Superstar", 3: "X-Factor"}
DEV_BONUS = {"Normal": 0, "Star": 2, "Superstar": 5, "X-Factor": 8}
PLAYED = 2                    # game status: 2/3 played, 4 tie
PLAYOFF_WEEK = 18             # weekIndex of the wild card round
SB_WEEK = 22                  # weekIndex of the Super Bowl

GROUP = {"QB": "QB", "HB": "RB", "FB": "RB", "WR": "WR", "TE": "TE", "LT": "OL", "LG": "OL", "C": "OL", "RG": "OL",
         "RT": "OL", "LEDGE": "DL", "REDGE": "DL", "LE": "DL", "RE": "DL", "DT": "DL", "MIKE": "LB", "WILL": "LB",
         "SAM": "LB", "LOLB": "LB", "MLB": "LB", "ROLB": "LB", "CB": "DB", "FS": "DB", "SS": "DB", "K": "K", "P": "P"}
# The ratings shown next to each other (at the draft vs now) for each group.
KEYS = {
    "QB": ["throwPower", "throwAccShort", "throwAccMid", "throwAccDeep", "throwOnRun", "throwUnderPressure", "aware", "speed"],
    "RB": ["speed", "accel", "agility", "carry", "breakTackle", "jukeMove", "truck", "catch"],
    "WR": ["speed", "accel", "catch", "cIT", "specCatch", "routeRunShort", "routeRunMed", "routeRunDeep", "release"],
    "TE": ["speed", "catch", "cIT", "routeRunShort", "routeRunMed", "runBlock", "passBlock", "strength"],
    "OL": ["passBlock", "passBlockPower", "passBlockFinesse", "runBlock", "runBlockPower", "runBlockFinesse", "strength", "aware"],
    "DL": ["powerMoves", "finesseMoves", "blockShed", "strength", "speed", "accel", "pursuit", "tackle"],
    "LB": ["speed", "tackle", "hitPower", "pursuit", "playRec", "blockShed", "zoneCover", "manCover"],
    "DB": ["speed", "accel", "manCover", "zoneCover", "press", "playRec", "catch", "tackle"],
    "K": ["kickPower", "kickAcc", "aware"], "P": ["kickPower", "kickAcc", "aware"],
}
ROUND_WEIGHT = {1: 1.5, 2: 1.3, 3: 1.1, 4: 1.0, 5: 0.8, 6: 0.7, 7: 0.6}
PICK_GRADES = [(6, "A+"), (4, "A"), (2.5, "A-"), (1, "B+"), (0, "B"), (-1, "B-"), (-2, "C+"), (-3, "C"), (-4, "C-"), (-6, "D")]
CLASS_CURVE = [(2, "A+"), (5, "A"), (8, "A-"), (12, "B+"), (16, "B"), (20, "B-"), (23, "C+"), (26, "C"), (28, "C-"), (30, "D"), (32, "F")]
FULL_SAMPLE = 17              # games before production counts fully (a season)
PROD_SHARE = {"OL": 0.35}     # how much production can count at most (OL: games played is all we have)
PROD_MAX = 0.7
HIDDEN = "Name hidden"


def say(msg):
    print(msg, flush=True)


def edition():
    sys.path.insert(0, str(SIDE))
    import project  # noqa: F401  (Side Scripts' folders importable)
    import league_records
    return league_records.MADDEN


def tag(madden):
    return re.sub(r"\W", "", str(madden).lower())                  # "Madden 27" -> "madden27"


def rating_cols(df):
    return [c for c in df.columns if c.endswith("Rating")]


def active(players):
    if "isRetired" not in players:
        return players
    return players[pd.to_numeric(players["isRetired"], errors="coerce").fillna(0).astype(int) == 0]


def slim(players):
    """Active players, the columns worth keeping, sorted so the files diff cleanly."""
    p = active(players)
    return p[[c for c in ID_COLS if c in p] + rating_cols(p)].sort_values("rosterId")


# ---------- THE LOG ----------
def manifest():
    try:
        return json.loads(MANIFEST.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []


def snapshot_file(madden, year, stage):
    return RATINGS / f"{tag(madden)}_{int(year)}_{stage}.csv"


def save_snapshot(players, madden, year, stage, note, overwrite=False):
    """Writes the season snapshot; True when the file is new or changed."""
    path = snapshot_file(madden, year, stage)
    if path.exists() and not overwrite:
        return False
    RATINGS.mkdir(parents=True, exist_ok=True)
    text = slim(players).to_csv(index=False, lineterminator="\n")
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    path.write_text(text, encoding="utf-8")
    m = [s for s in manifest() if s["file"] != path.name]
    m.append({"madden": madden, "year": int(year), "stage": stage, "file": path.name,
              "taken": time.strftime("%Y-%m-%d %H:%M"), "note": note})
    m.sort(key=lambda s: (s["madden"], s["year"], s["stage"] != "start"))
    MANIFEST.write_text(json.dumps(m, indent=1), encoding="utf-8")
    return True


def load_log():
    if not DRAFT_LOG.exists():
        return pd.DataFrame(columns=LOG_COLS)
    return pd.read_csv(DRAFT_LOG, low_memory=False)


def save_log(df):
    df = df.sort_values(["madden", "year", "round", "pick"]).reset_index(drop=True)
    for c in ("year", "round", "pick", "rosterId", "age", "ovr"):
        df[c] = pd.to_numeric(df[c], errors="coerce").astype("Int64")
    df.to_csv(DRAFT_LOG, index=False, lineterminator="\n")


def log_row(madden, year, rnd, pick, r, captured, source, ratings=True):
    row = {"madden": madden, "year": int(year), "round": int(rnd), "pick": int(pick),
           "rosterId": int(r["rosterId"]) if pd.notna(r.get("rosterId")) else None, "name": r.get("fullName"),
           "position": r.get("position"), "team": r.get("team"), "age": r.get("age"),
           "dev": DEV.get(int(r["devTrait"]), "Normal") if pd.notna(r.get("devTrait")) else None,
           "ovr": r.get("playerBestOvr"), "captured": captured, "source": source}
    if ratings:
        row.update({c: r[c] for c in r.index if str(c).endswith("Rating")})
    return row


def log_draftees(players, madden, first_year, now_year, captured):
    """Rookies picked in a league draft (rounds 1-7, no pro seasons yet, a class newer than the one the league
    started with) that aren't in the log yet, logged with their ratings as they are right now."""
    p = active(players)
    rook = p[(pd.to_numeric(p["yearsPro"], errors="coerce") == 0) & pd.to_numeric(p["draftRound"], errors="coerce").between(1, 7)
             & (p["rookieYear"] > first_year) & (p["rookieYear"] >= now_year)]
    log = load_log()
    have = set(zip(log["madden"], log["year"].astype(int), log["round"].astype(int), log["pick"].astype(int))) if len(log) else set()
    rows = [log_row(madden, r["rookieYear"], r["draftRound"], r["draftPick"], r, captured, "roster")
            for _, r in rook.iterrows()
            if (madden, int(r["rookieYear"]), int(r["draftRound"]), int(r["draftPick"])) not in have]
    if rows:
        save_log(pd.concat([log, pd.DataFrame(rows)], ignore_index=True))
    return len(rows)


def update(log=say):
    """Called on every publish: today's draftees into the log, and the season's start/end ratings."""
    sys.path.insert(0, str(SIDE))
    import project  # noqa: F401
    import league_records
    import vegas
    madden = league_records.MADDEN
    games = pd.read_csv(vegas.GAMES_FILE, usecols=["seasonIndex", "weekIndex", "status"])
    season = int(games["seasonIndex"].max())
    year, first = int(vegas.season_year(season)), int(vegas.season_year(0))
    players = pd.read_csv(PLAYERS, low_memory=False)
    mine = games[games["seasonIndex"] == season]
    played = mine[mine["status"] >= PLAYED]
    if save_snapshot(players, madden, year, "start", "First roster of the season"):
        log(f"   ratings: saved the start of the {year} season")
    sb_final = bool((played["weekIndex"] == SB_WEEK).any())
    in_playoffs = bool((mine["weekIndex"] >= PLAYOFF_WEEK).any())
    end_path = snapshot_file(madden, year, "end")
    if in_playoffs and not sb_final:                       # keep the last roster before the Super Bowl
        save_snapshot(players, madden, year, "end", "Last roster before the Super Bowl went final", overwrite=True)
    elif sb_final and not end_path.exists():
        save_snapshot(players, madden, year, "end", "First roster after the Super Bowl")
        log(f"   ratings: saved the end of the {year} season")
    n = log_draftees(players, madden, first, year, time.strftime("%Y-%m-%d %H:%M"))
    if n:
        log(f"   draft: logged {n} new pick{'s' if n != 1 else ''} with their draft-day ratings")


# ---------- ONE-TIME BACKFILL ----------
def git_csv(commit, path):
    raw = subprocess.run(["git", "show", f"{commit}:{path}"], cwd=SIDE, capture_output=True).stdout
    return pd.read_csv(io.BytesIO(raw), low_memory=False)


def backfill():
    """Madden 27 so far: the 2027 and 2028 classes from drafts.csv (the Neon draft export), the 2028 class's
    ratings from the first roster saved after that draft, and the season saves as start/end snapshots."""
    madden = "Madden 27"
    teams = pd.read_csv(DATA / "MC_teams.csv")
    abbr = dict(zip(teams["abbrName"], teams["displayName"]))
    s0 = pd.read_csv(DATA / "history" / "season_0" / "MC_players.csv", low_memory=False)
    s1 = pd.read_csv(DATA / "history" / "season_1" / "MC_players.csv", low_memory=False)
    after28 = git_csv("3496579", "Data/MC_players.csv")             # 2026-11-16: the first save after the 2028 draft
    save_snapshot(s0, madden, 2026, "end", "Saved at the end of the 2026 season")
    save_snapshot(s1, madden, 2027, "end", "Saved at the end of the 2027 season")
    save_snapshot(after28, madden, 2028, "start", "First roster saved after the 2028 draft")
    drafts = pd.read_csv(FOLDER / "drafts.csv")
    rows = []
    for year, roster, with_ratings, source in ((2027, s1, False, "drafts.csv"),
                                               (2028, after28, True, "drafts.csv + first roster after the draft")):
        cls = roster[(roster["rookieYear"] == year) & roster["draftRound"].between(1, 7)]
        by_slot = {(int(r.draftRound), int(r.draftPick)): r for _, r in cls.iterrows()}
        for _, d in drafts[(drafts["madden"] == madden) & (drafts["Year"] == year)].iterrows():
            r = by_slot.get((int(d["Round"]), int(d["Pick"])))
            base = r.copy() if r is not None else pd.Series(dtype=object)
            base["fullName"] = d["Player"]
            base["position"] = d["Drafted Position"]
            base["team"] = abbr.get(d["Drafted Team"], d["Drafted Team"])
            base["age"] = d["Drafted Age"]
            base["playerBestOvr"] = d["Drafted OVR"]
            base["devTrait"] = {v: k for k, v in DEV.items()}.get(d["Drafted Dev"])
            rows.append(log_row(madden, year, d["Round"], d["Pick"], base, "", source, ratings=with_ratings))
    log = load_log()
    have = set(zip(log["madden"], log["year"], log["round"], log["pick"])) if len(log) else set()
    rows = [r for r in rows if (r["madden"], r["year"], r["round"], r["pick"]) not in have]
    save_log(pd.concat([log, pd.DataFrame(rows)], ignore_index=True) if len(log) else pd.DataFrame(rows))
    say(f"backfilled {len(rows)} picks; snapshots: {[s['file'] for s in manifest()]}")


# ---------- THE SITE'S drafts.json ----------
def pick_grade(v):
    return next((g for floor, g in PICK_GRADES if v >= floor), "F")


SLOT_WINDOW = 31              # "what his slot usually gets" = the average of the picks around him (about a round)


def vs_slot(overall, values):
    """Each value's distance above what the picks around his slot got, in standard deviations. A rolling average
    (not a fitted curve) so the top picks aren't held to a bar no one can clear."""
    if values.notna().sum() < 10:
        return pd.Series(0.0, index=values.index)
    order = overall.sort_values().index
    expected = values.loc[order].rolling(SLOT_WINDOW, center=True, min_periods=8).mean().reindex(values.index)
    resid = values - expected
    return (resid / max(resid.std(), 1e-6)).clip(-3, 3)


def points(c, grp):
    """A season's production in one number, by position group (fantasy-style weights)."""
    g = lambda k: c[k].fillna(0) if k in c else 0          # noqa: E731
    if grp == "QB":
        return g("pass_yds") / 25 + 4 * g("pass_td") - 2 * g("pass_int") + g("rush_yds") / 10 + 6 * g("rush_td") - 2 * g("fumbles")
    if grp in ("RB", "WR", "TE"):
        return (g("rush_yds") + g("rec_yds")) / 10 + 6 * (g("rush_td") + g("rec_td")) + 0.5 * g("rec") - 2 * g("fumbles")
    if grp in ("DL", "LB", "DB"):
        return (g("tackles") + 4 * g("sacks") + 5 * g("def_int") + 3 * g("ff") + 2 * g("fr") + 1.5 * g("pd")
                + 6 * g("def_td") + 1.5 * g("tfl") + 2 * g("safeties"))
    if grp == "K":
        return 3 * g("fgm") + g("fg50") + g("xpm") - (g("fga") - g("fgm"))
    if grp == "P":
        return g("punt_yds") / 45 + g("in20")
    return g("games")                                       # OL: playing time is all the stats say


def stat_line(t, grp):
    i = lambda k: int(t.get(k, 0) or 0)                     # noqa: E731
    if grp == "QB":
        return f"{i('pass_yds'):,} yds · {i('pass_td')} TD · {i('pass_int')} INT"
    if grp == "RB":
        return f"{i('rush_yds'):,} rush yds · {i('rec_yds'):,} rec yds · {i('rush_td') + i('rec_td')} TD"
    if grp in ("WR", "TE"):
        return f"{i('rec')} rec · {i('rec_yds'):,} yds · {i('rec_td')} TD"
    if grp in ("DL", "LB", "DB"):
        return f"{i('tackles')} tkl · {t.get('sacks', 0) or 0:g} sk · {i('def_int')} INT · {i('pd')} PD"
    if grp == "K":
        return f"{i('fgm')}/{i('fga')} FG · {i('xpm')} XP"
    if grp == "P":
        return f"{i('punts')} punts · {i('in20')} inside 20"
    return f"{i('games')} games"


def pct_rank(s):
    return s.rank(pct=True) * 100


def num(x, d=1):
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    if f != f:
        return None
    return int(round(f)) if abs(f - round(f)) < 1e-9 else round(f, d)


def clean(name):
    s = str(name) if isinstance(name, str) else ""
    return HIDDEN if ("#" in s or "*" in s or not s) else s


def tier(live, rnd):
    if live is None:
        return None
    if live >= 85:
        return "Star"
    if live >= 62:
        return "Starter"
    if live >= 38:
        return "Role player"
    return "Bust" if rnd <= 2 else "Long shot"


def payload():
    log = load_log()
    if not len(log):
        return None
    # The log's rosterId is the pick's id in his draft year only: EA hands it to a rookie once he's gone. So every
    # pick is followed through the permanent id (player_ids.py) into each later roster, snapshot and careers row.
    import player_ids
    look = player_ids.uid_lookup()
    rid_in = {}                                     # (madden, year) -> {uid: that season's rosterId}
    for (m, y, r), u in look.items():
        rid_in.setdefault((m, y), {})[u] = r
    def roster(df):
        df = active(df).copy()
        df["grp"] = df["position"].map(GROUP)
        df["ovr_pct"] = df.groupby("grp")["playerBestOvr"].transform(pct_rank)
        return df.drop_duplicates("rosterId").set_index("rosterId")

    # "Now" for each Madden: the live roster for the edition being played; for an older Madden, the last roster it
    # saved (its final ratings snapshot), since the live file belongs to a different franchise with its own ids.
    current = edition()
    now_year = {m: max(y for mm, y in rid_in if mm == m) for m, _ in rid_in}
    finals = {current: (roster(pd.read_csv(PLAYERS, low_memory=False)), now_year.get(current))}
    for m in set(log["madden"]) - {current}:
        last = sorted((s for s in manifest() if s["madden"] == m and (RATINGS / s["file"]).exists()),
                      key=lambda s: (s["year"], s["stage"] == "end"))
        finals[m] = (roster(pd.read_csv(RATINGS / last[-1]["file"], low_memory=False)), int(last[-1]["year"])) if last else (None, None)
    careers = pd.read_csv(CAREERS) if CAREERS.exists() else pd.DataFrame()
    if len(careers):
        careers["uid"] = [look.get((m, int(y), int(r))) for m, y, r in zip(careers["madden"], careers["year"], careers["rosterId"])]
        careers["grp"] = careers["position"].map(GROUP)
        careers["pts"] = 0.0
        for grp in set(GROUP.values()):
            m = careers["grp"] == grp
            careers.loc[m, "pts"] = points(careers[m], grp)
        careers["pct"] = careers.groupby(["madden", "year", "grp"])["pts"].transform(pct_rank)
    snaps = manifest()
    snap_ovr, snap_rows = {}, {}
    key_cols = sorted({f"{k}Rating" for ks in KEYS.values() for k in ks})
    for s in snaps:
        f = RATINGS / s["file"]
        if f.exists():
            d = pd.read_csv(f, low_memory=False)
            d["uid"] = [look.get((s["madden"], int(s["year"]), int(r))) for r in d["rosterId"]]
            d = d[d["uid"].notna()].drop_duplicates("uid")
            snap_ovr[s["file"]] = dict(zip(d["uid"], d["playerBestOvr"]))
            snap_rows[s["file"]] = d.set_index("uid")[[c for c in key_cols if c in d]]
    classes, all_picks = [], []
    for (madden, year), cls in log.groupby(["madden", "year"], sort=True):
        cls = cls.sort_values(["round", "pick"]).reset_index(drop=True).copy()
        cls["overall"] = np.arange(1, len(cls) + 1)
        cls["grp"] = cls["position"].map(GROUP)
        stages = [s for s in snaps if s["madden"] == madden and s["year"] >= year      # (his first start = draft day)
                  and not (s["year"] == year and s["stage"] == "start")]
        stage_labels = ["Draft"] + [f"{s['year']} {s['stage']}" for s in stages] + ["Now"]
        rows = []
        for _, d in cls.iterrows():
            rid0 = int(d["rosterId"]) if pd.notna(d["rosterId"]) else None
            uid = look.get((madden, int(year), rid0)) if rid0 is not None else None
            now, at = finals.get(madden, (None, None))
            rid = rid_in.get((madden, at), {}).get(uid) if uid and at else None   # his id on that roster, if he's on it
            cur = now.loc[rid] if now is not None and rid is not None and rid in now.index else None
            if isinstance(cur, pd.DataFrame):
                cur = cur.iloc[0]
            grp = d["grp"] if isinstance(d["grp"], str) else (cur["grp"] if cur is not None else None)
            mine = careers[(careers["uid"] == uid) & (careers["madden"] == madden) & (careers["year"] >= year)] \
                if uid and len(careers) else pd.DataFrame()
            games = int(mine["games"].sum()) if len(mine) else 0
            prod = float(np.average(mine["pct"], weights=mine["games"])) if games else None
            totals = mine.drop(columns=["madden", "year", "season_index", "rosterId", "uid", "name", "position", "team", "grp", "pts", "pct"],
                               errors="ignore").sum(numeric_only=True).to_dict() if len(mine) else {}
            rate = float(cur["ovr_pct"]) if cur is not None and pd.notna(cur["ovr_pct"]) else 0.0
            w = min(1.0, games / FULL_SAMPLE) * PROD_SHARE.get(grp, PROD_MAX) if prod is not None else 0.0
            live = w * prod + (1 - w) * rate if prod is not None else rate
            keys = KEYS.get(grp, [])
            had_ratings = any(pd.notna(d.get(f"{k}Rating")) for k in keys)
            base = None                                     # no draft-day ratings: his first season snapshot instead
            if not had_ratings and stages and uid:
                first = snap_rows.get(stages[0]["file"])
                if first is not None and uid in first.index:
                    row = first.loc[uid]
                    row = row.iloc[0] if isinstance(row, pd.DataFrame) else row
                    base = [num(row.get(f"{k}Rating")) for k in keys]
            path = [num(d["ovr"])] + [num(snap_ovr.get(s["file"], {}).get(uid)) if uid else None for s in stages] \
                + [num(cur["playerBestOvr"]) if cur is not None else None]
            dev0 = d["dev"] if isinstance(d["dev"], str) else "Normal"
            status = "Gone" if cur is None else ("FA" if int(cur.get("isFreeAgent", 0) or 0) else "Active")
            rows.append({
                "rnd": int(d["round"]), "pick": int(d["pick"]), "overall": int(d["overall"]), "team": d["team"],
                "now": (cur["team"] if cur is not None and isinstance(cur["team"], str) else None), "status": status,
                # id: his rosterId this season (None once he's gone); uid: the same person forever (links use it)
                "name": clean(d["name"]), "pos": d["position"], "grp": grp, "id": rid, "uid": uid,
                "age0": num(d["age"]), "dev0": dev0, "ovr0": num(d["ovr"]),
                "dev": DEV.get(int(cur["devTrait"]), "Normal") if cur is not None and pd.notna(cur["devTrait"]) else None,
                "ovr": num(cur["playerBestOvr"]) if cur is not None else None,
                "path": path, "g": games, "line": stat_line(totals, grp) if games else None,
                "prod": num(prod, 0), "rate": num(rate, 0), "live": num(live, 0), "w": num(w, 2),
                "r0": [num(d.get(f"{k}Rating")) for k in keys] if had_ratings else base,
                "r": [num(cur.get(f"{k}Rating")) for k in keys] if cur is not None else None,
                "_talent0": float(d["ovr"]) + DEV_BONUS.get(dev0, 0) if pd.notna(d["ovr"]) else np.nan,
            })
        df = pd.DataFrame(rows)
        pos_mean = df.groupby("grp")["_talent0"].transform("mean")
        n = df.groupby("grp")["_talent0"].transform("count")
        adj = (pos_mean - df["_talent0"].mean()) * n / (n + 10)            # K/P and other high-OVR spots evened out
        df["z0"] = vs_slot(df["overall"], df["_talent0"] - adj.fillna(0))
        df["z"] = vs_slot(df["overall"], df["live"].astype(float))
        df["redraft"] = df["live"].rank(ascending=False, method="first").astype(int)
        df["weight"] = df["rnd"].map(ROUND_WEIGHT).fillna(0.6)
        played = int(df["g"].sum())
        picks = []
        for r in df.to_dict("records"):
            r["grade0"], r["grade"] = pick_grade(3 * r["z0"]), pick_grade(3 * r["z"])
            r["tier"] = tier(r["live"], r["rnd"]) if played or r["status"] != "Active" else None   # not before a snap
            r["z0"], r["z"] = num(r["z0"], 2), num(r["z"], 2)
            for k in ("_talent0", "weight"):
                r.pop(k)
            picks.append(r)
        teams = []
        for team, g in df.groupby("team"):
            best = g.loc[g["z"].idxmax()]
            worst = g[g["rnd"] <= 3]
            teams.append({"team": team, "picks": len(g), "score0": float((g["z0"] * g["weight"]).sum()),
                          "score": float((g["z"] * g["weight"]).sum()), "best": clean(best["name"]),
                          "worst": clean(worst.loc[worst["z"].idxmin()]["name"]) if len(worst) else None,
                          "hits": int((g["live"] >= 62).sum()), "ovr0": num(g["ovr0"].mean()), "ovr": num(g["ovr"].mean())})
        for key in ("score0", "score"):
            ranked = sorted(teams, key=lambda t: -t[key])
            for i, t in enumerate(ranked, 1):
                t[key.replace("score", "rank")] = i
                t[key.replace("score", "grade")] = next((gr for last, gr in CLASS_CURVE if i <= last), "F")
        for t in teams:
            t["score0"], t["score"] = num(t["score0"], 2), num(t["score"], 2)
        has_draft = bool(cls[[c for c in cls.columns if c.endswith("Rating")]].notna().any().any()) if any(
            c.endswith("Rating") for c in cls.columns) else False
        classes.append({"key": f"{tag(madden)}-{int(year)}", "madden": madden, "year": int(year),
                        "stages": stage_labels, "ratings": has_draft,
                        "base": "Draft" if has_draft else (stage_labels[1] if len(stage_labels) > 2 else None),
                        "games": played, "picks": picks, "teams": sorted(teams, key=lambda t: t["rank"])})
        for p in picks:
            all_picks.append({**p, "madden": madden, "year": int(year)})
    return tidy({"classes": classes, "keys": KEYS, "allTime": all_time(all_picks)})


def tidy(x):
    """JSON-safe: NaN -> None, numpy numbers -> Python numbers."""
    if isinstance(x, dict):
        return {k: tidy(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [tidy(v) for v in x]
    if isinstance(x, (np.integer,)):
        return int(x)
    if isinstance(x, (float, np.floating)):
        return None if x != x else float(x)
    return x


def all_time(picks):
    df = pd.DataFrame(picks)
    if not len(df):
        return None
    lite = lambda r: {k: r[k] for k in ("madden", "year", "rnd", "pick", "overall", "team", "name", "pos", "id", "uid",  # noqa: E731
                                        "ovr0", "ovr", "live", "z", "grade", "tier", "line")}
    seen = df[df["g"] >= 8]                                     # half a season before anyone's a steal or a bust
    steals = seen[seen["rnd"] >= 2].sort_values("z", ascending=False).head(12)
    busts = df[(df["rnd"] <= 2) & ((df["g"] >= 8) | (df["status"] != "Active"))].sort_values("z").head(12)
    teams = []
    for team, g in df.groupby("team"):
        teams.append({"team": team, "picks": len(g), "classes": int(g["year"].nunique()), "z": num(g["z"].mean(), 2),
                      "hits": int((g["live"] >= 62).sum()), "stars": int((g["live"] >= 85).sum()),
                      "hit": num((g["live"] >= 62).mean() * 100, 0), "gain": num((g["ovr"] - g["ovr0"]).mean())})
    teams.sort(key=lambda t: -(t["z"] or 0))
    rounds = []
    for rnd, g in df.groupby("rnd"):
        rounds.append({"rnd": int(rnd), "picks": len(g), "hit": num((g["live"] >= 62).mean() * 100, 0),
                       "star": num((g["live"] >= 85).mean() * 100, 0), "ovr0": num(g["ovr0"].mean()),
                       "ovr": num(g["ovr"].mean()), "gone": num((g["status"] != "Active").mean() * 100, 0)})
    risers = df[df["ovr"].notna() & df["grp"].notna()]                 # (long snappers' draft OVR isn't comparable)
    risers = risers.assign(gain=risers["ovr"] - risers["ovr0"]).sort_values("gain", ascending=False).head(10)
    return {"steals": [lite(r) for r in steals.to_dict("records")], "busts": [lite(r) for r in busts.to_dict("records")],
            "risers": [{**lite(r), "gain": num(r["gain"])} for r in risers.to_dict("records")],
            "teams": teams, "rounds": rounds}


if __name__ == "__main__":
    if "--backfill" in sys.argv:
        backfill()
    else:
        update()
