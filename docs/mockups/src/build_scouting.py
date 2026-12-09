"""Builds docs/mockups/scouting.html from scouting-template.html and the 2029 draft class.

The page reads like a scouting department, not a ratings screen: every trait is a word (Elite / Plus / Solid / Shaky /
Liability, or a span of two when the scouts aren't sure). Nothing exact leaves this script: no grade, OVR, trait
value, percentile or fit score is written into the page. Combine results and college stats are real-world facts.

Each idea has one home, so a profile doesn't say the same sentence five times:
  Film room      what each trait looks like on tape (the trait's own phrase)
  Bull / Bear    what a trait means at the next level
  Headline       the trait names only
  Scouting room  why a team is higher or lower: its need at the position, or one trait by name
  Notebook       one quote per subject: a strength, a worry, his makeup, his scheme, a comparison
Scouts only praise real strengths and only knock real weaknesses.

Every random choice comes from a stream seeded by the prospect's id, so a rebuild says the same things about him.
Film notes, interviews, medicals, stock moves and quotes are invented flavor for the mock-up.

    python docs/mockups/src/build_scouting.py . docs/mockups/src/scouting-template.html docs/mockups/scouting.html
"""
import hashlib
import json
import os
import random
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..")))
from scouting import words as W  # noqa: E402

COMBINE = {"forty": True, "split": True, "vert": False, "broad": False, "bench": False, "cone": True, "shuttle": True}
PROJ = {"Top 10": (1, 10), "Round 1": (8, 32), "Round 2": (33, 64), "Round 3": (65, 96), "Rounds 4–5": (97, 160), "Rounds 6–7": (161, 224)}
d = P = GN = TAGS = TEAMS = ORDER = None
by_conf = {}


def load(root):
    """Read the draft class (build_report_room.py imports this module and calls it too)."""
    global d, P, GN, TAGS, TEAMS, ORDER
    d = json.load(open(f"{root}/app/public/data/m27/draftclass_2029.json", encoding="utf-8"))
    P = d["prospects"]
    GN, TAGS = d["meta"]["gradeNames"], d["meta"]["tags"]
    TEAMS = {t["team"]: t for t in d["teams"]}
    ORDER = d["meta"]["order"]
    by_conf.clear()
    for p in P:
        by_conf.setdefault(p["conf"], set()).add(p["school"])
    return d


def rng(*seed):
    return random.Random(int(hashlib.sha256("|".join(map(str, seed)).encode()).hexdigest()[:12], 16))


def starts(p):
    return sum(r.get("gs", 0) for r in p["career"])


def sure(p):
    s = starts(p) + (6 if "Senior" in (p.get("cls") or "") else 0)
    return 3 if s >= 34 else 2 if s >= 18 else 1


def tier(v):
    return 4 if v >= 86 else 3 if v >= 72 else 2 if v >= 55 else 1 if v >= 40 else 0


def low(name):
    return name.lower().replace("football iq", "football IQ")


def cap(s):
    return s[:1].upper() + s[1:]


def art(word):
    return ("an " if word[:1].lower() in "aeiou" else "a ") + word


def plural(name):
    """Pass sets, contested catches: a trait name that takes "are". (Reach and pull is one skill.)"""
    return name.lower().endswith("s") and not name.lower().endswith("ss")


def fill(tpl, **k):
    t = k.pop("t", None)
    if t is not None:
        many = plural(t)
        k["t"], k["T"] = low(t), cap(low(t))
        k.update({"is": "are" if many else "is", "does": "do" if many else "does", "doesnt": "don't" if many else "doesn't"},
                 **{w: w if many else w + "s" for w in ("limit", "jump", "worry", "drop", "scare")})
        k["worry"] = "worry" if many else "worries"
    return tpl.format(**k)


def pctile(p, key, low_good):
    v = (p.get("combine") or {}).get(key)
    peers = [x["combine"][key] for x in P if x["fam"] == p["fam"] and (x.get("combine") or {}).get(key) is not None]
    if v is None or len(peers) < 3:
        return None
    better = sum(1 for x in peers if (x > v if low_good else x < v))
    return 100 * (better + sum(1 for x in peers if x == v) / 2) / len(peers)


def report(s):
    """The data's write-up, minus what the page says elsewhere (the verdict, the standout and the concern)."""
    s = re.sub(r"\s*Scouting grade: [\d.]+ \([^)]+\)\.", "", s or "")
    s = re.sub(r"\s*What stands out: [^.]+\.", "", s)
    s = re.sub(r"\s*The concern: [^.]+\.", "", s)
    return re.sub(r"\s*\([A-F][+−-]?\)", "", s).strip()


