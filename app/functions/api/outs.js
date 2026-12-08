// GET /api/outs   who is out right now: [{ team, since, back }]. A team that is out plays as a CPU team until `back`
// (a regular season week; null: until an admin marks the owner in).
//
// A Cloudflare Pages Function; it deploys with the site. It only READS the bot's "activity_outs" record (MongoDB, a
// read-only user); the bot saves it every 5 minutes and right after /activity out or /activity in. Teams and weeks
// only: no Discord ids or names. Without the bot connected, or if the read fails, the answer is an empty list, so the
// site simply shows nobody out. The rules are in app/server/outs.js.
import { botDoc, hasBot, kept, reply } from '../../server/bot.js'
import { outsView } from '../../server/outs.js'

const real = { doc: botDoc, kept }

export async function outs(request, env, io = real) {
  if (!hasBot(env)) return reply(200, { outs: [], connected: false }, 'public, max-age=60')
  try {
    const doc = await io.kept('bot-outs', 60, () => io.doc(env, 'activity_outs', 'current'))
    return reply(200, { outs: outsView(doc), connected: true }, 'public, max-age=60')
  } catch {
    return reply(200, { outs: [], connected: false }, 'public, max-age=30')
  }
}

export const onRequestGet = ({ request, env }) => outs(request, env)
export const onRequest = () => Response.json({ message: 'Use GET' }, { status: 405 })
