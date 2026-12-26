// A stand-in backend that keeps everything in this browser (localStorage), so the Draft and Admin pages can be
// worked on and clicked through without a database. Development only: backend.ts never loads it in a build.
//
// It follows the same rules as supabase/schema.sql (who may do what, how the clock and picks behave), so what
// works here works the same against the real thing. Other tabs of the same browser see changes live.
//
// Who you are signed in as: localStorage "liveDemoAs" = "u-admin" (default), "u-owner" or "u-fan".
import type { Activity, AdminView, Backend, DevOverride, DevTargets, DraftStatus, LeagueView, Listing, LiveDraft, Member, MoveKind, OfferRequest, OfferResult, Perm, TeamLink, Wallet, WalletMove } from './types'
import { checkLeague, leagueView, pickSummary, type PickRow } from '../../../server/league.js'
import { tradeList, tradeView, type TradeDoc } from '../../../server/trades.js'
import { NO_TEAM, checkRequest, offerList, offerView, type OfferDoc } from '../../../server/offers.js'
import { blockMe, blockView, MAX_PER_TEAM } from '../../../server/block.js'
import { adminView } from '../../../server/admin.js'
import { demoBot, demoCommittee, demoOffers, demoRoles, type DemoOffer } from './demoOffers'

/** `offers`, `made` (trades the stand-in bot made from offers or direct submits) are the stand-in bot's records. */
type Store = { links: TeamLink[]; devOverrides: DevOverride[]; devTargets: Record<number, DevTargets>; members: Member[]; me: string | null; watch: Record<string, string[]>; drafts: Record<string, LiveDraft>; activity: Activity[]
  offers: DemoOffer[]; made: TradeDoc[]; removed: string[]
  /** the stand-in bot's team stints and pick ledger (the real ones: the bot's teams.py and picks.py) */
  league: { owners: Record<string, { discord_id: string; name: string }>; ledger: DemoLedger | null } }
