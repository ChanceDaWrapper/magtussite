"""The site's weekly and seasonal extras, built from the same Side Scripts code the graphics use (so the
numbers on the site and in Discord always match). build_data.py calls these; each returns plain JSON data.

    phase_of          where the season is: preseason / regular / playoffs / offseason, and the next week
    weeks_payload     every played week: report cards, the All-Week Team, players of the week
    news_payload      every played week's stories (core/newsroom.py, or the hand-written
                      Data/news/week<N>.json) and storylines, plus a few of that week's graphics as images
    props_payload     player props for every game of the coming week (core/props.py)
    gotw_payload      the Game of the Week slate for the rest of the season (posts/gotw_schedule.py)
    clinch_payload    this week's clinching and elimination scenarios (posts/clinch.py)
    draft_odds        the race for the No. 1 pick, from the playoff simulations (posts/draft.py's order)
    offseason_payload the last draft class with grades, and the trades since last season ended
    cards_payload     the player page's full card: every rating, archetypes, abilities, contract detail,
                      scouting grades and OVR by season
"""
import contextlib
import glob
import hashlib
import io
import json
import math
import os
import sys
from pathlib import Path

import numpy as np
import pandas as pd

import cpu_odds

for sub in ("graphics", "posts"):                       # scripts the extras borrow from
    if sub not in sys.path:
        sys.path.insert(0, sub)

REG_WEEKS = 18
SUPER_BOWL_WEEK = 23
TANK_FROM = 12          # the tank-o-meter shows once this week is next up
CLINCH_FROM = 15        # clinch scenarios show once this week is next up


def quiet(fn, *args, **kwargs):
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return fn(*args, **kwargs)


def num(x, digits=1):
    if x is None:
        return None
    try:
        f = float(x)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return int(round(f)) if abs(f - round(f)) < 1e-9 else round(f, digits)


def rid_of(row):
    """A stat row's rosterId (its index name), or None."""
    if row is None:
        return None
    try:
        return int(row.name)
    except (TypeError, ValueError, AttributeError):
        return None


# ---------- PHASE ----------
def phase_of(games_out):
    """{'name', 'next', 'played'} from the site's game rows: preseason (nothing played), regular,
    playoffs (regular season over, Super Bowl not played) or offseason (Super Bowl played)."""
    reg = [g for g in games_out if not g["playoff"]]
    played = [g for g in reg if g["status"] != "upcoming"]
    left = [g for g in reg if g["status"] == "upcoming"]
    sb = [g for g in games_out if g["week"] == SUPER_BOWL_WEEK]
    if not played:
        name = "preseason"
    elif left:
        name = "regular"
    elif sb and all(g["status"] != "upcoming" for g in sb):
        name = "offseason"
    else:
        name = "playoffs"
    nxt = min((g["week"] for g in games_out if g["status"] == "upcoming"), default=None)
    return {"name": name, "next": nxt, "played": max((g["week"] for g in played), default=0),
            "tankFrom": TANK_FROM, "clinchFrom": CLINCH_FROM}


# ---------- THE WEEK ----------
def weeks_payload(season, stat_weeks):
    """Per played week: report cards (posts/report_cards.py), the All-Week Team and its O-line /
    defense of the week (graphics/all_week_team.py), players of the week (graphics/potw.py)."""
    import all_week_team as awt
    import potw
    import report_cards
    import vegas
    games = vegas.load_games(season=season)
    out = []
    for week in stat_weeks:
        entry = {"week": week}
        try:
            cards = quiet(report_cards.cards_for, games, week)
            entry["cards"] = [{"team": r.team, "opp": r.opp, "home": bool(r.home), "res": r.result,
                               "pf": int(r.scored), "pa": int(r.allowed), "pf_p": num(r.proj_for), "pa_p": num(r.proj_against),
                               "off": num(r.off), "def": num(r.dfn), "all": num(r.overall),
                               "og": r.off_grade, "dg": r.dfn_grade, "g": r.overall_grade}
                              for r in cards.itertuples()]
        except Exception as e:                                  # noqa: BLE001
            print(f"    report cards week {week}: {e}")
        lines, _ = quiet(potw.week_lines, season, week)
        if lines is not None:
            try:
                import drives
                played, _ = quiet(drives.opponents, season, week)
                mine = lines[lines["team__displayName"].isin(played)]
                picks = quiet(awt.picks, mine)
                entry["allWeek"] = [{"slot": slot, "i": i, "id": rid_of(row), "name": row.get("player__fullName"),
                                     "team": row.get("team__displayName"), "pos": row.get("player__position"),
                                     "pts": num(pts), "line": quiet(awt.stat_line, row, slot)}
                                    for (slot, i), (row, pts) in sorted(picks.items(), key=lambda kv: (kv[0][0], kv[0][1]))]
                ol, de = quiet(awt.units, season, week)
                entry["units"] = {"ol": list(ol) if ol else None, "def": list(de) if de else None}
            except Exception as e:                              # noqa: BLE001
                print(f"    all-week team week {week}: {e}")
            try:
                chosen, races = quiet(potw.pick, lines)
                entry["potw"] = {}
                for key, rid in chosen.items():
                    row = lines.loc[rid]
                    slot = "QB" if row.get("player__position") == "QB" else "X"
                    entry["potw"][key] = {"id": int(rid), "name": row.get("player__fullName"), "team": row.get("team__displayName"),
                                          "pos": row.get("player__position"), "pts": num(races[key].iloc[0]),
                                          "line": quiet(awt.stat_line, row, slot),
                                          "next": [{"id": int(r), "pts": num(p)} for r, p in races[key].iloc[1:6].items()]}
            except Exception as e:                              # noqa: BLE001
                print(f"    players of the week {week}: {e}")
        out.append(entry)
    return out


