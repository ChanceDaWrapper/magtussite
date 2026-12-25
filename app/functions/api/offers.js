// GET  /api/offers                 your trade offers (live ones, and the last 7 days of finished ones): { offers }
// GET  /api/offers?id=O7           one offer
// GET  /api/offers?request=<id>    how a request of yours is going: { status, result } (only your own)
// POST /api/offers  { action, payload }   ask the bot to do something: make, answer or cancel an offer, submit a trade
//                                  straight to the committee, or (committee members) vote on a
//                                  trade: trade.vote, trade.force and trade.cancel need a Discord account but no team,
//                                  and the bot checks the member's Discord roles itself. Answers { request: <id> }.
//
// A Cloudflare Pages Function; it deploys with the site. The bot is the only thing that writes offers and trades.
// A POST only files a request in the bot's `site_inbox` (with a database user that can do nothing but insert); the
// bot reads it every few seconds, checks it with the same rules as Discord, acts, and writes its answer on the same row,
// which the page reads back with ?request=. Add `&fresh=1` to a GET to skip the few seconds' cache (after a request).
//
// Signing in is required for everything. An offer is private to its two owners: not even an admin sees one here.
// The rules are in app/server/offers.js; the settings this needs are listed in app/server/bot.js.
import { botDocs, hasBot, hasInbox, inboxAdd, inboxCount, inboxGet, kept, reply, say, teamOwners, whoIs } from '../../server/bot.js'
import { NO_TEAM, RATE_LIMIT, RATE_MINUTES, checkRequest, offerList, offerView, requestView } from '../../server/offers.js'

const real = { fetch: (...a) => fetch(...a), owners: teamOwners, docs: botDocs, kept, add: inboxAdd, get: inboxGet, count: inboxCount }
const SETUP = 'Trade offers aren’t connected on this site yet (the server is missing MONGODB_URI_READONLY or MONGODB_URI_INBOX). See docs/LIVE-SETUP.md.'

async function read(request, env, io, me) {
  if (!hasBot(env)) return say(503, SETUP, { setup: true })
  const q = new URL(request.url).searchParams
  const fresh = !!q.get('fresh')

  try {
    const rid = (q.get('request') || '').trim()
    if (rid) {
      if (!/^[0-9a-f]{24}$/i.test(rid)) return say(400, 'That isn’t a request id.')
      const row = await io.get(env, rid)
      // The same answer whether it doesn't exist or is someone else's.
      if (!row || !me.discordId || String(row.by_discord_id) !== String(me.discordId)) return say(404, 'There is no such request.')
      return reply(200, requestView(row))
    }

    // Every offer, kept for a few seconds at Cloudflare's edge and filtered per member below.
    const docs = () => (fresh ? io.docs(env, 'offer') : io.kept('bot-offers', 5, () => io.docs(env, 'offer')))
    const id = (q.get('id') || '').trim().toUpperCase()
    if (id) {
      if (!/^O\d{1,9}$/.test(id)) return say(400, 'An offer’s id looks like O7.')
      const doc = (await docs()).find(d => d && String(d.id).toUpperCase() === id)
      const view = doc ? offerView(doc, me) : null
      // The same answer whether it doesn't exist or isn't yours to see.
      if (!view) return say(404, `There is no offer ${id} that you can see.`)
      return reply(200, { offer: view })
    }

    return reply(200, { offers: offerList(await docs(), me) })
  } catch {
    return say(502, 'Couldn’t reach the bot’s records just now. Try again in a minute.')
  }
}

async function write(request, env, io, me) {
  if (!hasBot(env) || !hasInbox(env)) return say(503, SETUP, { setup: true })
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return say(400, 'The request wasn’t readable.')
  const { action, payload } = body
  if (typeof action !== 'string') return say(400, 'Say what you want to do.')

  // Who it's for is the Discord account on the sign-in. The bot works out the team from that, never from the request.
  if (!me.discordId) return say(403, 'Your sign-in has no Discord account on it, so the bot can’t tell who you are.')
  if (!NO_TEAM.includes(action) && !me.team) return say(403, 'Only team owners can make trades. A commissioner links your Discord account to your team on the Admin page.')

  const checked = checkRequest(action, payload, me)
  if (checked.error) return say(400, checked.error)

  // Two database steps with two different users, so a failure names its step (and the reason goes to the Functions log).
  // The message carries the driver's error name and code only, never the connection string.
  let step = 'read'
  try {
    const since = new Date(Date.now() - RATE_MINUTES * 60 * 1000)
    if (await io.count(env, me.discordId, since) >= RATE_LIMIT) {
      return say(429, `That’s ${RATE_LIMIT} requests in ${RATE_MINUTES} minutes. Give it a few minutes, then try again.`)
    }
    step = 'save'
    const id = await io.add(env, {
      action, by_discord_id: String(me.discordId), by_member_id: String(me.id), by_name: String(me.username || ''),
      payload: checked.payload, at: new Date(), status: 'new', result: null, done_at: null,
    })
    return reply(200, { request: id })
  } catch (e) {
    const why = [e?.name, e?.codeName || e?.code].filter(Boolean).join(' ') || 'unknown error'
    console.error(`offers: ${step} step failed: ${why}: ${e?.message ?? e}`)
    return step === 'read'
      ? say(502, `Couldn’t check your recent requests (the read-only database user reading site_inbox: ${why}). Try again in a minute.`)
      : say(502, `Couldn’t save your request (the site_inbox insert user: ${why}). Try again in a minute.`)
  }
}

export async function offers(request, env, io = real) {
  const { me, error } = await whoIs(request, env, io)
  if (error) return error
  return request.method === 'POST' ? write(request, env, io, me) : read(request, env, io, me)
}

export const onRequestGet = ({ request, env }) => offers(request, env)
export const onRequestPost = ({ request, env }) => offers(request, env)
export const onRequest = () => Response.json({ message: 'Use GET or POST' }, { status: 405 })
