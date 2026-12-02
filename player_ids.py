"""Permanent player IDs.

EA's rosterId is only unique inside one season. When a player leaves, EA hands his rosterId to a new rookie the
next year (419 times going into 2028: Derrick Henry's id went to a rookie DT, Cooper Rush's to rookie HB Jahiem
White). So every player gets one `uid` (P000123) for as long as he's in a Madden's franchise, kept in
Side Scripts/Data/league_records/:

A new Madden is a new franchise and everyone in it is a new player: Madden 27's Justin Jefferson and Madden 28's
are two different uids on purpose (their stats start over, and nothing is carried across). uids are never reused.

    player_ids.csv            one row per player per season: uid, madden, year, season_index, rosterId and the
                              identity fields the match used. A uid, once given, never changes or moves.
    player_id_overrides.csv   fixes by hand: madden, year, rosterId, uid (a uid to force, or "new" for a fresh one)
    player_id_review.csv      the calls worth a look, rewritten every run: close matches and near misses

How a season's roster is matched against everyone already known in the SAME Madden (the latest row of each uid):
    name        the same name (case, punctuation, Jr/Sr/II/III ignored) +4; same last name and first initial +2
                (Cam / Cameron); anything else is never a match
    rosterId    the same id, seen the season before +3 (EA keeps it while he stays)
    birthday    the same date +4; a different date vetoes. Dates EA leaves as a placeholder (1973, generated
                rookies) count for nothing
    face        the same presentationId +2 (EA reuses these too, so never enough alone)
    college     the same +1, different -2
    career      yearsPro up by the years between +1; yearsPro going down vetoes (an unsigned free
                agent can sit at 0, frozen, so 0 -> 0 is fine). A different draft round/pick vetoes too
    age         has to have gone up by the years between, give or take one; more than two off vetoes
A match needs 6+ points and a 2-point lead over the next candidate; one uid per player per season. Anyone else is
new. Seasons already in the file keep their uids as long as the person on that rosterId is still the same person.

    python player_ids.py            update from every saved season of the current Madden and print a summary
"""
import os
import re
import sys
import unicodedata
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
SIDE = Path(os.environ.get("MADDEN_SIDE_SCRIPTS", HERE.parent / "Side Scripts")).resolve()
DATA = SIDE / "Data"
FOLDER = DATA / "league_records"
REGISTRY = FOLDER / "player_ids.csv"
OVERRIDES = FOLDER / "player_id_overrides.csv"
REVIEW = FOLDER / "player_id_review.csv"
HISTORY = DATA / "history"
LIVE = DATA / "MC_players.csv"

COLS = ["uid", "madden", "year", "season_index", "rosterId", "name", "position", "born", "college", "presentationId",
        "yearsPro", "age", "draft"]
READ = ["rosterId", "firstName", "lastName", "fullName", "position", "birthYear", "birthMonth", "birthDay", "college",
        "presentationId", "yearsPro", "age", "draftRound", "draftPick"]
PLACEHOLDER_YEARS = {1973}       # EA's stand-in birth year for generated draft-class players
SUFFIX = re.compile(r"\b(jr|sr|ii|iii|iv|v)\b")
MATCH, LEAD = 6, 2               # points needed, and the lead over the next-best candidate
VETO = -100
_cache = {}


def say(msg):
    print(msg, flush=True)


def norm(name):
    s = unicodedata.normalize("NFKD", str(name or "")).encode("ascii", "ignore").decode().lower()
    s = SUFFIX.sub(" ", re.sub(r"[^a-z ]", " ", s.replace("'", "")))
    return " ".join(s.split())


def born(r):
    try:
        y, m, d = int(r["birthYear"]), int(r["birthMonth"]), int(r["birthDay"])
    except (TypeError, ValueError):
        return ""
    return "" if y in PLACEHOLDER_YEARS or not (1950 < y < 2015) else f"{y:04d}-{m:02d}-{d:02d}"


def num(x):
    try:
        return int(x)
    except (TypeError, ValueError):
        return None


def tag_draft(r):
    rnd, pick = num(r.get("draftRound")), num(r.get("draftPick"))
    return f"{rnd}-{pick}" if rnd and 1 <= rnd <= 7 and pick else ""


# ---------- THE SEASONS ----------
def edition():
    sys.path.insert(0, str(SIDE))
    import project  # noqa: F401  (Side Scripts' folders importable)
    import league_records
    return league_records.MADDEN


def season_rosters():
    """{season_index: roster DataFrame} for every saved season of the current Madden, the live export last (it
    replaces the saved copy of the season it belongs to, which is the freshest)."""
    sys.path.insert(0, str(SIDE))
    import project  # noqa: F401
    import vegas
    out = {}
    for f in sorted(HISTORY.glob("season_*/MC_players.csv")):
        out[int(re.sub(r"\D", "", f.parent.name))] = f
    if LIVE.exists():
        games = pd.read_csv(vegas.GAMES_FILE, usecols=["seasonIndex"])
        out[int(games["seasonIndex"].max())] = LIVE
    return {s: (int(vegas.season_year(s)), pd.read_csv(f, usecols=lambda c: c in READ, low_memory=False))
            for s, f in sorted(out.items())}