# ---------- NEWS ----------
def _news_key(season, week, cache_version, odds):
    import statsdata
    import vegas
    import newsroom
    games = vegas.load_games(season=season)
    wk = games[(games["weekIndex"] <= week - 1)][["weekIndex", "homeTeam", "awayTeam", "homeScore", "awayScore", "status"]]
    h = hashlib.sha1(f"{cache_version}-{season}-{week}".encode())
    h.update(wk.to_csv(index=False).encode())
    h.update(Path(newsroom.__file__).read_bytes())          # a change to the writer rewrites the stories
    h.update(json.dumps([odds.get(week - 1), odds.get(week)], sort_keys=True, default=str).encode())
    for p in (Path("Data/news") / f"week{week}.json", Path(statsdata.week_dir(season, week)),
              Path("Data/league_records/owners.csv")):
        if p.exists():
            h.update(str(p.stat().st_mtime).encode())
    return h.hexdigest()[:16]


def _week_news(desk, week):
    """core/newsroom.py's stories (every game, biggest news first) + recap_poster's storylines."""
    import newsroom
    import recap_poster as rp
    from recap_video import Week
    stories = quiet(newsroom.week_stories, week, desk)
    lines = []
    try:
        w = quiet(Week, week)
        for kind, head, sub, team, player in quiet(rp.storylines, w):
            lines.append({"kind": kind, "color": rp.kind_color(kind), "head": head, "sub": sub, "team": team,
                          "player": rid_of(player)})
    except Exception as e:                                      # noqa: BLE001
        print(f"    storylines week {week}: {e}")
    keep = ("gameId", "home", "away", "hs", "as", "kick", "head", "dek", "paras", "body", "star", "starName", "score",
            "tags", "how", "fw", "owners", "written")
    return {"week": week, "stories": [{k: s_.get(k) for k in keep} for s_ in stories], "storylines": lines,
            "written": any(s_.get("written") for s_ in stories)}


def news_payload(season, year, stat_weeks, public, cache_dir, cache_version, odds=None):
    """Every played week's news (newest season only: the writer reads the current exports).
    odds: {week: {team: {po, div, bye, wins, lock}}} (the playoff odds after each week), so stories can
    say how a game moved the playoff race."""
    odds = {int(k): v for k, v in (odds or {}).items()}
    desk = None
    out = []
    for week in stat_weeks:
        key = _news_key(season, week, cache_version, odds)
        path = cache_dir / f"news_s{season}_w{week:02d}_{key}.json"
        if path.exists():
            entry = json.loads(path.read_text(encoding="utf-8"))
        else:
            try:
                if desk is None:
                    import newsroom
                    desk = quiet(newsroom.Desk, season, odds)
                entry = _week_news(desk, week)
            except Exception as e:                              # noqa: BLE001
                print(f"    news week {week}: {e}")
                continue
            cache_dir.mkdir(parents=True, exist_ok=True)
            for old in cache_dir.glob(f"news_s{season}_w{week:02d}_*.json"):
                old.unlink()
            path.write_text(json.dumps(entry), encoding="utf-8")
        entry.pop("images", None)                               # the week's graphics aren't shown on the site any more
        out.append(entry)
    return out


# ---------- NEXT WEEK ----------
def props_payload(season, slate=None):
    """Every prop of every game in the coming week: {week, games: [{home, away, gotw, props: [...]}]}, plus the week
    after it as {next: {week, games}} during the regular season, so the next Game of the Week can be bet a week early.
    slate: gotw_payload's result, whose pick marks each week's Game of the Week (a game set in Madden wins)."""
    import props
    import vegas
    games = vegas.load_games(season=season)
    week = vegas.current_week(games)
    if not week or week == 22:                              # the Pro Bowl week has no games
        return None
    players = quiet(props.load_players)
    cur = _props_week(games, week, players, slate)
    if cur is None:
        return None
    out = {"week": week, "games": cur}
    if week < REG_WEEKS:
        nxt = _props_week(games, week + 1, players, slate)
        if nxt:
            out["next"] = {"week": week + 1, "games": nxt}
    return out