type DemoLedger = { years: number[]; imported_at: number; imported_by: string; version: number; picks: Record<string, { owner: string; confirmed: boolean }> }
const KEY = 'liveDemo'
const seed = (): Store => ({
  me: null, watch: {}, drafts: {}, activity: [], offers: demoOffers(), made: [], removed: [], devOverrides: [], devTargets: {},
  league: { owners: { Broncos: { discord_id: '100000000000000001', name: 'Commissioner (demo)' }, Falcons: { discord_id: '100000000000000002', name: 'Faz (demo)' } }, ledger: null },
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

    devOverrides: async season => read().devOverrides.filter(o => o.season === season),
    devOverrideSet: (season, playerId, mode, tier, note) => act(s => {
      const m = need(s, 'devtrait.manage', 'change dev trait overrides')
      if (mode === 'pin' && (tier === null || tier < 0 || tier > 3)) throw new Error('A pin needs a tier from 0 (Normal) to 3 (X-Factor)')
      const row: DevOverride = { season, playerId, mode, tier: mode === 'pin' ? tier : null, note: note.trim() || null, updatedAt: new Date().toISOString(), updatedBy: m.id }
      s.devOverrides = [row, ...s.devOverrides.filter(o => !(o.season === season && o.playerId === playerId))]
      log(s, 'devtrait', `Dev trait ${mode} set for player ${playerId} (season ${season})${mode === 'pin' ? `, tier ${tier}` : ''}`)
    }),
    devOverrideDelete: (season, playerId) => act(s => {
      need(s, 'devtrait.manage', 'change dev trait overrides')
      s.devOverrides = s.devOverrides.filter(o => !(o.season === season && o.playerId === playerId))
      log(s, 'devtrait', `Dev trait override removed for player ${playerId} (season ${season})`)
    }),

    devTargets: async season => read().devTargets?.[season] ?? null,
    devTargetsSet: (season, targets) => act(s => {
      need(s, 'devtrait.manage', 'change dev trait targets')
      s.devTargets = { ...(s.devTargets ?? {}), [season]: targets }
      log(s, 'devtrait', `Dev trait targets set (season ${season})`)
    }),
    devTargetsClear: season => act(s => {
      need(s, 'devtrait.manage', 'change dev trait targets')
      s.devTargets = Object.fromEntries(Object.entries(s.devTargets ?? {}).filter(([k]) => Number(k) !== season))
      log(s, 'devtrait', `Dev trait targets reset to engine defaults (season ${season})`)
    }),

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

    trade: async id => {
      await new Promise(r => setTimeout(r, 250))
      const s = read(), m = me(s), roles = demoRoles(m?.discordId)
      const doc = allTrades(s).find(t => t.id === id.toUpperCase())
      const view = doc ? tradeView(doc, m, undefined, roles) : null
      if (!view) throw new Error(m ? `There is no trade ${id.toUpperCase()} that you can see.` : `There is no trade ${id.toUpperCase()} to show. If it’s still being built, sign in as one of its two owners.`)
      return { ...view, me: roles }
    },
    trades: async () => {
      await new Promise(r => setTimeout(r, 250))
      const s = read(), m = me(s)
      const roles = demoRoles(m?.discordId)
      return { trades: tradeList(allTrades(s), m, undefined, roles), me: roles }
    },

    // Offers: read through the same rules as the server (app/server/offers.js). A request is answered at once by a
    // stand-in for the bot (demoOffers.ts), which changes the records above.
    offers: async () => {
      await new Promise(r => setTimeout(r, 200))
      const s = read(), m = signedIn(s)
      return { offers: offerList(s.offers as unknown as OfferDoc[], viewer(m)) }
    },
    offer: async id => {
      await new Promise(r => setTimeout(r, 200))
      const s = read(), m = signedIn(s)
      const doc = (s.offers as unknown as OfferDoc[]).find(o => String(o.id).toUpperCase() === id.toUpperCase())
      const view = doc ? offerView(doc, viewer(m)) : null
      if (!view) throw new Error(`There is no offer ${id.toUpperCase()} that you can see.`)
      return view
    },
    block: async () => {
      await new Promise(r => setTimeout(r, 150))
      const m = me(read())
      return { listings: blockView(demoListings), connected: true, ...(m ? { me: blockMe(m, demoRoles(m.discordId)) } : {}) }
    },
    admin: async () => {
      await new Promise(r => setTimeout(r, 200))
      const s = read(), m = signedIn(s)
      if (!demoRoles(m.discordId).override) throw new Error('Head honchos only. This page is for the people with the trade override role.')
      const now = Math.floor(Date.now() / 1000)
      return adminView({
        trades: allTrades(s), offers: s.offers, outs: { outs: [{ team: 'Lions', since_week: 8, return_week: 14 }] },
        status: { at: now - 120, quiet: [{ team: 'Jets', weeks: 3, since_week: 9 }], inbox: { queue: 0, oldest_new_at: null, last_done_at: now - 600, failed_24h: 1 },
          bot: { started_at: now - 86400 * 2, week: { season: 2, stage: 'regular', week: 12 }, site_fetch_at: now - 900 }, data: { built: new Date().toISOString(), abilities: true } },
      }) as AdminView
    },
    askOffers: async (action, payload) => {
      await new Promise(r => setTimeout(r, 300))
      const s = read(), m = signedIn(s)
      if (!m.discordId) throw new Error('Your sign-in has no Discord account on it, so the bot can’t tell who you are.')
      if (!NO_TEAM.includes(action) && !m.team) throw new Error('Only team owners can make trades. A commissioner links your Discord account to your team on the Admin page.')
      const checked = checkRequest(action, payload, m)
      if (!checked.payload) throw new Error(checked.error)
      const result = action === 'block.add' || action === 'block.remove' ? demoBlockMove(action, m, checked.payload)
        : action === 'trade.vote' || action === 'trade.force' || action === 'trade.cancel'
        ? demoCommittee(s, m, action, checked.payload, id => {
          const doc = allTrades(s).find(t => t.id === id)
          if (doc && !s.made.includes(doc)) s.made.unshift(doc)             // a made-up trade comes into the stand-in bot's records once it's touched
          return doc ?? null
        })
        : demoBot(s, m, action, checked.payload)
      write(s)
      const id = `demo${(++requestSeq).toString(16).padStart(20, '0')}`
      answers.set(id, { status: result.ok ? 'done' : 'failed', result })
      return { request: id }
    },
    league: async () => {
      await new Promise(r => setTimeout(r, 150))
      const s = read()
      return { ...leagueView(s.league.owners, s.league.ledger, me(s)), signedIn: !!me(s) } as LeagueView
    },
    askLeague: async (action, payload) => {
      await new Promise(r => setTimeout(r, 300))
      const s = read(), m = signedIn(s)
      if (!m.discordId) throw new Error('Your sign-in has no Discord account on it, so the bot can’t check that you’re an admin.')
      const checked = checkLeague(action, payload, viewer(m))
      if (!checked.payload) throw new Error(checked.error)
      const result = demoLeague(s, m, action, checked.payload)
      write(s)
      const id = `demo${(++requestSeq).toString(16).padStart(20, '0')}`
      answers.set(id, { status: result.ok ? 'done' : 'failed', result })
      return { request: id }
    },
    request: async id => {
      await new Promise(r => setTimeout(r, 100))
      const a = answers.get(id)
      if (!a) throw new Error('There is no such request.')
      return a
    },
  }
}

