// GET  /api/picks                   who holds each draft pick: { picks } (picks null before the first import)
// POST /api/picks  { action, payload }   the Admin page changes it: picks.import, picks.set, picks.transfer. Done by the
//                                   time it answers: { ok, message, picks }, picks being the list as it is now.
//
// A Cloudflare Pages Function; it deploys with the site. The pick ledger is one row in the site's own database
// (supabase/schema.sql, pick_ledger). The Discord bot reads and writes the same row, so nothing here asks the bot or
// needs it running. Reading works signed out. A change is made AS the member (their sign-in, the public key): the
// database itself checks they may (picks.manage), and saves only if nobody has changed the ledger since it was read;
// if somebody has, the change is redone on what's there now. The rules are in app/server/picks.js and league.js.
//
// Settings: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY, already there for sign-in. Nothing secret.
import { reply, say, whoIs } from '../../server/bot.js'
import { PICK_ACTIONS, checkLeague } from '../../server/league.js'
import { PickError, changePicks, ledgerView, picksView } from '../../server/picks.js'

const WAIT = 6000, TRIES = 6
const real = {
  fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(WAIT) }),
  /** One of the site's own files ("/data/index.json"). */
  file: (path, request, env) => (env.ASSETS ? env.ASSETS.fetch(new URL(path, request.url)) : fetch(new URL(path, request.url), { signal: AbortSignal.timeout(WAIT) })),
  now: () => Math.floor(Date.now() / 1000),
  pause: ms => new Promise(r => setTimeout(r, ms)),
}
const SETUP = 'Draft picks aren’t set up on this site yet (the server has no Supabase settings). See docs/LIVE-SETUP.md.'
const NO_TABLE = 'Draft picks aren’t set up in the database yet: run supabase/schema.sql again. See docs/LIVE-SETUP.md.'
const UNREAD = 'Couldn’t read the draft picks just now. Try again in a minute.'
const UNSURE = 'The connection dropped while saving, so I can’t tell if it was saved. Reload and check before trying again.'
const BUSY = 'The pick list kept changing while this was being saved, so nothing was saved. Try again.'

/** A database call that didn't work. `unsure`: no answer came back, so a save may have been made. */
class DbError extends Error { constructor(status, message, unsure) { super(message); this.status = status; this.unsure = unsure } }

