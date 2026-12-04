"""Build the Draft page's scouting data from a Madden draft-class export.

    python draft_class.py                                   the newest class in Draft Class Scout/classes
    python draft_class.py "path/to/CLASS-draft-class.csv"   a specific export
    python draft_class.py --year 2030 ...                   say which draft it is (default: next season's)

It writes app/public/data/<m27>/draftclass_<year>.json (and its reports, draftreports_<year>.json) and lists it in app/public/data/draftclasses.json (the newest
class is the one the Draft page opens). Commit and push those files to publish them; nothing else runs this.

The CSV carries every hidden rating. What goes OUT is only what a scout would publish:
  - a prospect grade and board rank from a scouts' blend (the file's own rank, athleticism, skill, age, position
    value and a scout's lean), deliberately not a readout of the overall
  - letter grades per trait and combine numbers, each with a small bounded wobble
  - scouting tags and their wording (Draft Class Scout/traits.py)
  - an invented college career (stats by archetype and school, honors), teammates (fellow prospects, and real league
    players from the same school and years), ceiling and floor comparisons
  - team needs worked out from the real league rosters, the draft order (worst record first) and each prospect's
    best team fits
  - the written scouting reports (draft_reports.py writes draftreports_<year>.json beside the class)
No overall, dev trait or raw rating is written. Everything invented is seeded by the player's name, so a rebuild
gives the same careers, schools and wobbles.
"""
import csv
import hashlib
import json
import math
import random
import statistics as st
import sys
from pathlib import Path

import edition  # noqa: E402  (which Madden the league is on: the folder the file goes in)

HERE = Path(__file__).resolve().parent
SITE = HERE
SCOUT = SITE.parent / "Draft Class Scout"
sys.path.insert(0, str(SCOUT))
import traits as trait_engine  # noqa: E402  (Draft Class Scout/traits.py: the scouting-tag rules)

DATA = SITE / "app" / "public" / "data"
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
_index = json.loads((DATA / "index.json").read_text(encoding="utf-8"))
_now = next(s for s in _index["seasons"] if s["season"] == _index["current"])       # the season being played
LEAGUE = DATA / _now["dir"]                                                         # its rosters -> team needs
CLASS_YEAR = int(sys.argv[sys.argv.index("--year") + 1]) if "--year" in sys.argv else _now["year"] + 1
TAG = edition.tag()                                                                 # "m27"
DRAFT_KEY = f"{TAG}-{CLASS_YEAR}"                                                         # the draft's id everywhere
OUT = DATA / TAG / f"draftclass_{CLASS_YEAR}.json"
CLASSES = DATA / "draftclasses.json"


def find_csv():
    if ARGS:
        return Path(ARGS[0])
    found = sorted((SCOUT / "classes").glob("*/*-draft-class.csv"), key=lambda p: p.stat().st_mtime)
    if not found:
        sys.exit(f"No draft-class CSV given, and none found in {SCOUT / 'classes'}.")
    return found[-1]


CSV = find_csv()

FAMILY = {"QB": "QB", "HB": "HB", "FB": "FB", "WR": "WR", "TE": "TE", "LT": "OT", "RT": "OT", "LG": "IOL", "C": "IOL",
          "RG": "IOL", "LE": "DE", "RE": "DE", "DT": "DT", "LOLB": "LB", "MLB": "LB", "ROLB": "LB", "CB": "CB",
          "FS": "S", "SS": "S", "K": "K", "P": "P", "LS": "LS"}
# what a team "needs": the draft position family -> the roster group it fills
NEED_GROUP = {"QB": "QB", "HB": "RB", "FB": "RB", "WR": "WR", "TE": "TE", "OT": "OT", "IOL": "IOL", "DE": "EDGE",
              "DT": "DT", "LB": "LB", "CB": "CB", "S": "S", "K": "K", "P": "P", "LS": None}
LEAGUE_GROUP = {"QB": "QB", "HB": "RB", "FB": "RB", "WR": "WR", "TE": "TE", "LT": "OT", "RT": "OT", "LG": "IOL", "C": "IOL",
                "RG": "IOL", "LEDGE": "EDGE", "REDGE": "EDGE", "LE": "EDGE", "RE": "EDGE", "DT": "DT", "MIKE": "LB",
                "WILL": "LB", "SAM": "LB", "LOLB": "LB", "MLB": "LB", "ROLB": "LB", "CB": "CB", "FS": "S", "SS": "S",
                "K": "K", "P": "P"}
STARTERS = {"QB": 1, "RB": 1, "WR": 3, "TE": 1, "OT": 2, "IOL": 3, "EDGE": 2, "DT": 2, "LB": 2, "CB": 3, "S": 2, "K": 1, "P": 1}
GROUP_NAME = {"QB": "quarterback", "RB": "running back", "WR": "receiver", "TE": "tight end", "OT": "tackle",
              "IOL": "interior line", "EDGE": "edge rusher", "DT": "defensive tackle", "LB": "linebacker", "CB": "cornerback",
              "S": "safety", "K": "kicker", "P": "punter"}
POS_LABEL = {"DE": "EDGE", "HB": "RB"}
POS_WORD = {"QB": "quarterback", "HB": "running back", "FB": "fullback", "WR": "receiver", "TE": "tight end", "OT": "offensive tackle",
            "IOL": "interior lineman", "DE": "edge rusher", "DT": "defensive tackle", "LB": "linebacker", "CB": "cornerback", "S": "safety",
            "K": "kicker", "P": "punter", "LS": "long snapper"}
STARTING = {"QB": "Starting quarterback ranks", "RB": "Starting running back ranks", "WR": "Starting receivers rank",
            "TE": "Starting tight end ranks", "OT": "Starting tackles rank", "IOL": "Starting interior linemen rank",
            "EDGE": "Starting edge rushers rank", "DT": "Starting defensive tackles rank", "LB": "Starting linebackers rank",
            "CB": "Starting cornerbacks rank", "S": "Starting safeties rank", "K": "Kicker ranks", "P": "Punter ranks"}

