"""Magtus trade values: the reference calculation for the website's players.json "tv" and trade.json's "players".

The league's trade calculator (a Google Sheet the commissioner picked) with the league's own changes, written
once here so the site builds the exact numbers the league agreed on. The tables are in trade-values.json next
to this file. The bot does not run this: it reads the values the site publishes in trade.json.

    python trade_values.py <season data dir>      prints the top values, to check a build against
    python test_trade_values.py                   the checks (also collected by pytest)

A player is valued in two steps:
  1. calculator_value: the calculator's formula on its own chart (ovr_online, pick_online_by_overall). Under 80
     OVR the league's low-OVR rules (trade-values.json "low_ovr") read the chart at an effective OVR that counts
     physicals and youth, damp a young player's age boost and penalties, and cut the lowest values. 80+ OVR and
     QBs under 67 are the calculator's own numbers.
  2. on_builder_chart: that number placed on the pick chart the trade builder and trade.json's picks use (the
     Jimmy Johnson chart, Side Scripts core/pick_ledger.py _CHART, the next draft at full value). A value keeps its
     slot: the fractional overall pick it sits at on the calculator's pick chart is read off the builder's chart.
     The No. 1 pick and up stay as they are (3000 on both); under the last pick (No. 224) it scales down in a line.
So a player's "tv" and trade.json's pick values add up on one scale (the No. 1 pick is 3000).
"""

from __future__ import annotations

import json
import math
import os
import sys
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
TABLES = json.loads((HERE / "trade-values.json").read_text(encoding="utf-8"))
SIDE_SCRIPTS = Path(os.environ.get("MADDEN_SIDE_SCRIPTS", HERE.parent / "Side Scripts")).resolve()

# Madden 26 positions to the sheet's.
POSITION = {"LEDGE": "LE", "REDGE": "RE", "MIKE": "MLB", "SAM": "LOLB", "WILL": "ROLB", "LS": "P"}
YEAR_SHARE = (1.0, 0.6, 0.4)          # a pick in the next draft, the one after, the one after that
PICKS = 224                           # 7 rounds of 32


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


# ---------- the builder's pick chart ----------
_builder_chart: list[float] | None = None


def builder_chart() -> list[float]:
    """The pick chart the trade builder and trade.json use, overall pick 1-224: Side Scripts core/pick_ledger.py
    _CHART, read from there so there's one copy. Importing pick_ledger imports Side Scripts' project.py, which moves
    the working directory to Side Scripts; it's put back."""
    global _builder_chart
    if _builder_chart is None:
        core = SIDE_SCRIPTS / "core"
        if "pick_ledger" not in sys.modules:
            if not (core / "pick_ledger.py").exists():
                raise FileNotFoundError(f"Can't find Side Scripts' core/pick_ledger.py under {SIDE_SCRIPTS} "
                                        "(set MADDEN_SIDE_SCRIPTS)")
            if str(core) not in sys.path:
                sys.path.append(str(core))
        cwd = os.getcwd()
        try:
            import pick_ledger
        finally:
            os.chdir(cwd)
        chart = [float(v) for v in pick_ledger._CHART]
        if len(chart) != PICKS:
            raise ValueError(f"pick_ledger._CHART has {len(chart)} picks, not {PICKS}")
        _builder_chart = chart
    return _builder_chart


def on_builder_chart(value: float, t: dict = TABLES) -> float:
    """A value on the calculator's scale placed on the builder's chart, at the same (fractional) overall pick: between
    two neighbouring picks of pick_online_by_overall it's read the same share of the way between the builder's values
    for them. The No. 1 pick and up stay as they are; under pick 224 it scales in a line from 0. Not rounded."""
    if value <= 0:
        return 0.0
    online = t["pick_online_by_overall"][:PICKS]
    if value >= online[0]:
        return float(value)
    jj = builder_chart()
    for i in range(1, PICKS):
        if value >= online[i]:
            hi, lo = online[i - 1], online[i]
            slot = i + (hi - value) / (hi - lo)               # 1-based overall pick, fractional
            whole = int(math.floor(slot))
            share = slot - whole
            a, b = jj[whole - 1], jj[min(whole, PICKS - 1)]
            return a + (b - a) * share
    return jj[-1] * value / online[-1]


