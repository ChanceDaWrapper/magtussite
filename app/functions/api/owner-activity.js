// GET /api/owner-activity   how many games each team's owner has played this season: { teams: { Lions: { played, cpu, out } } }
//
// A Cloudflare Pages Function; it deploys with the site. It only READS the bot's "owner_activity" record (MongoDB,
// a read-only user), saved every 5 minutes. Counts only, and by team: no Discord ids, no names, never a quiet streak
// (those are in "admin_status", which only /api/admin reads). Without the bot connected the answer is empty.
import { botDoc, hasBot, kept, reply } from '../../server/bot.js'

const real = { doc: botDoc, kept }
const count = v => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)

/** The bot's document, cleaned to team -> { played, cpu, out } and nothing else. */
export function activityView(doc) {
  const teams = {}
  const raw = doc && typeof doc.teams === 'object' && doc.teams ? doc.teams : {}
  for (const [team, v] of Object.entries(raw)) if (v && typeof v === 'object') teams[team] = { played: count(v.played), cpu: count(v.cpu), out: count(v.out) }
  return teams
}

export async function ownerActivity(request, env, io = real) {
  if (!hasBot(env)) return reply(200, { teams: {}, connected: false }, 'public, max-age=60')
  try {
    return reply(200, { teams: activityView(await io.kept('bot-owner-activity', 60, () => io.doc(env, 'owner_activity', 'current'))), connected: true }, 'public, max-age=60')
  } catch {
    return reply(200, { teams: {}, connected: false }, 'public, max-age=30')
  }
}

export const onRequestGet = ({ request, env }) => ownerActivity(request, env)
export const onRequest = () => Response.json({ message: 'Use GET' }, { status: 405 })