def _props_week(games, week, players, slate):
    import props
    import vegas
    gotw, ordered = quiet(props.order_games, vegas.predict_week(games, week - 1))
    if not ordered:
        return None
    # the week's Game of the Week: set in Madden, else the slate's pick, else props' own (the closest line)
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] == week - 1)]
    homes = {g.homeTeam for g in reg.itertuples() if is_gotw(g)}
    sw = next((w for w in (slate or {}).get("weeks", []) if w["week"] == week), None)
    if not homes and sw:
        homes = {sw["games"][i]["home"] for i in sw.get("picks") or []}
    if homes:
        ordered = sorted(ordered, key=lambda p: p["home"] not in homes)
    flagged = (lambda p: p["home"] in homes) if homes else (lambda p: p is gotw)
    defense = quiet(props.load_defense_factors, week)
    out = []
    for p in ordered:
        d = quiet(props.game_prop_data, p, players, defense)
        rows = []
        for team, trows in d["teams"].items():
            for r in trows:
                rows.append({"id": int(r["rid"]), "name": r["name"], "pos": r["pos"], "team": team, "m": r["market"],
                             "line": num(r["line"]), "o": str(r["over"]), "u": str(r["under"]),
                             "proj": num(r.get("proj")), "avg": num(r.get("avg")), "mu": num(r.get("matchup"), 2)})
            for rid, name, p1, p2 in d["anytime"][team]:
                rows.append({"id": int(rid), "name": name, "team": team, "m": "Anytime TD",
                             "o": str(props.scorer_price(p1, "Anytime TD")), "p": round(float(p1), 3)})
                rows.append({"id": int(rid), "name": name, "team": team, "m": "2+ TDs",
                             "o": str(props.scorer_price(p2, "2+ TDs")), "p": round(float(p2), 3)})
        for rid, name, team, pr in d["first_td"]:
            rows.append({"id": int(rid), "name": name, "team": team, "m": "First TD",
                         "o": str(props.scorer_price(pr, "First TD")), "p": round(float(pr), 3)})
        out.append({"home": p["home"], "away": p["away"], "gotw": flagged(p), "props": rows})
    return out


GOTW_PICKS = os.path.join("Data", "gotw_picks.csv")


def is_gotw(g):
    """A game posted as its week's Game of the Week: flagged in Madden (isGameOfTheWeek) or marked by hand / by the
    bot (manual_gotw), in Data/MC_games.csv. Works on a row tuple or dict; CSV text "False" counts as false."""
    get = g.get if isinstance(g, dict) else (lambda k, d=None: getattr(g, k, d))
    return any(v is True or str(v).strip().lower() in ("true", "1", "1.0") for v in (get("isGameOfTheWeek"), get("manual_gotw")))


def gotw_picks(year):
    """The league's chosen Games of the Week (Data/gotw_picks.csv, kept by hand): {(week, home, away): label}.
    A week can have more than one (a Thanksgiving doubleheader); label is '' when the game has no billing."""
    if not os.path.exists(GOTW_PICKS):
        return {}
    import league_records
    df = pd.read_csv(GOTW_PICKS, dtype=str).fillna("")
    # a "madden" column says which edition a pick is for (a new Madden plays the same years again); rows without
    # one are from before the column existed: Madden 27
    which = df["madden"].replace("", "Madden 27") if "madden" in df else pd.Series("Madden 27", index=df.index)
    df = df[(df["year"] == str(year)) & (which == league_records.MADDEN)]
    return {(int(r.week), r.home, r.away): r.label for r in df.itertuples()}


def gotw_score(cands, wins):
    """How much a game is worth featuring, 0 to 1: the average of where it ranks among every game left on three
    things, equally weighted: a high-scoring game (the projected total), a close one (the smallest spread) and good
    teams (the two teams' wins so far, together)."""
    together = cands["home"].map(wins).fillna(0) + cands["away"].map(wins).fillna(0)
    parts = (cands["total"].rank(pct=True), (-cands["spread"].abs()).rank(pct=True), together.rank(pct=True))
    return sum(parts) / len(parts), together


