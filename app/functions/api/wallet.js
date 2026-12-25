// GET /api/wallet            the signed-in member's MC wallet
// GET /api/wallet?id=<n>     another member's (a Discord user id): team owners and commissioners only
// GET /api/wallet?all=1      every wallet and the MC in circulation: commissioners only (the mc.view permission)
//
// A Cloudflare Pages Function; it deploys with the site. It only ever READS: the bot's notes of each MC move
// (MongoDB, a read-only user) and the balances UnbelievaBoat holds (GET). Moving MC stays in Discord, with the bot.
// The settings it needs are listed in app/server/bot.js; the wallet rules are in app/server/wallet.js.
import { botDocs, can, hasBot, hasEconomy, kept, reply, say, teamOwners, ubBalance, ubLeaderboard, ubSymbol, whoIs } from '../../server/bot.js'
import { circulation, circulationFromNotes, slice, walletView } from '../../server/wallet.js'

const real = { fetch: (...a) => fetch(...a), owners: teamOwners, docs: botDocs, kept }

export async function wallet(request, env, io = real) {
  const { me, error } = await whoIs(request, env, io)
  if (error) return error
  if (!hasBot(env)) return say(503, 'MC wallets aren’t connected on this site yet (the server has no MONGODB_URI_READONLY). See docs/LIVE-SETUP.md.', { setup: true })

  const q = new URL(request.url).searchParams
  const live = hasEconomy(env)
  const now = Math.floor(Date.now() / 1000)
  // Slow-changing and the same for everyone: kept a few minutes, like the bot does. A failure is "unknown", never an error page.
  const board = () => io.kept('ub-leaderboard', 300, () => ubLeaderboard(env, io)).then(circulation).catch(() => null)
  const symbol = () => (live ? io.kept('ub-symbol', 3600, () => ubSymbol(env, io)).catch(() => '') : Promise.resolve(''))

  try {
    if (q.get('all')) {
      if (!can(me, 'mc.view')) return say(403, 'Only commissioners can see every wallet.')
      const [info, sym] = await Promise.all([live ? board() : null, symbol()])
      const all = info || circulationFromNotes(await io.docs(env, 'mc_tx'))
      return reply(200, { symbol: sym, live: !!info, at: now, total: all.total, holders: all.holders, unlimited: all.unlimited, members: all.members }, 'private, max-age=60')
    }

    const id = (q.get('id') || me.discordId || '').trim()
    if (!id) return say(400, 'Your sign-in has no Discord account on it, so there is no wallet to show.')
    if (!/^\d{15,22}$/.test(id)) return say(400, 'That isn’t a Discord user id.')
    const mine = id === me.discordId
    // Like /wallet in Discord, where anyone in the server can look. Here "in the server" means: owns a team.
    if (!mine && !(me.team || can(me, 'mc.view'))) return say(403, 'Only team owners can open someone else’s wallet.')

    const [docs, bal, info, sym] = await Promise.all([
      io.docs(env, 'mc_tx', id),
      live ? ubBalance(env, id, io).catch(() => null) : null,
      live ? board() : null,
      symbol(),
    ])
    const view = walletView(docs, bal, now)
    const held = view.balance && view.balance.total
    return reply(200, { id, mine, symbol: sym, ...view, server: info && held !== null ? slice(info, id, held) : null }, 'private, max-age=20')
  } catch {
    return say(502, 'Couldn’t reach the bot’s records just now. Try again in a minute.')
  }
}

export const onRequestGet = ({ request, env }) => wallet(request, env)
export const onRequest = () => Response.json({ message: 'Use GET' }, { status: 405 })