# position families' key ratings (for comps and "well-rounded"), the same lists Draft Class Scout uses
ATH = ["Speed", "Acceleration", "Agility", "ChangeOfDirection", "Jumping"]
KEY = {
    "QB": ["Speed", "Acceleration", "Agility", "Strength", "Awareness", "ThrowPower", "ThrowAccuracyShort", "ThrowAccuracyMid", "ThrowAccuracyDeep", "ThrowOnTheRun", "ThrowUnderPressure", "PlayAction", "BreakSack"],
    "HB": ["Speed", "Acceleration", "Agility", "ChangeOfDirection", "Strength", "Awareness", "Carrying", "BCVision", "BreakTackle", "Trucking", "StiffArm", "SpinMove", "JukeMove", "Catching"],
    "WR": ["Speed", "Acceleration", "Agility", "Jumping", "Strength", "Awareness", "Catching", "CatchInTraffic", "SpectacularCatch", "ShortRouteRunning", "MediumRouteRunning", "DeepRouteRunning", "Release"],
    "TE": ["Speed", "Acceleration", "Strength", "Awareness", "Catching", "CatchInTraffic", "SpectacularCatch", "ShortRouteRunning", "MediumRouteRunning", "Release", "RunBlock", "PassBlock", "ImpactBlocking"],
    "OT": ["Speed", "Acceleration", "Agility", "Strength", "Awareness", "PassBlock", "PassBlockPower", "PassBlockFinesse", "RunBlock", "RunBlockPower", "RunBlockFinesse", "ImpactBlocking"],
    "DE": ["Speed", "Acceleration", "Agility", "Strength", "Awareness", "Tackle", "HitPower", "Pursuit", "BlockShedding", "PowerMoves", "FinesseMoves", "PlayRecognition"],
    "LB": ["Speed", "Acceleration", "Agility", "Strength", "Awareness", "Tackle", "HitPower", "Pursuit", "BlockShedding", "PlayRecognition", "ManCoverage", "ZoneCoverage"],
    "CB": ["Speed", "Acceleration", "Agility", "ChangeOfDirection", "Jumping", "Strength", "Awareness", "PlayRecognition", "ManCoverage", "ZoneCoverage", "Press", "Tackle"],
    "S": ["Speed", "Acceleration", "Agility", "Jumping", "Strength", "Awareness", "PlayRecognition", "ManCoverage", "ZoneCoverage", "Tackle", "HitPower", "Pursuit"],
    "K": ["KickPower", "KickAccuracy", "Awareness"],
    "LS": ["Awareness", "Strength"],
    "FB": ["Speed", "Acceleration", "Strength", "Awareness", "Carrying", "Catching", "LeadBlock", "ImpactBlocking", "RunBlock", "RunBlockPower", "PassBlock"],
}
KEY["IOL"], KEY["DT"], KEY["P"] = KEY["OT"], KEY["DE"], KEY["K"]

# letter-graded traits by family: (label, ratings averaged)
GRADES = {
    "QB": [("Arm strength", ["ThrowPower"]), ("Short accuracy", ["ThrowAccuracyShort"]), ("Intermediate accuracy", ["ThrowAccuracyMid"]), ("Deep ball", ["ThrowAccuracyDeep"]), ("Pocket poise", ["ThrowUnderPressure", "BreakSack"]), ("Throwing on the move", ["ThrowOnTheRun"]), ("Mobility", ["Speed", "Acceleration", "Agility"]), ("Football IQ", ["Awareness", "PlayAction"])],
    "HB": [("Vision", ["BCVision"]), ("Burst", ["Acceleration", "Speed"]), ("Elusiveness", ["JukeMove", "SpinMove", "ChangeOfDirection"]), ("Power", ["Trucking", "BreakTackle", "StiffArm"]), ("Ball security", ["Carrying"]), ("Receiving", ["Catching", "ShortRouteRunning"]), ("Pass protection", ["PassBlock"]), ("Football IQ", ["Awareness"])],
    "FB": [("Lead blocking", ["LeadBlock", "ImpactBlocking"]), ("Power", ["Trucking", "Strength"]), ("Hands", ["Catching"]), ("Ball security", ["Carrying"]), ("Football IQ", ["Awareness"])],
    "WR": [("Release", ["Release"]), ("Short routes", ["ShortRouteRunning"]), ("Intermediate routes", ["MediumRouteRunning"]), ("Deep routes", ["DeepRouteRunning"]), ("Hands", ["Catching"]), ("Contested catches", ["CatchInTraffic", "SpectacularCatch"]), ("Long speed", ["Speed"]), ("After the catch", ["Agility", "ChangeOfDirection", "BreakTackle"])],
    "TE": [("Hands", ["Catching"]), ("Route running", ["ShortRouteRunning", "MediumRouteRunning"]), ("Contested catches", ["CatchInTraffic", "SpectacularCatch"]), ("Release", ["Release"]), ("Run blocking", ["RunBlock", "ImpactBlocking"]), ("Pass protection", ["PassBlock"]), ("Speed", ["Speed", "Acceleration"]), ("Football IQ", ["Awareness"])],
    "OT": [("Pass sets", ["PassBlock"]), ("Anchor", ["PassBlockPower", "Strength"]), ("Footwork vs speed", ["PassBlockFinesse", "Agility"]), ("Run blocking", ["RunBlock"]), ("Drive power", ["RunBlockPower", "ImpactBlocking"]), ("Reach and pull", ["RunBlockFinesse", "Acceleration"]), ("Football IQ", ["Awareness"])],
    "DE": [("Get-off", ["Acceleration"]), ("Bend and speed", ["Speed", "Agility"]), ("Finesse rush", ["FinesseMoves"]), ("Power rush", ["PowerMoves", "Strength"]), ("Block shedding", ["BlockShedding"]), ("Tackling", ["Tackle", "HitPower"]), ("Pursuit", ["Pursuit"]), ("Instincts", ["PlayRecognition", "Awareness"])],
    "LB": [("Instincts", ["PlayRecognition", "Awareness"]), ("Range", ["Speed", "Pursuit"]), ("Tackling", ["Tackle"]), ("Hitting", ["HitPower"]), ("Shedding blocks", ["BlockShedding"]), ("Man coverage", ["ManCoverage"]), ("Zone coverage", ["ZoneCoverage"]), ("Blitzing", ["PowerMoves", "FinesseMoves"])],
    "CB": [("Man coverage", ["ManCoverage"]), ("Zone coverage", ["ZoneCoverage"]), ("Press", ["Press"]), ("Speed", ["Speed"]), ("Hips and change of direction", ["Agility", "ChangeOfDirection"]), ("Ball skills", ["Catching", "Jumping"]), ("Instincts", ["PlayRecognition", "Awareness"]), ("Tackling", ["Tackle"])],
    "S": [("Range", ["Speed", "Pursuit"]), ("Zone coverage", ["ZoneCoverage"]), ("Man coverage", ["ManCoverage"]), ("Ball skills", ["Catching", "Jumping"]), ("Tackling", ["Tackle"]), ("Hitting", ["HitPower"]), ("Run support", ["BlockShedding", "PlayRecognition"]), ("Instincts", ["Awareness"])],
    "K": [("Leg strength", ["KickPower"]), ("Accuracy", ["KickAccuracy"]), ("Composure", ["Awareness"])],
    "LS": [("Snapping", ["Awareness"]), ("Strength", ["Strength"]), ("Coverage", ["Speed", "Tackle"])],
}
GRADES["IOL"], GRADES["DT"], GRADES["P"] = GRADES["OT"], GRADES["DE"], GRADES["K"]

