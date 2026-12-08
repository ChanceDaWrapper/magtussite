"""Which abilities each player qualifies for, and how close he is to the rest. Writes <season>/abilities.json.

One engine, here in the site's data build: the website renders the file and the Discord bot reads it over HTTP
(bot/site_data.py), so there is no second copy of the rules to drift. Two files in data/abilities/ are the sources
of truth, loaded at run time; swapping either one and rebuilding is the whole update:

    Madden27_Abilities_by_Position.csv   ability requirements per position and archetype
    maddenGradeWeights.json              EA's archetype grade tables (madden_grade.py)
    config.json                          dev traits that unlock Superstar abilities, the "close" window

Ratings come from cards.json (every rating column); equipped abilities from its info[id].abilities; dev trait
from players.json. The archetype ratings are calculated, and checked against EA's stored Overall for every
player ("calibration"); a player whose calculated Overall is off by more than 2 gets his rows marked estimated.

    python abilities.py            # rebuilds the current season's abilities.json from the files already on disk
    python abilities.py m27/s2     # a named season folder
"""
import csv
import json
import re
import sys
from pathlib import Path

import madden_grade as mg

HERE = Path(__file__).resolve().parent
DATA_DIR = HERE / "data" / "abilities"
CSV_PATH = DATA_DIR / "Madden27_Abilities_by_Position.csv"
CONFIG_PATH = DATA_DIR / "config.json"
SITE_DATA = HERE / "app" / "public" / "data"

# the site's position -> the CSV's
CSV_POSITIONS = {"LEDGE": "EDGE", "REDGE": "EDGE", "LT": "OT", "RT": "OT", "LG": "OG", "RG": "OG", "FS": "S", "SS": "S",
                 "WILL": "OLB", "SAM": "OLB", "MIKE": "MLB", "K": "K/P", "P": "K/P",
                 "QB": "QB", "HB": "HB", "FB": "FB", "WR": "WR", "TE": "TE", "C": "C", "DT": "DT", "CB": "CB"}
# the CSV's position -> the grade table's position group
CSV_GROUPS = {"EDGE": "DE", "OT": "OT", "OG": "G", "S": "S", "OLB": "OLB", "MLB": "MLB", "K/P": "KP",
              "QB": "QB", "HB": "HB", "FB": "FB", "WR": "WR", "TE": "TE", "C": "C", "DT": "DT", "CB": "CB"}
ARCHETYPE_ALIASES = {("DE", "speedrusher"): "smallerspeedrusher"}   # the table's name for the edge speed rusher

# CSV attribute name -> the site's rating key (cards.json cols)
ATTRIBUTES = {
    "Acceleration": "accel", "Agility": "agility", "Awareness": "aware", "Block Shedding": "blockShed",
    "Break Sack": "breakSack", "Break Tackle": "breakTackle", "Carrying": "carry", "Catch In Traffic": "cIT",
    "Catching": "catch", "Change Of Direction": "changeOfDirection", "Deep Route Running": "routeRunDeep",
    "Deep Throw Accuracy": "throwAccDeep", "Finesse Moves": "finesseMoves", "Hit Power": "hitPower",
    "Impact Blocking": "impactBlock", "Juke Move": "jukeMove", "Jumping": "jump", "Kick Accuracy": "kickAcc",
    "Kick Power": "kickPower", "Man Coverage": "manCover", "Medium Route Running": "routeRunMed",
    "Medium Throw Accuracy": "throwAccMid", "Pass Block": "passBlock", "Pass Block Finesse": "passBlockFinesse",
    "Pass Block Power": "passBlockPower", "Play Action": "playAction", "Play Recognition": "playRec",
    "Power Moves": "powerMoves", "Pursuit": "pursuit", "Release": "release", "Run Block": "runBlock",
    "Run Block Finesse": "runBlockFinesse", "Run Block Power": "runBlockPower",
    "Short Route Running": "routeRunShort", "Short Throw Accuracy": "throwAccShort",
    "Spectacular Catch": "specCatch", "Speed": "speed", "Spin Move": "spinMove", "Stamina": "stamina",
    "Stiff Arm": "stiffArm", "Strength": "strength", "Tackle": "tackle", "Throw On The Run": "throwOnRun",
    "Throw Power": "throwPower", "Throw Under Pressure": "throwUnderPressure", "Toughness": "tough",
    "Trucking": "truck", "Zone Coverage": "zoneCover",
}

