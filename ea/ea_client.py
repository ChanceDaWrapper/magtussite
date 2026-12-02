"""EA Connect client: sign in with the Madden Companion App's EA login and pull franchise data.

Ported from snallabot-service (MIT, github.com/snallabot/snallabot-service, src/dashboard/ea_client.ts and
routes.ts). Standard library only.

Secrets never live in this file or the repo:
  - the app's client secret comes from the EA_CLIENT_SECRET environment variable or the local config file
  - the token (refresh token, league) is kept in a local file outside the repo (or a GitHub secret later)
Local config/token folder: %APPDATA%\\MagtusEA (Windows) or ~/.magtus_ea, override with MAGTUS_EA_HOME.

Year-specific values (CLIENT_ID, TWO_DIGIT_YEAR, YEAR) follow the edition in Side Scripts/Data/edition.json, which
rollover.py changes when a new Madden comes out. The client secret and the link (ea_link.py) are per edition too.
"""
import base64
import hashlib
import json
import os
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

# ---------- constants ----------
def _edition_number():
    """27 for Madden 27: from the MADDEN_EDITION environment variable, else Side Scripts/Data/edition.json (the one
    place the edition is set; rollover.py changes it), else 27. EA names everything below after it."""
    import re
    env = os.environ.get("MADDEN_EDITION")
    if env and env.strip().isdigit():
        return int(env)
    side = Path(os.environ.get("MADDEN_SIDE_SCRIPTS", Path(__file__).resolve().parents[2] / "Side Scripts"))
    try:
        m = re.search(r"\d+", json.loads((side / "Data" / "edition.json").read_text(encoding="utf-8"))["madden"])
        return int(m.group()) if m else 27
    except (OSError, ValueError, KeyError):
        return 27


# Follow the edition. A new Madden also needs its own client secret (EA_CLIENT_SECRET) and a fresh link
# (ea/ea_link.py); AUTH_SOURCE and MACHINE_KEY have been the same across editions upstream, but check them
# against snallabot-service if a new edition's sign-in fails.
AUTH_SOURCE = 317239
REDIRECT_URL = "http://127.0.0.1/success"
TWO_DIGIT_YEAR = str(_edition_number())
YEAR = f"20{TWO_DIGIT_YEAR}"
CLIENT_ID = f"MCA_{TWO_DIGIT_YEAR}_COMP_APP"
MACHINE_KEY = "444d362e8e067fe2"
LOGIN_URL = (f"https://accounts.ea.com/connect/auth?hide_create=true&release_type=prod&response_type=code"
             f"&redirect_uri={REDIRECT_URL}&client_id={CLIENT_ID}&machineProfileKey={MACHINE_KEY}&authentication_source={AUTH_SOURCE}")
WAL = "https://wal2.tools.gos.bio-iad.ea.com/wal"
UA_APP = "Dalvik/2.1.0 (Linux; U; Android 13; sdk_gphone_x86_64 Build/TE1A.220922.031)"
UA_WEB = ("Mozilla/5.0 (Linux; Android 13; sdk_gphone_x86_64 Build/TE1A.220922.031; wv) AppleWebKit/537.36 "
          "(KHTML, like Gecko) Version/4.0 Chrome/103.0.5060.71 Mobile Safari/537.36")

CONSOLES = ["xone", "ps4", "pc", "ps5", "xbsx", "stadia"]
ENTITLEMENT = {c: f"MADDEN_{TWO_DIGIT_YEAR}{c.upper() if c != 'stadia' else 'SDA'}" for c in CONSOLES}
ENTITLEMENT_TO_CONSOLE = {v: k for k, v in ENTITLEMENT.items()}
NAMESPACE = {"xone": "xbox", "ps4": "ps3", "pc": "cem_ea_id", "ps5": "ps3", "xbsx": "xbox", "stadia": "stadia"}
NAMESPACE_LABEL = {"xbox": "Xbox", "ps3": "PSN", "cem_ea_id": "EA Account (PC)", "stadia": "Stadia"}
BLAZE_SERVICE = {c: f"madden-{YEAR}-{c}" for c in CONSOLES}
BLAZE_PRODUCT = {c: f"madden-{YEAR}-{c}-mca" for c in CONSOLES}

# Message signing constants used by the app for every Blaze request (see calculateMessageAuthData upstream)
_STATIC_DATA = "05e6a7ead5584ab4"
_STATIC_BYTES = bytes.fromhex("634203362017bf72f70ba900c0aa4e6b")
_STATIC_AUTH_CODE = bytes.fromhex("3a53413521464c3b6531326530705b70203a2900")
HIGH_LOAD = 1073807360


class EAError(Exception):
    pass


