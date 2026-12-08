"""Checks for abilities.py and madden_grade.py. Run: python test_abilities.py   (the JS parity part is skipped, with a
notice, when the CFB Transfer Application folder isn't here)."""
import json
import subprocess
import tempfile
from pathlib import Path

import abilities as ab
import madden_grade as mg

CFB = Path(r"C:\Users\tripl\OneDrive\Desktop\Everything\Coding\CFB\CFB Transfer Application")
DEVS = ["Superstar", "X-Factor"]


def row(type_="Superstar", arch="Any (Overall)", bronze=70, silver=None, gold=None, silver_attrs=(), gold_attrs=(),
        slots="1 to 5", kind="rated", pos="QB"):
    return {"pos": pos, "ability": "Test", "type": type_, "arch": arch, "slots": slots, "kind": kind, "archetype_id": None,
            "thresholds": {"Bronze": bronze, "Silver": silver or bronze, "Gold": gold or bronze},
            "no_tiers": type_ == "X-Factor", "attrs": {"Bronze": [], "Silver": list(silver_attrs), "Gold": list(gold_attrs)}}


TIERED = row(silver_attrs=[("Awareness", 84), ("Stamina", 86)], gold_attrs=[("Awareness", 94), ("Stamina", 95)])


def test_bronze_only():
    r = ab.check(TIERED, 72, {"Awareness": 70, "Stamina": 70}, "Superstar", DEVS)
    assert r["tier"] == "Bronze" and r["close"] is None, r


def test_silver_short_by_n():
    r = ab.check(TIERED, 72, {"Awareness": 82, "Stamina": 86}, "Superstar", DEVS)
    assert r["tier"] == "Bronze", r
    assert r["close"] == {"tier": "Silver", "missing": [{"attr": "Awareness", "have": 82, "need": 84, "short": 2}]}, r
    far = ab.check(TIERED, 72, {"Awareness": 70, "Stamina": 86}, "Superstar", DEVS)
    assert far["tier"] == "Bronze" and far["close"] is None, far            # 14 short: not close


def test_gold():
    r = ab.check(TIERED, 90, {"Awareness": 95, "Stamina": 96}, "Superstar", DEVS)
    assert r["tier"] == "Gold" and r["close"] is None, r
    s = ab.check(TIERED, 90, {"Awareness": 91, "Stamina": 96}, "Superstar", DEVS)
    assert s["tier"] == "Silver" and s["close"]["tier"] == "Gold" and s["close"]["missing"][0]["short"] == 3, s


def test_close_to_bronze():
    r = ab.check(TIERED, 68, {"Awareness": 99, "Stamina": 99}, "Superstar", DEVS)
    assert r["tier"] is None and r["close"]["tier"] == "Bronze" and r["close"]["missing"][0]["short"] == 2, r
    assert ab.check(TIERED, 60, {"Awareness": 99, "Stamina": 99}, "Superstar", DEVS)["close"] is None


def test_xfactor_needs_the_dev_trait():
    x = row("X-Factor", bronze=60, slots="X-Factor slot")
    assert ab.check(x, 80, {}, "Superstar", DEVS)["tier"] is None            # rating is fine, dev trait is not
    assert ab.check(x, 80, {}, "X-Factor", DEVS)["tier"] == "X-Factor"
    assert ab.check(x, 58, {}, "X-Factor", DEVS)["close"]["tier"] == "X-Factor"
    assert ab.check(x, 58, {}, "Normal", DEVS)["close"] is None


def test_superstar_dev_list():
    assert ab.check(TIERED, 72, {}, "Normal", DEVS)["tier"] is None
    assert ab.check(TIERED, 72, {}, "Star", DEVS)["tier"] is None
    assert ab.check(TIERED, 72, {}, "Star", ["Star", "Superstar", "X-Factor"])["tier"] == "Bronze"   # the config list rules


def test_slots_are_shown_not_enforced():
    rows = ab.load_rows()
    assert any(r["slots"] == "3 or 4" for r in rows)
    payload = _tiny_payload(dev="Superstar", slots="3 or 4")
    assert payload["players"]["1"]["eligible"][0]["slots"] == "3 or 4"


def test_broken_and_cannot_equip_rows_never_eligible():
    for kind in ("unknown", "cannot"):
        r = row(kind=kind)
        assert ab.check(r, 99, {"Awareness": 99}, "X-Factor", DEVS) == {"tier": None, "close": None, "missing": None}
    rows = ab.load_rows()
    assert {r["ability"] for r in rows if r["kind"] == "unknown"} >= {"Ankle Breaker", "Focused Kicker"}
    assert all(r["kind"] != "rated" for r in rows if r["arch"].startswith(("Not listed", "Cannot")))