def identity(df, madden, year, season):
    """The fields a match looks at, one row per player."""
    d = pd.DataFrame({
        "madden": madden, "year": year, "season_index": season, "rosterId": df["rosterId"].astype("int64"),
        "name": df["fullName"].where(df["fullName"].notna(), df["firstName"].fillna("") + " " + df["lastName"].fillna("")),
        "position": df["position"], "born": df.apply(born, axis=1),
        "college": df["college"].fillna("").astype(str).str.strip(),
        "presentationId": pd.to_numeric(df["presentationId"], errors="coerce").astype("Int64"),
        "yearsPro": pd.to_numeric(df["yearsPro"], errors="coerce").astype("Int64"),
        "age": pd.to_numeric(df["age"], errors="coerce").astype("Int64"),
        "draft": df.apply(tag_draft, axis=1),
    })
    return d.drop_duplicates("rosterId", keep="last")


# ---------- MATCHING ----------
def score(r, c):
    """Points for 'row r (this season) is person c (his latest known row)'. VETO when it can't be him."""
    a, b = norm(r["name"]), norm(c["name"])
    if a == b:
        pts = 4
    else:
        aa, bb = a.split(), b.split()
        if aa and bb and aa[-1] == bb[-1] and aa[0][:1] == bb[0][:1]:
            pts = 2
        else:
            return VETO
    if r["madden"] != c["madden"]:
        return VETO                                    # a new Madden is a new franchise: nobody carries over
    same_madden = True
    gap = int(r["year"]) - int(c["year"])
    if gap <= 0:
        return VETO
    if r["born"] and c["born"]:
        if r["born"] != c["born"]:
            return VETO
        pts += 4
    if same_madden and int(r["rosterId"]) == int(c["rosterId"]) and gap == 1:
        pts += 3
    if pd.notna(r["presentationId"]) and pd.notna(c["presentationId"]) and int(r["presentationId"]) == int(c["presentationId"]):
        pts += 2
    if r["college"] and c["college"]:
        pts += 1 if r["college"].lower() == c["college"].lower() else -2
    if pd.notna(r["age"]) and pd.notna(c["age"]):
        off = abs((int(r["age"]) - int(c["age"])) - gap)
        if off > 2:
            return VETO
        pts += 1 if off <= 1 else 0
    if same_madden:
        yp, cp = r["yearsPro"], c["yearsPro"]
        if pd.notna(yp) and pd.notna(cp):
            if int(yp) < int(cp):
                return VETO                            # nobody loses pro seasons (an unsigned free agent can stay at 0)
            if abs(int(yp) - (int(cp) + gap)) <= 1:
                pts += 1
        if r["draft"] and c["draft"] and r["draft"] != c["draft"]:
            return VETO
    return pts


def load(path, cols):
    if path.exists():
        return pd.read_csv(path, dtype={"rosterId": "int64"}, keep_default_na=False, na_values=[""], low_memory=False)
    return pd.DataFrame(columns=cols)


def next_uid(reg):
    nums = reg["uid"].str.extract(r"P(\d+)")[0].dropna().astype(int) if len(reg) else pd.Series(dtype=int)
    n = int(nums.max()) if len(nums) else 0
    while True:
        n += 1
        yield f"P{n:06d}"


