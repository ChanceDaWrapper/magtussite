"""Start a new Madden.

    python rollover.py "Madden 28"              do it
    python rollover.py "Madden 28" --dry-run    just list what would move
    python rollover.py "Madden 28" --portraits 27    (which Madden's face set EA serves; default: one behind the game)

A new Madden is a new franchise: seasons start again at 0, every player is a new player with new ids, and the same
calendar years come round again. So the old Madden's working files can't stay where the new one's will go. This:

  1. moves the old Madden's working files out of the way, into Side Scripts/Data/archive/<m27>/ :
       Data/MC_*.csv (the live exports), Data/history/* (every season's saved files, the EA sync's state),
       Data/news/ (written stories, by week), Data/test/ (the stand-in schedule), graphs/<year>/ (pictures by year)
  2. clears what the site keeps per rosterId or per week of the old franchise: app/public/portraits/,
     app/public/data/exports/ (the bot's weekly zips), .cache/
  3. switches the edition (Side Scripts/Data/edition.json), which everything else reads

What stays, on purpose:
  - Side Scripts/Data/league_records/ : every game, career line, draft class, award and champion of every Madden
  - app/public/data/<m27>/ and its entries in index.json: the old Madden's pages stay on the site as they were
  - the permanent player ids: the new Madden's players get new ones (nobody is carried across)

Nothing is committed or pushed. It ends with the short list of things only you can do (EA's sign-in for the new
game). If EA's export shows up before this is run, the sync stops and says so rather than mixing the two.
"""
import json
import re
import shutil
import sys
from pathlib import Path

import edition

HERE = Path(__file__).resolve().parent
SIDE = edition.SIDE
DATA = SIDE / "Data"


def plan(old_tag):
    """[(from, to or None)]: to=None means delete (it can be rebuilt, or belongs to the old franchise's ids)."""
    arch = DATA / "archive" / old_tag
    moves = [(f, arch / f.name) for f in sorted(DATA.glob("MC_*.csv"))]
    hist = DATA / "history"
    if hist.is_dir():
        moves += [(p, arch / "history" / p.name) for p in sorted(hist.iterdir()) if p.name != "empty"]
    for name in ("news", "test"):
        if (DATA / name).is_dir():
            moves.append((DATA / name, arch / name))
    graphs = SIDE / "graphs"
    if graphs.is_dir():
        moves += [(p, graphs / f"_{old_tag}" / p.name) for p in sorted(graphs.iterdir()) if p.is_dir() and re.fullmatch(r"\d{4}", p.name)]
    site = HERE / "app" / "public"
    for folder in (site / "portraits", site / "data" / "exports", HERE / ".cache"):
        if folder.is_dir():
            moves += [(p, None) for p in sorted(folder.iterdir())]
    return arch, moves


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    if len(args) != 1 or not re.fullmatch(r"Madden \d{2}", args[0]):
        sys.exit('Usage: python rollover.py "Madden 28" [--dry-run] [--portraits 27]')
    new, old = args[0], edition.madden()
    if new == old:
        sys.exit(f"The league is already on {old}. Nothing to do.")
    if edition.number(new) < edition.number(old):
        sys.exit(f"{new} is older than the current edition ({old}). Editions only go forward.")
    portraits = edition.number(new) - 1
    if "--portraits" in sys.argv:
        portraits = int(sys.argv[sys.argv.index("--portraits") + 1])
    old_tag = edition.tag(old)
    arch, moves = plan(old_tag)
    if arch.exists() and any(arch.iterdir()):
        sys.exit(f"{arch} already has files in it: {old} looks archived already. Move that folder aside first if you mean to redo it.")

    print(f"{old} -> {new}{'   (dry run: nothing is changed)' if dry else ''}")
    for src, dst in moves:
        where = "delete" if dst is None else f"-> {dst.relative_to(SIDE)}"
        rel = src.relative_to(SIDE) if SIDE in src.parents else src.relative_to(HERE)
        print(f"   {rel}  {where}")
        if dry:
            continue
        if dst is None:
            shutil.rmtree(src) if src.is_dir() else src.unlink()
        else:
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(src), str(dst))
    if not dry:
        (DATA / "history").mkdir(parents=True, exist_ok=True)
        edition.FILE.write_text(json.dumps({"madden": new, "portraits": portraits}, indent=1) + "\n", encoding="utf-8")
    print(f"   Side Scripts/Data/edition.json: madden = {new}, portraits = {portraits}")

    nn = edition.number(new)
    print(f"""
{'Would be done' if dry else 'Done'}. {old}'s pages stay on the site (app/public/data/{old_tag}/), and its records stay in the record book.

What's left for you (EA's side of a new game):
  1. The Companion App's client secret is new each Madden: put {new}'s in the EA_CLIENT_SECRET GitHub secret
     (and in your local MagtusEA config.json).
  2. Link the new franchise:   python ea/ea_link.py     then paste the result into the EA_TOKEN_JSON secret.
     (The sign-in settings now read MCA_{nn}_COMP_APP / madden-20{nn}-*; if EA's sign-in refuses them, compare
     ea/ea_client.py with snallabot-service for {new}.)
  3. Faces: edition.json says EA serves portraits under madden-nfl-{portraits}. If faces come up blank, change
     "portraits" there to {nn}.
  4. By-hand settings start empty for {new}: add a "{new}" block to OWNER_RANK (core/vegas.py) and STARTING_QB
     (core/seasondata.py) when you need them, and put {new} in the "madden" column of Data/gotw_picks.csv rows.
  5. Commit both folders, then run the EA sync (or python publish.py --ea). The first import builds season 0 of
     {new} into app/public/data/{edition.tag(new)}/s0.""")


if __name__ == "__main__":
    main()