def gotw_payload(season):
    """Every week left, its games ranked by gotw_score, and the Game of the Week for each.

    A week whose Game of the Week has been posted (is_gotw: set in Madden, or marked by the bot) keeps it. Every
    other week gets the one best-scoring game; the one rule is that our pick never features a team two weeks in a
    row (counting games already played).
    Data/gotw_picks.csv (the list made before the season) isn't used for weeks still to come."""
    import gotw_schedule as gs
    import predictmadden as pm
    import vegas
    cpu_odds.install()
    league = pm.League(season=season)
    if not len(league.rem_home):
        return None
    _, avg_wins = quiet(pm.simulate, league, gs.SIMS, np.random.default_rng([season, 77]), playoffs=False)
    gp = league.M_final.sum(axis=1)
    proj_wins = dict(zip(league.teams, avg_wins))
    proj_pct = {t: avg_wins[i] / max(gp[i], 1) for i, t in enumerate(league.teams)}
    games = vegas.load_games(season=season)
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
    left = reg[reg["status"] < vegas.PLAYED]
    done = reg[reg["status"] >= vegas.PLAYED]
    wins = {}
    for g in done.itertuples():
        for t, mine, theirs in ((g.homeTeam, g.homeScore, g.awayScore), (g.awayTeam, g.awayScore, g.homeScore)):
            wins[t] = wins.get(t, 0) + (1 if mine > theirs else 0.5 if mine == theirs else 0)
    weeks = sorted(int(w) + 1 for w in left["weekIndex"].unique())
    cands = quiet(gs.candidates, games, weeks, league, proj_pct, gs.playoff_pairs(season))
    cands["score"], cands["wins"] = gotw_score(cands, wins)
    set_now = {(int(g.weekIndex) + 1, g.homeTeam) for g in reg.itertuples() if is_gotw(g)}
    slots = {w: 1 for w in weeks}

    chosen, featured = {}, {}                          # week -> [cands index]; team -> weeks featured from here on

    def feature(week, i):
        chosen.setdefault(week, []).append(i)
        for t in (cands.at[i, "home"], cands.at[i, "away"]):
            featured.setdefault(t, []).append(week)
    for i, r in cands.iterrows():                      # set in Madden: that's the pick, whatever the score says
        if (r["week"], r["home"]) in set_now:
            feature(r["week"], i)
    posted = set(chosen)
    before = {}                                        # team -> weeks it already had a Game of the Week
    for g in done.itertuples():
        if is_gotw(g):
            for t in (g.homeTeam, g.awayTeam):
                before.setdefault(t, []).append(int(g.weekIndex) + 1)
    # Week by week, nearest first, so the coming week always gets its best game (later weeks are picked again on
    # every build as records change). A week the back-to-back rule would leave short gets its best games regardless.
    for w in weeks:
        if w in posted:
            continue
        for strict in (True, False):
            for i, r in cands[cands["week"] == w].sort_values("score", ascending=False).iterrows():
                if len(chosen.get(w, [])) >= slots[w]:
                    break
                teams = (r["home"], r["away"])
                if i in chosen.get(w, []) or any(t in (cands.at[j, "home"], cands.at[j, "away"]) for j in chosen.get(w, []) for t in teams):
                    continue
                if strict and not all(abs(w - x) >= gs.MIN_GAP for t in teams for x in featured.get(t, []) + before.get(t, [])):
                    continue
                feature(w, i)

    out = []
    for week in weeks:
        wk = cands[cands["week"] == week].sort_values("score", ascending=False)
        order = list(wk.index)
        picks = sorted(order.index(i) for i in chosen.get(week, []))
        label = None
        out.append({"week": week, "pick": picks[0] if picks else None, "picks": picks, "recommended": picks[0] if picks else None,
                    "label": label, "posted": week in posted,
                    "games": [{"home": r.home, "away": r.away, "score": num(r.score, 3), "spread": num(r.spread),
                               "total": num(r.total), "wins": num(r.wins, 1), "hwp": num(r.home_win, 3), "div": bool(r.division),
                               "rematch": bool(r.rematch), "set": (week, r.home) in set_now,
                               "chosen": i in chosen.get(week, []), "label": label if i in chosen.get(week, []) else None}
                              for i, r in zip(order, wk.itertuples())]})
    return {"weeks": out, "projWins": {t: num(v, 2) for t, v in proj_wins.items()},
            "maxFeatures": None, "featured": {t: [int(x) for x in w] for t, w in featured.items()}}


def clinch_payload(season):
    """This week's clinch / elimination scenarios: [{team, goal, scenarios: [{text, p}]}] plus who's
    already in, out, or holding a division."""
    import clinch
    import predictmadden as pm
    cpu_odds.install()
    league = pm.League(season=season)
    if not len(league.rem_home):
        return None
    week, games = clinch.week_games(league)
    status = pm.lock_status(league)
    rows = []
    for t in range(len(league.teams)):
        for key, idx, headline in clinch.GOALS:
            if status[t][key][idx] or status[t][key][1 - idx]:
                continue
            if key == "seed1" and status[t]["division"][1]:
                continue
            found = clinch.find_scenarios(league, t, key, idx, games)
            if found:
                rows.append({"team": league.teams[t], "conf": league.conf[t], "goal": key, "elim": idx == 1, "head": headline,
                             "scenarios": [{"text": clinch.describe(league, t, s).replace("**", ""),
                                            "p": round(clinch.prob(league, s), 3)} for s in found]})

    def names(key, idx):
        return [league.teams[t] for t in range(len(league.teams)) if status[t][key][idx]]
    conf_name = {}
    for c, members in league.conferences.items():
        for t in members:
            conf_name[t] = c
    for r in rows:
        r["conf"] = conf_name.get(list(league.teams).index(r["team"]), r["conf"])
    return {"week": int(week), "rows": rows,
            "clinched": {"seed1": names("seed1", 0), "division": names("division", 0), "playoffs": names("playoffs", 0),
                         "out": names("playoffs", 1)}}


def draft_odds(league, d, rng, games, season):
    """{team: {p1, p3, p5, p10, avg, sosLeft, sosRank}} from the playoff simulations' detail."""
    import draft
    import rankings
    import vegas
    picks = draft.picks_from(league, d, rng)
    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS)]
    played = reg[reg["status"] >= vegas.PLAYED]
    try:
        table = quiet(rankings.build_rankings, played, list(league.teams))
        power = dict(zip(table["team"], table["power"]))
    except Exception:                                           # noqa: BLE001
        power = {t: 0.0 for t in league.teams}
    opp = [[] for _ in league.teams]
    for h, a in zip(league.rem_home, league.rem_away):
        opp[h].append(power.get(league.teams[a], 0.0))
        opp[a].append(power.get(league.teams[h], 0.0))
    sos = [float(np.mean(o)) if o else None for o in opp]
    order = sorted((t for t in range(len(league.teams)) if sos[t] is not None), key=lambda t: -sos[t])
    rank = {t: i + 1 for i, t in enumerate(order)}
    out = {}
    for t, team in enumerate(league.teams):
        col = picks[:, t]
        out[team] = {"p1": round(float(np.mean(col == 1)), 4), "p3": round(float(np.mean(col <= 3)), 4),
                     "p5": round(float(np.mean(col <= 5)), 4), "p10": round(float(np.mean(col <= 10)), 4),
                     "avg": round(float(col.mean()), 2), "sosLeft": num(sos[t], 2), "sosRank": rank.get(t),
                     "left": int(len(opp[t]))}
    return out