# ---------- local storage ----------
def home() -> Path:
    base = os.environ.get("MAGTUS_EA_HOME")
    if base:
        p = Path(base)
    elif os.name == "nt" and os.environ.get("APPDATA"):
        p = Path(os.environ["APPDATA"]) / "MagtusEA"
    else:
        p = Path.home() / ".magtus_ea"
    p.mkdir(parents=True, exist_ok=True)
    return p


def _read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def client_secret() -> str:
    s = os.environ.get("EA_CLIENT_SECRET") or (_read_json(home() / "config.json") or {}).get("client_secret")
    if not s:
        raise EAError(f"No client secret: set EA_CLIENT_SECRET or put {{\"client_secret\": ...}} in {home() / 'config.json'}")
    return s


def load_token():
    """The saved connection: EA_TOKEN_JSON env var (GitHub Actions) or the local token file."""
    local = _read_json(home() / "token.json")
    raw = os.environ.get("EA_TOKEN_JSON")
    if raw and not local:                 # the env copy is only the starting point: a renewal earlier in the run wins
        tok = json.loads(raw)
        mask(tok.get("access_token"), tok.get("refresh_token"))
        return tok
    return local


def save_token(tok: dict):
    """Write the token file atomically (a half-written file would lose the refresh token)."""
    path = home() / "token.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(tok, indent=1), encoding="utf-8")
    os.replace(tmp, path)


def mask(*values):
    """In GitHub Actions, hide these values from the run's log."""
    if os.environ.get("GITHUB_ACTIONS") == "true":
        for v in values:
            if v:
                print(f"::add-mask::{v}", flush=True)


def persist_token(tok: dict):
    """Save a renewed token everywhere it lives. Locally: the token file. In GitHub Actions: also the
    EA_TOKEN_JSON repository secret (with the gh CLI and GH_SECRETS_TOKEN, a token that may only edit this
    repo's secrets). EA has already retired the old refresh token, so a failure here stops the run loudly."""
    mask(tok.get("access_token"), tok.get("refresh_token"))
    save_token(tok)
    if os.environ.get("GITHUB_ACTIONS") == "true":
        import subprocess
        repo, key = os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GH_SECRETS_TOKEN")
        if not (repo and key):
            raise EAError("Can't save the renewed EA token: GH_SECRETS_TOKEN isn't set for this workflow.")
        r = subprocess.run(["gh", "secret", "set", "EA_TOKEN_JSON", "--repo", repo], input=json.dumps(tok), text=True,
                           capture_output=True, env=dict(os.environ, GH_TOKEN=key))
        if r.returncode:
            raise EAError(f"Couldn't save the renewed EA token to the repo secret: {r.stderr.strip()[:300]}")


# ---------- HTTP ----------
def _ssl_ctx():
    # EA's game-server host only negotiates with legacy TLS renegotiation. Certificates are still verified.
    ctx = ssl.create_default_context()
    ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0x4)
    return ctx


_CTX = _ssl_ctx()


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def _http(method, url, headers=None, body=None, follow=True, timeout=60):
    data = body.encode("utf-8") if isinstance(body, str) else body
    req = urllib.request.Request(url, data=data, method=method, headers=headers or {})
    opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=_CTX), *([] if follow else [_NoRedirect()]))
    try:
        with opener.open(req, timeout=timeout) as r:
            raw = r.read()
            if r.headers.get("Content-Encoding") == "gzip":
                import gzip
                raw = gzip.decompress(raw)
            return r.status, dict(r.headers), raw.decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        raw = e.read() or b""
        return e.code, dict(e.headers), raw.decode("utf-8", "replace")


def _form(d: dict) -> str:
    return urllib.parse.urlencode(d)


