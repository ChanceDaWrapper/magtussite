"""EA Connect: link (or re-link, if EA ever drops it) the league's EA account. Run it yourself, in your own terminal.

    python ea/ea_link.py               # link, then hand the connection to the GitHub job
    python ea/ea_link.py --keep-local  # link for local runs only (python publish.py --ea on this PC)

1. It opens EA's sign-in page in your browser.
2. Sign in. You land on a blank "can't be reached" page: copy that whole http://127.0.0.1/success?code=... address.
3. Paste it here. Pick your console account and your league.
4. It copies the connection to your clipboard and opens the EA_TOKEN_JSON secret on GitHub: paste it there and save.
   The local copy is then deleted (EA replaces the token on every renewal, so only one place can use it).
Nothing secret is printed. When re-linking because the job failed, run the EA sync workflow again afterwards.

The code in that address works once and only for a few minutes, so paste it straight away.
"""
import sys
import time
import webbrowser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ea_client as ea  # noqa: E402


def pick(items, label):
    for i, it in enumerate(items, 1):
        print(f"  {i}. {label(it)}")
    if len(items) == 1:
        input("  Press Enter to use it. ")
        return items[0]
    while True:
        s = input(f"  Pick 1-{len(items)}: ").strip()
        if s.isdigit() and 1 <= int(s) <= len(items):
            return items[int(s) - 1]


def main():
    ea.client_secret()          # fail early if the app secret isn't set up
    print("\nEA Connect for the Magtus site\n")
    print("Opening EA sign-in in your browser. If it doesn't open, copy this into the browser:\n")
    print("  " + ea.LOGIN_URL + "\n")
    webbrowser.open(ea.LOGIN_URL)
    pasted = input("After signing in, paste the whole http://127.0.0.1/success?code=... address here:\n> ")
    first = ea.exchange_code(ea.code_from_url(pasted))
    people = ea.personas(first["access_token"])
    if not people:
        raise ea.EAError("No Madden console accounts on this EA login.")
    print("\nWhich console account do you play on?")
    persona = pick(people, lambda p: f"{p['displayName']} ({ea.NAMESPACE_LABEL.get(p['namespace'], p['namespace'])}, {p['console']})")
    tok = ea.persona_token(first["access_token"], persona)
    mad = ea.Madden(tok)
    leagues = mad.leagues()
    if not leagues:
        raise ea.EAError("That account isn't in any Madden franchise.")
    print("\nWhich franchise?")
    lg = pick(leagues, lambda l: f"{l.get('leagueName')}  (your team: {l.get('userTeamName')}, {l.get('seasonText', '')})")
    tok.update(league_id=lg["leagueId"], league_name=lg.get("leagueName"), team=lg.get("userTeamName"), linked_at=time.strftime("%Y-%m-%d %H:%M:%S"))
    ea.save_token(tok)
    print(f"\nConnected: {tok['persona']} on {tok['console']}, league \"{tok['league_name']}\" ({tok['team']}).")
    if "--keep-local" in sys.argv:
        print(f"Saved to {ea.home() / 'token.json'} for local runs. Keep that file private.")
        return
    to_github(tok)


def to_github(tok):
    """Hand the new connection to the GitHub job: copy it to the clipboard (never printed), open the
    EA_TOKEN_JSON secret's page, and once it's pasted remove the local copy, since EA replaces the token on
    every renewal and only one place can hold it."""
    import json
    import subprocess
    path = ea.home() / "token.json"
    print("\nNow give it to the website's GitHub job:")
    try:
        subprocess.run("clip", input=json.dumps(tok), text=True, check=True, shell=True)
    except (OSError, subprocess.CalledProcessError):
        print(f"  Couldn't copy it automatically. Open {path} and copy everything in it.")
    else:
        print("  1. The connection is copied to your clipboard (it isn't shown here).")
    webbrowser.open(SECRET_PAGE)
    print(f"  2. On the page that opened ({SECRET_PAGE}), click in the Value box, paste, then Update secret.")
    input("  3. Press Enter here once it's saved. ")
    try:
        subprocess.run("echo off | clip", shell=True)          # clear the clipboard
    except OSError:
        pass
    path.unlink(missing_ok=True)
    print("Done. The GitHub job takes it from here (run it now from the Actions page, or wait for the next scheduled run).")


SECRET_PAGE = "https://github.com/ChanceDaWrapper/magtussite/settings/secrets/actions/EA_TOKEN_JSON"


if __name__ == "__main__":
    try:
        main()
    except ea.EAError as e:
        print(f"\nStopped: {e}")
        sys.exit(1)
    except KeyboardInterrupt:
        sys.exit(1)
