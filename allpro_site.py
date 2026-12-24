"""All-Pro teams for the site: Side Scripts' season/allpro.py picks them (the same scoring as the Discord post),
this reshapes one season's picks into app/public/data/<edition>/sN/allpro.json.

allpro.py is imported, not copied: its picks and its stat lines stay the league's one source of truth.
It imports graphs (matplotlib) only for the Discord post's week lookup, so a machine without matplotlib
gets an empty stand-in for it.
"""
import contextlib
import math
import sys
import types

import pandas as pd

import manual_stats

try:
    import allpro
except ImportError:                                  # no matplotlib: graphs is only used by allpro.main()
    sys.modules.setdefault("graphs", types.ModuleType("graphs"))
    import allpro

SIDES = ("Offense", "Defense", "Special Teams")
TEAMS = ("First Team", "Second Team")

FB_OVR_WEIGHT = 0.5        # fullbacks: points per OVR above the average fullback with a touch (production is small)


# ---------- the commissioner's hand-collected sheets (data/manual/<season dir>/, see manual_stats.py) ----------
# allpro.py reads its own Data/history/season_N/MC_blocking.csv and the EA export's TFL column (which this league's
# export leaves out). The site keeps the sheets in its own repo, so while a season is ranked they stand in for both:
#   MC_blocking.csv   allpro.blocking() returns it, so score_ol uses each lineman's own sacks allowed per snap
#   MC_tfl.csv        replaces the EA TFL column (leaders only: blank = under the sheet's cutoff, which allpro
#                     estimates from tackles, kept below the cutoff)
def _blocking_frame(season):
    sheet = manual_stats.blocking(season)
    if not sheet:
        return None
    df = pd.DataFrame.from_dict(sheet, orient="index").rename(columns={"dp": "downsPlayed", "sa": "sacksAllowed"})
    df.index.name = "rosterId"
    return df[["downsPlayed", "sacksAllowed"]]


def _site_tfl(r):
    """TFL piece of a defender's stat line: the sheet's number, or 'under N' for anyone below its cutoff."""
    if not r["tfl_in_export"]:
        return ""
    if r["tfl_listed"]:
        return f"{allpro.n(r['defTotalTFL'], '{:g}')} TFL"
    return f"under {allpro.n(r['tfl_cutoff'])} TFL"


def _site_load(orig, season):
    def load(s=None):
        df = orig(s)
        tfl = manual_stats.tfl(season)
        if tfl:
            listed = pd.Series(df.index.map(tfl), index=df.index)
            df["defTotalTFL"] = listed.fillna(0)
            df["tfl_listed"] = listed.notna()
            df["tfl_in_export"] = True
            df["tfl_cutoff"] = min(tfl.values())
        return df
    return load


def _score_fb(df, ctx):
    """Fullbacks: rushing and receiving production (allpro's skill scoring), plus a little OVR."""
    df = allpro.score_skill(df, ctx)
    if len(df):
        df["score"] += FB_OVR_WEIGHT * (df["playerBestOvr"] - df["playerBestOvr"].mean())
    return df


@contextlib.contextmanager
def _site_data(season):
    """allpro with the site's sheets and fullback scoring; allpro is put back as it was afterwards."""
    saved = {k: getattr(allpro, k) for k in ("load", "blocking", "tfl")}
    spots_fb = allpro.SPOTS["FB"]
    has_tfl = bool(manual_stats.tfl(season))
    if has_tfl:
        allpro.load = _site_load(saved["load"], season)
        allpro.tfl = _site_tfl
    frame = _blocking_frame(season)
    if frame is not None:
        allpro.blocking = lambda s: frame
    allpro.SPOTS["FB"] = {**spots_fb, "score": _score_fb}
    try:
        yield frame is not None, has_tfl
    finally:
        for k, v in saved.items():
            setattr(allpro, k, v)
        allpro.SPOTS["FB"] = spots_fb


# ---------- stat lines ----------
def _line_ol(r):
    ovr = f"{r['playerBestOvr']:.0f} OVR"
    if r["has_blocking"]:
        return f"{allpro.n(r['downsPlayed'])} downs · {allpro.count(r['sacksAllowed'], 'sack')} allowed · {ovr}"
    if r["sack_floor"] == r["sack_floor"]:           # a sheet exists but he isn't on it
        return f"{r['sack_floor']:.0f}+ sacks allowed · {ovr}"
    return allpro.line_ol(r)                         # no sheet: allpro's own line (team sack rate)


def _line_fb(r):
    n = allpro.n
    bits = [f"{n(r['rushTotalYds'])} rush yds" if r["rushTotalAtt"] else "",
            f"{n(r['rushTotalTDs'])} rush TD" if r["rushTotalTDs"] else "",
            f"{n(r['recTotalCatches'])} rec" if r["recTotalCatches"] else "",
            f"{n(r['recTotalYds'])} rec yds" if r["recTotalCatches"] else "",
            f"{n(r['recTotalTDs'])} rec TD" if r["recTotalTDs"] else "",
            f"{r['playerBestOvr']:.0f} OVR"]
    return " · ".join(b for b in bits if b)


LINES = {"OT": _line_ol, "OG": _line_ol, "C": _line_ol, "FB": _line_fb}


def payload(season, players):
    """{sides: [{side, spots: [{spot, first: [pick], second: [pick]}]}]} or None when the season has no stats.
    A pick is {id, name, team, pos, score, line}; id is EA's rosterId, the same as players.json "id"."""
    with _site_data(season) as (has_blocking, has_tfl):
        ranked = allpro.rank_all(season)
    if all(r.empty for r in ranked.values()):
        return None
    by_id = {p["id"]: p for p in players}

    def pick(spot, rid, r):
        p = by_id.get(int(rid))
        return {"id": int(rid), "uid": p.get("uid") if p else None, "name": r["fullName"],
                "team": r["team"] if isinstance(r["team"], str) else None, "pos": r["position"],
                "score": round(float(r["score"]), 1), "line": LINES.get(spot, allpro.SPOTS[spot]["line"])(r)}

    sides = []
    for side in SIDES:
        spots = []
        for spot, s in allpro.SPOTS.items():
            if s["side"] != side:
                continue
            k, df = s["slots"], ranked[spot]
            teams = [[pick(spot, rid, r) for rid, r in df.iloc[t * k:(t + 1) * k].iterrows()] for t in range(len(TEAMS))]
            spots.append({"spot": spot, "slots": k, "first": teams[0], "second": teams[1]})
        sides.append({"side": side, "spots": spots})
    return {"sides": sides, "labels": list(TEAMS),
            "note": ("Every position is scored in one shared currency (roughly fantasy points). Offensive linemen: "
                     + ("each lineman's own sacks allowed against the snaps he played" if has_blocking
                        else "the team's sack rate")
                     + " plus the team's run blocking. Fullbacks: rushing and receiving production plus a little "
                     "OVR. Defense: tackles, sacks, tackles for loss, takeaways, pass breakups and TDs"
                     + (" (tackles for loss from the game's leaderboard, which lists only the leaders)"
                        if has_tfl else "")
                     + ". Kickers: field goals made (+ a 50+ bonus) minus misses. "
                     "Punters: net average above the league's, plus punts inside the 20.")}


def _clean(o):
    """NaN-free copy (JSON has no NaN)."""
    if isinstance(o, float) and not math.isfinite(o):
        return None
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, list):
        return [_clean(v) for v in o]
    return o
