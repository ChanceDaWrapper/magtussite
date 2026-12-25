// Shared by the site's server functions (app/functions/api/*) that show what the Discord bot keeps: MC wallets
// today; trades, award votes and rule proposals use the same three pieces as they're added.
//
//   whoIs     who is asking, decided by the database from THEIR sign-in (so it can't be faked); their team comes from
//             the bot's record of who runs each team (owners) when the bot's database is connected
//   owners    who runs each team, and picks, who holds each draft pick: the bot's one record of each, read-only
//   botDocs   the bot's documents of one kind, read with a READ-ONLY database user. Nothing here can write.
//   economy   UnbelievaBoat, which holds the MC balances. GET only: the site never moves MC.
//   inbox     the one place the site WRITES: a request the bot picks up (a trade offer, say). The bot checks it with
//             the same rules as Discord and answers in the same row. A separate database user that can only insert.
//
// Settings (Cloudflare -> Workers & Pages -> the site -> Settings -> Variables and Secrets, Production):
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY   already there for the Import button
//   MONGODB_URI_READONLY   secret: the bot's MongoDB Atlas cluster, with a user that can only read
//   MONGODB_URI_INBOX      secret, optional: the same cluster, with a user whose only right is `insert` on site_inbox.
//                          Without it the site shows trade offers but can't make or answer one.
//   MONGODB_DB_NAME        optional, default "magtusbot"
//   UNBELIEVABOAT_TOKEN    secret, optional: live balances and MC in circulation. Without it a wallet shows the
//   DISCORD_GUILD_ID       balance from the bot's last note instead. (The server's id, plain text.)
// The MongoDB driver needs the "nodejs_compat" compatibility flag (Settings -> Runtime). See docs/LIVE-SETUP.md.
import { MongoClient, ObjectId } from 'mongodb'

export const reply = (status, body, cache = 'no-store') => Response.json(body, { status, headers: { 'Cache-Control': cache } })
export const say = (status, message, extra) => reply(status, { message, ...extra })

/** The team this member runs: the bot's record (`owners`, {team: discord id}) wherever it has one for them or for
 *  their team, else the website's own copy (`members.team`) for a team the bot has nobody on yet. So once the bot
 *  says who runs a team, nobody else gets it here, whatever a stale link says. `owners` null (not connected, or
 *  unreachable) or empty (no team assigned in the bot yet): the website's copy alone, as before. */
export function teamOf(discordId, siteTeam, owners) {
  if (!owners || !Object.keys(owners).length) return siteTeam || null
  const did = discordId ? String(discordId) : ''
  const mine = did ? Object.keys(owners).find(t => String(owners[t]) === did) : undefined
  if (mine) return mine
  if (!siteTeam) return null
  const key = String(siteTeam).toLowerCase()
  return Object.keys(owners).some(t => t.toLowerCase() === key) ? null : siteTeam
}

/** The signed-in member asking: { me: { id, discordId, username, team, role, perms } }, or { error: a Response }.
 *  `io.owners`, when given, is env => {team: discord id} or null (see teamOwners): the team then comes from teamOf. */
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
  let team = row.team || null
  if (io.owners) {
    let owners = null
    try { owners = await io.owners(env) } catch (e) { console.error(`whoIs: the bot's team owners couldn't be read (${e?.name || 'error'}); using the website's copy`) }
    team = teamOf(row.discord_id, row.team, owners)
  }
  return { me: { id: row.id, discordId: row.discord_id || null, username: row.username, team, role: row.role, perms: row.perms || [] } }
}

/** Admins can do everything; others only what's been ticked for them (the same rule as the database's has_perm). */
export const can = (me, perm) => !!me && (me.role === 'admin' || (me.perms || []).includes(perm))

/** Is the bot's database connected on this server? */
export const hasBot = env => !!env.MONGODB_URI_READONLY

/** A document from the bot's database with every 64-bit integer written as a decimal string. A Discord id is longer
 *  than a JS number holds, so the driver hands it back as a BSON `Long`, which JSON (the edge cache stores documents
 *  as JSON) turns into {"low","high","unsigned"}: an owner could then never be matched to their Discord account. As a
 *  string it survives the cache, and the site compares every id as a string anyway. Numbers that fit stay numbers
 *  (the driver already returns those as plain numbers); dates, arrays and everything else are left as they are. */
export function plain(v) {
  if (typeof v === 'bigint') return v.toString()
  if (Array.isArray(v)) return v.map(plain)
  if (v && typeof v === 'object') {
    if (v._bsontype === 'Long') return v.toString()
    const proto = Object.getPrototypeOf(v)
    if (proto === Object.prototype || proto === null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]))
  }
  return v
}

