// GET /api/trades            every trade made with the bot that you may see, newest first
// GET /api/trades?id=T12     one trade: the page behind the link the bot posts in Discord
//                            (add &fresh=1 to skip the few seconds' cache, after a vote)
//
// A Cloudflare Pages Function; it deploys with the site. It only ever READS the bot's records (MongoDB, a read-only
// user): building a trade, voting on it and moving the MC all happen with the bot. Voting, forcing and cancelling
// from the site are requests filed through POST /api/offers (the bot's inbox), which the bot checks itself.
//
// Signed in, the answer also has `me: { committee, override }` (what the bot's "trade_roles" document says about you:
// it decides which buttons the page shows) and, on each pending trade, `myVote` and `canVote`.
//
// No sign-in is needed for a trade that has been sent to the committee, so the link works for anyone who clicks it.
// Who voted which way, and each veto's reason, is public too. Signing in adds what's private: the trade's history
// (team owners, staff) and trades still being built (their two owners, staff). The rules are in app/server/trades.js; the settings this needs are listed in app/server/bot.js.
import { botDoc, botDocs, hasBot, kept, reply, say, teamOwners, whoIs } from '../../server/bot.js'
import { rolesOf, tradeList, tradeView } from '../../server/trades.js'

const real = { fetch: (...a) => fetch(...a), owners: teamOwners, docs: botDocs, doc: botDoc, kept }

export async function trades(request, env, io = real) {
  if (!hasBot(env)) return say(503, 'Trades aren’t connected on this site yet (the server has no MONGODB_URI_READONLY). See docs/LIVE-SETUP.md.', { setup: true })

  // Sign-in is optional here. A missing, expired or unreadable one just means the public view.
  let me = null
  if ((request.headers.get('authorization') || '').startsWith('Bearer ') && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY) {
    me = (await whoIs(request, env, io)).me || null
  }

  const q = new URL(request.url).searchParams
  const id = (q.get('id') || '').trim().toUpperCase()
  if (id && !/^T\d{1,9}$/.test(id)) return say(400, 'A trade’s id looks like T12.')

  let docs
  try {
    // Every trade, kept for a few seconds at Cloudflare's edge: a link shared in Discord is opened by many people
    // at once, and this way they cost the bot's database one read between them.
    docs = q.get('fresh') ? await io.docs(env, 'trade') : await io.kept('bot-trades', 20, () => io.docs(env, 'trade'))
  } catch {
    return say(502, 'Couldn’t reach the bot’s records just now. Try again in a minute.')
  }

  // Who sits on the committee, and who holds the override role: only worth asking for someone signed in with a Discord
  // account. Not knowing (the bot hasn't saved it yet, or the read failed) means no buttons, never a failed page.
  let roles = { committee: false, override: false }
  if (me && me.discordId) {
    try { roles = rolesOf(await io.kept('bot-trade-roles', 20, () => io.doc(env, 'trade_roles', 'current')), me) } catch { /* no buttons */ }
  }

  if (!id) return reply(200, { trades: tradeList(docs, me, undefined, roles), signedIn: !!me, ...(me ? { me: roles } : {}) })
  const doc = docs.find(d => d && String(d.id).toUpperCase() === id)
  const view = doc ? tradeView(doc, me, undefined, roles) : null
  // The same answer whether it doesn't exist or isn't yours to see, so a trade being built can't be found by guessing.
  if (!view) return say(404, me ? `There is no trade ${id} that you can see.` : `There is no trade ${id} to show. If it’s still being built, sign in as one of its two owners.`)
  return reply(200, { trade: view, signedIn: !!me, ...(me ? { me: roles } : {}) })
}

export const onRequestGet = ({ request, env }) => trades(request, env)
export const onRequest = () => Response.json({ message: 'Use GET' }, { status: 405 })