def test_any_overall_uses_overall_and_archetype_rows_use_the_archetype():
    assert ab.check(row(arch="Any (Overall)"), 70, {}, "Superstar", DEVS)["tier"] == "Gold"   # no attribute gates, equal thresholds
    assert ab.check(row(arch="Any (Overall)"), 69, {}, "Superstar", DEVS)["tier"] is None
    payload = _tiny_payload(dev="Superstar", ovr=99, arch_row=True)
    # the archetype row needs the archetype rating (here far lower than the 99 Overall): not eligible
    assert all(e["ability"] != "ArchOnly" for e in payload["players"]["1"]["eligible"]), payload["players"]["1"]


def test_position_mapping():
    assert ab.CSV_POSITIONS["LEDGE"] == ab.CSV_POSITIONS["REDGE"] == "EDGE"
    assert ab.CSV_POSITIONS["LT"] == ab.CSV_POSITIONS["RT"] == "OT"
    assert ab.CSV_POSITIONS["LG"] == ab.CSV_POSITIONS["RG"] == "OG"
    assert ab.CSV_POSITIONS["FS"] == ab.CSV_POSITIONS["SS"] == "S"
    assert ab.CSV_POSITIONS["WILL"] == ab.CSV_POSITIONS["SAM"] == "OLB" and ab.CSV_POSITIONS["MIKE"] == "MLB"
    assert ab.CSV_POSITIONS["K"] == ab.CSV_POSITIONS["P"] == "K/P"
    assert mg.group_for("LEDGE") == "DE" and mg.group_for("WILL") == "OLB" and mg.group_for("MIKE") == "MLB"


def test_missing_rating_is_reported_not_guessed():
    r = ab.check(TIERED, 72, {"Awareness": 99, "Stamina": None}, "Superstar", DEVS)
    assert r["missing"] == "missing rating: Stamina" and r["tier"] == "Bronze" and r["close"] is None, r
    n = ab.check(row(arch="Strong Arm"), None, {}, "Superstar", DEVS)
    assert n["tier"] is None and n["missing"] == "missing rating: Strong Arm rating", n


def test_csv_and_tables_load_cleanly():
    rows = ab.load_rows()                                   # raises on an unknown attribute or archetype name
    assert len(rows) == 384 and sum(r["kind"] == "rated" for r in rows) > 360
    assert set(mg.RATING_KEYS.values()) >= {f for g in mg.load()["by_group"].values() for a in g for f in a["weights"]}


def test_unknown_attribute_fails_the_build():
    with tempfile.TemporaryDirectory() as d:
        p = Path(d) / "a.csv"
        p.write_text("Position,Ability,Type,Archetype,Bronze,Silver,Gold,Silver Attributes,Gold Attributes,Ability Slots\n"
                     "QB,X,Superstar,Any (Overall),70,70,70,Telekinesis 80,Telekinesis 90,1\n", encoding="utf-8")
        try:
            ab.load_rows(p)
        except ab.AbilityDataError as e:
            assert "Telekinesis" in str(e)
        else:
            raise AssertionError("an unknown attribute name should fail the build")


def _tiny_payload(dev, slots="1 to 5", ovr=80, arch_row=False):
    cols = list(ab.ATTRIBUTES.values())
    players = [{"id": 1, "pos": "QB", "name": "Test Qb", "ovr": ovr, "dev": dev}]
    vals = [60] * len(cols)
    cards = {"cols": cols, "rows": {"1": vals}, "info": {"1": {"abilities": [["Held", "Gold", 80]]}}}
    rows = [row(slots=slots) | {"ability": "AnyOne"}]
    if arch_row:
        rows.append(row(arch="Strong Arm") | {"ability": "ArchOnly", "archetype_id": "QB_StrongArm", "bronze": 90} | {"thresholds": {"Bronze": 90, "Silver": 90, "Gold": 90}})
    return ab.build_payload(players, cards, config={"superstar_devs": DEVS, "close": 3, "off": 2}, rows=rows)


def test_equipped_comes_from_the_card_info():
    assert _tiny_payload("Superstar")["players"]["1"]["equipped"] == ["Held"]


def test_index_lists_holders_and_qualifiers():
    idx = _tiny_payload("Superstar")["index"]
    held = idx["Held"][0]                                        # equipped but no row to qualify for: a holder only, at his equipped tier
    assert held["has"] and not held["can"] and held["tier"] == "Gold", held
    anyone = idx["AnyOne"][0]                                    # qualifies but not equipped: a qualifier only
    assert anyone["can"] and not anyone["has"], anyone


def test_holder_who_also_qualifies_is_both():
    cols = list(ab.ATTRIBUTES.values())
    cards = {"cols": cols, "rows": {"1": [60] * len(cols)}, "info": {"1": {"abilities": [["AnyOne", "Silver", 80]]}}}
    players = [{"id": 1, "pos": "QB", "name": "Test Qb", "ovr": 80, "dev": "Superstar"}]
    out = ab.build_payload(players, cards, config={"superstar_devs": DEVS, "close": 3, "off": 2}, rows=[row() | {"ability": "AnyOne"}])
    e = out["index"]["AnyOne"][0]
    assert e["has"] and e["can"] and e["tier"] == "Silver" and len(out["index"]["AnyOne"]) == 1, e