# ---------- PLAYER CARDS ----------
ABILITY_RANK = {"ABILITY_BRONZE": "Bronze", "ABILITY_SILVER": "Silver", "ABILITY_GOLD": "Gold",
                "ABILITY_PLATINUM": "Platinum", "ABILITY_XFACTOR": "X-Factor"}


def _abilities(raw, library):
    """A player's ability slots as [title, rank, ovr threshold]; each ability's text goes in `library` once."""
    import ast
    if not isinstance(raw, str) or not raw.startswith("["):
        return []
    try:
        slots = ast.literal_eval(raw)
    except (ValueError, SyntaxError):
        return []
    out = []
    for s in slots:
        a = (s or {}).get("signatureAbility") or {}
        title = a.get("signatureTitle")
        if s.get("isEmpty") or not title:
            continue
        library.setdefault(title, {"desc": a.get("signatureDescription") or "", "on": a.get("signatureActivationDescription") or "",
                                   "off": a.get("signatureDeactivationDescription") or "", "passive": bool(a.get("isPassive"))})
        out.append([title, ABILITY_RANK.get(a.get("rank"), str(a.get("rank", "")).replace("ABILITY_", "").title()),
                    num(s.get("ovrThreshold"))])
    return out


def cards_payload(season, ids):
    """Everything about each player the page shows beyond players.json: {"cols": every rating (without the
    'Rating' suffix, archetypes included), "rows": {id: [ratings...]}, "info": {id: contract detail, scouting
    grades, scheme OVR, birthday, hometown, abilities, OVR / dev by season}, "abilities": {title: text}}."""
    import seasondata
    import vegas
    roster = seasondata.players_df(season)
    roster = roster[roster["rosterId"].isin(ids)]
    cols = [c for c in roster.columns if c.endswith("Rating") and roster[c].notna().any()]   # archetypes export empty
    keys = [c[:-len("Rating")] for c in cols]
    # OVR and dev in every saved season up to this one (the progression line), by permanent id: EA hands a
    # departed player's rosterId to a rookie, so matching seasons on rosterId gave rookies someone else's past.
    import player_ids
    history = {}
    for s in range(0, season + 1):
        try:
            df = seasondata.players_df(s)
        except Exception:                                       # noqa: BLE001
            continue
        year = vegas.season_year(s)
        uids = player_ids.uid_map(year)
        for r in df[["rosterId", "playerBestOvr", "devTrait", "team"]].itertuples(index=False):
            uid = uids.get(int(r.rosterId))
            if uid:
                history.setdefault(uid, []).append([year, num(r.playerBestOvr), num(r.devTrait),
                                                    r.team if isinstance(r.team, str) else None])
    my_uid = player_ids.uid_map(vegas.season_year(season))
    library, rows, info = {}, {}, {}
    for p in roster.to_dict("records"):
        rid = int(p["rosterId"])
        rows[rid] = [num(p.get(c)) for c in cols]
        info[rid] = {
            "scheme": num(p.get("playerSchemeOvr")), "bonus": num(p.get("contractBonus")),
            "cutSave": num(p.get("capReleaseNetSavings")), "cutPen": num(p.get("capReleasePenalty")),
            "trade": num(p.get("trade_value")), "legacy": num(p.get("legacyScore")), "xp": num(p.get("experiencePoints")),
            "grades": {k: num(p.get(c)) for k, c in (("physical", "physicalGrade"), ("size", "sizeGrade"),
                                                      ("intangibles", "intangibleGrade"), ("production", "productionGrade"))
                       if num(p.get(c))},
            "born": [num(p.get("birthYear")), num(p.get("birthMonth")), num(p.get("birthDay"))],
            "home": p.get("homeTown") if isinstance(p.get("homeTown"), str) else None,
            "ir": bool(p.get("isOnIR")), "ps": bool(p.get("isOnPracticeSquad")), "block": bool(p.get("trade_block")),
            "abilities": _abilities(p.get("signatureSlotList"), library),
            "history": history.get(my_uid.get(rid), []),
        }
    return {"cols": keys, "rows": rows, "info": info, "abilities": library}