# ---------- the low-OVR rules ----------
def rating_group(pos: str, t: dict = TABLES) -> str:
    return t["low_ovr"]["physicals"]["groups"].get(pos, pos)


def _percentile(values: list[float], q: float) -> float:
    """q-th percentile (0-100), linear between the two nearest ranks (numpy's default)."""
    values = sorted(values)
    k = (len(values) - 1) * q / 100
    f = math.floor(k)
    c = min(f + 1, len(values) - 1)
    return values[f] + (values[c] - values[f]) * (k - f)


def rating_levels(players: list[dict], t: dict = TABLES) -> dict:
    """{group: {rating: (average level, elite level)}} among the rostered players: the percentiles in low_ovr."""
    ph = t["low_ovr"]["physicals"]
    by = defaultdict(lambda: defaultdict(list))
    for p in players:
        if not p.get("team"):
            continue
        g = rating_group(p["pos"], t)
        for k in ph["weights"].get(g, {}):
            v = (p.get("ratings") or {}).get(k)
            if v is not None:
                by[g][k].append(v)
    return {g: {k: (_percentile(v, ph["average_percentile"]), _percentile(v, ph["elite_percentile"])) for k, v in d.items()}
            for g, d in by.items()}


def physical_points(p: dict, levels: dict, t: dict = TABLES) -> float:
    """OVR points for physicals: over the elite level adds, under the average level takes away (weighted)."""
    ph = t["low_ovr"]["physicals"]
    g = rating_group(p["pos"], t)
    r = p.get("ratings") or {}
    lv = levels.get(g, {})
    total = 0.0
    for k, w in ph["weights"].get(g, {}).items():
        v = r.get(k)
        if v is None or k not in lv:
            continue
        avg, elite = lv[k]
        if v > elite:
            total += ph["per_point_over_elite"] * w * (v - elite)
        elif v < avg:
            total -= ph["per_point_under_average"] * w * (avg - v)
    return min(max(total, ph["min"]), ph["max"])


def chart_at(eff: float, t: dict = TABLES) -> float:
    """ovr_online at a fractional OVR (a straight line between whole OVRs); under 40, nothing."""
    eff = min(eff, 99.0)
    if eff < 40:
        return 0.0
    lo = math.floor(eff)
    hi = min(lo + 1, 99)
    a, b = t["ovr_online"][str(lo)], t["ovr_online"][str(hi)]
    return a + (b - a) * (eff - lo)


def _fade_in(ovr: float, low: float, lo: dict) -> float:
    """`low` at damp_from OVR and under, rising in a line to 1 at damp_to."""
    a, b = lo["damp_from"], lo["damp_to"]
    if ovr <= a:
        return low
    if ovr >= b:
        return 1.0
    return low + (1 - low) * (ovr - a) / (b - a)