TIERS = ("Bronze", "Silver", "Gold")
TIER_RANK = {"Gold": 3, "Silver": 2, "Bronze": 1, "X-Factor": 1}
ANY = "Any (Overall)"


class AbilityDataError(ValueError):
    """The CSV holds something this build doesn't know how to read. Fails the build, on purpose."""


def load_config():
    cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    return {"superstar_devs": list(cfg["superstar_devs"]), "close": int(cfg["close_points"]), "off": int(cfg["off_points"])}


def _norm(s):
    return re.sub(r"[^a-z0-9]", "", s.lower())


def _attrs(text):
    out = []
    for part in (text or "").split(";"):
        part = part.strip()
        if not part:
            continue
        m = re.fullmatch(r"(.+?)\s+(\d+)", part)
        if not m or m.group(1) not in ATTRIBUTES:
            raise AbilityDataError(f"unknown attribute in the abilities CSV: {part!r}")
        out.append((m.group(1), int(m.group(2))))
    return out


def _int(text):
    m = re.match(r"\s*(\d+)", text or "")
    return int(m.group(1)) if m else None


def archetype_id(csv_pos, name):
    """('EDGE', 'Speed Rusher') -> 'DE_SmallerSpeedRusher': the grade table's id for a CSV archetype."""
    group = CSV_GROUPS[csv_pos]
    want = ARCHETYPE_ALIASES.get((group, _norm(name)), _norm(name))
    for a in mg.load()["by_group"].get(group, []):
        if _norm(a["archetype"].split("_", 1)[1]) == want:
            return a["archetype"]
    raise AbilityDataError(f"{csv_pos} archetype {name!r} is not in the grade table")