# ---------- OFFSEASON ----------
def offseason_payload():
    """The newest draft class graded (graphics/draft_grades.py) and the trades since last season
    ended with who's winning them (graphics/trade_winners.py)."""
    out = {}
    try:
        import draft_cards
        import draft_grades as dg
        draft = quiet(draft_cards.load_draft)
        year = int(draft["Year"].max())
        picks = dg.pick_values(draft, year)
        grades = dg.team_grades(picks)
        out["draft"] = {
            "year": year,
            "picks": [{"rnd": int(p["Round"]), "pick": int(p["Pick"]), "overall": int(p["overall"]), "team": p["team"],
                       "now": p["now_team"] if isinstance(p["now_team"], str) else None, "name": p["Player"],
                       "pos": p["Position"], "id": None if pd.isna(p["rosterId"]) else int(p["rosterId"]),
                       "ovr0": num(p["Drafted OVR"]), "ovr": num(p["Current OVR"]), "dev": str(p["Current Dev"]),
                       "dev0": str(p["Drafted Dev"]), "age": num(p["Current Age"]), "exp": num(p["expected"]),
                       "value": num(p["value"]), "grade": p["grade"],
                       "parts": {k: [num(p[f"{k}_z"], 2), p[f"{k}_grade"]] for k in dg.PARTS},
                       "need": num(p["need"], 2), "fit": num(p["fit"]), "ath": num(p["athletic"], 2)}
                      for _, p in picks.sort_values("overall").iterrows()],
            "teams": [{"team": r.team, "score": num(r.score), "rank": int(r.rank), "grade": r.grade, "picks": int(r.picks),
                       "avg": num(r.avg_ovr), "best": r.best["Player"] if r.best is not None else None,
                       "reach": r.reach["Player"] if r.reach is not None else None}
                      for r in grades.itertuples()],
        }
    except Exception as e:                                      # noqa: BLE001
        print(f"    draft class: {e}")
    try:
        import trade_winners as tw
        data = quiet(tw.build)
        if data:
            def item(x):
                k = x["kind"]
                base = {"kind": k, "impact": num(x.get("impact"), 1), "now": num(x.get("now"))}
                if k == "player":
                    base.update(id=int(x["rid"]), name=x["name"], pos=x["pos"], ovr=num(x.get("ovr")),
                                rank=list(x["rank"]) if x.get("rank") else None)
                elif k == "pick":
                    base.update(year=int(x["year"]), rnd=int(x["round"]), slot=num(x.get("slot")), player=x.get("player"),
                                id=None if x.get("rid") is None else int(x["rid"]), pos=x.get("pos"), ovr=num(x.get("ovr")))
                elif k == "mc":
                    base.update(mc=num(x.get("mc")))
                return base

            def side(s):
                return {"team": s["team"], "items": [item(x) for x in s["items"]], "then": num(s.get("then")),
                        "now": num(s.get("now")), "impact": num(s.get("impact"), 1), "prod": num(s.get("prod"), 1),
                        "talent": num(s.get("talent"), 1)}
            rows = []
            for r in sorted(data["rows"], key=lambda r: -r["total"]):
                created = r["trade"].get("created")
                rows.append({"n": r.get("number"), "date": str(created)[:10] if created is not None else None,
                             "a": side(r["a"]), "b": side(r["b"]), "total": num(r["total"]), "winner": r.get("winner"),
                             "margin": num(r.get("margin"), 1), "heist": bool(r.get("heist"))})
            ledger = tw.team_ledger(data["rows"])
            out["trades"] = {"since": str(data["cutoff"])[:10], "rows": rows,
                             "ledger": [{"team": t, "trades": int(x.trades), "gained": num(x.gained), "given": num(x.given),
                                         "net": num(x.net), "chart": num(x.chart)} for t, x in ledger.iterrows()]}
    except Exception as e:                                      # noqa: BLE001
        print(f"    trades: {e}")
    return out


# ---------- TRADE VALUES (for the Discord bot's /trade) ----------
TRADE_YEAR_SHARE = (1.0, 0.6, 0.4)        # the next draft, the one after, the one after that
FUTURE_SLOT = 16                          # where a pick lands when its draft's order isn't known (the bot's too)
DRAFT_HELD_MIN = 100                      # this many league draftees of one class on the rosters: that draft was held


def newest_class_held(players):
    """The newest draft year whose class is on the rosters: players.json rows drafted in rounds 1-7 ("draft":
    [round, pick]; the league's starting rosters carry other numbers, undrafted rookies 63) counted by rookieYear
    (a draftee's rookieYear is his draft's year). A class counts once DRAFT_HELD_MIN of them are there (a full one
    is 224), so a few odd records can't move the draft year. None if no class has that many."""
    count = {}
    for p in players or []:
        d, year = p.get("draft"), num(p.get("rookieYear"))
        rnd = num(d[0]) if isinstance(d, (list, tuple)) and len(d) == 2 else None
        if isinstance(year, int) and isinstance(rnd, int) and 1 <= rnd <= 7:
            count[year] = count.get(year, 0) + 1
    held = [y for y, n in count.items() if n >= DRAFT_HELD_MIN]
    return max(held) if held else None


def next_draft(ledger_year, players):
    """The next draft year trade.json starts at: pick_ledger's next draft (the year after the newest in MC_draft.csv,
    which only grows with a Neon basic import) unless that draft's class is already on the rosters (the EA pull brings
    it right after the Madden draft): then the year after the newest class there. Never earlier than the ledger's."""
    held = newest_class_held(players)
    return max(int(ledger_year), held + 1) if held is not None else int(ledger_year)


