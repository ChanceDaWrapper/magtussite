"""Write the Draft room's scouting reports for a published draft class.

    python draft_reports.py                 the class the site is showing now (draftclasses.json "current")
    python draft_reports.py m27-2029        a specific class

draft_class.py runs this itself after it writes a class, so normally there's nothing to do. It reads the published
class file and the raw Madden export it came from (Draft Class Scout/classes/<class>/<class>-draft-class.csv), and
writes app/public/data/<m27>/draftreports_<year>.json beside the class file.

The ratings in the export only decide what the report SAYS (scouting/writer.py). What goes out is words: trait words
(Elite / Plus / Solid / Shaky / Liability), the written evaluation, and the scouting department's flavor
(scouting/flavor.py). No rating, overall or percentile is written; the build stops if one leaks.
"""
import csv
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE / "app" / "public" / "data"
SCOUT = HERE.parent / "Draft Class Scout"
sys.path.insert(0, str(HERE))
from scouting import flavor as F  # noqa: E402
from scouting import words as W  # noqa: E402
from scouting import writer as SR  # noqa: E402


def tier(v):
    """A trait word against the position in this class: 50 is the class average, so average reads as Solid."""
    return 4 if v >= 84 else 3 if v >= 68 else 2 if v >= 46 else 1 if v >= 32 else 0


def build(cls, rows):
    """cls: the published class (dict). rows: the export's rows, in file order (row i is prospect P<i>)."""
    F.load(cls)
    P = cls["prospects"]
    raw = {f"P{i:03d}": r for i, r in enumerate(rows)}
    for p in P:
        r = raw[p["id"]]
        if (r["FirstName"], r["LastName"]) != (p["first"], p["last"]):
            sys.exit(f"{p['id']} is {p['name']} in the class file but {r['FirstName']} {r['LastName']} in the export: wrong CSV?")
    pool = {}
    for p in P:
        fam = pool.setdefault(p["fam"], {})
        for k, v in raw[p["id"]].items():
            try:
                fam.setdefault(k, []).append(float(v))
            except (TypeError, ValueError):
                pass
        fam.setdefault("wt", []).append(p["wt"]), fam.setdefault("ht", []).append(p["ht"])
    trait_rank = {}
    for fam in {p["fam"] for p in P}:
        peers = [p for p in P if p["fam"] == fam]
        for i, name in enumerate(cls["meta"]["gradeNames"].get(fam, [])):
            for n, p in enumerate(sorted(peers, key=lambda q: -q["gv"][i]), 1):
                trait_rank.setdefault(p["id"], {})[name] = n

    out = {}
    for p in P:
        base = F.scout(p)
        top = p["bottom"] in W.TOP_VERDICTS
        traits = [(n, max(tier(v), 1) if top else tier(v), v) for n, v in zip(cls["meta"]["gradeNames"].get(p["fam"], []), p["gv"])]
        rep = SR.write(p, raw[p["id"]], pool[p["fam"]], traits, base, F.pctile(p, "forty", True), trait_rank.get(p["id"], {}), 0)
        tiers = {n: t for n, t, _ in traits}
        for t in rep["traits"]:
            t["t"] = tiers[t["n"]]
        f = base["film"]
        others = sorted(F.by_conf.get(p["conf"], set()) - {p["school"], f["best"]["opp"], f["worst"]["opp"]})
        if len(others) < 2:                                     # an independent plays everybody
            others = sorted({q["school"] for q in P if q["conf"] != "Independent"} - {f["best"]["opp"], f["worst"]["opp"], p["school"]})
        rr = SR.rng(p["id"], "games")
        yr = p["career"][-1]["year"] if p["career"] else cls["meta"]["year"] - 1
        games = [[f["best"]["opp"], f["best"]["year"]], [f["worst"]["opp"], f["worst"]["year"]]] + \
                [[o, yr - (1 if rr.random() < .35 else 0)] for o in rr.sample(others, min(2, len(others)))]
        out[p["id"]] = {
            "board": base["board"], "projShort": base["projShort"], "sure": base["sure"], "consensus": base["consensus"],
            "flags": base["flags"], "trend": base["stock"]["trend"], "stock": base["stock"]["path"], "comb": base["comb"],
            "off": base["off"], "schemes": base["schemes"], "roles": base["roles"], "room": base["room"], "quotes": base["quotes"],
            "develop": base["develop"], "film": {"best": f["best"], "worst": f["worst"], "signature": f["signature"]}, "games": games,
            "summary": rep["summary"], "positives": rep["positives"], "negatives": rep["negatives"], "traits": rep["traits"],
            "bottom": rep["bottom"], "region": rep["region"],
        }
    return {"key": cls["meta"]["key"], "tiers": W.TIERS, "reports": out}


def write(cls, rows, path):
    rep = build(cls, rows)
    text = json.dumps(rep, separators=(",", ":"), ensure_ascii=False)
    leaks = [k for k in ('"grade"', '"gv"', '"gl"', '"Overall"', "Scouting grade:", "ThrowPower", "pct_ovr") if k in text]
    if leaks:
        sys.exit(f"Not written: the reports would publish {leaks}.")
    Path(path).write_text(text, encoding="utf-8")
    return len(text)


def reports_file(class_file):
    """app/public/data/m27/draftclass_2029.json -> its reports file."""
    return str(class_file).replace("draftclass_", "draftreports_")


def main():
    listing = json.loads((DATA / "draftclasses.json").read_text(encoding="utf-8"))
    key = next((a for a in sys.argv[1:] if not a.startswith("-")), listing["current"])
    entry = next((c for c in listing["classes"] if c["key"] == key), None)
    if not entry:
        sys.exit(f"No class {key} in draftclasses.json.")
    cls = json.loads((DATA / entry["file"]).read_text(encoding="utf-8"))
    csv_path = SCOUT / "classes" / cls["meta"]["class"] / f"{cls['meta']['class']}-draft-class.csv"
    rows = list(csv.DictReader(open(csv_path, encoding="utf-8-sig")))
    out = DATA / reports_file(entry["file"])
    size = write(cls, rows, out)
    print(f"Wrote {out.relative_to(HERE)} ({size // 1024} KB, {len(cls['prospects'])} reports).")


if __name__ == "__main__":
    main()
