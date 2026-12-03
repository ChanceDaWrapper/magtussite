// POST /api/ea-sync  { "force": true|false }      (a Cloudflare Pages Function; it deploys with the site)
//
// Starts the "EA sync" GitHub workflow, for members who are allowed to (the ea.import permission). The browser
// can't do this itself: starting a workflow needs a GitHub token, and a token in the browser is a token anyone can
// copy. So the browser sends the member's own sign-in, and this function:
//   1. asks the database "may this person import from EA?" using THEIR sign-in (so it can't be faked),
//   2. if yes, starts the workflow with a GitHub token only the server knows,
//   3. writes a line to the activity log.
//
// Settings (Cloudflare -> Workers & Pages -> the site -> Settings -> Variables and Secrets, Production):
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY   the same public values the site itself uses (plain text)
//   GITHUB_DISPATCH_TOKEN   secret: a fine-grained token for this one repository with "Actions: Read and write"
//   GITHUB_REPO             optional, "owner/name" (default below)
//   GITHUB_WORKFLOW         optional, the workflow file (default below)
// (app/api/ea-sync.js is the same function for Vercel, kept while the old address still runs.)

export async function onRequestPost({ request, env }) {
  const say = (status, message) => Response.json({ message }, { status })
  const REPO = env.GITHUB_REPO || 'ChanceDaWrapper/magtussite'
  const WORKFLOW = env.GITHUB_WORKFLOW || 'ea-sync.yml'
  const url = env.VITE_SUPABASE_URL, anon = env.VITE_SUPABASE_ANON_KEY, gh = env.GITHUB_DISPATCH_TOKEN
  if (!url || !anon) return say(500, 'Sign-in is not set up on the server (the Supabase settings are missing).')
  if (!gh) return say(500, 'The server has no GITHUB_DISPATCH_TOKEN, so it cannot start the import. See docs/LIVE-SETUP.md.')
  const auth = request.headers.get('authorization') || ''
  if (!auth.startsWith('Bearer ')) return say(401, 'Sign in first.')

  // Every call to the database below is made AS the member: their token, the public key. The database decides.
  const db = (fn, body) => fetch(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  try {
    const check = await db('has_perm', { p: 'ea.import' })
    if (check.status === 401) return say(401, 'Your sign-in has expired. Sign in again.')
    if (!check.ok) return say(502, 'Could not check your permissions. Try again.')
    if ((await check.json()) !== true) return say(403, 'You are not allowed to start an EA import.')

    const body = await request.json().catch(() => ({}))
    const force = !!(body && body.force)
    // who asked, for the run's first line in the Activity log (read as THEM, so it can't be faked)
    const me = await db('sync_me', {}).then(r => (r.ok ? r.json() : null)).catch(() => null)
    const start = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gh}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'league-site' },
      body: JSON.stringify({ ref: 'main', inputs: { force: String(force), requested_by: (me && me.username) || '' } }),
    })
    if (start.status !== 204) {
      const why = start.status === 401 || start.status === 403 ? 'GitHub refused the server’s token (expired, or missing the Actions permission).' : start.status === 404 ? 'GitHub could not find the workflow (check GITHUB_REPO / GITHUB_WORKFLOW and the token’s repository).' : `GitHub answered ${start.status}.`
      return say(502, `The import did not start. ${why}`)
    }
    await db('ea_import_log', { p_what: `started an EA import${force ? ' (forced rebuild)' : ''}` }).catch(() => {})
    return say(200, 'EA import started. It takes a few minutes; the footer’s “Updated” time changes when it’s done.')
  } catch {
    return say(502, 'Something went wrong reaching the database or GitHub. Try again.')
  }
}

export const onRequest = () => Response.json({ message: 'Use POST' }, { status: 405 })