def trade_payload(season, odds, players=None, year=None, scheduled=True):
    """trade.json: every pick of the next three drafts with its owner after the approved trades
    (pick_ledger), where it should land and its chart value. odds: odds_now's result for this season.
    year: the season's calendar year (default vegas.season_year(season)). scheduled: False while the season has
    no regular-season games yet (nothing to set or project the order from: FUTURE_SLOT).
    The next draft: pick_ledger's, or the one after it once its class is on the rosters (next_draft); the
    picks of a draft that's been held drop out. Slots: when the next draft is the one this season decides
    (year + 1), its real order once the season is over, else the teams ranked by their projected slot from
    the simulations (draft.avg); every other draft FUTURE_SLOT (after this season's draft, until the next
    season starts, no draft's order is known). players: players.json's rows with their trade value ("tv",
    from trade_values.py), published as {player id: value}."""
    from datetime import datetime, timezone
    import pick_ledger as pl
    if year is None:
        import vegas
        year = vegas.season_year(season)
    first = next_draft(pl.next_draft_year(), players)
    years = [first + i for i in range(len(TRADE_YEAR_SHARE))]
    order = {}
    if scheduled and year is not None and first == int(year) + 1:   # the draft this season's standings decide
        try:
            order = quiet(pl.final_order, season) or {}
        except Exception as e:                                  # noqa: BLE001
            print(f"    draft order: {e}")
        if not order:
            proj = {t: v["draft"]["avg"] for t, v in (odds or {}).get("teams", {}).items()
                    if (v.get("draft") or {}).get("avg") is not None}
            order = {t: i + 1 for i, t in enumerate(sorted(proj, key=lambda t: (proj[t], t)))} if proj else {}
    led = pl.Ledger(years, {first: order} if order else None)
    picks = []
    for i, year in enumerate(years):
        for rnd in range(1, pl.ROUNDS + 1):
            for team in led.teams:
                p = led.picks[(year, rnd, team)]
                slot = int(order.get(team, FUTURE_SLOT)) if i == 0 else FUTURE_SLOT
                picks.append({"year": year, "rnd": rnd, "orig": team, "owner": p.owner, "slot": slot,
                              "value": num(pl.chart_value(rnd, slot) * TRADE_YEAR_SHARE[i], 1)})
    picks.sort(key=lambda p: (p["year"], p["rnd"], p["slot"], p["orig"]))
    return {"draftYear": first, "updated": datetime.now(timezone.utc).isoformat(timespec="seconds"), "picks": picks,
            "players": {str(p["id"]): p["tv"] for p in players or [] if "tv" in p}}


# ---------- SCHEDULE STRENGTH ----------
def schedule_payload(season):
    """Strength of schedule (full / played / still ahead), the road ahead game by game with win chances,
    strength of victory and schedule luck: graphics/schedule_strength.py, road_ahead.py and
    posts/schedule_luck.py's numbers (a schedule's strength = the average rankings.py rating of its
    opponents, in points per game vs an average team)."""
    import predictmadden as pm
    import road_ahead as ra
    import schedule_luck as sl
    import schedule_strength as ss
    import vegas
    cpu_odds.install()
    s = quiet(ra.situation, str(vegas.season_year(season)))
    sch = ss.schedules(s)
    vic = {r["team"]: r for r in ss.victories(s)} if not s["preseason"] else {}
    rank_of = lambda key: {t: i + 1 for i, t in enumerate(sorted((t for t in s["teams"] if sch[t][key] is not None),   # noqa: E731
                                                                 key=lambda t: -sch[t][key]))}
    r_full, r_played, r_ahead = rank_of("full"), rank_of("played"), rank_of("ahead")
    try:                                                    # game-by-game win chances and schedule luck
        league = quiet(pm.League, season=season)
        idx = {t: i for i, t in enumerate(league.teams)}
        owners = cpu_odds._owners_of(pm)

        def wp(team, opp, home, week):
            a, b = idx[team], idx[opp]
            fixed = cpu_odds.override(team if home else opp, opp if home else team, week, cpu_odds.outs(), owners)
            if fixed is not None:                                   # a CPU side: the league's fixed odds
                return fixed if home else 1 - fixed
            p = vegas.win_probability(league.spread[a, b] if home else league.spread[b, a])
            return p if home else 1 - p
        E = sl.expected_wins(league)
        n = len(league.teams)
        own = E.diagonal()
        avg = (E.sum(axis=1) - own) / (n - 1)
        luck = {t: {"own": num(own[i], 2), "avg": num(avg[i], 2), "luck": num(own[i] - avg[i], 2),
                    "best": league.teams[int(E[i].argmax())], "bestWins": num(E[i].max(), 2),
                    "worst": league.teams[int(E[i].argmin())], "worstWins": num(E[i].min(), 2)}
                for i, t in enumerate(league.teams)}
    except Exception as e:                                  # noqa: BLE001
        print(f"    schedule luck skipped: {e}")
        wp, luck = None, {}
    teams = {}
    for t in s["teams"]:
        games = []
        for wk, opp, home, g in ra.opponents(s["reg"], t):
            played = g.status >= vegas.PLAYED and wk < s["cut"]
            row = {"week": wk + 1, "opp": opp, "home": bool(home), "oppRating": num(s["rating"].get(opp), 2)}
            if played:
                us, them = (g.homeScore, g.awayScore) if home else (g.awayScore, g.homeScore)
                row.update(res="W" if us > them else "L" if us < them else "T", pf=int(us), pa=int(them))
            elif wp is not None:
                row["winP"] = round(float(wp(t, opp, home, wk + 1)), 3)
            games.append(row)
        v = vic.get(t, {})
        teams[t] = {"rating": num(s["rating"][t], 2), "rank": int(s["rank"][t]), "record": s["record"][t],
                    "full": num(sch[t]["full"], 2), "played": num(sch[t]["played"], 2), "ahead": num(sch[t]["ahead"], 2),
                    "rankFull": r_full.get(t), "rankPlayed": r_played.get(t), "rankAhead": r_ahead.get(t),
                    "nPlayed": sch[t]["n_played"], "nAhead": sch[t]["n_ahead"], "games": games,
                    "expLeft": num(sum(x.get("winP", 0) for x in games), 2),
                    "beaten": v.get("beaten", []), "quality": num(v.get("quality"), 2), "sov": num(v.get("sov"), 3),
                    "victims": v.get("victims"), "luck": luck.get(t)}
    return {"week": s["week"], "label": s["label"], "preseason": bool(s["preseason"]), "teams": teams}


