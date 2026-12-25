#!/usr/bin/env bash
# Build the site (app/) and publish it to Cloudflare Pages. Run from the repository's root by the two workflows:
#   ea-sync.yml       after every EA check, with MAGTUS_SYNC_CHECK=1 (stamps the footer's "Checked EA ... ago")
#   site-publish.yml  after a code push (keeps the live site's checked time)
#
# Needs (GitHub -> Settings -> Secrets and variables -> Actions):
#   secret   CLOUDFLARE_API_TOKEN   a Cloudflare API token with "Account / Cloudflare Pages: Edit". Nothing else.
#   secret   CLOUDFLARE_ACCOUNT_ID  the Cloudflare account's id (not secret, but kept beside the token)
#   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY   the site's public sign-in settings (same as app/.env.local),
#            as Actions variables or secrets (either works)
# Optional: SUPABASE_URL + SUPABASE_SECRET_KEY, to write each result to the Admin page's Activity log.
#
# The first run creates the Pages project (CF_PROJECT, default "magtussite") if it doesn't exist yet. Cloudflare
# doesn't care who made the latest commit: the files are uploaded straight from here.
set -uo pipefail

PROJECT="${CF_PROJECT:-magtussite}"
ROOT="$(pwd)"

logline() {   # what, detail, level  -> Admin -> Activity (quietly skipped without the Supabase secret)
  echo "$1${2:+: $2}"
  [ -n "${SUPABASE_SECRET_KEY:-}" ] || return 0
  PYTHONPATH="$ROOT" python3 -c 'import sys, live_log; live_log.log(sys.argv[1], {"detail": sys.argv[2]} if sys.argv[2] else None, level=sys.argv[3])' "$1" "$2" "$3" || true
}
fail() { logline "Site not published: $1" "${2:-}" error; echo "::error::$1 ${2:-}"; exit 1; }

[ -n "${CLOUDFLARE_API_TOKEN:-}" ]  || fail "the CLOUDFLARE_API_TOKEN secret is missing" "See .github/deploy-cloudflare.sh"
[ -n "${CLOUDFLARE_ACCOUNT_ID:-}" ] || fail "the CLOUDFLARE_ACCOUNT_ID secret is missing" "See .github/deploy-cloudflare.sh"
export CLOUDFLARE_API_TOKEN="$(printf '%s' "$CLOUDFLARE_API_TOKEN" | tr -d '[:space:]')"
export CLOUDFLARE_ACCOUNT_ID="$(printf '%s' "$CLOUDFLARE_ACCOUNT_ID" | tr -d '[:space:]')"
API="https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/pages/projects"
[ -n "${VITE_SUPABASE_URL:-}" ] && [ -n "${VITE_SUPABASE_ANON_KEY:-}" ] \
  || echo "::warning::VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY aren't set as Actions variables: the site will publish without sign-in."