/** The stand-in trade block (lost on reload). The real rules are the bot's (bot/trade_block.py); this keeps the same limits. */
const demoListings: Listing[] = [
  { player_id: '555222442', team: 'Broncos', note: 'Open to offers, mostly for picks', asking: 'A 2nd-round pick', added_at: Math.floor(Date.now() / 1000) - 7200 },
  { player_id: '555221285', team: 'Falcons', note: '', asking: 'A starting CB', added_at: Math.floor(Date.now() / 1000) - 86400 },
]
function demoBlockMove(action: 'block.add' | 'block.remove', m: Member, payload: Record<string, unknown>): OfferResult {
  const id = String(payload.player_id)
  const at = demoListings.findIndex(l => l.player_id === id)
  if (action === 'block.remove') {
    if (at < 0) return { ok: false, message: 'That player isn’t on the trade block.' }
    if (!demoRoles(m.discordId).override && demoListings[at].team !== m.team) return { ok: false, message: `Only the ${demoListings[at].team} owner (or a head honcho) can take him off the block.` }
    demoListings.splice(at, 1)
    return { ok: true, message: 'He’s off the trade block.' }
  }
  if (!m.team) return { ok: false, message: 'You don’t run a team here yet.' }
  const mine = demoListings.filter(l => l.team === m.team)
  if (at < 0 && mine.length >= MAX_PER_TEAM) return { ok: false, message: `The ${m.team} already have ${MAX_PER_TEAM} players on the block. Take one off first.` }
  const row = { player_id: id, team: m.team, note: String(payload.note ?? ''), asking: String(payload.asking ?? ''), added_at: Math.floor(Date.now() / 1000) }
  if (at < 0) demoListings.push(row); else demoListings[at] = row
  return { ok: true, message: 'He’s on the trade block.' }
}