def load_rows(path=CSV_PATH):
    """The CSV as rows: kind 'rated' (can be checked), 'cannot' (not equippable) or 'unknown' (requirements unlisted)."""
    rows = []
    with open(path, encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            pos = r["Position"].strip()
            if pos not in CSV_GROUPS:
                raise AbilityDataError(f"unknown position in the abilities CSV: {pos!r}")
            row = {"pos": pos, "ability": r["Ability"].strip(), "type": "X-Factor" if r["Type"].startswith("X-Factor") else "Superstar",
                   "arch": r["Archetype"].strip(), "slots": r["Ability Slots"].strip()}
            if r["Archetype"].startswith("Cannot be equipped") or "not equippable" in r["Type"]:
                row["kind"] = "cannot"
            elif r["Archetype"].startswith("Not listed") or not (r["Bronze"] or "").strip():
                row["kind"] = "unknown"
            else:
                row["kind"] = "rated"
                row["archetype_id"] = None if row["arch"] == ANY else archetype_id(pos, row["arch"])
                bronze = _int(r["Bronze"])
                row["thresholds"] = {"Bronze": bronze, "Silver": _int(r["Silver"]) or bronze, "Gold": _int(r["Gold"]) or bronze}
                row["no_tiers"] = "no tiers" in r["Bronze"] or row["type"] == "X-Factor"
                row["attrs"] = {"Bronze": [], "Silver": _attrs(r["Silver Attributes"]), "Gold": _attrs(r["Gold Attributes"])}
            rows.append(row)
    return rows


# ---------- the eligibility rules (pure: no files, no players.json) ----------
def check(row, rating, attrs, dev, superstar_devs, close=3):
    """One ability row against one player.
    rating: his number for the row (Overall, or the archetype's calculated rating), or None if it can't be worked out.
    attrs:  {CSV attribute name: his value or None}.  dev: his dev trait.
    Returns {"tier", "close", "missing"}: tier is Bronze/Silver/Gold/X-Factor or None; close is
    {"tier": the one he's near, "missing": [{"attr", "have", "need", "short"}]} or None; missing is
    "missing rating: X" when a needed number isn't there (never guessed)."""
    out = {"tier": None, "close": None, "missing": None}
    if row["kind"] != "rated":
        return out
    allowed = ["X-Factor"] if row["type"] == "X-Factor" else superstar_devs
    if dev not in allowed:
        return out                                          # no dev trait: points can't fix it, so not "close" either
    label = "Overall" if row["arch"] == ANY else f"{row['arch']} rating"
    if rating is None:
        out["missing"] = f"missing rating: {label}"
        return out
    tiers = ("X-Factor",) if row["type"] == "X-Factor" else TIERS
    met = None
    for tier in tiers:
        key = "Bronze" if tier == "X-Factor" else tier
        need_rating = row["thresholds"][key]
        short = []
        if rating < need_rating:
            short.append({"attr": label, "have": rating, "need": need_rating, "short": need_rating - rating})
        for name, need in row["attrs"][key]:
            have = attrs.get(name)
            if have is None:
                out["missing"] = f"missing rating: {name}"
                out["tier"] = met                           # what he's shown to have so far stands; nothing above is guessed
                return out
            if have < need:
                short.append({"attr": name, "have": have, "need": need, "short": need - have})
        if short:
            if all(s["short"] <= close for s in short):
                out["close"] = {"tier": tier, "missing": short}
            break
        met = tier
    out["tier"] = met
    return out


# ---------- the build ----------
def _ratings_for(cols, values):
    return {c: v for c, v in zip(cols, values) if v is not None}


def _display(table_id, csv_names):
    if table_id in csv_names:
        return csv_names[table_id]
    suffix = table_id.split("_", 1)[1]
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", suffix)


def build_payload(players, cards, config=None, rows=None):
    """players: the season's players.json rows. cards: cards.json (cols, rows, info). -> the abilities.json payload."""
    config = config or load_config()
    rows = rows if rows is not None else load_rows()
    cols, card_rows, info = cards["cols"], cards["rows"], cards["info"]
    csv_names = {r["archetype_id"]: r["arch"] for r in rows if r.get("archetype_id")}
    unknown = {}
    for r in rows:
        if r["kind"] == "unknown":
            unknown.setdefault(r["pos"], []).append(r["ability"])
    by_pos = {}
    for r in rows:
        if r["kind"] == "rated":
            by_pos.setdefault(r["pos"], []).append(r)

    unmapped = sorted({f for a in mg.load()["by_group"].values() for x in a for f in x["weights"]} - set(mg.RATING_KEYS.values()))
    out_players, index, errs = {}, {}, []
    no_rating = 0
    for p in players:
        pid = str(p["id"])
        values = card_rows.get(pid)
        if values is None:
            no_rating += 1
            continue
        site = _ratings_for(cols, values)
        graded = mg.grade_all(p["pos"], mg.madden_ratings(site))
        arch_by_id = {g["archetype"]: g["overall"] for g in graded}
        best = graded[0] if graded else None
        diff = None if best is None or p.get("ovr") is None else best["overall"] - p["ovr"]
        match = "off" if diff is None or abs(diff) > config["off"] else ("exact" if diff == 0 else "close")
        if diff is not None:
            errs.append((p, best, diff))
        held = {a[0]: a[1] for a in info.get(pid, {}).get("abilities", [])}
        equipped = list(held)
        rated, can = {}, {}
        entry = {"best": _display(best["archetype"], csv_names) if best else None,
                 "calc": best["overall"] if best else None, "ovr_match": match,
                 "arch": {_display(g["archetype"], csv_names): g["overall"] for g in graded},
                 "equipped": equipped, "eligible": [], "close": []}
        attrs = {n: site.get(k) for n, k in ATTRIBUTES.items()}
        for row in by_pos.get(CSV_POSITIONS.get(p["pos"]), []):
            rating = p.get("ovr") if row["arch"] == ANY else arch_by_id.get(row["archetype_id"])
            rated[row["ability"]] = rating
            res = check(row, rating, attrs, p.get("dev"), config["superstar_devs"], config["close"])
            if res["missing"]:
                entry.setdefault("missing", []).append({"ability": row["ability"], "reason": res["missing"]})
            if res["tier"]:
                e = {"ability": row["ability"], "type": row["type"], "tier": res["tier"], "slots": row["slots"], "rating": rating}
                if match == "off":
                    e["estimated"] = True
                entry["eligible"].append(e)
                can[row["ability"]] = (res["tier"], rating)
            if res["close"]:
                c = {"ability": row["ability"], "type": row["type"], "tier": res["close"]["tier"], "slots": row["slots"],
                     "missing": res["close"]["missing"]}
                if match == "off":
                    c["estimated"] = True
                entry["close"].append(c)
        # The ability index lists holders (equipped, with their equipped tier, qualifying or not) and qualifiers:
        # "has" = equipped, "can" = meets the requirements now.
        for name in dict.fromkeys([*held, *can]):
            tier, rating = can.get(name, (None, rated.get(name, p.get("ovr"))))
            index.setdefault(name, []).append(
                {"id": p["id"], "pos": p["pos"], "tier": held.get(name) or tier, "rating": rating, "has": name in held, "can": name in can,
                 **({"estimated": True} if match == "off" else {})})
        entry["eligible"].sort(key=lambda e: (-TIER_RANK[e["tier"]], -(e["rating"] or 0), e["ability"]))
        entry["close"].sort(key=lambda c: (sum(m["short"] for m in c["missing"]), c["ability"]))
        out_players[pid] = entry
    for lst in index.values():
        lst.sort(key=lambda e: (-e["has"], -TIER_RANK.get(e["tier"], 0), -(e["rating"] or 0), str(e["id"])))
    catalog = {pos: [[r["ability"], r["type"]] for r in rs] for pos, rs in sorted(by_pos.items())}   # for "not eligible", worked out by the page
    return {"players": out_players, "index": dict(sorted(index.items())), "unknown": unknown,
            "catalog": catalog, "positions": CSV_POSITIONS,
            "calibration": calibration(errs, config), "gaps": {"unmapped_weight_keys": unmapped, "no_ratings_row": no_rating}}


def calibration(errs, config=None):
    """How well the calculator's best Overall matches EA's stored Overall, overall and by position."""
    off = (config or load_config())["off"]

    def stats(items):
        n = len(items)
        d = [x[2] for x in items]
        return {"n": n, "exact": round(100 * sum(v == 0 for v in d) / n, 1), "within1": round(100 * sum(abs(v) <= 1 for v in d) / n, 1),
                "within2": round(100 * sum(abs(v) <= off for v in d) / n, 1),
                "mean_error": round(sum(d) / n, 2), "mean_abs_error": round(sum(abs(v) for v in d) / n, 2)} if n else {"n": 0}
    by_pos = {}
    for e in errs:
        by_pos.setdefault(e[0]["pos"], []).append(e)
    worst = sorted(errs, key=lambda e: -abs(e[2]))[:10]
    return {"all": stats(errs), "by_position": {k: stats(v) for k, v in sorted(by_pos.items())},
            "worst": [{"id": p["id"], "name": p["name"], "pos": p["pos"], "ovr": p["ovr"], "calc": b["overall"],
                       "archetype": b["archetype"], "diff": d} for p, b, d in worst]}


def print_calibration(cal, out=print):
    a = cal["all"]
    out(f"Calibration: {a['n']} players | exact {a['exact']}% | within 1 {a['within1']}% | within 2 {a['within2']}% | "
        f"mean error {a['mean_error']:+} | mean abs error {a['mean_abs_error']}")
    for pos, s in cal["by_position"].items():
        out(f"  {pos:6} n={s['n']:4} exact {s['exact']:5}%  within1 {s['within1']:5}%  mean {s['mean_error']:+.2f}  abs {s['mean_abs_error']}")
    out("  10 worst:")
    for w in cal["worst"]:
        out(f"    {w['name']} ({w['pos']}) EA {w['ovr']} calc {w['calc']} as {w['archetype']} ({w['diff']:+})")


def season_files(folder):
    base = SITE_DATA / folder
    return (json.loads((base / "players.json").read_text(encoding="utf-8")),
            json.loads((base / "cards.json").read_text(encoding="utf-8")), base)


def main(argv):
    if argv:
        folder = argv[0]
    else:
        idx = json.loads((SITE_DATA / "index.json").read_text(encoding="utf-8"))
        cur = next(s for s in idx["seasons"] if s["season"] == idx["current"])
        folder = cur["dir"]
    players, cards, base = season_files(folder)
    payload = build_payload(players, cards)
    text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    (base / "abilities.json").write_text(text, encoding="utf-8")
    print(f"{folder}/abilities.json  {len(text) / 1024:.1f} KB  ({len(payload['players'])} players, {len(payload['index'])} abilities indexed)")
    print_calibration(payload["calibration"])
    print("gaps:", payload["gaps"])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
