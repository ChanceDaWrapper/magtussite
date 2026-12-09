"""Builds docs/mockups/scouting-report.html: the site's draft room and the scouting mock-up in one page, with a
written scout's report on every prospect.

    python docs/mockups/src/build_report_room.py

Reads the published class (app/public/data/m27/draftclass_2029.json) for everything the site already shows, and the
raw Madden export (Draft Class Scout/classes/<class>/*-draft-class.csv) only to decide what the report SAYS. No
rating, overall, grade number or percentile is written into the page; the builder checks for leaks.
"""
import csv
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT))
import build_scouting as B  # noqa: E402
from scouting import words as W  # noqa: E402
from scouting import writer as SR  # noqa: E402

d = B.load(str(ROOT))
P = d["prospects"]
CSV = ROOT.parent / "Draft Class Scout" / "classes" / d["meta"]["class"] / f"{d['meta']['class']}-draft-class.csv"
rows = list(csv.DictReader(open(CSV, encoding="utf-8-sig")))
raw = {f"P{i:03d}": r for i, r in enumerate(rows)}
for p in P:                                                     # the id is the row number: make sure it's the same man
    r = raw[p["id"]]
    assert (r["FirstName"], r["LastName"]) == (p["first"], p["last"]), (p["id"], p["name"])

# each rating's spread within a position family, so the writer can say "strong for a receiver"
pool = {}
for p in P:
    fam = pool.setdefault(p["fam"], {})
    for k, v in raw[p["id"]].items():
        try:
            fam.setdefault(k, []).append(float(v))
        except (TypeError, ValueError):
            pass
    fam.setdefault("wt", []).append(p["wt"]), fam.setdefault("ht", []).append(p["ht"])

# where each prospect ranks at each trait among his position family (for "best in the class at it")
trait_rank = {}
for fam in {p["fam"] for p in P}:
    peers = [p for p in P if p["fam"] == fam]
    for i, name in enumerate(d["meta"]["gradeNames"].get(fam, [])):
        for n, p in enumerate(sorted(peers, key=lambda q: -q["gv"][i]), 1):
            trait_rank.setdefault(p["id"], {})[name] = n

LEAGUE = d["meta"]["league"]


def tier(v):
    """A trait word against the position in this class: 50 is the class average, so average reads as Solid."""
    return 4 if v >= 84 else 3 if v >= 68 else 2 if v >= 46 else 1 if v >= 32 else 0


def prospect(p):
    base = B.scout(p)
    top = p["bottom"] in W.TOP_VERDICTS
    traits = [(n, max(tier(v), 1) if top else tier(v), v) for n, v in zip(d["meta"]["gradeNames"].get(p["fam"], []), p["gv"])]
    rep = SR.write(p, raw[p["id"]], pool[p["fam"]], traits, base, B.pctile(p, "forty", True), trait_rank.get(p["id"], {}), 0)
    tiers = {n: t for n, t, _ in traits}
    for t in rep["traits"]:
        t["t"] = tiers[t["n"]]
    f = base["film"]
    games = [[f["best"]["opp"], f["best"]["year"]], [f["worst"]["opp"], f["worst"]["year"]]]
    others = sorted(B.by_conf.get(p["conf"], set()) - {p["school"], f["best"]["opp"], f["worst"]["opp"]})
    if len(others) < 2:                                         # an independent plays everybody
        others = sorted({q["school"] for q in P if q["conf"] != "Independent"} - {f["best"]["opp"], f["worst"]["opp"]})
    rr = SR.rng(p["id"], "games")
    yr = p["career"][-1]["year"] if p["career"] else 2028
    games += [[o, yr - (1 if rr.random() < .35 else 0)] for o in rr.sample(others, min(2, len(others)))]
    return {
        "id": p["id"], "rank": p["rank"], "posRank": p["posRank"], "name": p["name"], "first": p["first"], "last": p["last"],
        "pos": p["posLabel"], "fam": p["fam"], "group": p["group"], "arch": p["arch"], "age": p["age"], "htText": p["htText"], "wt": p["wt"],
        "school": p["school"], "conf": p["conf"], "cls": p["cls"], "num": p.get("num"), "home": p.get("home"), "tags": p["tags"],
        "combine": p.get("combine"), "career": p["career"], "awards": p.get("awards") or [], "comps": p.get("comps") or [],
        "ceil": p.get("ceil"), "floor": p.get("floor"), "mates": p.get("mates") or [],
        "pros": [[LEAGUE[i][0], LEAGUE[i][1], LEAGUE[i][2], yrs] for i, yrs in p.get("pros") or []],
        "proj": p["proj"], "projShort": base["projShort"], "board": base["board"], "longshot": base["longshot"],
        "sure": base["sure"], "consensus": base["consensus"], "flags": base["flags"], "trend": base["stock"]["trend"], "stock": base["stock"]["path"],
        "buzz": base["buzz"], "comb": base["comb"], "off": base["off"], "schemes": base["schemes"], "roles": base["roles"],
        "room": base["room"], "quotes": base["quotes"], "fits": base["fits"], "develop": base["develop"],
        "film": {"best": f["best"], "worst": f["worst"], "signature": f["signature"]}, "games": games,
        "headline": base["headline"], "report": rep,
    }


teams = [{"team": t["team"], "rec": t["rec"], "picks": t.get("picks", []),
          "needs": [{"group": n["group"], "label": n["label"], "why": n.get("why", []), "starters": n.get("starters", [])} for n in t["needs"]]}
         for t in d["teams"]]
data = {"prospects": [prospect(p) for p in P], "tags": d["meta"]["tags"], "tiers": W.TIERS, "order": d["meta"]["order"], "teams": teams,
        "meta": {"year": d["meta"]["year"], "madden": d["meta"]["madden"], "count": d["meta"]["count"], "built": d["meta"]["built"]}}
template = (HERE / "report-room-template.html").read_text(encoding="utf-8")
html = template.replace("/*DATA*/null", json.dumps(data, separators=(",", ":"), ensure_ascii=False))
out = ROOT / "docs" / "mockups" / "scouting-report.html"
out.write_text(html, encoding="utf-8")
leaks = [k for k in ('"grade":', '"gv":', '"gl":', '"Overall"', "Scouting grade:", "ThrowPower", '"pct_ovr"') if k in html]
print(f"{len(html) // 1024} KB, {len(P)} prospects, leaks: {leaks or 'none'}")
if os.environ.get("SAMPLE"):
    for p in data["prospects"]:
        if p["id"] in os.environ["SAMPLE"].split(","):
            print(json.dumps(p["report"], indent=1, ensure_ascii=False))
