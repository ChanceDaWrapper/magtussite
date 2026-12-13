"""Checks for bot_exports.py, the bot's export list (no Side Scripts needed).
Run: python test_bot_exports.py   (also collected by pytest)."""
import tempfile
from pathlib import Path

import bot_exports as be


def _folder(*names):
    d = Path(tempfile.mkdtemp())
    for n in names:
        (d / n).write_bytes(b"PK")
    return d


def _weeks(season, *weeks):
    return [{"week": w, "file": be.zip_name(season, w)} for w in weeks]


def test_one_season_keeps_todays_fields():
    d = _folder("s2_week01.zip", "s2_week02.zip")
    idx = be.build_index(d, 2, _weeks(2, 1, 2), "now")
    assert idx["season"] == 2 and idx["weeks"] == _weeks(2, 1, 2) and idx["updated"] == "now"
    assert idx["seasons"] == {"2": _weeks(2, 1, 2)}
    assert idx["latest"] == {"season": 2, "week": 2, "file": "s2_week02.zip"}


def test_new_season_with_no_weeks_keeps_the_old_one():
    d = _folder(*(be.zip_name(2, w) for w in (1, 2, 14, 22)))
    idx = be.build_index(d, 3, [], "now")
    assert idx["season"] == 3 and idx["weeks"] == []                     # what older bots read: the new season, empty
    assert idx["seasons"] == {"2": _weeks(2, 1, 2, 14, 22)}             # last season is still listed
    assert idx["latest"] == {"season": 2, "week": 22, "file": "s2_week22.zip"}   # and is still the newest


def test_latest_moves_once_the_new_season_has_a_week():
    d = _folder("s2_week21.zip", "s2_week22.zip", "s3_week01.zip")
    idx = be.build_index(d, 3, _weeks(3, 1), "now")
    assert idx["seasons"] == {"2": _weeks(2, 21, 22), "3": _weeks(3, 1)}
    assert idx["latest"] == {"season": 3, "week": 1, "file": "s3_week01.zip"}


def test_this_seasons_list_is_what_was_written():
    # a stray zip for this season that the writer didn't list isn't advertised (top-level "weeks" never did)
    d = _folder("s3_week01.zip", "s3_week05.zip", "notes.zip", "s3_week1.txt")
    idx = be.build_index(d, 3, _weeks(3, 1), "now")
    assert idx["seasons"] == {"3": _weeks(3, 1)}


def test_nothing_at_all():
    idx = be.build_index(_folder(), 0, [], "now")
    assert idx["seasons"] == {} and idx["latest"] is None and idx["weeks"] == []


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