def _token_request(fields: dict) -> dict:
    status, _, text = _http("POST", "https://accounts.ea.com/connect/token", {
        "Accept-Charset": "UTF-8", "User-Agent": UA_APP, "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    }, _form(fields))
    try:
        js = json.loads(text)
    except ValueError:
        js = {}
    if status != 200 or not js.get("access_token"):
        raise EAError(f"EA token request failed ({status}): {text[:300]}")
    return js


# ---------- sign-in (one time) ----------
def code_from_url(pasted: str) -> str:
    q = urllib.parse.urlparse(pasted.strip()).query or pasted.strip().split("?", 1)[-1]
    code = urllib.parse.parse_qs(q).get("code", [None])[0]
    if not code:
        raise EAError("That address has no ?code= in it. Copy the whole http://127.0.0.1/success?code=... address.")
    return code


def exchange_code(code: str, jws=False) -> dict:
    f = {"authentication_source": AUTH_SOURCE, "client_secret": client_secret(), "grant_type": "authorization_code", "code": code,
         "redirect_uri": REDIRECT_URL, "release_type": "prod", "client_id": CLIENT_ID}
    if jws:
        f["token_format"] = "JWS"
    return _token_request(f)


def personas(access_token: str) -> list:
    """Madden 27 console accounts on this EA login: [{personaId, displayName, namespace, console}]."""
    st, _, txt = _http("GET", f"https://accounts.ea.com/connect/tokeninfo?access_token={access_token}",
                       {"Accept-Charset": "UTF-8", "X-Include-Deviceid": "true", "User-Agent": UA_APP})
    if st != 200:
        raise EAError(f"Could not read the EA account ({st}): {txt[:200]}")
    pid = json.loads(txt)["pid_id"]
    st, _, txt = _http("GET", f"https://gateway.ea.com/proxy/identity/pids/{pid}/entitlements/?status=ACTIVE",
                       {"User-Agent": UA_APP, "X-Expand-Results": "true", "Authorization": f"Bearer {access_token}"})
    if st != 200:
        raise EAError(f"Could not read Madden licences ({st}): {txt[:200]}")
    ents = [e for e in (json.loads(txt).get("entitlements", {}).get("entitlement") or [])
            if e.get("entitlementTag") in ("ONLINE_ACCESS", "TRIAL_ONLINE_ACCESS") and e.get("groupName") in ENTITLEMENT_TO_CONSOLE]
    if not ents:
        raise EAError(f"This EA account has no Madden {TWO_DIGIT_YEAR} licence. Link your console at https://myaccount.ea.com/cp-ui/connectaccounts/index")
    out = []
    for e in ents:
        console = ENTITLEMENT_TO_CONSOLE[e["groupName"]]
        st, _, txt = _http("GET", f"https://gateway.ea.com/proxy/identity{e['pidUri']}/personas?status=ACTIVE&access_token={access_token}",
                           {"X-Expand-Results": "true", "User-Agent": UA_APP})
        if st != 200:
            raise EAError(f"Could not read console accounts ({st}): {txt[:200]}")
        for p in json.loads(txt).get("personas", {}).get("persona") or []:
            if p.get("namespaceName") == NAMESPACE[console] and not any(o["personaId"] == p["personaId"] and o["console"] == console for o in out):
                out.append({"personaId": p["personaId"], "displayName": p.get("displayName"), "namespace": p["namespaceName"], "console": console})
    return out


def persona_token(access_token: str, persona: dict) -> dict:
    """Second sign-in step: a token bound to the chosen console account."""
    url = (f"{LOGIN_URL}&access_token={access_token}&persona_id={persona['personaId']}&persona_namespace={persona['namespace']}")
    st, hdrs, _ = _http("GET", url, {"User-Agent": UA_WEB, "Upgrade-Insecure-Requests": "1",
                                       "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"}, follow=False)
    loc = hdrs.get("Location") or hdrs.get("location")
    if not loc:
        raise EAError(f"EA did not hand back a console sign-in ({st}).")
    tok = exchange_code(code_from_url(loc), jws=True)
    return {"access_token": tok["access_token"], "refresh_token": tok["refresh_token"], "expiry": time.time() + int(tok.get("expires_in", 14399)),
            "console": persona["console"], "blaze_id": persona["personaId"], "persona": persona.get("displayName")}


# ---------- refresh ----------
def refresh(tok: dict, force=False) -> tuple[dict, bool]:
    """A fresh access token when the old one is within 10 minutes of expiring. Returns (token, changed).
    EA hands back a new refresh token each time: the caller must save it straight away."""
    if not force and time.time() < float(tok.get("expiry", 0)) - 600:
        return tok, False
    js = _token_request({"grant_type": "refresh_token", "client_id": CLIENT_ID, "client_secret": client_secret(), "release_type": "prod",
                         "refresh_token": tok["refresh_token"], "authentication_source": AUTH_SOURCE, "token_format": "JWS"})
    new = dict(tok, access_token=js["access_token"], refresh_token=js.get("refresh_token") or tok["refresh_token"],
               expiry=time.time() + int(js.get("expires_in", 14399)), refreshed_at=time.strftime("%Y-%m-%d %H:%M:%S"))
    return new, True


# ---------- Madden servers (Blaze) ----------
class Madden:
    def __init__(self, tok: dict):
        self.tok = tok
        self.headers = {"Accept-Charset": "UTF-8", "Accept": "application/json", "X-BLAZE-ID": BLAZE_SERVICE[tok["console"]],
                        "X-BLAZE-VOID-RESP": "XML", "X-Application-Key": "MADDEN-MCA", "Content-Type": "application/json", "User-Agent": UA_APP}
        st, _, txt = _http("POST", f"{WAL}/authentication/login", self.headers,
                           json.dumps({"accessToken": tok["access_token"], "productName": BLAZE_PRODUCT[tok["console"]]}))
        try:
            info = json.loads(txt)["userLoginInfo"]
        except (ValueError, KeyError, TypeError):
            raise EAError(f"Madden servers refused the sign-in ({st}): {txt[:300]}")
        self.session = info["sessionKey"]
        self.blaze_id = info["personaDetails"]["personaId"]
        self.request_id = 1

    def _auth(self):
        rand = os.urandom(4)
        data = json.dumps({"staticData": _STATIC_DATA, "requestId": self.request_id, "blazeId": self.blaze_id}, separators=(",", ":")).encode()
        xor = hashlib.md5(rand + _STATIC_BYTES).digest()
        scrambled = bytes(b ^ xor[i % 16] for i, b in enumerate(data))
        auth_bytes = rand + scrambled
        code = base64.b64encode(hashlib.md5(_STATIC_AUTH_CODE + auth_bytes).digest()).decode()
        return {"authData": base64.b64encode(auth_bytes).decode(), "authCode": code, "authType": 17039361}

    def blaze(self, command, command_id, payload):
        info = {"commandName": command, "componentId": 2060, "commandId": command_id, "componentName": "franchisemode",
                "messageAuthData": self._auth(), "messageExpirationTime": int(time.time()), "deviceId": MACHINE_KEY,
                "ipAddress": "127.0.0.1", "requestPayload": json.dumps(payload, separators=(",", ":"))}
        st, _, txt = _http("POST", f"{WAL}/mca/Process/{self.session}", self.headers,
                           json.dumps({"apiVersion": 2, "clientDevice": 3, "requestInfo": json.dumps(info, separators=(",", ":"))}))
        try:
            js = json.loads(txt)
        except ValueError:
            raise EAError(f"Bad reply from Madden servers ({st}): {txt[:300]}")
        if js.get("error"):
            raise EAError(f"Madden servers: {json.dumps(js['error'])[:300]}")
        return js["responseInfo"]["value"]

    def leagues(self):
        return self.blaze("Mobile_GetMyLeagues", 801, {}).get("leagues", [])

    def league_hub(self, league_id):
        return self.blaze("Mobile_Career_GetLeagueHub", 811, {"leagueId": league_id})

    def export(self, name, payload, retries=8):
        """One export call. EA's "unusually high server load" and timeouts are retried with a growing pause
        (2s, 4s, ... up to a minute: about 4 minutes in all) before giving up."""
        for attempt in range(retries):
            st, _, txt = _http("POST", f"{WAL}/mca/{name}/{self.session}", self.headers, json.dumps(payload), timeout=120)
            txt = "".join(ch for ch in txt if ch >= " " or ch in "\t")      # EA sends stray control characters
            try:
                js = json.loads(txt)
            except ValueError:
                raise EAError(f"{name}: unreadable reply ({st}): {txt[:200]}")
            err = js.get("error") if isinstance(js, dict) else None
            if err and (err.get("errorname") == "ERR_TIMEOUT" or err.get("errorcode") == HIGH_LOAD) and attempt < retries - 1:
                time.sleep(min(60, 2 ** (attempt + 1)))
                continue
            if err:
                raise EAError(f"{name}: {json.dumps(err)[:300]}")
            return js
        raise EAError(f"{name}: no answer after {retries} tries")

    # the exports
    def teams(self, lid): return self.export("CareerMode_GetLeagueTeamsExport", {"leagueId": lid})
    def standings(self, lid): return self.export("CareerMode_GetStandingsExport", {"leagueId": lid})
    def weekly(self, kind, lid, stage, week):
        name = {"schedules": "CareerMode_GetWeeklySchedulesExport", "passing": "CareerMode_GetWeeklyPassingStatsExport",
                "rushing": "CareerMode_GetWeeklyRushingStatsExport", "receiving": "CareerMode_GetWeeklyReceivingStatsExport",
                "defense": "CareerMode_GetWeeklyDefensiveStatsExport", "kicking": "CareerMode_GetWeeklyKickingStatsExport",
                "punting": "CareerMode_GetWeeklyPuntingStatsExport", "teamstats": "CareerMode_GetWeeklyTeamStatsExport"}[kind]
        return self.export(name, {"leagueId": lid, "stageIndex": stage, "weekIndex": week})
    def roster(self, lid, team_id, index): return self.export("CareerMode_GetTeamRostersExport", {"leagueId": lid, "listIndex": index, "returnFreeAgents": False, "teamId": team_id})
    def free_agents(self, lid): return self.export("CareerMode_GetTeamRostersExport", {"leagueId": lid, "listIndex": -1, "returnFreeAgents": True, "teamId": 0})