def test_off_players_rows_are_estimated():
    p = _tiny_payload("Superstar")["players"]["1"]               # ratings of 60 across the board do not give an Overall of 80
    assert p["ovr_match"] == "off" and all(e.get("estimated") for e in p["eligible"]), p


def test_js_parity():
    js = CFB / "lib" / "maddenOverall.js"
    if not js.exists():
        print("SKIPPED test_js_parity: the CFB Transfer Application folder isn't here")
        return
    data_dir = ab.SITE_DATA
    idx = json.loads((data_dir / "index.json").read_text(encoding="utf-8"))
    folder = next(s for s in idx["seasons"] if s["season"] == idx["current"])["dir"]
    players, cards, _ = ab.season_files(folder)
    cols = cards["cols"]
    dump = []
    for p in players:
        site = {c: v for c, v in zip(cols, cards["rows"][str(p["id"])]) if v is not None}
        dump.append({"id": p["id"], "pos": p["pos"], "ratings": mg.madden_ratings(site)})
    js_code = ("const m=require(process.argv[1]);const fs=require('fs');const d=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));"
               "const M={LEDGE:'LE',REDGE:'RE',MIKE:'MLB',WILL:'LOLB',SAM:'ROLB'};"
               "fs.writeFileSync(process.argv[3],JSON.stringify(d.map(p=>m.gradeAll(M[p.pos]||p.pos,p.ratings)"
               ".map(g=>[g.archetype,g.overall,g.raw]))));")
    with tempfile.TemporaryDirectory() as t:
        src, dst = Path(t) / "in.json", Path(t) / "out.json"
        src.write_text(json.dumps(dump), encoding="utf-8")
        subprocess.run(["node", "-e", js_code, str(js), str(src), str(dst)], check=True)
        theirs = json.loads(dst.read_text(encoding="utf-8"))
    bad = 0
    for p, t in zip(dump, theirs):
        mine = mg.grade_all(p["pos"], p["ratings"])
        same = len(mine) == len(t) and all(a["archetype"] == b[0] and a["overall"] == b[1] and abs(a["raw"] - b[2]) < 1e-9
                                           for a, b in zip(mine, t, strict=True))
        bad += not same
    assert bad == 0, f"{bad} of {len(dump)} players graded differently by the JS and the Python"
    assert (CFB / "data" / "maddenGradeWeights.json").read_bytes() == mg.TABLE_PATH.read_bytes(), "the copied grade table has drifted from the CFB one"
    print(f"parity: {len(dump)} of {len(dump)} players identical (every archetype grade, overall and raw)")


def test_calibration_run():
    folder = None
    idx = json.loads((ab.SITE_DATA / "index.json").read_text(encoding="utf-8"))
    folder = next(s for s in idx["seasons"] if s["season"] == idx["current"])["dir"]
    players, cards, _ = ab.season_files(folder)
    cal = ab.build_payload(players, cards)["calibration"]
    ab.print_calibration(cal)
    assert cal["all"]["within1"] > 95, cal["all"]


def test_cb_overall_rows_reach_a_superstar_dev_cornerback():
    """Will James (Chiefs CB, OVR 76, Superstar): the CB 'Any (Overall)' Bronze-75 rows must show up as eligible."""
    cols = list(ab.ATTRIBUTES.values())
    vals = [60] * len(cols)
    players = [{"id": 555221529, "pos": "CB", "name": "Will James", "ovr": 76, "dev": "Superstar"}]
    cards = {"cols": cols, "rows": {"555221529": vals}, "info": {}}
    entry = ab.build_payload(players, cards)["players"]["555221529"]
    got = {e["ability"]: e["tier"] for e in entry["eligible"]}
    for name in ("Recuperation", "Return Man", "Ironman", "Menace"):
        assert got.get(name) == "Bronze", (name, got)
    players[0]["dev"] = "Normal"                                            # no dev trait: nothing, as before
    assert ab.build_payload(players, cards)["players"]["555221529"]["eligible"] == []


def test_every_csv_position_has_a_site_position():
    csv_positions = {r["pos"] for r in ab.load_rows()}
    assert csv_positions <= set(ab.CSV_POSITIONS.values()), csv_positions - set(ab.CSV_POSITIONS.values())
    idx = ab.SITE_DATA / "index.json"
    if not idx.exists():
        return
    j = json.loads(idx.read_text(encoding="utf-8"))
    folder = next(s for s in j["seasons"] if s["season"] == j["current"])["dir"]
    players, _, _ = ab.season_files(folder)
    present = {ab.CSV_POSITIONS.get(p["pos"]) for p in players}
    missing = csv_positions - present
    assert not missing, f"CSV positions with no player in {folder}: {missing}"


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
