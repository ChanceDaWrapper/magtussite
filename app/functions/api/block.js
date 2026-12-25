// GET /api/block   the trade block: { listings: [{ player_id, team, note, asking, added_at }], connected }
//
// A Cloudflare Pages Function; it deploys with the site. It only READS the bot's "trade_block" records (MongoDB, a
// read-only user), kept 30 seconds at the edge. Listing and removing go through POST /api/offers (block.add,
// block.remove): the bot decides who may. Public; signed in, the answer also has `me: { team, honcho }` (which of
// the listings get a Remove button). The rules are in app/server/block.js.
import { botDoc, botDocs, hasBot, kept, reply, teamOwners, whoIs } from '../../server/bot.js'
import { blockMe, blockView } from '../../server/block.js'
import { rolesOf } from '../../server/trades.js'

const real = { fetch: (...a) => fetch(...a), owners: teamOwners, docs: botDocs, doc: botDoc, kept }

export async function block(request, env, io = real) {
  if (!hasBot(env)) return reply(200, { listings: [], connected: false }, 'public, max-age=60')
  let me = null
  if ((request.headers.get('authorization') || '').startsWith('Bearer ') && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY) {
    me = (await whoIs(request, env, io)).me || null
  }
  let listings
  try {
    const fresh = !!new URL(request.url).searchParams.get('fresh')          // after a change of your own: skip the 30 seconds' cache
    listings = blockView(fresh ? await io.docs(env, 'trade_block') : await io.kept('bot-block', 30, () => io.docs(env, 'trade_block')))
  } catch {
    return reply(200, { listings: [], connected: false }, 'no-store')
  }
  if (!me) return reply(200, { listings, connected: true }, 'public, max-age=30')
  let roles = { committee: false, override: false }
  if (me.discordId) {
    try { roles = rolesOf(await io.kept('bot-trade-roles', 20, () => io.doc(env, 'trade_roles', 'current')), me) } catch { /* no honcho powers */ }
  }
  return reply(200, { listings, connected: true, me: blockMe(me, roles) })
}

export const onRequestGet = ({ request, env }) => block(request, env)
export const onRequest = () => Response.json({ message: 'Use GET' }, { status: 405 })