# ---------- PLAYOFF ODDS (after the regular season) ----------
PLAYOFF_SIMS = 10000


def playoff_odds(season, sims=PLAYOFF_SIMS):
    """Each playoff team's chance to reach every round and win it all, from the seeds as they stand
    (Madden's own) with every playoff game already played locked in: the rest simulated the way
    predictmadden.simulate_playoffs does (the #1 seed's bye, reseeding, higher seed hosts, a neutral
    Super Bowl). Same shape as build_data's odds_now, plus the No. 1 pick odds (the draft order is
    set by record for non-playoff teams and by how far each playoff team goes)."""
    import math
    import predictmadden as pm
    import vegas
    cpu_odds.install()
    league = quiet(pm.League, season=season)
    seeds, _ = pm.current_seeds(league)
    games = vegas.load_games(season=season)
    po = games[(games["stageIndex"] == 1) & (games["weekIndex"] >= REG_WEEKS) & (games["status"] >= vegas.PLAYED)]
    idx = {t: i for i, t in enumerate(league.teams)}
    done = {frozenset((idx[g.homeTeam], idx[g.awayTeam])): (idx[g.homeTeam] if g.homeScore > g.awayScore else idx[g.awayTeam])
            for g in po.itertuples() if g.homeTeam in idx and g.awayTeam in idx}
    n = len(league.teams)
    rng = np.random.default_rng([season, 99, len(done)])
    exit_ = np.zeros((sims, n), dtype=np.int8)        # 0 missed, 1 lost wild card, 2 divisional, 3 conference, 4 Super Bowl, 5 champion

    def play(a, b, shocks):
        k = frozenset((a, b))
        return done[k] if k in done else pm.play(league, a, b, shocks, rng)

    for i in range(sims):
        shocks = rng.normal(0, pm.RATING_SD, n)
        champs = []
        for s in seeds.values():
            rank = {t: j for j, t in enumerate(s)}

            def rnd(pairs, r):
                won = []
                for a, b in pairs:
                    w = play(a, b, shocks)
                    won.append(w)
                    exit_[i, b if w == a else a] = r
                return sorted(won, key=rank.get)
            alive = sorted([s[0]] + rnd([(s[j], s[7 - j]) for j in (1, 2, 3)], 1), key=rank.get)
            alive = rnd([(alive[0], alive[3]), (alive[1], alive[2])], 2)
            champs.append(rnd([(alive[0], alive[1])], 3)[0])
        a, b = champs
        k = frozenset((a, b))
        if k in done:
            w = done[k]
        else:
            neutral = (league.spread[a, b] - league.spread[b, a]) / 2 + shocks[a] - shocks[b]
            w = a if rng.random() < cpu_odds.sb_chance(league, a, b, 0.5 * (1 + math.erf(neutral / (pm.GAME_SD * math.sqrt(2))))) else b
        exit_[i, w], exit_[i, b if w == a else a] = 5, 4

    reg = games[(games["stageIndex"] == 1) & (games["weekIndex"] < REG_WEEKS) & (games["status"] >= vegas.PLAYED)]
    wins = np.zeros(n)
    for g in reg.itertuples():
        h, aw = idx.get(g.homeTeam), idx.get(g.awayTeam)
        if h is None or aw is None:
            continue
        wins[h] += 1 if g.homeScore > g.awayScore else 0.5 if g.homeScore == g.awayScore else 0
        wins[aw] += 1 if g.awayScore > g.homeScore else 0.5 if g.homeScore == g.awayScore else 0
    try:
        picks = draft_odds(league, {"wins": np.tile(wins, (sims, 1)), "exit": exit_}, rng, games, season)
    except Exception as e:                                  # noqa: BLE001
        print(f"    draft odds skipped: {e}")
        picks = {}
    seed_of = {t: j + 1 for s in seeds.values() for j, t in enumerate(s)}
    teams = {}
    for t, team in enumerate(league.teams):
        sd = seed_of.get(t)
        col = exit_[:, t]
        teams[team] = {
            "po": 1.0 if sd else 0.0, "div": 1.0 if sd and sd <= 4 else 0.0, "bye": 1.0 if sd == 1 else 0.0,
            "sb": round(float(np.mean(col == 5)), 4), "conf": round(float(np.mean(col >= 4)), 4),
            "rd2": round(float(np.mean(col >= 2)), 4) if sd else 0.0,
            "rd3": round(float(np.mean(col >= 3)), 4) if sd else 0.0,
            "seeds": [1.0 if sd == k else 0.0 for k in range(1, 8)],
            "wins": round(float(wins[t]), 1), "winDist": {f"{wins[t]:g}": 1.0},
            "lock": {"playoffs": 1 if sd else -1, "division": 1 if sd and sd <= 4 else -1},
            "draft": picks.get(team),
        }
    return {"done": False, "playoffs": True, "sims": sims, "played": len(done), "teams": teams, "n": n}