/** The stand-in bot's league requests: only the demo commissioner counts as a Discord admin (the real bot asks Discord). */
function demoLeague(s: Store, m: Member, action: string, p: Record<string, unknown>): OfferResult {
  if (m.id !== 'u-admin') return { ok: false, message: 'Only a Discord admin can change teams and picks. Ask a commissioner.' }
  const by = `${m.username} (website)`
  if (action === 'team.assign' || action === 'team.unassign') {
    const team = String(p.team)
    if (action === 'team.unassign') {
      const had = s.league.owners[team]
      if (!had) return { ok: false, message: `Nobody is assigned to the ${team}.` }
      delete s.league.owners[team]
      s.members.forEach(x => { if (x.team === team) x.team = null })
      return { ok: true, message: `The ${team} have nobody now (it was ${had.name}).` }
    }
    const did = String(p.discord_id), who = s.members.find(x => x.discordId === did)
    const name = who?.username ?? `Member ${did.slice(-4)}`
    const left = Object.keys(s.league.owners).find(t => s.league.owners[t].discord_id === did && t !== team) ?? null
    if (left) delete s.league.owners[left]
    const replaced = s.league.owners[team]
    s.league.owners[team] = { discord_id: did, name }
    s.members.forEach(x => { if (x.team === team && x.discordId !== did) x.team = null; if (x.discordId === did) x.team = team })
    return { ok: true, message: [`${name} now runs the ${team}.`, left ? `They no longer run the ${left}.` : '', replaced && replaced.discord_id !== did ? `${replaced.name} had the ${team} and has no team now.` : ''].filter(Boolean).join(' ') }
  }
  if (action === 'picks.import') {
    const rows = p.rows as PickRow[], sum = pickSummary(rows)
    if (sum.problems.length) return { ok: false, message: `Nothing was imported: ${sum.problems.slice(0, 5).join(' ')}` }
    const first = Math.min(...rows.map(r => r.year)), years = (p.years as number[] | undefined) ?? [first, first + 1, first + 2]
    const picks: DemoLedger['picks'] = {}
    for (const r of rows) picks[`${r.year}-${r.round}-${r.orig}`] = { owner: r.owner, confirmed: true }
    const before = s.league.ledger
    s.league.ledger = { years, imported_at: Math.floor(Date.now() / 1000), imported_by: by, version: (before?.version ?? 0) + 1, picks }
    const changed = rows.filter(r => r.owner !== r.orig).length
    return { ok: true, message: `Imported ${rows.length} picks for the ${years.join(', ')} drafts: ${changed} are held by another team.` }
  }
  if (action === 'picks.transfer') {
    // the bot's PickLedger.transfer: every pick with the team sending it and none in an approved trade, or nothing moves
    const led = s.league.ledger
    if (!led) return { ok: false, message: 'Import the picks from Madden first (Admin → Draft picks).' }
    const a = String(p.team_a), b = String(p.team_b)
    const moves = [...(p.a_sends as string[]).map(key => ({ key, from: a, to: b })), ...(p.b_sends as string[]).map(key => ({ key, from: b, to: a }))]
    const waiting = new Set(allTrades(s).filter(t => t.status === 'approved')
      .flatMap(t => Object.values(t.sides as Record<string, { picks?: string[] }>).flatMap(x => x.picks ?? [])).map(k => k.toLowerCase()))
    const holder = (key: string) => led.picks[key]?.owner ?? key.split('-').slice(2).join('-')
    const wrong = moves.flatMap(m => waiting.has(m.key.toLowerCase()) ? [`${m.key} is in an approved trade waiting on Madden.`]
      : holder(m.key) !== m.from ? [`${m.key} is with the ${holder(m.key)}, not the ${m.from}.`] : [])
    if (wrong.length) return { ok: false, message: `Nothing moved: ${wrong.join(' ')}` }
    for (const m of moves) led.picks[m.key] = { owner: m.to, confirmed: true }
    led.version++
    const toB = moves.filter(m => m.to === b).map(m => m.key), toA = moves.filter(m => m.to === a).map(m => m.key)
    const [giver, getter, out, back] = (toB.length ? [a, b, toB, toA] : [b, a, toA, toB]) as [string, string, string[], string[]]
    const count = `${out.length} pick${out.length === 1 ? '' : 's'}`
    return { ok: true, message: back.length
      ? `Moved ${count} from the ${giver} to the ${getter} and ${back.length} back: ${out.join(', ')} to the ${getter}; ${back.join(', ')} to the ${giver}.`
      : `Moved ${count} from the ${giver} to the ${getter}: ${out.join(', ')}.` }
  }
  const key = String(p.key), owner = String(p.owner), led = s.league.ledger
  if (!led) return { ok: false, message: 'Import the picks from Madden first (Admin → Draft picks).' }
  const [y, rd, orig] = [Number(key.split('-')[0]), Number(key.split('-')[1]), key.split('-').slice(2).join('-')]
  if (!led.years.includes(y)) return { ok: false, message: `The ledger covers the ${led.years.join(', ')} drafts, not ${y}.` }
  const from = led.picks[key]?.owner ?? orig
  if (from === owner) return { ok: true, message: `The ${key} pick is already the ${owner}’. Nothing changed.` }
  led.picks[key] = { owner, confirmed: led.picks[key]?.confirmed ?? false }
  led.version++
  return { ok: true, message: `The ${y} round ${rd} pick (${orig}’s) moved from the ${from} to the ${owner}.` }
}

