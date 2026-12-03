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

# 2. Build. A sync check stamps the time now; anything else keeps the live site's time.
cd app
npm ci --no-audit --no-fund || fail "npm ci failed" "See the run's log on GitHub (Actions)."
if [ "${MAGTUS_SYNC_CHECK:-}" != "1" ]; then export MAGTUS_LIVE_URL="https://$host"; fi
npm run build || fail "the site's build failed" "See the run's log on GitHub (Actions)."

# 3. Upload. Run from app/ so Cloudflare also picks up app/functions (the Import button's /api/ea-sync).
start=$(date +%s)
if npx --yes wrangler@4 pages deploy dist --project-name "$PROJECT" --branch main --commit-dirty=true; then
  logline "Site published to Cloudflare ($(( $(date +%s) - start ))s)" "https://$host" info
else
  fail "the upload to Cloudflare failed" "See the run's log on GitHub (Actions)."
fi
