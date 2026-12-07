// A stand-in backend that keeps everything in this browser (localStorage), so the Draft and Admin pages can be
// worked on and clicked through without a database. Development only: backend.ts never loads it in a build.
//
// It follows the same rules as supabase/schema.sql (who may do what, how the clock and picks behave), so what
// works here works the same against the real thing. Other tabs of the same browser see changes live.
//
// Who you are signed in as: localStorage "liveDemoAs" = "u-admin" (default), "u-owner" or "u-fan".
import type { Activity, Backend, DraftStatus, LiveDraft, Member, MoveKind, Perm, TeamLink, Wallet, WalletMove } from './types'

type Store = { links: TeamLink[]; members: Member[]; me: string | null; watch: Record<string, string[]>; drafts: Record<string, LiveDraft>; activity: Activity[] }
const KEY = 'liveDemo'
const seed = (): Store => ({
  me: null, watch: {}, drafts: {}, activity: [],
  links: [{ discordId: '370370401722826752', team: '49ers', ownerName: 'Playboi_Kadi', source: 'league file', member: null }],
  members: [
    { id: 'u-admin', discordId: '100000000000000001', username: 'Commissioner (demo)', avatar: null, team: 'Broncos', role: 'admin', perms: [], lastSeen: null },
    { id: 'u-owner', discordId: '100000000000000002', username: 'Faz (demo)', avatar: null, team: 'Falcons', role: 'member', perms: [], lastSeen: null },
    { id: 'u-fan', discordId: '100000000000000003', username: 'Fan (demo)', avatar: null, team: null, role: 'member', perms: [], lastSeen: null },
  ],
})
const read = (): Store => { try { return { ...seed(), ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return seed() } }

export function demoBackend(): Backend {
  const bus = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(KEY) : null
  const listeners = new Set<() => void>()
  const changed = () => { listeners.forEach(f => f()); bus?.postMessage(1) }
  if (bus) bus.onmessage = () => listeners.forEach(f => f())
  const write = (s: Store) => { localStorage.setItem(KEY, JSON.stringify(s)); changed() }
  const me = (s: Store) => s.members.find(m => m.id === s.me) ?? null
  const need = (s: Store, p: Perm, what: string) => {
    const m = me(s)
    if (!m || !(m.role === 'admin' || m.perms.includes(p))) throw new Error(`You are not allowed to ${what}`)
    return m
  }
  const log = (s: Store, area: string, what: string, details: unknown = null) => { s.activity.unshift({ id: Date.now() + Math.random(), at: new Date().toISOString(), who: me(s)?.username ?? null, area, what, level: 'info', source: 'site', details }) }
  const draftOf = (s: Store, key: string) => { const d = s.drafts[key]; if (!d) throw new Error('No such draft'); return d }
  const secondsFor = (d: LiveDraft, slot: number) => { const r = d.slots.find(x => x.slot === slot)?.round ?? 1; return d.clockByRound[Math.min(r, d.clockByRound.length) - 1] ?? 60 }
  const leftNow = (d: LiveDraft) => d.clockLeft ?? Math.max(0, d.clockSeconds - (Date.now() - Date.parse(d.clockStartedAt ?? new Date().toISOString())) / 1000)
  /** Do one change: read, check, mutate, save. Async like the real thing, so pages handle waiting and errors. */
  const act = async (fn: (s: Store) => void) => { await new Promise(r => setTimeout(r, 120)); const s = read(); fn(s); write(s) }

  return {
    kind: 'demo',
    onAuth(cb) {
      const tell = () => cb(me(read()))
      listeners.add(tell); tell()
      return () => { listeners.delete(tell) }
    },
    signIn: () => act(s => { s.me = localStorage.getItem('liveDemoAs') ?? 'u-admin'; const m = me(s); if (m) m.lastSeen = new Date().toISOString() }),
    signOut: () => act(s => { s.me = null }),
    token: async () => (read().me ? 'demo-token' : null),
    clockOffset: async () => 0,

    members: async () => read().members,
    updateMember: (id, patch) => act(s => {
      const actor = need(s, 'members.manage', 'manage members'), m = s.members.find(x => x.id === id)
      if (!m) throw new Error('No such member')
      if ((patch.role !== m.role || patch.perms.join() !== m.perms.join()) && actor.role !== 'admin') throw new Error('Only an admin can change roles and permissions')
      if (m.role === 'admin' && patch.role !== 'admin' && s.members.filter(x => x.role === 'admin').length <= 1) throw new Error('This is the only admin. Make someone else an admin first.')
      Object.assign(m, patch)
      log(s, 'members', `${m.username}: team ${m.team ?? 'none'}, role ${m.role}, permissions ${m.perms.join(', ') || 'none'}`)
    }),

    watchlist: async () => { const s = read(); return s.me ? s.watch[s.me] ?? [] : [] },
    setWatch: (item, on) => act(s => {
      if (!s.me) throw new Error('Not signed in')
      const cur = new Set(s.watch[s.me] ?? []); if (on) cur.add(item); else cur.delete(item)
      s.watch[s.me] = [...cur]
    }),

    draft: async key => {
      const s = read(), d = s.drafts[key] ?? null, m = me(s)
      const runs = !!m && (m.role === 'admin' || m.perms.includes('draft.run') || m.perms.includes('draft.manage'))
      return d && d.status === 'scouting' && !runs ? { ...d, picks: [] } : d          // same rule as the database's
    },
    onDraft(_key, cb) { listeners.add(cb); return () => { listeners.delete(cb) } },
    draftSetup: (key, slots, clockByRound) => act(s => {
      need(s, 'draft.manage', 'set up a draft')
      if (s.drafts[key]?.picks.length) throw new Error('Picks are already in. Reset the draft first, or move single picks instead.')
      s.drafts[key] = { key, status: s.drafts[key]?.status ?? 'scouting', slots, clockByRound, clockStartedAt: null, clockSeconds: clockByRound[0] ?? 60, clockLeft: null, picks: [] }
      log(s, 'draft', `${key}: set up with ${slots.length} picks`)
    }),
    draftStatus: (key, status: DraftStatus) => act(s => {
      need(s, 'draft.manage', "change the draft's status")
      const d = draftOf(s, key)
      if (status === 'live' && d.status !== 'live') { d.clockStartedAt = new Date().toISOString(); d.clockLeft = null; d.clockSeconds = secondsFor(d, d.picks.length + 1) }
      log(s, 'draft', `${key}: status ${d.status} -> ${status}`); d.status = status
    }),
    draftClock: (key, action, seconds = 15) => act(s => {
      need(s, 'draft.run', 'run the clock')
      const d = draftOf(s, key), left = leftNow(d), now = new Date().toISOString()
      if (action === 'start') { d.clockStartedAt = now; d.clockLeft = null; d.clockSeconds = secondsFor(d, d.picks.length + 1) }
      else if (action === 'pause') d.clockLeft = left
      else if (action === 'resume') { if (d.clockLeft !== null) { d.clockSeconds = Math.ceil(d.clockLeft); d.clockStartedAt = now; d.clockLeft = null } }
      else if (d.clockLeft !== null) d.clockLeft += seconds
      else { d.clockSeconds = Math.ceil(left) + seconds; d.clockStartedAt = now }
      log(s, 'draft', `${key}: clock ${action}`)
    }),
    draftClockRounds: (key, clockByRound) => act(s => { need(s, 'draft.run', 'change the clock'); draftOf(s, key).clockByRound = clockByRound; log(s, 'draft', `${key}: clock by round ${clockByRound.join(' / ')}`) }),
    draftPick: (key, prospect, label) => act(s => {
      need(s, 'draft.run', 'enter picks')
      const d = draftOf(s, key), slot = d.slots.find(x => x.slot === d.picks.length + 1)
      if (d.status !== 'live') throw new Error('The draft is not live')
      if (!slot) throw new Error('Every pick is already in')
      if (d.picks.some(p => p.prospect === prospect)) throw new Error('That player has already been picked')
      d.picks.push({ slot: slot.slot, round: slot.round, team: slot.team, prospect, at: new Date().toISOString() })
      if (d.picks.length >= d.slots.length) { d.status = 'complete'; d.clockLeft = null }
      else { d.clockStartedAt = new Date().toISOString(); d.clockLeft = null; d.clockSeconds = secondsFor(d, d.picks.length + 1) }
      log(s, 'draft', `${key}: pick ${slot.slot}, ${slot.team} take ${label}`)
    }),
    draftUndo: key => act(s => {
      need(s, 'draft.run', 'undo picks')
      const d = draftOf(s, key), last = d.picks.pop()
      if (!last) throw new Error('There is no pick to undo')
      if (d.status === 'complete') d.status = 'live'
      d.clockStartedAt = new Date().toISOString(); d.clockLeft = null
      log(s, 'draft', `${key}: undid pick ${last.slot}`)
    }),
    draftFix: (key, slot, prospect, label) => act(s => {
      need(s, 'draft.run', 'change picks')
      const d = draftOf(s, key), p = d.picks.find(x => x.slot === slot)
      if (!p) throw new Error(`Pick ${slot} has not been made yet`)
      if (d.picks.some(x => x.prospect === prospect && x.slot !== slot)) throw new Error('That player was picked somewhere else')
      p.prospect = prospect; log(s, 'draft', `${key}: pick ${slot} corrected to ${label}`)
    }),
    draftTrade: (key, slot, team) => act(s => {
      need(s, 'draft.run', 'move picks')
      const d = draftOf(s, key)
      d.slots = d.slots.map(x => (x.slot === slot ? { ...x, team } : x)); d.picks = d.picks.map(x => (x.slot === slot ? { ...x, team } : x))
      log(s, 'draft', `${key}: pick ${slot} now belongs to ${team}`)
    }),
    draftReset: key => act(s => {
      need(s, 'draft.manage', 'reset a draft')
      const d = draftOf(s, key); d.picks = []; d.status = 'scouting'; d.clockStartedAt = null; d.clockLeft = null
      log(s, 'draft', `${key}: reset (all picks removed)`)
    }),

    teamLinks: async () => read().links,
    setTeamLink: (discordId, team) => act(s => {
      need(s, 'members.manage', 'manage members')
      if (!/^[0-9]{15,22}$/.test(discordId)) throw new Error('A Discord ID is the long number from Copy User ID')
      const before = s.links.find(l => l.discordId === discordId)?.team ?? null
      s.links = [...s.links.filter(l => l.discordId !== discordId), { discordId, team, ownerName: null, source: 'admin', member: null }]
      log(s, 'members', `Discord account ${discordId} linked to the ${team}`, { before, after: team })
    }),
    deleteTeamLink: discordId => act(s => { need(s, 'members.manage', 'manage members'); s.links = s.links.filter(l => l.discordId !== discordId); log(s, 'members', `Discord link ${discordId} removed`) }),

    activity: async (limit = 80) => read().activity.slice(0, limit),
    eaImport: async force => {
      await act(s => { need(s, 'ea.import', 'start an EA import'); log(s, 'ea', `EA import started${force ? ' (forced)' : ''} (demo: nothing was run)`) })
      return 'Demo: the EA import would start now.'
    },

    wallet: async discordId => {
      await new Promise(r => setTimeout(r, 250))
      const m = me(read())
      if (!m) throw new Error('Sign in first.')
      const id = discordId ?? DEMO_IDS[m.id] ?? '100000000000000009'
      if (id !== DEMO_IDS[m.id] && !(m.team || m.role === 'admin' || m.perms.includes('mc.view'))) throw new Error('Only team owners can open someone else’s wallet.')
      return demoWallet(id, id === DEMO_IDS[m.id])
    },
    circulation: async () => {
      await new Promise(r => setTimeout(r, 250))
      need(read(), 'mc.view', 'see every wallet')
      const members = DEMO_BOARD.map(([id, cash, bank], i) => ({ id, cash, bank, total: cash + bank, rank: i + 1 }))
      return { symbol: '', live: true, at: Math.floor(Date.now() / 1000), total: members.reduce((a, x) => a + x.total, 0), holders: members.filter(x => x.total > 0).length, unlimited: 1, members }
    },
  }
}

// ---------- made-up MC (the same shapes app/functions/api/wallet.js answers with) ----------
const DEMO_IDS: Record<string, string> = { 'u-admin': '100000000000000001', 'u-owner': '100000000000000002', 'u-fan': '100000000000000003' }
/** id, cash, bank: richest first */
const DEMO_BOARD: [string, number, number][] = [
  ['100000000000000004', 61200, 15000], ['100000000000000001', 48350, 0], ['370370401722826752', 39900, 2500], ['100000000000000005', 27410, 0],
  ['100000000000000002', 18725, 4000], ['100000000000000006', 9300, 0], ['100000000000000007', 4150, 0], ['100000000000000003', 600, 0], ['100000000000000008', 0, 0],
]
/** hours ago, MC, why: newest first */
const DEMO_MOVES: [number, number, string][] = [
  [3, 1900, 'GOTW won: Bears -3.5'], [30, -1000, 'GOTW bet: Bears -3.5 (-110)'], [52, 2500, 'Outside the bot (work, shop, admin, UnbelievaBoat itself)'],
  [75, -5000, 'Trade T14: Broncos ↔ Falcons'], [196, -1500, 'GOTW bet changed: Under 47.5 -> Over 47.5 (-105)'],
  [199, 1500, 'GOTW bet removed: Under 47.5'], [200, -1500, 'GOTW bet: Under 47.5 (-110)'], [340, 4200, 'GOTW won: Lions +120'], [366, -3500, 'GOTW bet: Lions +120'],
  [510, 3000, 'Trade T9: Falcons ↔ Jets'], [530, 500, 'Award voting: Offensive Player of the Year ballot'], [680, 1000, 'GOTW push: Chiefs -7'], [700, -1000, 'GOTW bet: Chiefs -7 (-110)'],
]
const demoKind = (r: string): MoveKind => r.startsWith('Outside') ? 'outside' : /^GOTW bet\b/.test(r) ? 'bet' : r.startsWith('GOTW') ? 'payout' : r.startsWith('Trade') ? 'trade' : /award/i.test(r) ? 'award' : 'other'
function demoWallet(id: string, mine: boolean): Wallet {
  const now = Math.floor(Date.now() / 1000)
  const row = DEMO_BOARD.find(b => b[0] === id), board = DEMO_BOARD.map(b => b[1] + b[2]), total = board.reduce((a, x) => a + x, 0)
  const cash = row?.[1] ?? 0, bank = row?.[2] ?? 0
  let after = cash
  const moves: WalletMove[] = (row ? DEMO_MOVES : []).map(([hrs, delta, reason], i) => {
    const m = { id: `demo-${i}`, delta, reason, balance: after, at: now - hrs * 3600, kind: demoKind(reason) }
    after -= delta
    return m
  })
  const by: Wallet['totals']['by'] = {}
  let earned = 0, spent = 0
  for (const m of moves) {
    const k = (by[m.kind] ??= { in: 0, out: 0, n: 0 })
    k.n++
    if (m.delta > 0) { earned += m.delta; k.in += m.delta } else { spent -= m.delta; k.out -= m.delta }
  }
  return {
    id, mine, symbol: '', moves, totals: { earned, spent, net: earned - spent, by }, since: moves.length ? moves[moves.length - 1].at : null,
    balance: { cash, bank, total: cash + bank, unlimited: false, live: true, at: now },
    server: { total, holders: board.filter(x => x > 0).length, held: cash + bank, share: total ? (cash + bank) / total : null, rank: row ? DEMO_BOARD.indexOf(row) + 1 : null },
  }
}