# ---------- player values ----------
def calculator_value(p: dict, rank: int, levels: dict, t: dict = TABLES) -> float:
    """One player's value on the calculator's own scale, rounded to 0.1. rank: from position_ranks; levels: from
    rating_levels (the same season's players)."""
    lg = t["league"]
    lo = t["low_ovr"]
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

    projected = False
    if qb and age < 26:               # young QBs at a projected OVR
        grown = min(99, round(ovr + lg["qb_growth_per_year_under_26"].get(dev, 0) * (26 - age)))
        projected = grown != ovr
        ovr = grown

    # the chart read at an effective OVR: physicals and youth, in full at full_at_or_under, gone by gone_at
    full, gone = lo["full_at_or_under"], lo["gone_at"]
    weight = 1.0 if ovr <= full else max(0.0, (gone - ovr) / (gone - full))
    phys = physical_points(p, levels, t)
    yo = lo["youth"]
    youth = 0.0 if projected else min(yo["max"], yo["per_year"] * max(0, yo["under"] - age))
    eff = ovr + weight * (phys + youth)
    eff = min(eff, max(ovr, lo["eff_cap"]))      # nobody under 80 is read off the 80+ chart
    base = chart_at(eff, t)
    if not base:                      # under 40
        return 0.0

    age_term = t["age"][str(age)]
    if age_term > 0:                  # a young age counts for less at a low OVR
        age_term *= _fade_in(ovr, lo["young_age_value_at_damp_from"], lo)
    if qb and age_term < 0:           # QBs past their prime lose value faster
        age_term *= lg["qb_age_decline_times"]
    if not p.get("capHit") and not p.get("left"):  # no contract: neither years left nor cap hit counts
        years_term = cap_term = 0.0
    else:
        left = min(max(int(p.get("left") or 1), 1), 7)
        years_term, cap_term = t["years_left"][str(left)], t["cap_hit"][cap_bucket(p.get("capHit"))]
    pos_term = t["position"][pos]
    m = (pos_term + age_term + years_term + cap_term
         + t["rank_in_position"][rank_bucket(rank)] + t["dev"].get(dev, t["dev"]["Normal"]))
    if r.get("speed") is not None:
        m += t["speed_60_to_99"][pos][min(max(int(r["speed"]), 60), 99) - 60]
    if qb:
        m += lg["qb_dev_bonus"].get(dev, 0)
        if r.get("throwPower") is not None:
            tp = lg["qb_throw_power"]
            m += min(max((r["throwPower"] - 90) * tp["per_point_over_90"], tp["min"]), tp["max"])

    # A young player's (age value not negative) net-negative rest of the multiplier (rank, dev, years, cap...) counts
    # for less at a low OVR; a negative position value (K, P, FB) stays out of that. Anyone 27 and up keeps every
    # penalty, and at damp_to OVR and up nothing changes (m is left exactly as the calculator sums it).
    if t["age"][str(age)] >= 0:
        kept = min(pos_term, 0.0)
        rest = m - kept
        damp = _fade_in(ovr, lo["young_negative_rest_at_damp_from"], lo)
        if rest < 0 and damp < 1:
            m = rest * damp + kept

    scale = 1 if pos in lg["scale_skips"] else lg["scale"]
    cut = lo["cut"] ** max(0.0, lo["cut_under"] - eff)
    return round(max(0.0, base * (1 + m) * scale * cut), 1)


def player_value(p: dict, rank: int, levels: dict, t: dict = TABLES) -> float:
    """One player's trade value on the builder's chart, rounded to 0.1 (players.json "tv")."""
    return round(on_builder_chart(calculator_value(p, rank, levels, t), t), 1)


def player_values(players: list[dict], t: dict = TABLES) -> dict[str, float]:
    """trade.json's "players": {player id: value} for every rostered player."""
    ranks = position_ranks(players)
    levels = rating_levels(players, t)
    return {str(p["id"]): player_value(p, ranks[p["id"]], levels, t) for p in players if p.get("team")}


def pick_value(rnd: int, slot: int, years_out: int, t: dict = TABLES) -> float:
    """A pick on the calculator's own chart (pick_online_by_overall), times 100% / 60% / 40% by draft. This is the
    scale calculator_value is on, not the published one: trade.json's picks and players.json's "tv" are on the
    builder's chart (pick_ledger.chart_value, on_builder_chart)."""
    if not 0 <= years_out < len(YEAR_SHARE):
        return 0.0
    chart = t["pick_online_by_overall"]
    overall = min(max((int(rnd) - 1) * 32 + int(slot), 1), PICKS)
    return round(chart[overall - 1] * YEAR_SHARE[years_out], 1)


def main(data_dir: str) -> None:
    players = json.loads((Path(data_dir) / "players.json").read_text(encoding="utf-8"))
    values = player_values(players)
    names = {str(p["id"]): f"{p['name']} ({p['pos']} {p['ovr']}, {p['age']})" for p in players}
    for pid, v in sorted(values.items(), key=lambda kv: -kv[1])[:15]:
        print(f"{v:9,.1f}  {names[pid]}")


if __name__ == "__main__":
    main(sys.argv[1])
