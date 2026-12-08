"""Madden's Overall and archetype grades, ported from the CFB Transfer Application's lib/maddenOverall.js.

Every archetype valid for a position is graded; the best grade is the player's Overall and its archetype is his
archetype. The weights are EA's own per-archetype tables (data/abilities/maddenGradeWeights.json, loaded from file:
swap the file and rebuild to update). Ratings are keyed by Madden field name (SpeedRating...); RATING_KEYS maps
the site's short keys onto them. test_abilities.py runs this against the JS on every current player.

    grade_all("QB", ratings)  -> every archetype for the position, best first
    best_grade("QB", ratings) -> {"archetype", "overall", "raw"} or None
"""
import json
import math
from pathlib import Path

TABLE_PATH = Path(__file__).resolve().parent / "data" / "abilities" / "maddenGradeWeights.json"

OVERALL_MAX, OVERALL_MIN = 99, 0
MIN_WEIGHT_COVERAGE = 0.5         # an archetype is only graded when at least this share of its weight is present

# site rating key -> Madden field name. Every weight key in the table is covered (checked by test_abilities).
RATING_KEYS = {
    "accel": "AccelerationRating", "agility": "AgilityRating", "aware": "AwarenessRating", "bCV": "BCVisionRating",
    "blockShed": "BlockSheddingRating", "breakSack": "BreakSackRating", "breakTackle": "BreakTackleRating",
    "carry": "CarryingRating", "cIT": "CatchInTrafficRating", "catch": "CatchingRating",
    "changeOfDirection": "ChangeOfDirectionRating", "routeRunDeep": "DeepRouteRunningRating",
    "finesseMoves": "FinesseMovesRating", "hitPower": "HitPowerRating", "impactBlock": "ImpactBlockingRating",
    "jukeMove": "JukeMoveRating", "jump": "JumpingRating", "kickAcc": "KickAccuracyRating",
    "kickPower": "KickPowerRating", "leadBlock": "LeadBlockRating", "longSnap": "LongSnapRating",
    "manCover": "ManCoverageRating", "routeRunMed": "MediumRouteRunningRating",
    "passBlockFinesse": "PassBlockFinesseRating", "passBlockPower": "PassBlockPowerRating",
    "passBlock": "PassBlockRating", "playAction": "PlayActionRating", "playRec": "PlayRecognitionRating",
    "powerMoves": "PowerMovesRating", "press": "PressRating", "pursuit": "PursuitRating",
    "release": "ReleaseRating", "runBlockFinesse": "RunBlockFinesseRating", "runBlockPower": "RunBlockPowerRating",
    "runBlock": "RunBlockRating", "routeRunShort": "ShortRouteRunningRating", "specCatch": "SpectacularCatchRating",
    "speed": "SpeedRating", "spinMove": "SpinMoveRating", "stiffArm": "StiffArmRating",
    "strength": "StrengthRating", "tackle": "TackleRating", "throwAccDeep": "ThrowAccuracyDeepRating",
    "throwAccMid": "ThrowAccuracyMidRating", "throwAccShort": "ThrowAccuracyShortRating",
    "throwOnRun": "ThrowOnTheRunRating", "throwPower": "ThrowPowerRating",
    "throwUnderPressure": "ThrowUnderPressureRating", "truck": "TruckingRating", "zoneCover": "ZoneCoverageRating",
}

# the site's position codes -> Madden's (the table groups LT/RT, LG/RG, LE/RE, LOLB/ROLB, FS/SS, K/P)
SITE_POSITIONS = {"LEDGE": "LE", "REDGE": "RE", "MIKE": "MLB", "WILL": "LOLB", "SAM": "ROLB"}

_table = None


def load():
    global _table
    if _table is None:
        raw = json.loads(TABLE_PATH.read_text(encoding="utf-8"))
        by_group = {}
        for a in raw["archetypes"]:
            by_group.setdefault(a["pos"], []).append(a)
        _table = {"groups": raw["positionGroups"], "by_group": by_group, "meta": raw["_meta"]}
    return _table


def madden_position(pos):
    """A site position code (MIKE, LEDGE...) as Madden's (MLB, LE...)."""
    return SITE_POSITIONS.get(pos, pos)


def group_for(position):
    return load()["groups"].get(madden_position(position))


def round_half_up(x):
    return math.floor(x + 0.5)


def _finite(v):
    try:
        return math.isfinite(float(v))
    except (TypeError, ValueError):
        return False


def _raw_grade(ratings, arch):
    span = arch["desiredHigh"] - arch["desiredLow"]
    if not span:
        return None
    total = den = 0
    used = []
    for f, w in arch["weights"].items():                # plain left-to-right sums, as the JS does: sum() is compensated
        total += w                                      # on Python 3.12+ and lands ties a rounding error apart
        if _finite(ratings.get(f)):
            used.append((f, w))
            den += w
    if not (total > 0 and den / total >= MIN_WEIGHT_COVERAGE) or den == 0:
        return None
    num = 0
    for f, w in used:
        num += (((float(ratings[f]) - arch["desiredLow"]) / span) * 99) * w
    return num / den


def grade_all(position, ratings):
    """Every archetype this position could be graded as, best first: [{archetype, overall, raw}]."""
    group = group_for(position)
    if not group:
        return []
    out = []
    for a in load()["by_group"].get(group, []):
        raw = _raw_grade(ratings, a)
        if raw is not None:
            out.append({"archetype": a["archetype"], "overall": max(OVERALL_MIN, min(OVERALL_MAX, round_half_up(raw))),
                        "raw": raw})
    out.sort(key=lambda x: -x["raw"])                  # stable, like JS's sort
    return out


def best_grade(position, ratings):
    ranked = grade_all(position, ratings)
    return ranked[0] if ranked else None


def madden_ratings(site_ratings):
    """{site key: value} -> {Madden field name: value} (keys with no mapping are dropped)."""
    return {RATING_KEYS[k]: v for k, v in site_ratings.items() if k in RATING_KEYS and v is not None}