CONF = {
    "SEC": ["Alabama", "Georgia", "LSU", "Texas", "Florida", "Oklahoma", "Tennessee", "Texas A&M", "Ole Miss", "South Carolina", "Auburn", "Kentucky", "Missouri", "Arkansas", "Mississippi State", "Vanderbilt"],
    "Big Ten": ["Ohio State", "Michigan", "Penn State", "Oregon", "Washington", "Iowa", "Indiana", "USC", "Illinois", "Wisconsin", "UCLA", "Nebraska", "Minnesota", "Maryland", "Michigan State", "Rutgers", "Northwestern", "Purdue"],
    "ACC": ["Miami", "Clemson", "Florida State", "Louisville", "SMU", "Stanford", "Virginia Tech", "Duke", "Boston College", "N.C. State", "Pittsburgh", "North Carolina", "Wake Forest", "California", "Georgia Tech", "Virginia", "Syracuse"],
    "Big 12": ["Texas Tech", "BYU", "Utah", "TCU", "Kansas State", "Cincinnati", "Houston", "Oklahoma State", "Iowa State", "Arizona State", "Colorado", "Kansas", "West Virginia", "Arizona", "Baylor", "UCF"],
    "Independent": ["Notre Dame"],
}
CONF_OF = {s: c for c, ss in CONF.items() for s in ss}
POWER = list(CONF_OF)


def seeded(*parts):
    return random.Random(int(hashlib.md5("|".join(map(str, parts)).encode()).hexdigest()[:12], 16))


def ht(i):
    return "%d'%d\"" % divmod(int(i), 12)