/** The bot's documents of one kind (and one parent, if given): the `data` of each (see plain). Read-only; one short connection. */
export async function botDocs(env, kind, parent) {
  const client = new MongoClient(env.MONGODB_URI_READONLY, { maxPoolSize: 1, serverSelectionTimeoutMS: 6000, connectTimeoutMS: 6000 })
  try {
    await client.connect()
    const query = { kind }
    if (parent !== undefined && parent !== null) query.parent = String(parent)
    const rows = await client.db(env.MONGODB_DB_NAME || 'magtusbot').collection('betting_docs')
      .find(query, { projection: { _id: 0, data: 1 } }).limit(20000).toArray()
    return rows.map(r => plain(r.data)).filter(Boolean)
  } finally {
    await client.close().catch(() => {})
  }
}

// ---------- who runs each team, who holds each pick (the bot's one record of each) ----------
/** Who runs each team now: {team: discord id (a string)}, from the bot's open `team_stint` documents. `/team assign`,
 *  `/join` and the Admin page's "Every team" board (through the bot) are the only things that change it. */
export async function owners(env, docs = botDocs) {
  const out = {}
  for (const s of await docs(env, 'team_stint')) {
    if (!s || s.ended_at || !s.team_name || s.discord_id === undefined || s.discord_id === null) continue
    out[String(s.team_name)] = String(s.discord_id)
  }
  return out
}

/** The same, with each owner's Discord name as the bot saved it: {team: {discord_id, name}}. */
export async function ownerRows(env, docs = botDocs) {
  const out = {}
  for (const s of await docs(env, 'team_stint')) {
    if (!s || s.ended_at || !s.team_name || s.discord_id === undefined || s.discord_id === null) continue
    out[String(s.team_name)] = { discord_id: String(s.discord_id), name: String(s.discord_name || '') }
  }
  return out
}

/** For whoIs (`io.owners`): owners, kept 15 seconds at the edge, or null when the bot's database isn't connected. */
export const teamOwners = env => (hasBot(env) ? kept('team-owners', 15, () => owners(env)) : null)

/** The pick ledger (`pick_ledger` / `current`, picks.py in the bot): {years, picks: {key: {owner, ...}}, ...}, or
 *  null before the commissioner's first import. Keys look like "2029-7-Broncos" (year, round, original team). */
export const picks = (env, doc = botDoc) => doc(env, 'pick_ledger', 'current')

// ---------- the inbox (requests the site files for the bot) ----------
/** Can this server file requests for the bot? (Reading the bot's answers also needs MONGODB_URI_READONLY: hasBot.) */
export const hasInbox = env => !!env.MONGODB_URI_INBOX

/** One short connection to the bot's database as the user in `uri`, closed afterwards whatever happens. */
async function withDb(env, uri, use) {
  const client = new MongoClient(uri, { maxPoolSize: 1, serverSelectionTimeoutMS: 6000, connectTimeoutMS: 6000 })
  try {
    await client.connect()
    return await use(client.db(env.MONGODB_DB_NAME || 'magtusbot'))
  } finally {
    await client.close().catch(() => {})
  }
}

/** One document of the bot's by kind and id (the committee's roles, say): its `data` (see plain), or null. Read-only. */
export const botDoc = (env, kind, id) => withDb(env, env.MONGODB_URI_READONLY, async db => {
  const row = await db.collection('betting_docs').findOne({ kind, doc_id: String(id) }, { projection: { _id: 0, data: 1 } })
  return row && row.data ? plain(row.data) : null
})

/** File a request for the bot (`site_inbox`), written by the insert-only user. Returns the new row's id (a string). */
export const inboxAdd = (env, row) => withDb(env, env.MONGODB_URI_INBOX, async db => String((await db.collection('site_inbox').insertOne(row)).insertedId))

/** A request and the bot's answer so far (see plain), or null when there is no such row. Read with the read-only user. */
export const inboxGet = (env, id) => withDb(env, env.MONGODB_URI_READONLY, async db => {
  let _id
  try { _id = new ObjectId(String(id)) } catch { return null }
  return plain(await db.collection('site_inbox').findOne({ _id }, { projection: { _id: 0, by_discord_id: 1, status: 1, result: 1 } }))
})

/** How many requests this member has filed since `since` (a Date), for the rate limit. */
export const inboxCount = (env, discordId, since) => withDb(env, env.MONGODB_URI_READONLY, db =>
  db.collection('site_inbox').countDocuments({ by_discord_id: String(discordId), at: { $gte: since } }))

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
