// node app/server/wallet.test.mjs      Checks the wallet rules and the /api/wallet function with stand-ins for the
// database, the bot's records and UnbelievaBoat. Nothing here touches a real service.
import { wallet } from '../functions/api/wallet.js'
import { circulation, circulationFromNotes, kindOf, OUTSIDE, slice, walletView } from './wallet.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

// ---------- the rules ----------
const ME = '111111111111111111', OTHER = '222222222222222222'
const docs = [
  { id: 'c', user_id: ME, delta: 400, reason: 'GOTW won: Bears -3.5', balance: 1300, at: 300 },
  { id: 'a', user_id: ME, delta: 0, reason: 'Wallet opened', balance: 1000, at: 100 },
  { id: 'b', user_id: ME, delta: -100, reason: 'GOTW bet: Bears -3.5 (-110)', balance: 900, at: 200 },
  { id: 'd', user_id: ME, delta: -250, reason: 'Trade T12: Bears ↔ Jets', balance: 1050, at: 400 },
]
check('kinds', ['GOTW bet: x', 'GOTW bet changed: a -> b', 'GOTW won: x', 'GOTW correction, lost: x', 'Trade T1: A ↔ B', OUTSIDE, 'Something new'].map(kindOf).join() === 'bet,bet,payout,payout,trade,outside,other')

let v = walletView(docs, null, 1000)
check('no live balance: the bot’s last note', v.balance.cash === 1050 && v.balance.live === false && v.balance.at === 400, v.balance)
check('newest first, the zero line dropped', v.moves.map(m => m.id).join() === 'd,c,b', v.moves.map(m => m.id))
check('earned / spent / net', v.totals.earned === 400 && v.totals.spent === 350 && v.totals.net === 50, v.totals)
check('by kind', v.totals.by.bet.out === 100 && v.totals.by.payout.in === 400 && v.totals.by.trade.out === 250, v.totals.by)
check('since the first note', v.since === 100, v.since)

v = walletView(docs, { cash: 1050, bank: 200 }, 1000)
check('live, nothing moved outside', v.balance.total === 1250 && v.balance.live && v.moves.length === 3, v)
v = walletView(docs, { cash: 1500, bank: 0 }, 1000)
check('live, a gap: one unsaved outside line', v.moves[0].delta === 450 && v.moves[0].kind === 'outside' && v.moves[0].unsaved === true && v.moves[0].balance === 1500, v.moves[0])
v = walletView(docs, { cash: 'Infinity', bank: 0 }, 1000)
check('unlimited cash: no total, no gap line', v.balance.unlimited && v.balance.total === null && v.moves.length === 3, v.balance)
v = walletView([], { cash: 70, bank: 5 }, 1000)
check('no notes yet: just the balance', v.balance.total === 75 && v.moves.length === 0 && v.since === null, v)
v = walletView([], null, 1000)
check('nothing known', v.balance === null && v.moves.length === 0, v)

const board = [{ user_id: ME, cash: 1050, bank: 200, total: 1250 }, { user_id: OTHER, cash: 3000, bank: 0, total: 3000 },
  { user_id: '333333333333333333', cash: 'Infinity', bank: 0, total: 'Infinity' }, { user_id: '444444444444444444', cash: 0, bank: 0, total: 0 }]
const info = circulation(board)
check('circulation', info.total === 4250 && info.holders === 2 && info.unlimited === 1 && info.members[0].id === OTHER && info.members[1].rank === 2, info)
const s = slice(info, ME, 1250)
check('my slice', s.rank === 2 && Math.abs(s.share - 1250 / 4250) < 1e-9, s)
const notes = circulationFromNotes([...docs, { id: 'x', user_id: OTHER, delta: 5, reason: 'GOTW won: y', balance: 80, at: 50 }])
check('circulation from the bot’s notes', notes.total === 1130 && notes.members[0].id === ME, notes)

