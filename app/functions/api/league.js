// GET  /api/league                  who runs each team and who holds each draft pick: { owners, picks }
//                                   (add &fresh=1 to skip the few seconds' cache, after a change)
// POST /api/league  { action, payload }   the Admin page asks the bot to change one: team.assign, team.unassign,
//                                   picks.import, picks.set, picks.transfer. Answers { request: <id> }; its progress
//                                   is read with GET /api/offers?request=<id>, like every request the site files.
//
// A Cloudflare Pages Function; it deploys with the site. Both records are the Discord bot's (its team_stint and
// pick_ledger documents), the one copy the bot and the site read; this only READS them (a read-only database user).
// A POST files a request in the bot's `site_inbox` (an insert-only user). The bot does it only after checking in
// Discord that the member asking is an admin there; the site permission checked here (members.manage, picks.manage)
// only spares a request the bot would refuse.
//
// No sign-in is needed to read: each team's owner by name, and every pick's owner, are public. Signed in, the owners
// carry their Discord ids too. The rules are in app/server/league.js; the settings are listed in app/server/bot.js.
import { botDoc, botDocs, hasBot, hasInbox, inboxAdd, inboxCount, kept, ownerRows, picks, reply, say, teamOwners, whoIs } from '../../server/bot.js'
import { LEAGUE_RATE_LIMIT, LEAGUE_RATE_MINUTES, checkLeague, leagueView } from '../../server/league.js'

const real = {
  fetch: (...a) => fetch(...a), owners: teamOwners, kept, add: inboxAdd, count: inboxCount,
  ownerRows: env => ownerRows(env, botDocs), ledger: env => picks(env, botDoc),
  // the league's team names: the bot's `team` documents (teams.py), saved after each Neon upload
  teams: async env => (await botDocs(env, 'team')).map(t => String(t.name || '')).filter(Boolean),
}
const SETUP = 'The league’s teams and picks aren’t connected on this site yet (the server has no MONGODB_URI_READONLY). See docs/LIVE-SETUP.md.'
const NO_INBOX = 'The Admin page can’t send changes to the bot yet (the server has no MONGODB_URI_INBOX). See docs/LIVE-SETUP.md.'

async function read(request, env, io) {
  let me = null
  if ((request.headers.get('authorization') || '').startsWith('Bearer ') && env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY) {
    me = (await whoIs(request, env, io)).me || null
  }
  const fresh = !!new URL(request.url).searchParams.get('fresh')
  let step = 'owners'
  try {
    const rows = fresh ? await io.ownerRows(env) : await io.kept('league-owners', 15, () => io.ownerRows(env))
    step = 'picks'
    const ledger = fresh ? await io.ledger(env) : await io.kept('league-picks', 15, () => io.ledger(env))
    return reply(200, { ...leagueView(rows, ledger, me), signedIn: !!me })
  } catch (e) {
    console.error(`league: reading ${step} failed: ${e?.name || 'error'} ${e?.codeName || e?.code || ''}`)
    return say(502, step === 'owners'
      ? 'Couldn’t read who runs each team from the bot just now. Try again in a minute.'
      : 'Couldn’t read the draft picks from the bot just now. Try again in a minute.')
  }
}

async function write(request, env, io) {
  if (!hasInbox(env)) return say(503, NO_INBOX, { setup: true })
  const { me, error } = await whoIs(request, env, io)
  if (error) return error
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return say(400, 'The request wasn’t readable.')
  if (!me.discordId) return say(403, 'Your sign-in has no Discord account on it, so the bot can’t check that you’re an admin.')
  let checked = checkLeague(body.action, body.payload, me)
  if (!checked.error && body.action === 'picks.transfer') {
    // the names against the league's teams too, when the bot's list is there (all 32); the bot checks them either way
    const teams = await io.kept('league-teams', 60, () => io.teams(env)).catch(() => null)
    if (teams && teams.length >= 32) checked = checkLeague(body.action, checked.payload, me, teams)
  }
  if (checked.error) return say(checked.status, checked.error)

  let step = 'read'
  try {
    const since = new Date(Date.now() - LEAGUE_RATE_MINUTES * 60 * 1000)
    if (await io.count(env, me.discordId, since) >= LEAGUE_RATE_LIMIT) {
      return say(429, `That’s ${LEAGUE_RATE_LIMIT} requests in ${LEAGUE_RATE_MINUTES} minutes. Give it a few minutes, then try again.`)
    }
    step = 'save'
    const id = await io.add(env, {
      action: body.action, by_discord_id: String(me.discordId), by_member_id: String(me.id), by_name: String(me.username || ''),
      payload: checked.payload, at: new Date(), status: 'new', result: null, done_at: null,
    })
    return reply(200, { request: id })
  } catch (e) {
    const why = [e?.name, e?.codeName || e?.code].filter(Boolean).join(' ') || 'unknown error'
    console.error(`league: ${step} step failed: ${why}: ${e?.message ?? e}`)
    return step === 'read'
      ? say(502, `Couldn’t check your recent requests (the read-only database user reading site_inbox: ${why}). Try again in a minute.`)
      : say(502, `Couldn’t save your request (the site_inbox insert user: ${why}). Try again in a minute.`)
  }
}

export async function league(request, env, io = real) {
  if (!hasBot(env)) return say(503, SETUP, { setup: true })
  return request.method === 'POST' ? write(request, env, io) : read(request, env, io)
}

export const onRequestGet = ({ request, env }) => league(request, env)
export const onRequestPost = ({ request, env }) => league(request, env)
export const onRequest = () => Response.json({ message: 'Use GET or POST' }, { status: 405 })
