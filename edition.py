"""The Madden edition the league is on, set in ONE place: Side Scripts/Data/edition.json

    {"madden": "Madden 27", "portraits": 26}

Everything else follows from it: Side Scripts' league_records.MADDEN, the EA Companion App settings (ea/ea_client.py),
the folder the site's data is written to (app/public/data/m27/s0, s1, ...), the permanent player ids (one set per
Madden) and the draft history. A new Madden is a new franchise: seasons start again at 0 and everyone is a new
player. Don't edit the file by hand to change edition: run

    python rollover.py "Madden 28"

which archives the old Madden's working files first (see rollover.py). The old edition's pages stay on the site.
"""
import json
import os
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
SIDE = Path(os.environ.get("MADDEN_SIDE_SCRIPTS", HERE.parent / "Side Scripts")).resolve()
FILE = SIDE / "Data" / "edition.json"
DEFAULT = {"madden": "Madden 27", "portraits": 26}


def load():
    try:
        d = json.loads(FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        d = {}
    return {**DEFAULT, **d}


def madden():
    """'Madden 27'"""
    return load()["madden"]


def number(name=None):
    """27"""
    m = re.search(r"\d+", str(name or madden()))
    return int(m.group()) if m else 0


def tag(name=None):
    """'m27': the folder / key prefix for an edition."""
    return f"m{number(name)}"


def season_dir(season, name=None):
    """'m27/s2': where a season's site data lives under app/public/data."""
    return f"{tag(name)}/s{int(season)}"


def season_key(season, name=None):
    """'m27s2': a season's id on the site, unique across every Madden."""
    return f"{tag(name)}s{int(season)}"


class NewLeague(Exception):
    """The export in hand is from a different franchise than the saved data (a new Madden, most likely)."""


def guard(saved_max_season, incoming_season, saved_year=None, incoming_year=None):
    """Stop before a new Madden's first export is filed on top of the old Madden's files. A franchise only moves
    forward: an export whose newest season (or calendar year) is EARLIER than what's saved is another league."""
    back = saved_max_season is not None and incoming_season is not None and int(incoming_season) < int(saved_max_season)
    back_year = saved_year is not None and incoming_year is not None and int(incoming_year) < int(saved_year)
    if back or back_year:
        raise NewLeague(
            f"this export is on season {incoming_season}" + (f" ({incoming_year})" if incoming_year else "")
            + f", but the saved {madden()} data already runs to season {saved_max_season}"
            + (f" ({saved_year})" if saved_year else "") + ".\n"
            "   That's a different franchise: a new Madden. Nothing was changed. Start the new edition with\n"
            '       python rollover.py "Madden NN"\n'
            "   (it archives the old Madden's files, switches the edition, and tells you what to re-link).")
