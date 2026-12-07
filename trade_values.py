"""Magtus trade values: the reference calculation for the website's trade.json.

The league's trade calculator (a Google Sheet the commissioner picked) with the league's own changes, written
once here so the site builds the exact numbers the league agreed on. The tables are in trade-values.json next
to this file. The bot does not run this: it reads the values the site publishes in trade.json.

    python docs/trade_values.py <season data dir>      prints the top values, to check a build against

Players are valued from players.json; picks from the calculator's chart. Both are on one scale (the No. 1
pick is 3000), so a side's players and picks add up.
"""

from __future__ import annotations

import json
import sys
from collections import defaultdict
from pathlib import Path

TABLES = json.loads((Path(__file__).with_name("trade-values.json")).read_text(encoding="utf-8"))

# Madden 26 positions to the sheet's.
POSITION = {"LEDGE": "LE", "REDGE": "RE", "MIKE": "MLB", "SAM": "LOLB", "WILL": "ROLB", "LS": "P"}
YEAR_SHARE = (1.0, 0.6, 0.4)          # a pick in the next draft, the one after, the one after that


def sheet_position(pos: str) -> str:
    return POSITION.get(pos, pos)


def cap_bucket(cap_hit: float | None) -> str:
    m = (cap_hit or 0) / 1e6
    for limit, key in ((15, ">$15m"), (10, "$10m - $15m"), (7, "$7m - $10m"), (4, "$4m - $7m"), (2, "$2m - $4m"), (1, "$1m - $2m")):
        if m > limit:
            return key
    return "<$1m"


def rank_bucket(rank: int) -> str:
    for limit, key in ((3, "Top 3"), (5, "Top 5"), (16, "Top 16"), (32, "Top 32"), (64, "Top 64")):
        if rank <= limit:
            return key
    return "Lower than 64"


def position_ranks(players: list[dict]) -> dict:
    """Each rostered player's OVR rank at his (sheet) position, league-wide; ties keep file order."""
    by_pos = defaultdict(list)
    for p in players:
        if p.get("team"):
            by_pos[sheet_position(p["pos"])].append(p)
    ranks = {}
    for group in by_pos.values():
        for i, p in enumerate(sorted(group, key=lambda p: -p["ovr"])):
            ranks[p["id"]] = i + 1
    return ranks


def player_value(p: dict, rank: int, t: dict = TABLES) -> float:
    """One player's trade value. `rank`: from position_ranks."""
    lg = t["league"]
    pos = sheet_position(p["pos"])
    qb = pos == "QB"
    r = p.get("ratings") or {}
    ovr = int(p["ovr"])
    age = min(max(int(p.get("age") or 26), 20), 40)
    dev = p.get("dev") or "Normal"

    if qb and ovr < 67:               # low-OVR QBs: only the arm and the legs count
        thp_floor, thp_each = lg["qb_under_67"]["per_throw_power_point_over"]
        spd_floor, spd_each = lg["qb_under_67"]["per_speed_point_over"]
        return float(thp_each * max(0, (r.get("throwPower") or 0) - thp_floor)
                     + spd_each * max(0, (r.get("speed") or 0) - spd_floor))

    if qb and age < 26:               # young QBs at a projected OVR
        ovr = min(99, round(ovr + lg["qb_growth_per_year_under_26"].get(dev, 0) * (26 - age)))
    base = t["ovr_online"].get(str(ovr), 0)
    if not base:                      # under 40 OVR
        return 0.0

    age_term = t["age"][str(age)]
    if qb and age_term < 0:           # QBs past their prime lose value faster
        age_term *= lg["qb_age_decline_times"]
    left = min(max(int(p.get("left") or 1), 1), 7)
    m = (t["position"][pos] + age_term + t["years_left"][str(left)] + t["cap_hit"][cap_bucket(p.get("capHit"))]
         + t["rank_in_position"][rank_bucket(rank)] + t["dev"].get(dev, t["dev"]["Normal"]))
    if r.get("speed") is not None:
        m += t["speed_60_to_99"][pos][min(max(int(r["speed"]), 60), 99) - 60]
    if qb:
        m += lg["qb_dev_bonus"].get(dev, 0)
        if r.get("throwPower") is not None:
            tp = lg["qb_throw_power"]
            m += min(max((r["throwPower"] - 90) * tp["per_point_over_90"], tp["min"]), tp["max"])
    scale = 1 if pos in lg["scale_skips"] else lg["scale"]
    return round(max(0.0, base * (1 + m) * scale), 1)


def player_values(players: list[dict]) -> dict[str, float]:
    """trade.json's "players": {player id: value} for every rostered player."""
    ranks = position_ranks(players)
    return {str(p["id"]): player_value(p, ranks[p["id"]]) for p in players if p.get("team")}


def pick_value(rnd: int, slot: int, years_out: int, t: dict = TABLES) -> float:
    """A pick's value: the calculator's chart at its overall number, times 100% / 60% / 40% by draft."""
    if not 0 <= years_out < len(YEAR_SHARE):
        return 0.0
    chart = t["pick_online_by_overall"]
    overall = min(max((int(rnd) - 1) * 32 + int(slot), 1), 224)
    return round(chart[overall - 1] * YEAR_SHARE[years_out], 1)


def main(data_dir: str) -> None:
    players = json.loads((Path(data_dir) / "players.json").read_text(encoding="utf-8"))
    values = player_values(players)
    names = {str(p["id"]): f"{p['name']} ({p['pos']} {p['ovr']}, {p['age']})" for p in players}
    for pid, v in sorted(values.items(), key=lambda kv: -kv[1])[:15]:
        print(f"{v:9,.1f}  {names[pid]}")


if __name__ == "__main__":
    main(sys.argv[1])