/** Every trade the stand-in bot has: the ones it made (or changed), then the made-up ones it hasn't touched or removed. */
const allTrades = (s: Store): TradeDoc[] => [...s.made, ...demoTrades().filter(t => !s.made.some(x => x.id === t.id) && !s.removed.includes(String(t.id)))]

function signedIn(s: Store): Member {
  const m = s.me ? s.members.find(x => x.id === s.me) ?? null : null
  if (!m) throw new Error('Sign in first.')
  return m
}
const viewer = (m: Member) => ({ discordId: m.discordId ?? null, team: m.team, role: m.role, perms: m.perms })
let requestSeq = 0
/** What the stand-in bot answered, by request id (it answers at once; lost on reload, which is fine for a demo). */
const answers = new Map<string, OfferRequest>()

// ---------- made-up trades (the bot's own records, read through the same rules as the server: app/server/trades.js) ----------
const HOUR = 3600
function demoTrades(): TradeDoc[] {
  const now = Math.floor(Date.now() / 1000), ago = (h: number) => now - Math.round(h * HOUR)
  const votes = (rows: [string, 'approve' | 'veto', string, number][]) => Object.fromEntries(rows.map(([name, vote, reason, h], i) => [`20000000000000000${i}`, { vote, name, reason, at: ago(h) }]))
  const post = { guild_id: '1', pending_channel_id: '2', pending_message_id: '3' }
  return [
    { id: 'T18', n: 18, status: 'pending', teams: ['Broncos', 'Falcons'], owners: { Broncos: DEMO_IDS['u-admin'], Falcons: DEMO_IDS['u-owner'] }, ...post,
      sides: { Broncos: { players: ['555222442', '555223579'], picks: ['2029-2-Broncos'], mc: 0 }, Falcons: { players: ['555221285', '555222902'], picks: [], mc: 150 } },
      accepted: { Broncos: true, Falcons: true }, votes_needed: 4, committee_size: 7,
      votes: votes([['Kadi', 'approve', '', 5], ['Mags', 'approve', '', 4], ['Tus', 'veto', 'Judkins for a safety and change is light. Add a pick and I’m in.', 2.5]]),
      created_by: 'Commissioner (demo)', created_at: ago(9), submitted_at: ago(6), updated_at: ago(2.5),
      history: [{ at: ago(9), by: 'Commissioner (demo)', what: 'started the trade' }, { at: ago(7), by: 'Faz (demo)', what: 'Falcons: added 150 MC' }, { at: ago(6), by: 'Faz (demo)', what: 'submitted to the trade committee' }] },
    // pending between two teams nobody signed in runs, so the commissioner (committee and override) and the Falcons' owner (committee) can vote on it
    { id: 'T19', n: 19, status: 'pending', teams: ['Bears', 'Chiefs'], owners: { Bears: '100000000000000004', Chiefs: '100000000000000007' }, ...post,
      sides: { Bears: { players: ['555224014'], picks: [], mc: 40 }, Chiefs: { players: ['555222297'], picks: ['2029-3-Chiefs'], mc: 0 } },
      accepted: { Bears: true, Chiefs: true }, votes_needed: 4, committee_size: 7,
      votes: votes([['Kadi', 'approve', '', 3], ['Rell', 'veto', '', 2]]),
      created_by: 'Bears owner', created_at: ago(5), submitted_at: ago(4), updated_at: ago(2),
      history: [{ at: ago(5), by: 'Bears owner', what: 'started the trade' }, { at: ago(4), by: 'Chiefs owner', what: 'submitted to the trade committee' }] },
    { id: 'T17', n: 17, status: 'open', teams: ['Falcons', 'Jets'], owners: { Falcons: DEMO_IDS['u-owner'], Jets: '100000000000000005' },
      sides: { Falcons: { players: ['555224246'], picks: [], mc: 0 }, Jets: { players: ['555223913'], picks: ['2030-2-Jets'], mc: 25 } },
      accepted: { Falcons: true, Jets: false }, votes: {}, created_by: 'Faz (demo)', created_at: ago(3), updated_at: ago(1),
      history: [{ at: ago(3), by: 'Faz (demo)', what: 'started the trade' }, { at: ago(1), by: 'Faz (demo)', what: 'Falcons accepted' }] },
    { id: 'T16', n: 16, status: 'approved', teams: ['Bears', 'Lions'], owners: { Bears: '100000000000000004', Lions: '100000000000000006' }, ...post,
      sides: { Bears: { players: ['555221303'], picks: ['2029-1-Bears'], mc: 0 }, Lions: { players: ['555223832', '555221792'], picks: [], mc: 350 } },
      snapshot: {
        Bears: { players: [{ id: '555221303', label: 'CB Leonard Moore · 84 OVR · Star · 22y', name: 'Leonard Moore', pos: 'CB', ovr: 84, value: 1446 }],
          picks: [{ key: '2029-1-Bears', label: '2029 Round 1 · ~#7', value: 1500 }], mc: 0, mc_value: 0, value: 2946 },
        Lions: { players: [{ id: '555223832', label: 'TE Tyler Warren · 87 OVR · Superstar · 26y', name: 'Tyler Warren', pos: 'TE', ovr: 87, value: 1106 },
          { id: '555221792', label: 'CB Daylen Everette · 76 OVR · Star · 24y', name: 'Daylen Everette', pos: 'CB', ovr: 76, value: 418 }], picks: [], mc: 350, mc_value: 1321.2, value: 2845.2 },
      },
      votes: votes([['Kadi', 'approve', '', 30], ['Mags', 'approve', '', 29], ['Tus', 'approve', '', 28], ['Rell', 'approve', '', 27]]), votes_needed: 4, committee_size: 7,
      created_by: 'Bears owner', created_at: ago(40), submitted_at: ago(32), approved_at: ago(27), decided_at: ago(27), updated_at: ago(27),
      mc_moves: { Lions: { amount: 350, out: true, in: true } },
      history: [{ at: ago(40), by: 'Bears owner', what: 'started the trade' }, { at: ago(32), by: 'Lions owner', what: 'submitted to the trade committee' }, { at: ago(27), by: 'Rell', what: 'approved by the trade committee' }] },
    // approved in Discord, and the latest pull already shows both players on their new teams: the site calls it completed in game
    { id: 'T15', n: 15, status: 'approved', teams: ['Lions', 'Chiefs'], owners: { Lions: '100000000000000006', Chiefs: '100000000000000007' }, ...post,
      sides: { Lions: { players: ['555222124'], picks: [], mc: 0 }, Chiefs: { players: ['555222572'], picks: [], mc: 40 } },
      snapshot: {
        Lions: { players: [{ id: '555222124', label: 'QB Justin Herbert · 91 OVR · X-Factor · 30y', name: 'Justin Herbert', pos: 'QB', ovr: 91, value: 4109 }], picks: [], mc: 0, mc_value: 0, value: 4109 },
        Chiefs: { players: [{ id: '555222572', label: 'QB Trevor Lawrence · 90 OVR · X-Factor · 28y', name: 'Trevor Lawrence', pos: 'QB', ovr: 90, value: 3990 }], picks: [], mc: 40, mc_value: 349.5, value: 4339.5 },
      },
      votes: votes([['Kadi', 'approve', '', 60], ['Mags', 'approve', '', 59], ['Jay', 'approve', '', 58], ['Rell', 'approve', '', 57]]), votes_needed: 4, committee_size: 7,
      created_by: 'Lions owner', created_at: ago(70), submitted_at: ago(64), approved_at: ago(57), decided_at: ago(57), updated_at: ago(57),
      history: [{ at: ago(70), by: 'Lions owner', what: 'started the trade' }, { at: ago(64), by: 'Chiefs owner', what: 'submitted to the trade committee' }, { at: ago(57), by: 'Rell', what: 'approved by the trade committee' }] },
    // built 30 hours ago and never submitted: past the 24 hours, so nobody sees it (the bot deletes it)
    { id: 'T13', n: 13, status: 'open', teams: ['Broncos', 'Bears'], owners: { Broncos: DEMO_IDS['u-admin'], Bears: '100000000000000004' },
      sides: { Broncos: { players: ['555221760'], picks: [], mc: 0 }, Bears: { players: [], picks: ['2030-2-Bears'], mc: 0 } },
      accepted: { Broncos: false, Bears: false }, votes: {}, created_by: 'Commissioner (demo)', created_at: ago(30), updated_at: ago(2), history: [] },
    { id: 'T14', n: 14, status: 'done', teams: ['Broncos', 'Falcons'], owners: { Broncos: DEMO_IDS['u-admin'], Falcons: DEMO_IDS['u-owner'] }, ...post,
      sides: { Broncos: { players: ['555221046'], picks: [], mc: 250 }, Falcons: { players: ['555222061'], picks: ['2029-2-Falcons'], mc: 0 } },
      snapshot: {
        Broncos: { players: [{ id: '555221046', label: 'LT Bo Hughley · 71 OVR · Star · 23y', name: 'Bo Hughley', pos: 'LT', ovr: 71, value: 401 }], picks: [], mc: 250, mc_value: 909.6, value: 1310.6 },
        Falcons: { players: [{ id: '555222061', label: 'MIKE Christian Harris · 75 OVR · Star · 27y', name: 'Christian Harris', pos: 'MIKE', ovr: 75, value: 426 }],
          picks: [{ key: '2029-2-Falcons', label: '2029 Round 2 · ~#29', value: 292 }], mc: 0, mc_value: 0, value: 718 },
      },
      votes: votes([['Kadi', 'approve', '', 80], ['Mags', 'approve', '', 79], ['Rell', 'approve', '', 78], ['Tus', 'veto', 'That’s a lot of MC for a backup linebacker.', 78], ['Jay', 'approve', '', 77]]), votes_needed: 4, committee_size: 7,
      created_by: 'Commissioner (demo)', created_at: ago(90), submitted_at: ago(82), approved_at: ago(77), decided_at: ago(77), done_at: ago(75), updated_at: ago(75),
      history: [{ at: ago(90), by: 'Commissioner (demo)', what: 'started the trade' }, { at: ago(82), by: 'Faz (demo)', what: 'submitted to the trade committee' },
        { at: ago(77), by: 'Jay', what: 'approved by the trade committee' }, { at: ago(75), by: 'Commissioner (demo)', what: 'made in Madden' }] },
    { id: 'T12', n: 12, status: 'vetoed', teams: ['Jets', 'Chiefs'], owners: { Jets: '100000000000000005', Chiefs: '100000000000000007' }, ...post,
      sides: { Jets: { players: ['555223434'], picks: [], mc: 0 }, Chiefs: { players: ['555221042'], picks: ['2029-3-Chiefs'], mc: 20 } },
      votes: votes([['Kadi', 'veto', 'A 95 OVR X-Factor for a backup and a third. No.', 200], ['Mags', 'veto', 'Way too one-sided.', 199], ['Jay', 'approve', '', 198],
        ['Tus', 'veto', 'This guts the Jets’ defense for nothing.', 197], ['Rell', 'veto', 'Value isn’t close.', 196]]), votes_needed: 4, committee_size: 7,
      created_by: 'Chiefs owner', created_at: ago(210), submitted_at: ago(204), decided_at: ago(196), updated_at: ago(196),
      history: [{ at: ago(210), by: 'Chiefs owner', what: 'started the trade' }, { at: ago(204), by: 'Chiefs owner', what: 'submitted to the trade committee' }, { at: ago(196), by: 'Rell', what: 'vetoed by the trade committee' }] },
    { id: 'T9', n: 9, status: 'cancelled', teams: ['Falcons', 'Jets'], owners: { Falcons: DEMO_IDS['u-owner'], Jets: '100000000000000005' }, ...post,
      sides: { Falcons: { players: ['555221818'], picks: ['2030-1-Falcons'], mc: 0 }, Jets: { players: ['555221217'], picks: [], mc: 0 } },
      votes: votes([['Mags', 'approve', '', 520]]), cancelled_reason: 'The Falcons’ 2030 first went in another trade.',
      created_by: 'Faz (demo)', created_at: ago(540), submitted_at: ago(530), updated_at: ago(512),
      history: [{ at: ago(540), by: 'Faz (demo)', what: 'started the trade' }, { at: ago(530), by: 'Faz (demo)', what: 'submitted to the trade committee' }, { at: ago(512), by: 'the bot', what: 'called off: a piece went in another trade' }] },
  ]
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
