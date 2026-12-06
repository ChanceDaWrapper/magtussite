"""Write to the site's live database (Supabase) from the EA sync: the Admin page's Activity log, and the Discord
ID -> team links that sign owners straight into their team.

Needs two settings, given to the EA sync by GitHub (Settings -> Secrets and variables -> Actions):
    SUPABASE_URL          https://<project id>.supabase.co
    SUPABASE_SECRET_KEY   the project's secret key (sb_secret_...): server-side only, never in the site

Without them (on your own PC, say) every call here quietly does nothing, and nothing in here can ever stop the
sync: a failed log line is printed and skipped.
"""
import json
import os
import time
import urllib.error
import urllib.request

URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
KEY = os.environ.get("SUPABASE_SECRET_KEY", "")
ON = bool(URL and KEY)


def _call(path, body, prefer=None):
    headers = {"apikey": KEY, "Content-Type": "application/json"}
    if prefer:
        headers["Prefer"] = prefer
    req = urllib.request.Request(f"{URL}/rest/v1/{path}", data=json.dumps(body).encode(), headers=headers, method="POST")
    with urllib.request.urlopen(req, timeout=20) as r:
        text = r.read().decode() or "null"
        return json.loads(text)


def log(what, details=None, level="info", area="ea"):
    """One line in the Activity log. `details` is anything JSON (shown under the line on the Admin page);
    `level` is info | warn | error."""
    if not ON:
        return
    try:
        _call("activity", {"area": area, "what": what, "details": details, "level": level, "source": "sync",
                           "actor_name": "EA sync"}, prefer="return=minimal")
    except (urllib.error.URLError, OSError, ValueError) as e:
        print(f"   (couldn't write to the activity log: {e})", flush=True)


def note_pull(hold_until=None):
    """Tell the EA timer (supabase/ea_timer.sql) a pull just started, so its two hours count from now. `hold_until`
    is the Discord bot's next 24 hour mark (unix seconds, as text): the timer skips the two hours before it, because
    the bot pulls then. Empty keeps the mark already saved."""
    if not ON:
        return
    try:
        mark = int(str(hold_until).strip()) if str(hold_until or "").strip() else None
    except ValueError:
        mark = None
    try:
        _call("rpc/ea_timer_note", {"p_hold_until": mark}, prefer="return=minimal")
    except (urllib.error.URLError, OSError, ValueError) as e:
        print(f"   (couldn't tell the EA timer about this run: {e})", flush=True)


class Timer:
    """Seconds since it was made, for "took 74s" in the log."""
    def __init__(self):
        self.t0 = time.time()

    def __call__(self):
        return round(time.time() - self.t0)


def sync_team_links(csv_path):
    """Send Data/discord_ids.csv (team, userName, discord_id) to the database, so an owner who signs in with that
    Discord account lands on their team. Links an admin made by hand on the site are left alone. Returns the
    database's summary, or None when it couldn't run."""
    if not ON or not os.path.exists(csv_path):
        return None
    import csv
    with open(csv_path, encoding="utf-8-sig", newline="") as f:
        rows = [{"discord_id": r["discord_id"].strip(), "team": r["team"].strip(), "owner_name": (r.get("userName") or "").strip() or None}
                for r in csv.DictReader(f) if (r.get("discord_id") or "").strip().isdigit() and (r.get("team") or "").strip()]
    try:
        return _call("rpc/sync_league_links", {"p_links": rows})
    except (urllib.error.URLError, OSError, ValueError) as e:
        print(f"   (couldn't update the Discord links: {e})", flush=True)
        return None