def scout(p):
    r, c = rng(p["id"]), sure(p)
    pg = p["posLabel"] if p["posLabel"] in W.NOUN else (p["group"] or "LS")
    grp, noun, top_pick = p["group"], W.NOUN.get(pg, "prospect"), p["bottom"] in W.TOP_VERDICTS
    plus = [t for t in p["tags"] if TAGS.get(t, [None, ""])[1] == "plus"]
    minus = [t for t in p["tags"] if TAGS.get(t, [None, ""])[1] == "minus"]

    # ---- traits: a tier word (or two when the room is split) and the tape note, the one place its phrase appears ----
    split_odds = {3: .1, 2: .3, 1: .55}[c]
    traits = []
    for name, v in zip(GN.get(p["fam"], []), p["gv"]):
        t = tier(v)
        if top_pick:                                   # a top prospect's soft spot is a note, not a Liability
            t = max(t, 1)
        lo = hi = t
        if r.random() < split_odds:
            lo, hi = (t - 1, t) if (r.random() < .5 and t > (1 if top_pick else 0)) or t == 4 else (t, t + 1)
        good, bad = W.TRAIT.get(name, (f"wins with his {low(name)}", f"struggles with his {low(name)}"))
        if t >= 3:
            note = f"{r.choice(W.LEAD_GOOD)}he {good}. {r.choice(W.CLOSE[t])}"
        elif t == 2:
            note = fill(r.choice(W.SOLID), t=name)
        else:
            note = f"{r.choice(W.LEAD_BAD)}he {bad}. {r.choice(W.CLOSE[t])}"
        traits.append({"n": name, "t": [lo, hi], "note": cap(note.strip()), "_v": v, "_t": t})
    strong = sorted((x for x in traits if x["_t"] >= 3), key=lambda x: -x["_v"])
    weak = sorted((x for x in traits if x["_t"] <= 1), key=lambda x: x["_v"])
    best_any = max(traits, key=lambda x: x["_v"]) if traits else None

    # ---- headline: trait names only ----
    if pg in ("K", "P", "LS"):                          # a specialist isn't heavy-handed
        words = ["big-legged", "booming"] if "Power" in p["arch"] else ["steady", "reliable", "consistent"]
    else:
        words = next((w for k, w in W.ARCH_ADJ.items() if k in p["arch"]), ["balanced"])
    adj = r.choice(words)
    if p["bottom"] in W.LONGSHOT and r.random() < .35:
        adj = f"{r.choice(W.LONGSHOT_ADJ)} {adj}"
    who = cap(art(f"{adj} {noun}"))
    s1, s2 = (low(strong[0]["n"]) if strong else None), (low(strong[1]["n"]) if len(strong) > 1 else None)
    w1 = low(weak[0]["n"]) if weak else None
    if s1 and w1:
        headline = r.choice([f"{who} who wins with {s1}{' and ' + s2 if s2 else ''}; his {w1} {'are' if plural(w1) else 'is'} the question.",
                             f"{who} built on {s1}. The worry is his {w1}.", f"{who}: the selling point is his {s1}, the sticking point his {w1}."])
    elif s1:
        headline = f"{who} with {s1}{' and ' + s2 if s2 else ''} and no real hole in his game."
    elif w1:
        headline = f"{who} still looking for a calling card; his {w1} has to improve."
    else:
        headline = f"{who} with no standout trait and no glaring flaw."

    # ---- bull and bear: what traits mean at the next level ----
    bt = r.sample(W.BULL, len(W.BULL))
    bull = [fill(bt[i], t=x["n"]) for i, x in enumerate(strong[:3])] or ([fill(W.FLASH, t=best_any["n"])] if best_any else [])
    bull += [TAGS[t][2] for t in plus[:1]]
    rt = r.sample(W.BEAR, len(W.BEAR))
    bear = [fill(rt[i], t=x["n"]) for i, x in enumerate(weak[:2])] + [TAGS[t][2] for t in minus[:2]]
    if "older" in p["tags"]:
        bear.append("Older prospect; what you see is close to what you get.")
    if not bear:
        bear = ["Hard to find a real hole; the question is how high the ceiling goes."]

    # ---- film room: tape, signature play, what to watch, development plan ----
    rivals = sorted(by_conf.get(p["conf"], set()) - {p["school"]}) or sorted({x["school"] for x in P} - {p["school"]})
    yr = p["career"][-1]["year"] if p["career"] else 2028
    o1, o2, o3 = (r.sample(rivals, 3) if len(rivals) > 2 else (rivals * 3)[:3])
    best = {"opp": o1, "year": yr, "note": f"{r.choice(W.TAPE_GOOD[pg]).format(opp=o1)} {r.choice(W.TAPE_GOOD_TAIL)}"}
    worst = {"opp": o2, "year": yr - (1 if r.random() < .4 else 0),
             "note": (f"{r.choice(W.TAPE_BAD[pg]).format(opp=o2)} {r.choice(W.TAPE_BAD_TAIL)}" if weak else
                      f"His quietest game of the year against {o2}. Nothing alarming; he just wasn't the story.")}
    signature = r.choice(W.SIGNATURE[pg]).format(opp=o3)
    drills = r.sample(W.DRILLS[pg], len(W.DRILLS[pg]))
    develop = [f"Year 1: {low(x['n'])}. Daily {drills[i]}." for i, x in enumerate(weak[:2])]
    if "undersized" in p["tags"] or "weak" in p["tags"]:
        develop.append("Add functional weight without losing his movement.")
    if "stamina" in p["tags"]:
        develop.append("Conditioning: he'll play more snaps than he did in college.")
    develop = develop[:3] or [f"No glaring hole. Year 1 is {drills[0]} and special-teams reps."]

    # ---- off the field (flavor steered by his tags) ----
    capt = sum(1 for a in p.get("awards") or [] if "captain" in a.lower())
    character = ("Two-time captain; teammates voted him in both years" if capt >= 2 else "Team captain, voted in by his teammates" if capt else r.choice(W.CHARACTER))
    side = W.INTERVIEW_OFF if pg in W.OFFENSE else W.INTERVIEW_DEF
    interview = r.choice(side) if "iq" in p["tags"] else r.choice(W.INTERVIEW_LOW) if "processing" in p["tags"] else r.choice(W.INTERVIEW)
    work = ("Never comes off the field; coaches can't wear him out" if "motor" in p["tags"] or "ironman" in p["tags"] else
            "Conditioning has been a question; he'll need a rotation early" if "stamina" in p["tags"] else r.choice(W.WORK))
    if "injury" in p["tags"]:
        a, b = r.sample(W.INJURIES, 2)
        med = ["red", f"{cap(a)} in {yr - 1}, then a {b} in {yr}. Medical rechecks are the swing factor."]
    elif "ironman" in p["tags"]:
        med = ["green", "Never missed a game. Clean bill of health."]
    elif r.random() < .22:
        med = ["yellow", f"Minor: {r.choice(W.INJURIES)} ({yr - 1}). Fully healed; no long-term concern."]
    else:
        med = ["green", r.choice(W.CLEAN)]
    bg = r.choice(W.BACKGROUND).format(cls=p.get("cls") or "Prospect", home=p.get("home") or "unknown", seasons=len(p["career"]), starts=starts(p), school=p["school"])
    bg += ". Young for the class, with runway to grow" if "young" in p["tags"] else ". Older for the class; less runway" if "older" in p["tags"] else ""
    light = lambda txt, good=("Coaches", "Vocal", "captain", "Walked on", "Mentors", "First in his"), meh=("maturity", "pushed", "hard to read", "Conditioning"): (  # noqa: E731
        "yellow" if any(m in txt for m in meh) else "green")
    off = [["Character", light(character), character],
           ["Interviews", "red" if "processing" in p["tags"] else light(interview), interview],
           ["Work ethic", light(work), work], ["Medical", med[0], med[1]],
           ["His story", "yellow" if "older" in p["tags"] else "green", bg]]

    # ---- stock through the process, with notes that fit the time of year ----
    path, mood = [], 0
    athletic_up = any(t in p["tags"] for t in ("freak", "burner", "explosive", "hops"))
    athletic_dn = any(t in p["tags"] for t in ("slow", "stiff"))
    lean = r.choice([1, 0, 0, -1])                                          # his year's general direction
    for phase in W.STOCK_PHASES:
        if phase == "Combine":
            m = 1 if athletic_up else -1 if athletic_dn else 0
        elif phase == "Pro day":
            m = 0 if path[-1][1] >= 0 else r.choice([1, 0])                  # a pro day mostly confirms the combine, or repairs it
        else:
            m = max(-1, min(1, lean + r.choice([-1, 0, 0, 1]))) if c >= 2 else r.choice([1, 0, -1])
        path.append([phase, m, r.choice(W.STOCK[phase][m])])
        mood += m
    trend = "Rising" if mood >= 2 else "Falling" if mood <= -2 else "Holding steady"

    # ---- schemes ----
    schemes = []
    for name, archs in W.SCHEMES.get(pg, []):
        ideal = any(a in p["arch"] for a in archs)
        bad_fit = ("Vertical" in name and "slow" in p["tags"]) or ("Press" in name and "stiff" in p["tags"]) or ("Wide zone" in name and "stiff" in p["tags"])
        schemes.append([name, "Ideal" if ideal else "Square peg" if bad_fit else r.choice(["Works", "Works", "Needs a tweak"])])
    ideal_scheme = next((s for s, w in schemes if w == "Ideal"), schemes[0][0] if schemes else None)

    # ---- the scouting room: centered on the board, each take with its own reason ----
    base = W.PROJ_OPINION.get(p["proj"], 5)
    band = PROJ.get(p["proj"])
    near = [t for n, _, t in ORDER if band and band[0] - 6 <= n <= band[1] + 6]
    pool = list(dict.fromkeys(near + [t["team"] for t in d["teams"]]))
    room_teams = r.sample(pool[:max(8, len(set(near)))], 4) if len(pool) >= 4 else r.sample(list(TEAMS), 4)
    offs = [r.choice([-1, 0, 0, 0, 1] if c >= 2 else [-2, -1, 0, 0, 1, 2]) for _ in room_teams]
    while sum(1 for o in offs if o == 0) < 2:                            # most of the room lands on the board
        offs[r.randrange(4)] = 0
    pools = {k: r.sample(v, len(v)) for k, v in (("hn", W.ROOM_HIGH_NEED), ("ht", W.ROOM_HIGH_TRAIT), ("ls", W.ROOM_LOW_SET), ("lt", W.ROOM_LOW_TRAIT), ("ev", W.ROOM_EVEN))}
    take = lambda k, **kw: fill(pools[k].pop(0) if pools[k] else r.choice(getattr(W, {"hn": "ROOM_HIGH_NEED", "ht": "ROOM_HIGH_TRAIT", "ls": "ROOM_LOW_SET", "lt": "ROOM_LOW_TRAIT", "ev": "ROOM_EVEN"}[k])), **kw)  # noqa: E731
    room = []
    for team, off_ in zip(room_teams, offs):
        o = max(0, min(len(W.OPINIONS) - 1, base + off_))
        need = next((n["label"] for n in TEAMS.get(team, {}).get("needs", []) if n["group"] == grp), "Set")
        if o < base:
            why = (take("hn", n=noun, g=grp or pg) if need in ("Big need", "Need") or not strong else take("ht", t=r.choice(strong)["n"]))
        elif o > base:
            why = (take("ls", g=grp or pg) if need in ("Set", "Some need") or not weak else take("lt", t=weak[0]["n"]))
        else:
            why = take("ev")
        room.append([team, W.OPINIONS[o], why])
    ops = {x[1] for x in room}
    consensus = "Scouts agree" if len(ops) == 1 else "Some debate" if len(ops) == 2 else "Room is split"

    # ---- notebook: one quote per subject, from teams outside the room ----
    q = rng(p["id"], "q")
    makeup = (interview if interview in W.INTERVIEW_OFF + W.INTERVIEW_DEF else character).rstrip(".") + "."
    subjects = []
    if strong:
        subjects.append(fill(q.choice(W.Q_STRENGTH), t=strong[0]["n"], opp=o1))
    subjects.append(q.choice(W.Q_MAKEUP).format(x=makeup))
    extra = []
    if weak:
        extra.append(fill(q.choice(W.Q_WORRY), t=weak[0]["n"]))
    if ideal_scheme:
        sch = ideal_scheme if ideal_scheme.split()[0] in ('West', 'Air', 'Designed') or ideal_scheme[:2].isupper() or ideal_scheme[1].isdigit() else ideal_scheme[0].lower() + ideal_scheme[1:]
        extra.append(q.choice(W.Q_FIT).format(s=art(sch)))
    if p.get("ceil") and p["bottom"] not in W.LONGSHOT:
        extra.append(q.choice(W.Q_COMP).format(c=p["ceil"][0]))
    q.shuffle(extra)
    quotes = (subjects + extra)[:3]
    voices = [t for t in [f[0] for f in p.get("fits") or []] + [t["team"] for t in d["teams"]] if t not in room_teams]
    quote_teams = list(dict.fromkeys(voices))[:3]

    comb = {}
    for key, low_good in COMBINE.items():
        pc = pctile(p, key, low_good)
        if pc is not None:
            i = 0 if pc >= 85 else 1 if pc >= 65 else 2 if pc >= 35 else 3 if pc >= 15 else 4
            comb[key] = [W.DRILL_WORDS[W.DRILL_KIND[key]][i], i]
    athletic = [TAGS[t][0] for t in p["tags"] if t in ("freak", "burner", "explosive", "hops", "shifty", "strong", "slow", "stiff", "weak", "bigbody", "undersized")]

    buzz = q.choice([f"{p['name']}: {path[-1][2].lower()}", f"Teams keep circling back to {p['name']}'s tape against {o1}",
                     f"{p['name']} ({p['posLabel']}, {p['school']}) is {trend.lower()} as the draft gets close",
                     f"{p['name']}'s {low(strong[0]['n']) if strong else 'tape'} is the talk of the {p['posLabel']} group"])
    flags = {"riser": trend == "Rising",
             "sleeper": p["bottom"] in ("Starter within two years", "Rotation player with upside", "Backup with special-teams value", "Late-round developmental") and (len(strong) >= 2 or (trend == "Rising" and bool(strong))),
             "red": med[0] == "red" or "processing" in p["tags"] or len(minus) >= 2}

    for x in traits:
        del x["_v"], x["_t"]
    return {
        "id": p["id"], "rank": p["rank"], "posRank": p["posRank"], "name": p["name"], "first": p["first"], "last": p["last"],
        "fam": p["fam"], "group": grp, "pg": pg, "noun": noun, "posLabel": p["posLabel"], "arch": p["arch"], "age": p["age"], "ht": p["ht"],
        "wt": p["wt"], "school": p["school"], "conf": p["conf"], "cls": p["cls"], "num": p.get("num"), "home": p.get("home"),
        "tags": p["tags"], "combine": p.get("combine"), "career": p["career"], "awards": p.get("awards"), "comps": p.get("comps"),
        "ceil": p.get("ceil"), "floor": p.get("floor"), "proj": p["proj"], "projShort": W.PROJ_SHORT.get(p["proj"], "UDFA"),
        "board": W.BOARD.get(p["bottom"], "Watch list"), "longshot": p["bottom"] in W.LONGSHOT, "report": report(p["report"]),
        "sure": c, "consensus": consensus, "traits": traits, "headline": headline, "bull": bull[:4], "bear": bear[:4],
        "film": {"best": best, "worst": worst, "signature": signature, "watch": W.WATCH.get(pg, [])}, "develop": develop,
        "off": off, "stock": {"path": path, "trend": trend}, "room": room, "schemes": schemes,
        "roles": {"y1": W.ROLES.get(p["bottom"], ("Depth", "Depth"))[0], "y3": W.ROLES.get(p["bottom"], ("Depth", "Depth"))[1].format(n=noun)},
        "quotes": [[qt, quote_teams[i] if i < len(quote_teams) else d["teams"][i]["team"], q.choice(W.ROLES_ADDRESS)] for i, qt in enumerate(quotes)],
        "buzz": buzz, "comb": comb, "athletic": athletic, "flags": flags,
        "fits": [[t, 0 if i == 0 or s >= 75 else 1 if s >= 62 else 2, pick] for i, (t, s, pick) in enumerate(p.get("fits") or [])],
    }


if __name__ == "__main__":
    root, template, out = sys.argv[1], sys.argv[2], sys.argv[3]
    load(root)
    teams = [{"team": t["team"], "rec": t["rec"], "picks": t.get("picks", []), "needs": [{"group": n["group"], "label": n["label"], "why": n.get("why", [])} for n in t["needs"]]}
             for t in d["teams"]]
    data = {"prospects": [scout(p) for p in P], "tags": TAGS, "tiers": W.TIERS, "order": ORDER, "teams": teams}
    html = open(template, encoding="utf-8").read().replace("/*DATA*/null", json.dumps(data, separators=(",", ":"), ensure_ascii=False))
    open(out, "w", encoding="utf-8").write(html)
    leaks = [k for k in ('"grade":', '"gv":', '"gl":', '"ovrR"', "Scouting grade:") if k in html]
    print(f"{len(html) // 1024} KB, leaks: {leaks or 'none'}")