/** Call one database function as `auth` (a member's own sign-in; none: a visitor). */
async function rpc(env, io, auth, fn, args = {}) {
  let r, body
  try {
    r = await io.fetch(`${env.VITE_SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', body: JSON.stringify(args),
      headers: { apikey: env.VITE_SUPABASE_ANON_KEY, 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) } })
    body = await r.json()
  } catch (e) {
    if (!r || r.ok) throw new DbError(0, `${fn}: ${e?.name || 'no answer'}`, true)
  }
  if (r.ok) return body
  // 42501: the function refused (no permission). PGRST202: there is no such function yet.
  throw new DbError(body?.code === '42501' ? 403 : r.status, String(body?.message || `${fn} answered ${r.status}`), r.status >= 500)
}

const problem = (e, message) => {
  console.error(`picks: ${e?.message || e}`)
  if (e.status === 404) return say(503, NO_TABLE, { setup: true })
  if (e.status === 403) return say(403, 'You need the “picks.manage” permission for that.')
  if (e.status === 401) return say(401, 'Your sign-in has expired. Sign in again.')
  return say(502, message)
}

async function read(request, env, io) {
  const given = request.headers.get('authorization') || '', auth = given.startsWith('Bearer ') ? given : ''
  try {
    let v
    try { v = await rpc(env, io, auth, 'pick_ledger_view') } catch (e) {
      if (!auth || e.status !== 401) throw e
      v = await rpc(env, io, '', 'pick_ledger_view')             // an expired sign-in: what a visitor sees
    }
    return reply(200, { picks: picksView(v) })
  } catch (e) { return problem(e, UNREAD) }
}

/** The league's team names, and trade.json's picks when `picks` (null when it can't be read), from the site's own files. */
async function siteFiles(request, env, io, picks) {
  const get = async path => { const r = await io.file(path, request, env); if (!r.ok) throw new Error(`${path} answered ${r.status}`); return r.json() }
  const index = await get('/data/index.json')
  const dir = index.seasons.find(s => s.season === index.current).dir
  const [league, trade] = await Promise.all([get(`/data/${dir}/league.json`), picks ? get(`/data/${dir}/trade.json`).catch(() => null) : null])
  return { teams: league.teams.map(t => String(t.name || '')).filter(Boolean), sitePicks: Array.isArray(trade?.picks) ? trade.picks : null }
}

async function write(request, env, io) {
  const { me, error } = await whoIs(request, env, { fetch: io.fetch })
  if (error) return error
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return say(400, 'The request wasn’t readable.')
  if (!PICK_ACTIONS.includes(body.action)) return say(400, 'That isn’t something the Draft picks tab can do.')
  let checked = checkLeague(body.action, body.payload, me)
  if (checked.error) return say(checked.status, checked.error)
  let site
  try { site = await siteFiles(request, env, io, body.action === 'picks.transfer') } catch (e) {
    console.error(`picks: the site's own files: ${e?.message || e}`)
    return say(502, 'Couldn’t read the league’s team list, so nothing was changed. Try again in a minute.')
  }
  if (site.teams.length < 32) return say(502, `The site’s team list has ${site.teams.length} teams, not 32, so nothing was changed.`)
  checked = checkLeague(body.action, checked.payload, me, site.teams)
  if (checked.error) return say(checked.status, checked.error)

  const auth = request.headers.get('authorization')
  const who = { by: `${me.username || 'someone'} (website)`, byId: me.discordId, ...site, now: io.now() }
  const lost = []                                    // saves whose answer never came: looked for in every fresh read
  for (let tried = 0; tried < TRIES; tried++) {
    if (tried) await io.pause(Math.random() * 80 * tried + 20)
    let held
    try { held = await rpc(env, io, auth, 'pick_ledger_full') } catch (e) {
      if (lost.length) continue
      return problem(e, 'Couldn’t read the draft picks just now, so nothing was changed. Try again in a minute.')
    }
    const now = held ? { ...held.data, version: held.version } : null
    const done = lost.find(x => now && x.landed(now))
    if (done) return reply(200, { ok: true, message: done.message, picks: ledgerView(now, true) })
    let change
    try { change = changePicks(body.action, checked.payload, now, who) } catch (e) {
      if (!(e instanceof PickError)) throw e
      return reply(200, { ok: false, message: e.message, picks: ledgerView(now, true) })
    }
    if (!change.doc) return reply(200, { ok: true, message: change.message, picks: ledgerView(now, true) })
    try {
      const saved = await rpc(env, io, auth, 'pick_ledger_save', { p_expected: held ? held.version : 0, p_data: change.doc, p_what: change.what })
      if (saved?.ok) return reply(200, { ok: true, message: change.message, picks: ledgerView({ ...change.doc, version: saved.version }, true) })
    } catch (e) {
      if (!e.unsure) return problem(e, `Couldn’t save the draft picks (${e.message}). Nothing was changed.`)
      console.error(`picks: ${e.message}; checking whether it was saved`)
      lost.push(change)
    }
  }
  return lost.length ? say(502, UNSURE) : say(409, BUSY)
}

export async function picks(request, env, io = real) {
  if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) return say(503, SETUP, { setup: true })
  return request.method === 'POST' ? write(request, env, io) : read(request, env, io)
}

export const onRequestGet = ({ request, env }) => picks(request, env)
export const onRequestPost = ({ request, env }) => picks(request, env)
export const onRequest = () => Response.json({ message: 'Use GET or POST' }, { status: 405 })
