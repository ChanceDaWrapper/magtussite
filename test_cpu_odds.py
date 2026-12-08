"""Checks for cpu_odds.py (no Side Scripts needed). Run: python test_cpu_odds.py   (also collected by pytest)."""
import io
import os
import sys
import tempfile

import cpu_odds as c

OWNERS = {"A": "ann", "B": "bob", "C": "cat", "D": ""}          # D has no owner


def test_human_vs_cpu():
    assert c.override("A", "D", 5, [], OWNERS) == 0.9          # human hosts a CPU team
    assert c.override("D", "A", 5, [], OWNERS) == 0.1          # CPU hosts a human
    assert c.override("A", "B", 5, [], OWNERS) is None         # two humans: the model's number stands


def test_cpu_vs_cpu():
    assert c.override("D", "D2", 5, [], {"D": "", "D2": ""}) == 0.5
    out = [{"team": "A", "return_week": None}, {"team": "B", "return_week": 9}]
    assert c.override("A", "B", 5, out, OWNERS) == 0.5          # both owners out that week


def test_return_week_has_arrived():
    out = c._clean([{"team": "A", "since_week": 3, "return_week": 6}])
    assert c.override("A", "B", 5, out, OWNERS) == 0.1          # still out in week 5
    assert c.override("A", "B", 6, out, OWNERS) is None         # back in week 6: counts as human
    assert c.override("A", "B", 7, out, OWNERS) is None
    assert c.override("A", "B", 7, c._clean([{"team": "A", "since_week": 3}]), OWNERS) == 0.1   # no return week: still out


def test_endpoint_shape():
    assert c._clean([{"team": "A", "since": 3, "back": 6}, {"team": "B", "since": 2, "back": None}, {"bad": 1}]) == [
        {"team": "A", "return_week": 6}, {"team": "B", "return_week": None}]


def test_fetch_failure_falls_back_to_no_outs():
    os.environ.pop(c.OUTS_FILE_ENV, None)
    c._warned = False

    def down(req, timeout):
        raise OSError("offline")
    err, sys.stderr = sys.stderr, io.StringIO()
    try:
        assert c.fetch_outs(opener=down) == []
        assert c.fetch_outs(opener=down) == []
        warnings = sys.stderr.getvalue().count("cpu odds:")
    finally:
        sys.stderr = err
    assert warnings == 1, warnings                              # one warning, not one per failure
    assert c.override("A", "D", 5, [], OWNERS) == 0.9          # CPU teams still CPU with no outs


def test_outs_file():
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        f.write('{"outs": [{"team": "B", "since_week": 2, "return_week": 8}]}')
    os.environ[c.OUTS_FILE_ENV] = f.name
    try:
        assert c.fetch_outs() == [{"team": "B", "return_week": 8}]
    finally:
        os.environ.pop(c.OUTS_FILE_ENV)
        os.unlink(f.name)


def test_simulate_patch_mismatch_warns_without_raising():
    class Pm:
        def simulate(self):
            return 1
    pm = Pm()
    err, sys.stderr = sys.stderr, io.StringIO()
    try:
        ok = c.patch_simulate(pm, source="def simulate(league):\n    return 1\n")
        out = sys.stderr.getvalue()
    finally:
        sys.stderr = err
    assert ok is False and out.count("simulate patch skipped") == 1, out


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok", name)