// ---------- the function ----------
const env = { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_ANON_KEY: 'anon', MONGODB_URI_READONLY: 'mongodb://x', UNBELIEVABOAT_TOKEN: 't', DISCORD_GUILD_ID: '9' }
const people = {
  'tok-owner': { id: 'u1', discord_id: ME, username: 'Owner', team: 'Bears', role: 'member', perms: [] },
  'tok-fan': { id: 'u2', discord_id: '555555555555555555', username: 'Fan', team: null, role: 'member', perms: [] },
  'tok-admin': { id: 'u3', discord_id: '666666666666666666', username: 'Commish', team: null, role: 'admin', perms: [] },
}
const asked = []
function io({ ubDown = false } = {}) {
  return {
    kept: (_name, _s, make) => make(),
    docs: async (_env, kind, parent) => { asked.push(`docs ${kind} ${parent ?? '*'}`); return docs.filter(d => parent === undefined || d.user_id === parent) },
    fetch: async (url, init = {}) => {
      url = String(url); asked.push(`${init.method || 'GET'} ${url}`)
      if (url.startsWith('https://db.test/')) {
        const who = people[(init.headers.Authorization || '').replace('Bearer ', '')]
        return who ? Response.json(who) : new Response('{}', { status: 401 })
      }
      if (ubDown) return new Response('no', { status: 500 })
      if (url.endsWith('/guilds/9')) return Response.json({ symbol: '🪙' })
      if (url.includes('/users?')) return Response.json({ users: board, total_pages: 1 })
      if (url.endsWith(`/users/${ME}`)) return Response.json({ cash: 1500, bank: 0 })
      return Response.json({ cash: 0, bank: 0 })
    },
  }
}
const call = async (path, token, e = env, o = io()) => {
  const r = await wallet(new Request(`https://site.test${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }), e, o)
  return { status: r.status, body: await r.json(), cache: r.headers.get('cache-control') }
}

let r = await call('/api/wallet', null)
check('not signed in: 401', r.status === 401, r)
r = await call('/api/wallet', 'tok-bad')
check('a bad sign-in: 401', r.status === 401, r)
r = await call('/api/wallet', 'tok-owner', { ...env, MONGODB_URI_READONLY: '' })
check('not connected yet: 503 that says so', r.status === 503 && r.body.setup === true, r)

r = await call('/api/wallet', 'tok-owner')
check('my wallet, live', r.status === 200 && r.body.mine && r.body.id === ME && r.body.balance.cash === 1500 && r.body.symbol === '🪙', r.body)
check('…with the outside line and my slice of the server', r.body.moves[0].kind === 'outside' && r.body.server.total === 4250 && r.body.server.rank === 2, r.body)
check('…never cached for anyone else', /private/.test(r.cache), r.cache)
check('…and only GETs left the server (besides asking who I am)', asked.filter(a => !a.startsWith('GET ') && !a.startsWith('docs ') && a !== 'POST https://db.test/rest/v1/rpc/sync_me').length === 0, asked)

r = await call(`/api/wallet?id=${OTHER}`, 'tok-owner')
check('an owner may open another wallet', r.status === 200 && r.body.mine === false && r.body.moves.length === 0, r)
r = await call(`/api/wallet?id=${ME}`, 'tok-fan')
check('someone without a team may not', r.status === 403, r)
r = await call('/api/wallet', 'tok-fan')
check('…but may open their own', r.status === 200 && r.body.mine, r)
r = await call('/api/wallet?id=12', 'tok-owner')
check('a made-up id: 400', r.status === 400, r)

r = await call('/api/wallet?all=1', 'tok-owner')
check('every wallet: not for owners', r.status === 403, r)
r = await call('/api/wallet?all=1', 'tok-admin')
check('every wallet: commissioners', r.status === 200 && r.body.live && r.body.total === 4250 && r.body.members.length === 3, r.body)

r = await call('/api/wallet', 'tok-owner', { ...env, UNBELIEVABOAT_TOKEN: '' })
check('no UnbelievaBoat: the bot’s last note, no server slice', r.status === 200 && r.body.balance.live === false && r.body.balance.cash === 1050 && r.body.server === null, r.body)
r = await call('/api/wallet', 'tok-owner', env, io({ ubDown: true }))
check('UnbelievaBoat down: still answers from the notes', r.status === 200 && r.body.balance.live === false && r.body.server === null, r.body)
r = await call('/api/wallet?all=1', 'tok-admin', env, io({ ubDown: true }))
check('…and the commissioner view falls back to the notes', r.status === 200 && r.body.live === false && r.body.total === 1050, r.body)
r = await call('/api/wallet', 'tok-owner', env, { ...io(), docs: async () => { throw new Error('atlas is down') } })
check('the bot’s database down: a plain 502', r.status === 502 && !/atlas/.test(r.body.message), r)

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