def main():
    rows = list(csv.DictReader(open(CSV, encoding="utf-8-sig")))
    def num(v):
        try:
            return float(v)
        except (TypeError, ValueError):                # blanks, and "UDFA" in the Round column
            return None
    P = []
    for i, r in enumerate(rows):
        p = {k: (num(v) if k not in ("FirstName", "LastName", "Position", "Archetype", "Height", "DevTrait") else v) for k, v in r.items()}
        p.update(id=i, pos=r["Position"], fam=FAMILY[r["Position"]], age=int(p["Age"]), ht=int(p["HeightInches"]), wt=int(p["Weight"]),
                 name=f'{r["FirstName"]} {r["LastName"]}'.strip())
        P.append(p)
    rkeys = [k for k in rows[0] if k not in ("Rank", "Round", "Pick", "FirstName", "LastName", "Position", "Archetype", "Age", "Height",
                                             "HeightInches", "Weight", "DevTrait")]
    fams = {}
    for p in P:
        fams.setdefault(p["fam"], []).append(p)
    stats = {}
    for f, ps in fams.items():
        stats[f] = {}
        for k in rkeys + ["ht", "wt"]:
            vals = [p[k] for p in ps]
            stats[f][k] = (st.mean(vals), max(st.pstdev(vals), 2.0 if k != "ht" else 1.0), sorted(vals))
    z = lambda f, k, v: (v - stats[f][k][0]) / stats[f][k][1]
    pct = lambda f, k, v: round(100 * (sum(x < v for x in stats[f][k][2]) + .5 * sum(x == v for x in stats[f][k][2])) / len(stats[f][k][2]))
    for p in P:
        p["pct_ovr"] = pct(p["fam"], "Overall", p["Overall"])

    # ---- scouting tags (Draft Class Scout's rules)
    defs, tagged = trait_engine.evaluate(P, z, {f: len(v) for f, v in fams.items()}, 15, KEY)
    tdef = {d["id"]: d for d in defs}
    hide = {"bluechip", "sleeper", "rawathlete", "polished"}            # these read straight off the hidden overall

    # ---- the grade scale (from the class's board rank) and the prospects
    marks = [(1, 7.05), (5, 6.88), (12, 6.7), (32, 6.42), (64, 6.22), (100, 6.05), (160, 5.85), (224, 5.65), (300, 5.45), (400, 5.2)]

    def scale(rank):
        for (r1, g1), (r2, g2) in zip(marks, marks[1:]):
            if rank <= r2:
                return round(g1 + (g2 - g1) * (rank - r1) / (r2 - r1), 2)
        return 5.2

    def letter(zv):
        for cut, l in ((1.6, "A+"), (1.1, "A"), (.7, "A−"), (.35, "B+"), (0, "B"), (-.35, "B−"), (-.7, "C+"), (-1.1, "C"), (-1.6, "C−")):
            if zv >= cut:
                return l
        return "D"

    # ---- the scouts' board. The class file's own Rank follows the hidden overall closely, so the public board is
    # re-made from several things a scout weighs, plus a scout's own lean (noise), and then re-ranked. Everything
    # downstream (grade, projection, careers, fits) uses this public rank, never the overall or the dev trait.
    VALUE = {"QB": .45, "DE": .3, "OT": .25, "CB": .2, "WR": .15, "DT": .1, "IOL": 0, "TE": -.05, "LB": -.1, "S": -.1,
             "HB": -.15, "FB": -.7, "K": -.9, "P": -.95, "LS": -1.1}
    n_all = len(P)
    for p in P:
        sr = seeded("scout", p["name"])
        board = 1.6 - 3.2 * (p["Rank"] - 1) / (n_all - 1)                   # the file's board, +1.6 .. -1.6
        athl = sum(z(p["fam"], k, p[k]) for k in ATH) / len(ATH)
        skill = sum(z(p["fam"], k, p[k]) for k in KEY[p["fam"]]) / len(KEY[p["fam"]])
        young = (22.2 - p["age"]) * .25
        p["scout"] = (.42 * board + .22 * athl + .16 * skill + young + VALUE.get(p["fam"], 0)
                      + sr.gauss(0, .55) + (sr.choice([-1, 1]) * .9 if sr.random() < .1 else 0))   # ~10% big riser/faller
    for i, p in enumerate(sorted(P, key=lambda x: -x["scout"])):
        p["fileRank"], p["Rank"] = p["Rank"], i + 1
    # trait letter grades get a scout's eye too: a little noise, so a letter can't be turned back into a rating
    # Bounded: at most 0.3 of a standard deviation either way (a letter band is 0.35-0.5 wide), so a grade can move
    # one step at most and the player's best and worst traits stay where they are.
    gnoise = lambda p, lab: seeded("grade", p["name"], lab).triangular(-.3, .3, 0)

    # ---- league rosters: colleges for teammates, and each team's needs
    league = json.loads((LEAGUE / "league.json").read_text(encoding="utf-8"))
    roster = json.loads((LEAGUE / "players.json").read_text(encoding="utf-8"))
    teams = [t["name"] for t in league["teams"]]
    rec = {t: [0, 0] for t in teams}
    for g in league["games"]:
        if g.get("hs") is None or g.get("playoff") or g["hs"] == g["as"]:
            continue
        w, l = (g["home"], g["away"]) if g["hs"] > g["as"] else (g["away"], g["home"])
        rec[w][0] += 1
        rec[l][1] += 1
    tovr = {t["name"]: t.get("ovr") or 0 for t in league["teams"]}
    order = sorted(teams, key=lambda t: (rec[t][0] - rec[t][1], tovr[t]))
    slots = [{"slot": r * 32 + i + 1, "round": r + 1, "team": t} for r in range(7) for i, t in enumerate(order)]

    groups = {t: {} for t in teams}
    for q in roster:
        g = LEAGUE_GROUP.get(q.get("pos"))
        if g and q.get("team") in groups:
            groups[q["team"]].setdefault(g, []).append(q)
    starter_avg, needs = {}, {t: {} for t in teams}
    for g, n in STARTERS.items():
        vals = {}
        for t in teams:
            ps = sorted(groups[t].get(g, []), key=lambda q: -(q.get("ovr") or 0))[:n]
            vals[t] = st.mean([q.get("ovr") or 0 for q in ps]) if ps else 40
        rank = {t: i + 1 for i, t in enumerate(sorted(teams, key=lambda t: -vals[t]))}
        lo, hi = min(vals.values()), max(vals.values())
        for t in teams:
            ps = sorted(groups[t].get(g, []), key=lambda q: -(q.get("ovr") or 0))
            start = ps[:n]
            old = [q for q in start if (q.get("age") or 0) >= (30 if g not in ("QB", "K", "P") else 35)]
            ending = [q for q in start if (q.get("left") if q.get("left") is not None else 9) <= 1]
            thin = len(ps) < n + 1
            score = (hi - vals[t]) / max(hi - lo, 1) * 70 + 12 * len(old) / n + 10 * len(ending) / n + (8 if thin else 0)
            if g in ("K", "P"):
                score *= .45
            why = [f"{STARTING[g]} {rank[t]}{'st' if rank[t] % 10 == 1 and rank[t] != 11 else 'nd' if rank[t] % 10 == 2 and rank[t] != 12 else 'rd' if rank[t] % 10 == 3 and rank[t] != 13 else 'th'} of 32"]
            for q in old[:1]:
                why.append(f"{q['name']} is {q['age']}")
            for q in ending[:1]:
                if q not in old[:1]:
                    why.append(f"{q['name']}'s contract runs out after this season")
            if thin:
                why.append("No real depth behind the starters")
            needs[t][g] = {"score": round(min(100, score)), "why": why, "starters": [[q["name"], q.get("pos")] for q in start]}

    def need_label(s):
        return "Big need" if s >= 55 else "Need" if s >= 35 else "Some need" if s >= 20 else "Set"

    team_out = []
    for t in teams:
        top = sorted(((g, v) for g, v in needs[t].items()), key=lambda gv: -gv[1]["score"])
        team_out.append({"team": t, "rec": rec[t], "picks": [s["slot"] for s in slots if s["team"] == t],
                         "needs": [{"group": g, "score": v["score"], "label": need_label(v["score"]), "why": v["why"], "starters": v["starters"]} for g, v in top]})

    # ---- schools: the league's own colleges (so former teammates are real), better prospects from bigger programs
    college_count = {}
    for q in roster:
        if q.get("college"):
            college_count[q["college"]] = college_count.get(q["college"], 0) + 1
    by_weight = sorted(college_count, key=lambda c: -college_count[c])
    top_programs = [c for c in by_weight if c in CONF_OF][:24]

    def school_for(p):
        rng = seeded("school", p["name"], p["pos"])
        rank = p["Rank"]
        if rank <= 40 or rng.random() < max(.25, .85 - rank / 450):
            pool = top_programs if rank <= 120 and rng.random() < .75 else [c for c in by_weight if c in CONF_OF]
        else:
            pool = by_weight
        weights = [college_count[c] ** (1.2 if rank <= 120 else .7) for c in pool]
        return rng.choices(pool, weights)[0]

    HOMES = ["Houston, TX", "Dallas, TX", "Atlanta, GA", "Miami, FL", "Tampa, FL", "Jacksonville, FL", "New Orleans, LA", "Baton Rouge, LA",
             "Birmingham, AL", "Mobile, AL", "Memphis, TN", "Nashville, TN", "Charlotte, NC", "Columbia, SC", "Columbus, OH", "Cleveland, OH",
             "Cincinnati, OH", "Detroit, MI", "Chicago, IL", "Pittsburgh, PA", "Philadelphia, PA", "Baltimore, MD", "Washington, D.C.",
             "Newark, NJ", "Los Angeles, CA", "Long Beach, CA", "Sacramento, CA", "Phoenix, AZ", "Las Vegas, NV", "Seattle, WA",
             "Kansas City, MO", "St. Louis, MO", "Oklahoma City, OK", "Little Rock, AR", "Jackson, MS", "Savannah, GA", "Orlando, FL"]

    # ---- invented college careers, by position family and archetype
    def zf(p, keys):
        return sum(z(p["fam"], k, p[k]) for k in keys) / len(keys)

    def seasons_for(p, rng):
        n = min(5, max(2, p["age"] - 18 + (1 if rng.random() < .25 else 0) - (1 if p["age"] == 21 else 0)))
        first = CLASS_YEAR - n
        start_year = n - (1 if p["Rank"] <= 60 else 2 if p["Rank"] <= 200 else 3) + (1 if rng.random() < .2 else 0)
        return [(first + i, i >= max(0, start_year) or i == n - 1, i == n - 1) for i in range(n)]

    def career(p, school):
        rng = seeded("career", p["name"], school)
        f, arch = p["fam"], p["Archetype"]
        q = max(.35, min(1.25, 1 + (scale(p["Rank"]) - 6.0) * .55))   # better prospects put up bigger numbers
        conf_boost = 1.0 if school in CONF_OF else 1.12               # smaller conferences: bigger numbers
        out = []
        for year, starter, last in seasons_for(p, rng):
            k = (q * (1.08 if last else 1.0) if starter else .25 + rng.random() * .2) * conf_boost
            n = lambda base, sd=.18: max(0, base * k * (1 + rng.gauss(0, sd)))
            gp = rng.randint(11, 14) if starter else rng.randint(6, 12)
            s = {"year": year, "gp": gp, "gs": gp if starter else rng.randint(0, 3)}
            if f == "QB":
                scr = "Scrambler" in arch or "Improviser" in arch
                att = round(n(370))
                cmp_pct = min(.74, max(.52, .615 + zf(p, ["ThrowAccuracyShort", "ThrowAccuracyMid"]) * .028 + (.012 if last else 0)))
                ypa = 7.6 + zf(p, ["ThrowAccuracyDeep", "ThrowPower"]) * .55 + rng.gauss(0, .45)
                s.update(cmp=round(att * cmp_pct), att=att, yds=round(att * ypa), td=round(att * (.055 + zf(p, ["Awareness"]) * .006) * (1 + rng.gauss(0, .15))),
                         int=max(0, round(att * (.022 - zf(p, ["Awareness", "ThrowUnderPressure"]) * .004) * (1 + rng.gauss(0, .3)))),
                         ratt=round(n(95 if scr else 55)), ryds=round(n(560 if scr else 140, .35)), rtd=round(n(7 if scr else 2, .5)))
            elif f in ("HB", "FB"):
                fb = f == "FB"
                att = round(n(25 if fb else 205))
                ypc = (3.6 if fb else 5.4) + zf(p, ["BCVision", "Speed", "BreakTackle"]) * .45 + rng.gauss(0, .35)
                rec_ = round(n(10 if fb else (38 if "Receiving" in arch else 20)))
                s.update(att=att, yds=round(att * ypc), td=round(att * (.07 if not fb else .09) * (1 + rng.gauss(0, .2))), long=min(99, round(28 + rng.random() * 55 * (1 if not fb else .3))),
                         rec=rec_, ryds=round(rec_ * (8.5 + rng.gauss(0, 1.2))), rtd=round(n(2 if not fb else 1, .6)), fum=max(0, round(2 - zf(p, ["Carrying"]) + rng.gauss(0, 1))))
            elif f in ("WR", "TE"):
                deep = "Deep" in arch or "Vertical" in arch
                rec_ = round(n((60 if f == "WR" else 40) * (1.12 if "Slot" in arch or "Possession" in arch else 1)))
                ypr = (15.8 if deep else 13.0 if f == "WR" else 11.8) + zf(p, ["Speed", "DeepRouteRunning"]) * .6 + rng.gauss(0, .8)
                if "Blocking" in arch:
                    rec_ = round(rec_ * .45)
                s.update(rec=rec_, yds=round(rec_ * ypr), td=round(rec_ * (.11 if deep else .09) * (1 + rng.gauss(0, .25))),
                         long=min(99, round(35 + rng.random() * 50 * (1.2 if deep else .9))), drops=max(0, round(3 - zf(p, ["Catching"]) * 1.4 + rng.gauss(0, 1))))
            elif f in ("OT", "IOL"):
                pb = zf(p, ["PassBlock", "PassBlockPower", "PassBlockFinesse"])
                snaps = round(gp * (66 + rng.random() * 10)) if starter else round(gp * (8 + rng.random() * 15))
                s.update(snaps=snaps, sacks=max(0, round((2.6 - pb * 1.1 + rng.gauss(0, .9)) * (1 if starter else .3))),
                         pressures=max(1, round((15 - pb * 5 + rng.gauss(0, 3)) * (1 if starter else .3))), pancakes=round(n(30 + zf(p, ["RunBlockPower", "ImpactBlocking"]) * 9, .3)),
                         pen=max(0, round(3.5 - zf(p, ["Awareness"]) * 1.2 + rng.gauss(0, 1.2))))
            elif f in ("DE", "DT"):
                rush = max(zf(p, ["FinesseMoves", "Acceleration"]), zf(p, ["PowerMoves", "Strength"]))
                base_s = (8.5 if f == "DE" else 5) * (1.25 if "Speed" in arch or "Power Rusher" in arch else .8 if "Run Stopper" in arch or "Nose" in arch else 1)
                s.update(tkl=round(n(44 if f == "DE" else 38)), tfl=round(n((12 if f == "DE" else 9) + rush * 1.5, .25) * 2) / 2, sacks=round(max(0, n(base_s + rush * 1.6, .3)) * 2) / 2,
                         qbh=round(n(18 + rush * 4, .3)), ff=round(n(1.6, .8)), pd=round(n(2, .8)))
            elif f == "LB":
                cov = "Coverage" in arch
                s.update(tkl=round(n(88 + zf(p, ["Tackle", "Pursuit"]) * 9)), tfl=round(n(9 + zf(p, ["BlockShedding"]) * 2, .3) * 2) / 2,
                         sacks=round(max(0, n(3 if not cov else 1.5, .5)) * 2) / 2, int=round(n(1.4 if cov else .6, .9)), pd=round(n(5 if cov else 3, .5)), ff=round(n(1.2, .9)))
            elif f in ("CB", "S"):
                ball = zf(p, ["Catching", "Jumping", "PlayRecognition"])
                s.update(tkl=round(n((42 if f == "CB" else 70) + zf(p, ["Tackle"]) * 5)), int=round(max(0, n(2.6 + ball * 1.0, .6))),
                         pd=round(n((11 if f == "CB" else 7) + ball * 2, .3)), tfl=round(n(2.5 if f == "CB" else 4, .6) * 2) / 2, ff=round(n(.8, 1)),
                         **({"targets": round(n(62)), "allowed": None} if f == "CB" else {}))
                if f == "CB":
                    s["allowed"] = round(s["targets"] * max(.38, min(.68, .54 - zf(p, ["ManCoverage", "ZoneCoverage"]) * .05 + rng.gauss(0, .04))))
            elif f == "K":
                fga = round(n(22, .2))
                acc = max(.66, min(.96, .8 + (p["KickAccuracy"] - 70) * .006 + rng.gauss(0, .04)))
                s.update(fgm=round(fga * acc), fga=fga, long=min(62, round(44 + (p["KickPower"] - 75) * .5 + rng.random() * 7)), xpm=round(n(48, .2)), xpa=None, tb=round(n(45, .3)))
                s["xpa"] = s["xpm"] + (1 if rng.random() < .4 else 0)
            elif f == "P":
                pts = round(n(55, .2))
                avg = 42.5 + (p["KickPower"] - 75) * .2 + rng.gauss(0, 1.2)
                s.update(punts=pts, avg=round(avg, 1), in20=round(pts * (.3 + (p["KickAccuracy"] - 70) * .006 + rng.gauss(0, .04))), long=round(avg + 16 + rng.random() * 12), tb=round(pts * .06))
            elif f == "LS":
                s.update(snaps=round(gp * (8 + rng.random() * 4)), bad=0 if rng.random() < .8 else 1, tkl=rng.randint(0, 5))
            out.append(s)
        return out

    def awards(p, school, car, rng):
        conf = CONF_OF.get(school, "Group of Five" if college_count.get(school, 0) >= 5 else "FCS")
        a, g = [], scale(p["Rank"])
        last = car[-1]["year"]
        if g >= 6.75:
            a.append(f"{last}: First-team All-American")
        elif g >= 6.45:
            a.append(f"{last}: Second-team All-American")
        if g >= 6.2:
            a.append(f"{last}: First-team All-{conf}")
        elif g >= 5.95:
            a.append(f"{last}: Second-team All-{conf}")
        elif g >= 5.75 and rng.random() < .5:
            a.append(f"{last}: Honorable mention All-{conf}")
        if len(car) >= 2 and g >= 6.3 and rng.random() < .55:
            a.append(f"{last - 1}: Second-team All-{conf}")
        if p["Personality"] >= 70 and p["Awareness"] >= 70 and rng.random() < .7:
            a.append(f"{last}: Team captain")
        if len(car) >= 3 and car[0]["gs"] >= 6:
            a.append(f"{car[0]['year']}: Freshman All-America")
        if p["fam"] in ("QB", "WR", "HB") and g >= 6.8 and rng.random() < .5:
            a.append(f"{last}: Heisman Trophy finalist")
        return conf, a

    # ---- comparisons: nearest neighbours in the class (key ratings + size) and a league player at the position
    vec = {p["id"]: [z(p["fam"], k, p[k]) for k in KEY[p["fam"]] + ["ht", "wt"]] for p in P}
    lg_by_group = {}
    for q in roster:
        g = LEAGUE_GROUP.get(q.get("pos"))
        if g and q.get("team") and q.get("ht") and q.get("wt"):
            lg_by_group.setdefault(g, []).append(q)

    # ---- build every prospect
    out = []
    school_of, years_of = {}, {}
    for p in sorted(P, key=lambda x: x["Rank"]):
        rng = seeded("misc", p["name"])
        school = school_for(p)
        car = career(p, school)
        conf, aw = awards(p, school, car, rng)
        school_of[p["id"]], years_of[p["id"]] = school, (car[0]["year"], car[-1]["year"])
        tags = [{"id": t, "label": tdef[t]["label"], "kind": tdef[t]["kind"], "desc": tdef[t]["desc"]} for t, _ in tagged[p["id"]] if t not in hide]
        grades = [{"name": lab, "grade": letter(zf(p, keys) + gnoise(p, lab)), "v": max(4, min(100, round(50 + (zf(p, keys) + gnoise(p, lab)) * 22)))} for lab, keys in GRADES[p["fam"]]]
        # combine numbers, read off the athletic ratings the way Madden's combine does (with a little noise)
        cr = seeded("combine", p["name"])
        # each drill wobbles by the equivalent of up to 3 rating points either way (clustered near 0): close enough
        # to read the athlete, never an exact conversion back to his rating
        wob = lambda per_point: cr.triangular(-3 * per_point, 3 * per_point, 0)
        forty = round(5.72 - (p["Speed"] - 50) * .0315 + wob(.0315), 2)
        comb = {"forty": forty, "split": round(forty * .585 - (p["Acceleration"] - 80) * .003 + wob(.003), 2),
                "vert": round(22 + (p["Jumping"] - 50) * .38 + wob(.38), 1), "broad": round(98 + (p["Jumping"] - 50) * .62 + (p["Acceleration"] - 70) * .25 + wob(.62)),
                "bench": max(4, round(4 + (p["Strength"] - 40) * .55 + wob(.55))) if p["fam"] not in ("K", "P") else None,
                "cone": round(8.05 - (p["Agility"] - 50) * .024 + wob(.024), 2), "shuttle": round(4.85 - (p["ChangeOfDirection"] - 50) * .0145 + wob(.0145), 2),
                "arm": round(30.5 + (p["ht"] - 70) * .38 + cr.gauss(0, .6), 1), "hand": round(8.9 + (p["wt"] - 200) * .0045 + cr.gauss(0, .3), 1), "wing": None}
        comb["wing"] = round(comb["arm"] * 2.42 + cr.gauss(0, 1), 1)
        peers = sorted(((math.dist(vec[p["id"]], vec[q["id"]]), q) for q in fams[p["fam"]] if q["id"] != p["id"]), key=lambda x: x[0])[:3]
        group = NEED_GROUP.get(p["fam"])
        # Ceiling and floor comparisons with league players. Deliberately loose ("smoke and mirrors"): they follow
        # build and position, lean only slightly on the board grade, never on the hidden overall or dev trait, and a
        # share of prospects get a surprise in either direction, so the pair can't be read as a forecast.
        ceil = floor = None
        if group in lg_by_group:
            ranked = sorted(lg_by_group[group], key=lambda q: -(q.get("ovr") or 0))
            cr = seeded("ceilfloor", p["name"])
            build = lambda q: abs(q["ht"] - p["ht"]) * 1.4 + abs(q["wt"] - p["wt"]) / 7
            lean = max(0.0, min(1.0, (scale(p["Rank"]) - 5.4) / 1.6))       # 0 for the last pick .. 1 for the top
            surprise = cr.random()
            top_n = max(6, round(len(ranked) * .16))
            c_pool = ranked[:top_n] if surprise > .12 else ranked[top_n:top_n * 2]      # ~12%: a modest ceiling
            ceil_q = min(c_pool, key=lambda q: build(q) + (c_pool.index(q) / len(c_pool)) * (1 - lean) * 3 + cr.random() * 7)
            lo, hi = round(len(ranked) * .35), round(len(ranked) * .85)
            if surprise > .9:                                                          # ~10%: a starter-level floor
                lo, hi = round(len(ranked) * .15), round(len(ranked) * .4)
            f_pool = [q for q in ranked[lo:hi] if q["name"] != ceil_q["name"]] or ranked[-3:]
            floor_q = min(f_pool, key=lambda q: build(q) + cr.random() * 8)
            ceil = [ceil_q["name"], ceil_q["team"], ceil_q["pos"]]
            floor = [floor_q["name"], floor_q["team"], floor_q["pos"]]
        plus = [t for t in tags if t["kind"] == "plus"]
        minus = [t for t in tags if t["kind"] == "minus"]
        best = sorted(grades, key=lambda g: -g["v"])
        out.append({
            "id": f"P{p['id']:03d}", "rank": int(p["Rank"]), "name": p["name"], "first": p["FirstName"], "last": p["LastName"],
            "pos": p["pos"], "fam": p["fam"], "posLabel": POS_LABEL.get(p["fam"], p["fam"]), "arch": p["Archetype"], "age": p["age"],
            "ht": p["ht"], "htText": ht(p["ht"]), "wt": p["wt"], "grade": scale(p["Rank"]), "home": rng.choice(HOMES), "school": school, "conf": conf,
            "cls": {21: "Junior", 22: "Senior", 23: "RS Senior"}.get(p["age"], "Graduate"), "num": rng.randint(1, 99),
            "tags": [t["id"] for t in tags], "gl": [g["grade"] for g in grades], "gv": [g["v"] for g in grades], "combine": comb, "career": car, "awards": aw,
            "comps": [f"P{q['id']:03d}" for _, q in peers], "ceil": ceil, "floor": floor,
            "_s": [t["desc"] for t in plus][:5] or [f"{g['name']} grades out at {g['grade']}" for g in best[:2]],
            "_c": [t["desc"] for t in minus][:4] or ([f"{g['name']} is the weakest part of his game ({g['grade']})" for g in best[-1:]] if best[-1]["v"] < 50 else []),
        })

    # ---- position ranks, projected range, teammates, best fits
    posrank = {}
    for o in out:
        posrank[o["fam"]] = posrank.get(o["fam"], 0) + 1
        o["posRank"] = posrank[o["fam"]]
        o["proj"] = ("Top 10" if o["rank"] <= 10 else "Round 1" if o["rank"] <= 32 else "Round 2" if o["rank"] <= 64 else "Round 3" if o["rank"] <= 100
                     else "Rounds 4–5" if o["rank"] <= 160 else "Rounds 6–7" if o["rank"] <= 224 else "Priority free agent")
    by_id = {o["id"]: o for o in out}
    pid = {f"P{p['id']:03d}": p for p in P}
    lg_list, lg_index = [], {}
    for o in out:
        p = pid[o["id"]]
        y0, y1 = years_of[p["id"]]
        o["mates"] = [x["id"] for x in out if x["id"] != o["id"] and x["school"] == o["school"]][:8]
        pros = []
        for q in roster:
            if q.get("college") == o["school"] and q.get("team") and q.get("rookieYear") and q["name"] not in lg_index:
                d = q.get("draft") or []
                drafted = f"Round {d[0]}, pick {d[1]}, {q['rookieYear']}" if len(d) == 2 and 1 <= (d[0] or 0) <= 7 and (d[1] or 0) >= 1 else f"Undrafted, {q['rookieYear']}"
                lg_index[q["name"]] = len(lg_list)
                lg_list.append([q["name"], q["team"], q.get("pos"), drafted])
            if q.get("college") != o["school"] or not q.get("rookieYear") or not q.get("team"):
                continue
            q1 = q["rookieYear"] - 1
            q0 = q1 - 3
            if q0 <= y1 and q1 >= y0:
                a, b = max(q0, y0), min(q1, y1)
                pros.append([lg_index[q["name"]], f"{a}–{b}" if a != b else str(a)])
        o["pros"] = sorted(pros, key=lambda x: x[1], reverse=True)[:6]
        # best fits: a team that needs his position and picks around where he should go
        group = NEED_GROUP.get(o["fam"])
        expect = o["rank"]
        fits = []
        if group:
            for t in team_out:
                nd = needs[t["team"]].get(group)
                if not nd:
                    continue
                near = [s for s in t["picks"] if s >= expect * .6 - 4 and s <= expect * 1.45 + 10]
                if not near:
                    continue
                score = nd["score"] + 18 - min(abs(s - expect) for s in near) * .35
                fits.append([t["team"], round(score), min(near, key=lambda s: abs(s - expect))])
        o["fits"] = sorted(fits, key=lambda f: -f[1])[:5]
        o["group"] = group

    # ---- written report
    for o in out:
        rng = seeded("report", o["name"])
        last = o["career"][-1]
        line = stat_line(o["fam"], last)
        word = POS_WORD[o["fam"]]
        style = o["arch"].split(" ", 1)[-1].lower().replace("man to man", "man-to-man")
        cls = o["cls"].lower().replace("rs ", "redshirt ")
        top = f"the No. {o['posRank']} {word} in the class" if o["posRank"] <= 3 else None
        opener = rng.choice([f"{o['name']} is a {cls} {word} out of {o['school']}, built in the {style} mold",
                             f"A {o['htText']}, {o['wt']}-pound {word} from {o['school']}, {o['name']} plays like a classic {style}",
                             f"{o['school']}'s {o['name']} is " + (top or f"a {cls} {word} with a {style} game")])
        mid = f". Scouting grade: {o['grade']:.2f} ({band(o['grade'])})."
        s2 = f" In {last['year']} he {line}." if line else ""
        s3 = f" What stands out: {o['_s'][0][0].lower() + o['_s'][0][1:].rstrip('.')}." if o["_s"] else ""
        s4 = f" The concern: {o['_c'][0][0].lower() + o['_c'][0][1:].rstrip('.')}." if o["_c"] else " There's no glaring hole in his game."
        s5 = (" He should start from day one." if o["rank"] <= 32 else " He should compete for snaps right away." if o["rank"] <= 100
              else " He'll earn his way on special teams first." if o["rank"] <= 224 else " He's a camp body with a shot to stick.")
        o["report"] = opener + mid + s2 + s3 + s4 + s5
        o["bottom"] = band(o["grade"])
        tagged_ids = set(o["tags"])
        if not any(tdef[t]["kind"] == "plus" for t in tagged_ids):
            o["str"] = o["_s"]
        if not any(tdef[t]["kind"] == "minus" for t in tagged_ids):
            o["con"] = o["_c"]
        del o["_s"], o["_c"]

    meta = {"key": DRAFT_KEY, "madden": edition.madden(), "class": CSV.stem.replace("-draft-class", ""), "year": CLASS_YEAR, "count": len(out), "built": __import__("datetime").date.today().isoformat(),
            "order": [[s["slot"], s["round"], s["team"]] for s in slots],
            "tags": {d["id"]: [d["label"], d["kind"], d["desc"]] for d in defs if d["id"] not in hide},
            "gradeNames": {f: [lab for lab, _ in g] for f, g in GRADES.items()}, "league": lg_list}
    published = {"meta": meta, "prospects": out, "teams": team_out}
    OUT.write_text(json.dumps(published, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    # the written scouting reports, beside it (draft_reports.py: words only, never a rating)
    import draft_reports
    draft_reports.write(json.loads(OUT.read_text(encoding="utf-8")), rows, draft_reports.reports_file(OUT))
    # the list of classes the site knows (newest last = the one the Draft page opens)
    try:
        classes = json.loads(CLASSES.read_text(encoding="utf-8"))["classes"]
    except (OSError, ValueError, KeyError):
        classes = []
    classes = [c for c in classes if c["key"] != DRAFT_KEY] + [{"key": DRAFT_KEY, "madden": edition.madden(), "year": CLASS_YEAR, "count": len(out),
                                                          "file": f"{TAG}/draftclass_{CLASS_YEAR}.json", "built": meta["built"]}]
    classes.sort(key=lambda c: (edition.number(c["madden"]), c["year"]))
    CLASSES.write_text(json.dumps({"classes": classes, "current": classes[-1]["key"]}, indent=1) + "\n", encoding="utf-8")
    print(f"{DRAFT_KEY}: {len(out)} prospects, {len(team_out)} teams -> {OUT.relative_to(SITE)} ({OUT.stat().st_size // 1024} KB), listed in {CLASSES.relative_to(SITE)}")


def band(g):
    for cut, lab in ((7.0, "Rare, day-one star"), (6.7, "Pro Bowl-level starter early"), (6.4, "Year-one starter"), (6.2, "Starter within two years"),
                     (6.0, "Rotation player with upside"), (5.8, "Backup with special-teams value"), (5.5, "Late-round developmental"), (0, "Priority free agent")):
        if g >= cut:
            return lab


def stat_line(f, s):
    n = lambda v, word, many=None: f"{v:g} {word if v == 1 else (many or word + 's')}"       # "1 sack", "2.5 sacks"
    if f == "QB":
        return f"completed {s['cmp']} of {s['att']} passes for {s['yds']:,} yards, {n(s['td'], 'touchdown')} and {n(s['int'], 'interception')}"
    if f in ("HB", "FB"):
        return f"ran for {s['yds']:,} yards and {n(s['td'], 'touchdown')} and caught {n(s['rec'], 'pass', 'passes')}"
    if f in ("WR", "TE"):
        return f"caught {n(s['rec'], 'pass', 'passes')} for {s['yds']:,} yards and {n(s['td'], 'touchdown')}"
    if f in ("OT", "IOL"):
        return f"started {n(s['gs'], 'game')} and allowed {n(s['sacks'], 'sack')}"
    if f in ("DE", "DT"):
        return f"made {n(s['tkl'], 'tackle')}, {s['tfl']:g} for loss, with {n(s['sacks'], 'sack')}"
    if f == "LB":
        return f"made {n(s['tkl'], 'tackle')}, {s['tfl']:g} for loss, with {n(s['sacks'], 'sack')} and {n(s['int'], 'interception')}"
    if f in ("CB", "S"):
        return f"made {n(s['tkl'], 'tackle')} with {n(s['int'], 'interception')} and {n(s['pd'], 'pass defended', 'passes defended')}"
    if f == "K":
        return f"made {s['fgm']} of {s['fga']} field goals with a long of {s['long']}"
    if f == "P":
        return f"averaged {s['avg']} yards a punt with {s['in20']} inside the 20"
    return ""


if __name__ == "__main__":
    main()