# 1. Does the token reach the project? Create the project the first time. Prints Cloudflare's message, never the token.
cf() { curl -s -o /tmp/cf.json -w '%{http_code}' -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" -H 'Content-Type: application/json' "$@"; }
why() { python3 -c 'import json; d=json.load(open("/tmp/cf.json")); print("; ".join(str(e.get("code")) + " " + str(e.get("message")) for e in d.get("errors") or []))' 2>/dev/null; }
code=$(cf "$API/$PROJECT")
if [ "$code" = "404" ]; then
  code=$(cf -X POST "$API" -d "{\"name\":\"$PROJECT\",\"production_branch\":\"main\"}")
  [ "$code" = "200" ] || fail "Cloudflare wouldn't create the Pages project \"$PROJECT\" (HTTP $code)" "$(why)"
  logline "Created the Cloudflare Pages project $PROJECT" "" info
elif [ "$code" != "200" ]; then
  fail "Cloudflare refused the CLOUDFLARE_API_TOKEN (HTTP $code)" "$(why). It needs Account -> Cloudflare Pages -> Edit, on the account in CLOUDFLARE_ACCOUNT_ID."
fi
host=$(python3 -c 'import json; print(json.load(open("/tmp/cf.json"))["result"]["subdomain"])')
echo "Pages project $PROJECT -> https://$host"

# 1b. /api/wallet reads the bot's MongoDB, and that driver only runs (and only bundles: wrangler reads this same
#     setting) with Cloudflare's Node.js mode on: the "nodejs_compat" flag and a compatibility date of 2025-03-20 or
#     later. Switch it on here if the project doesn't have it, so nobody has to find it in the dashboard. Only these
#     two fields are sent; the project's variables and secrets are left as they are.
patch=$(python3 - <<'PY'
import json
project = json.load(open("/tmp/cf.json")).get("result") or {}
out = {}
for env in ("production", "preview"):
    conf = (project.get("deployment_configs") or {}).get(env) or {}
    flags = list(conf.get("compatibility_flags") or [])
    change = {}
    if not any(f in ("nodejs_compat", "nodejs_compat_v2") for f in flags):
        change["compatibility_flags"] = flags + ["nodejs_compat"]
    if (conf.get("compatibility_date") or "2000-01-01") < "2025-04-01":
        change["compatibility_date"] = "2025-04-01"
    if change:
        out[env] = change
print(json.dumps({"deployment_configs": out}) if out else "")
PY
)
if [ -n "$patch" ]; then
  code=$(cf -X PATCH "$API/$PROJECT" -d "$patch")
  if [ "$code" = "200" ]; then logline "Turned on Node.js compatibility for the Pages project (MC wallets need it)" "$patch" info
  else echo "::warning::Couldn't turn on Node.js compatibility (HTTP $code: $(why)). Set the nodejs_compat flag by hand: Workers & Pages -> $PROJECT -> Settings -> Runtime."; fi
fi

# 2. Build. A sync check stamps the time now; anything else keeps the live site's time.
#    site-publish.yml sets MAGTUS_REUSE_DIST=1 when it restored a dist/ built from this same code (cache hit): then only
#    the data changed, so the fresh public/ (data, images) is copied into that dist instead of building again. If any part
#    of that fails, or dist/ isn't there, it falls through to the full build below.
cd app
if [ "${MAGTUS_SYNC_CHECK:-}" != "1" ]; then export MAGTUS_LIVE_URL="https://$host"; fi
reused=0
if [ "${MAGTUS_REUSE_DIST:-}" = "1" ] && [ "${MAGTUS_SYNC_CHECK:-}" != "1" ] && [ -f dist/index.html ] && [ -d public/data ]; then
  if node scripts/stamp-checked.mjs && rm -rf dist/data && cp -a public/. dist/ && [ -f dist/index.html ] && [ -d dist/data ]; then
    reused=1
    logline "Reused the built site (only data changed): no rebuild" "" info
  else
    echo "::warning::Couldn't reuse the cached build; doing a full build."
  fi
fi
if [ "$reused" != "1" ]; then
  npm ci --no-audit --no-fund || fail "npm ci failed" "See the run's log on GitHub (Actions)."
  npm run build || fail "the site's build failed" "See the run's log on GitHub (Actions)."
elif [ ! -d node_modules/mongodb ]; then
  # A reused dist/ skips the build, but wrangler still bundles app/functions, which import mongodb: install the packages.
  npm ci --no-audit --no-fund || fail "npm ci failed" "See the run's log on GitHub (Actions)."
fi

# 3. Upload. Run from app/ so Cloudflare also picks up app/functions (the Import button's /api/ea-sync).
start=$(date +%s)
upload() { npx --yes wrangler@4 pages deploy dist --project-name "$PROJECT" --branch main --commit-dirty=true; }
if upload; then
  logline "Site published to Cloudflare ($(( $(date +%s) - start ))s)" "https://$host" info
elif [ -f functions/api/wallet.js ]; then
  # The one server function that needs Node.js mode (step 1b). If Cloudflare won't take it, the league's data must
  # still go out: publish without it (wallets say "not connected") and say so, rather than publish nothing.
  mkdir -p /tmp/held && mv functions/api/wallet.js /tmp/held/
  if upload; then
    logline "Site published WITHOUT MC wallets ($(( $(date +%s) - start ))s)" "The upload failed with /api/wallet in it and worked without. See the run's log on GitHub (Actions), and docs/LIVE-SETUP.md step 9." warn
    echo "::warning::Published without /api/wallet: the upload failed with it. Check the nodejs_compat flag (docs/LIVE-SETUP.md step 9)."
  else
    fail "the upload to Cloudflare failed" "See the run's log on GitHub (Actions)."
  fi
else
  fail "the upload to Cloudflare failed" "See the run's log on GitHub (Actions)."
fi