def assign(rows, reg, overrides, uids, review):
    """uid for every row of one season (rows: identity frame). reg: everything known so far (other seasons)."""
    madden, year = rows["madden"].iat[0], int(rows["year"].iat[0])
    out = {}
    # 1. hand fixes
    for o in overrides[(overrides["madden"] == madden) & (overrides["year"].astype(int) == year)].itertuples(index=False):
        rid = int(o.rosterId)
        if rid in set(rows["rosterId"]):
            out[rid] = next(uids) if str(o.uid).strip().lower() == "new" else str(o.uid).strip()
    # 2. the same person on the same rosterId as the last time this season was saved
    same = reg[(reg["madden"] == madden) & (reg["year"].astype(int) == year)].set_index("rosterId")
    for r in rows.itertuples(index=False):
        if r.rosterId in out or r.rosterId not in same.index:
            continue
        old = same.loc[r.rosterId]
        if norm(old["name"]) == norm(r.name) and (not old["born"] or not r.born or old["born"] == r.born):
            out[r.rosterId] = old["uid"]
    # 3. everyone else against the latest row of every uid from earlier seasons, best scores first
    earlier = reg[(reg["madden"] == madden) & (reg["year"].astype(int) < year)]      # this Madden only
    latest = earlier.sort_values(["year", "season_index"]).drop_duplicates("uid", keep="last")
    taken = set(out.values())
    latest = latest[~latest["uid"].isin(taken)]
    by_last = {}
    for c in latest.to_dict("records"):
        parts = norm(c["name"]).split()
        if parts:
            by_last.setdefault(parts[-1], []).append(c)
    cands = []
    for r in rows.to_dict("records"):
        if r["rosterId"] in out:
            continue
        parts = norm(r["name"]).split()
        scored = sorted(((score(r, c), c["uid"]) for c in by_last.get(parts[-1] if parts else "", [])), reverse=True)
        scored = [s for s in scored if s[0] > VETO]
        if not scored:
            continue
        best, second = scored[0], (scored[1][0] if len(scored) > 1 else 0)
        if best[0] >= MATCH and best[0] - second >= LEAD:
            cands.append((best[0], r, best[1], second))
        elif best[0] >= 4:
            review.append({"madden": madden, "year": year, "rosterId": r["rosterId"], "name": r["name"], "call": "new player",
                           "candidate": best[1], "score": best[0], "next": second,
                           "why": "close to a known player but not enough to be sure"})
    for pts, r, uid, second in sorted(cands, key=lambda x: -x[0]):
        if uid in taken or r["rosterId"] in out:
            continue
        out[r["rosterId"]] = uid
        taken.add(uid)
        if pts < 9 or pts - second < 4:
            review.append({"madden": madden, "year": year, "rosterId": r["rosterId"], "name": r["name"], "call": "matched",
                           "candidate": uid, "score": pts, "next": second, "why": "matched on a thin margin"})
    # 4. new people
    for r in rows.itertuples(index=False):
        if r.rosterId not in out:
            out[r.rosterId] = next(uids)
    return out


def update(log=say, write=True):
    """Bring the registry up to date with every saved season of the current Madden. Returns the registry."""
    madden = edition()
    reg = load(REGISTRY, COLS)
    overrides = load(OVERRIDES, ["madden", "year", "rosterId", "uid"])
    uids = next_uid(reg)
    review, new_total = [], 0
    for season, (year, df) in season_rosters().items():
        rows = identity(df, madden, year, season)
        others = reg[~((reg["madden"] == madden) & (reg["year"].astype(int) == year))]
        before = reg[(reg["madden"] == madden) & (reg["year"].astype(int) == year)]
        got = assign(rows, reg, overrides, uids, review)
        rows = rows.assign(uid=rows["rosterId"].map(got))
        known = set(others["uid"]) | set(before["uid"])
        new_total += int((~rows["uid"].isin(known)).sum())
        reg = pd.concat([others, rows[COLS]], ignore_index=True)
    reg = reg.sort_values(["madden", "year", "rosterId"], kind="mergesort").reset_index(drop=True)
    dup = reg.duplicated(["madden", "year", "uid"], keep=False)
    if dup.any():                                      # can't happen through assign(); an override could do it
        raise ValueError(f"player_ids: one uid on two players in the same season: {reg[dup].head(6).to_dict('records')}")
    if write:
        FOLDER.mkdir(parents=True, exist_ok=True)
        reg[COLS].to_csv(REGISTRY, index=False, lineterminator="\n")
        pd.DataFrame(review, columns=["madden", "year", "rosterId", "name", "call", "candidate", "score", "next", "why"]) \
            .to_csv(REVIEW, index=False, lineterminator="\n")
        if not OVERRIDES.exists():
            pd.DataFrame(columns=["madden", "year", "rosterId", "uid"]).to_csv(OVERRIDES, index=False, lineterminator="\n")
    _cache["reg"] = reg[COLS].reset_index(drop=True)          # lookups in this run see the fresh ids
    if new_total:
        log(f"   player ids: {new_total} new player{'s' if new_total != 1 else ''}"
            + (f", {len(review)} call{'s' if len(review) != 1 else ''} to look over in player_id_review.csv" if review else ""))
    return reg


# ---------- LOOKUPS ----------
def registry():
    if "reg" not in _cache:
        _cache["reg"] = load(REGISTRY, COLS)
    return _cache["reg"]


def uid_map(year, madden=None):
    """{rosterId: uid} for one season (by calendar year) of a Madden (the current one by default)."""
    reg = registry()
    madden = madden or edition()
    s = reg[(reg["madden"] == madden) & (reg["year"].astype(int) == int(year))]
    return dict(zip(s["rosterId"].astype(int), s["uid"]))


def uid_lookup():
    """{(madden, year, rosterId): uid} for every season ever saved."""
    reg = registry()
    return {(m, int(y), int(r)): u for m, y, r, u in zip(reg["madden"], reg["year"], reg["rosterId"], reg["uid"])}


if __name__ == "__main__":
    os.chdir(SIDE)                                     # vegas reads its files relative to Side Scripts
    reg = update()
    print(f"{reg['uid'].nunique()} players across {len(reg)} player-seasons")
    for (m, y), g in reg.groupby(["madden", "year"]):
        print(f"  {m} {y}: {len(g)} players")
