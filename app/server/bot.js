// Shared by the site's server functions (app/functions/api/*) that show what the Discord bot keeps: MC wallets
// today; trades, award votes and rule proposals use the same three pieces as they're added.
//
//   whoIs     who is asking, decided by the database from THEIR sign-in (so it can't be faked)
//   botDocs   the bot's documents of one kind, read with a READ-ONLY database user. Nothing here can write.
//   economy   UnbelievaBoat, which holds the MC balances. GET only: the site never moves MC.
//
// Settings (Cloudflare -> Workers & Pages -> the site -> Settings -> Variables and Secrets, Production):
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY   already there for the Import button
//   MONGODB_URI_READONLY   secret: the bot's MongoDB Atlas cluster, with a user that can only read
//   MONGODB_DB_NAME        optional, default "magtusbot"
//   UNBELIEVABOAT_TOKEN    secret, optional: live balances and MC in circulation. Without it a wallet shows the
//   DISCORD_GUILD_ID       balance from the bot's last note instead. (The server's id, plain text.)
// The MongoDB driver needs the "nodejs_compat" compatibility flag (Settings -> Runtime). See docs/LIVE-SETUP.md.
import { MongoClient } from 'mongodb'

export const reply = (status, body, cache = 'no-store') => Response.json(body, { status, headers: { 'Cache-Control': cache } })
export const say = (status, message, extra) => reply(status, { message, ...extra })

/** The signed-in member asking: { me: { id, discordId, username, team, role, perms } }, or { error: a Response }. */
export async function whoIs(request, env, io = { fetch }) {
  const url = env.VITE_SUPABASE_URL, anon = env.VITE_SUPABASE_ANON_KEY
  if (!url || !anon) return { error: say(500, 'Sign-in is not set up on the server (the Supabase settings are missing).') }
  const auth = request.headers.get('authorization') || ''
  if (!auth.startsWith('Bearer ')) return { error: say(401, 'Sign in first.') }
  let r
  try {
    // Asked AS the member: their token, the public key. The database answers with their own row.
    r = await io.fetch(`${url}/rest/v1/rpc/sync_me`, { method: 'POST', headers: { apikey: anon, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}' })
  } catch { return { error: say(502, 'Could not reach the database. Try again.') } }
  if (r.status === 401 || r.status === 403) return { error: say(401, 'Your sign-in has expired. Sign in again.') }
  if (!r.ok) return { error: say(502, 'Could not check who you are. Try again.') }
  const row = await r.json().catch(() => null)
  if (!row || !row.id) return { error: say(401, 'Sign in first.') }
  return { me: { id: row.id, discordId: row.discord_id || null, username: row.username, team: row.team || null, role: row.role, perms: row.perms || [] } }
}

/** Admins can do everything; others only what's been ticked for them (the same rule as the database's has_perm). */
export const can = (me, perm) => !!me && (me.role === 'admin' || (me.perms || []).includes(perm))

/** Is the bot's database connected on this server? */
export const hasBot = env => !!env.MONGODB_URI_READONLY

/** The bot's documents of one kind (and one parent, if given): the `data` of each. Read-only; one short connection. */
export async function botDocs(env, kind, parent) {
  const client = new MongoClient(env.MONGODB_URI_READONLY, { maxPoolSize: 1, serverSelectionTimeoutMS: 6000, connectTimeoutMS: 6000 })
  try {
    await client.connect()
    const query = { kind }
    if (parent !== undefined && parent !== null) query.parent = String(parent)
    const rows = await client.db(env.MONGODB_DB_NAME || 'magtusbot').collection('betting_docs')
      .find(query, { projection: { _id: 0, data: 1 } }).limit(20000).toArray()
    return rows.map(r => r.data).filter(Boolean)
  } finally {
    await client.close().catch(() => {})
  }
}

// ---------- UnbelievaBoat (MC balances) ----------
const UB = 'https://unbelievaboat.com/api/v1'
export const hasEconomy = env => !!(env.UNBELIEVABOAT_TOKEN && env.DISCORD_GUILD_ID)

async function ub(env, path, io) {
  const r = await io.fetch(`${UB}/guilds/${env.DISCORD_GUILD_ID}${path}`, { headers: { Authorization: env.UNBELIEVABOAT_TOKEN, Accept: 'application/json' }, signal: AbortSignal.timeout(6000) })
  if (!r.ok) throw new Error(`UnbelievaBoat answered ${r.status}`)
  return r.json()
}

/** One member's balance as UnbelievaBoat has it right now: { cash, bank } (raw: a number, or "Infinity"). */
export const ubBalance = (env, userId, io = { fetch }) => ub(env, `/users/${userId}`, io)

/** The server's currency symbol ("" when it has none). */
export const ubSymbol = (env, io = { fetch }) => ub(env, '', io).then(d => String(d.symbol || ''))

/** Every member UnbelievaBoat has a balance for. A page holds 1,000; a server with fewer comes back in one. */
export async function ubLeaderboard(env, io = { fetch }) {
  const rows = []
  for (let page = 1; page <= 10; page++) {
    const data = await ub(env, `/users?sort=total&limit=1000&page=${page}`, io)
    if (Array.isArray(data)) return data
    rows.push(...(data.users || []))
    if (page >= Number(data.total_pages || 1)) break
  }
  return rows
}

/** Keep something slow-changing for a few minutes at Cloudflare's edge (the leaderboard, the symbol), so a busy
 *  page doesn't lean on UnbelievaBoat. Falls back to just asking when there is no cache (tests, other hosts). */
export async function kept(name, seconds, make) {
  const store = globalThis.caches && globalThis.caches.default
  const key = new Request(`https://kept.magtus.invalid/${name}`)
  if (store) {
    const hit = await store.match(key).catch(() => null)
    if (hit) return hit.json()
  }
  const value = await make()
  if (store) await store.put(key, Response.json(value, { headers: { 'Cache-Control': `max-age=${seconds}` } })).catch(() => {})
  return value
}
