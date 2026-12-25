// GET /api/admin   the head honchos' dashboard: pending trades with their votes, how many offers are live, who is out,
// and the bot's own health (its inbox, when it last published, how fresh the site's data is, owners gone quiet).
//
// A Cloudflare Pages Function; it deploys with the site. HEAD HONCHOS ONLY, and this function is where that is
// enforced (the page and the menu only tidy up): the asker must be signed in (401 otherwise) and their Discord id must be
// in the bot's "trade_roles" document under `override` (the Trade override role), or the answer is a 403 and nothing
// else is read. Nothing here is cached at the edge. Read-only: the actions stay where they are. The rules are in
// app/server/admin.js; the quiet streaks and inbox health in it are never published anywhere else.
import { botDoc, botDocs, hasBot, reply, say, teamOwners, whoIs } from '../../server/bot.js'
import { rolesOf } from '../../server/trades.js'
import { adminView } from '../../server/admin.js'

const real = { fetch: (...a) => fetch(...a), owners: teamOwners, docs: botDocs, doc: botDoc }
export const HONCHOS_ONLY = 'Head honchos only. This page is for the people with the trade override role.'

export async function admin(request, env, io = real) {
  if (!hasBot(env)) return say(503, 'The bot isn’t connected on this site yet (the server has no MONGODB_URI_READONLY). See docs/LIVE-SETUP.md.', { setup: true })
  const { me, error } = await whoIs(request, env, io)
  if (error) return error
  let roles
  try { roles = rolesOf(await io.doc(env, 'trade_roles', 'current'), me) } catch { return say(502, 'Couldn’t check your role just now. Try again in a minute.') }
  if (!me.discordId || !roles.override) return say(403, HONCHOS_ONLY)
  try {
    const [trades, offers, outs, status] = await Promise.all([io.docs(env, 'trade'), io.docs(env, 'offer'), io.doc(env, 'activity_outs', 'current'), io.doc(env, 'admin_status', 'current')])
    return reply(200, adminView({ trades, offers, outs, status }))
  } catch {
    return say(502, 'Couldn’t reach the bot’s records just now. Try again in a minute.')
  }
}

export const onRequestGet = ({ request, env }) => admin(request, env)
export const onRequest = () => Response.json({ message: 'Use GET' }, { status: 405 })
