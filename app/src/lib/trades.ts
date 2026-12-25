// Trades made with the bot in Discord, as the site draws them (pages/Trades.tsx). The server answers with the bot's
// record (app/functions/api/trades.js); this file fills in the names, faces and today's values from the site's own
// files, and adds each side up the same way the bot does (bot/trades.py: side_value, verdict).
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from './live/auth'
import type { TradeCard, TradeDetail, TradeListing, TradeRoles, TradeStatus } from './live/types'
import type { Player } from './data'
import { fmtValue } from './format'
import { madeInGame } from '../../server/trades.js'

/** trade.json (site_extras.trade_payload): who holds every pick and what it's worth, and every player's value. */
export type TradeFile = { draftYear: number; picks: { year: number; rnd: number; orig: string; owner: string; slot: number; value: number }[]; players: Record<string, number> }

export type Piece =
  | { kind: 'player'; id: string; name: string; pos: string; ovr: number | null; value: number | null; player: Player | null; moved: boolean }
  | { kind: 'pick'; key: string; year: number | null; rnd: number | null; orig: string; slot: number | null; value: number | null; missing: boolean }
  | { kind: 'mc'; amount: number; value: number | null }
export type FilledSide = { team: string; owner: boolean; accepted: boolean | null; pieces: Piece[]; value: number; unvalued: number }
export type Filled = {
  /** the trade as the bot has it, except: an approved trade the site's latest pull shows made in Madden is 'done' */
  trade: TradeCard; a: FilledSide; b: FilledSide
  /** 'done' because the pull shows it (the bot may not have marked it yet) */
  inGame: boolean
  /** who comes out ahead on value (gets more than they send); null when it's even or nothing is valued */
  winner: string | null
  gap: number
  verdict: string
}

export const STATUS: Record<TradeStatus, { label: string; tone: 'build' | 'vote' | 'good' | 'bad' | 'done' | 'off'; line: string }> = {
  open: { label: 'Being built', tone: 'build', line: 'Either owner can still change either side in Discord. Nothing is final until it’s submitted to the trade committee.' },
  pending: { label: 'Committee voting', tone: 'vote', line: 'Submitted. The trade committee is voting on it in Discord.' },
  approved: { label: 'Approved', tone: 'good', line: 'Approved by the trade committee. The MC has moved; an admin still has to make the trade in Madden.' },
  done: { label: 'Completed in game', tone: 'done', line: 'Approved by the trade committee and made in Madden.' },
  vetoed: { label: 'Vetoed', tone: 'bad', line: 'Turned down by the trade committee.' },
  cancelled: { label: 'Called off', tone: 'off', line: 'This trade was called off.' },
}

/** Which way the committee is leaning on a trade it's voting on (votes.lean). */
export const LEAN = {
  approve: { label: 'Leaning approval', tone: 'good' },
  veto: { label: 'Leaning denial', tone: 'bad' },
  split: { label: 'Split vote', tone: 'vote' },
  none: { label: 'No votes yet', tone: 'build' },
} as const
export const leanOf = (t: TradeCard) => LEAN[t.votes?.lean ?? 'none']

const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase()

/** "2029-1-Bears" -> the year, the round and whose pick it was to begin with. */
export function pickParts(key: string): { year: number | null; rnd: number | null; orig: string } {
  const m = /^(\d{4})-(\d)-(.+)$/.exec(key)
  return m ? { year: Number(m[1]), rnd: Number(m[2]), orig: m[3] } : { year: null, rnd: null, orig: '' }
}

function fillSide(t: TradeCard, team: string, byId: Map<string, Player>, picks: Map<string, TradeFile['picks'][number]>): FilledSide {
  const s = t.sides[team]
  const pieces: Piece[] = []
  for (const p of s.players) {
    const now = byId.get(p.id) ?? null
    if (t.frozen) {
      // Named as he was that day. His card (face, link) only when today's player with that id is still him: EA
      // hands a retired player's id to someone new.
      const him = now && same(now.name, p.name) ? now : null
      pieces.push({ kind: 'player', id: p.id, name: p.name ?? p.id, pos: p.pos ?? '', ovr: p.ovr ?? null, value: p.value ?? null, player: him, moved: false })
    } else {
      pieces.push({ kind: 'player', id: p.id, name: now?.name ?? `Player ${p.id}`, pos: now?.pos ?? '', ovr: now?.ovr ?? null, value: now?.tv ?? null, player: now,
        moved: !now || !same(now.team, team) })
    }
  }
  for (const k of s.picks) {
    const parts = pickParts(k.key), now = picks.get(k.key)
    if (t.frozen) {
      const slot = /~#(\d+)/.exec(k.label ?? '')
      pieces.push({ kind: 'pick', key: k.key, ...parts, slot: slot ? Number(slot[1]) : null, value: k.value ?? null, missing: false })
    } else {
      pieces.push({ kind: 'pick', key: k.key, ...parts, slot: now?.slot ?? null, value: now?.value ?? null, missing: !now })
    }
  }
  if (s.mc > 0) pieces.push({ kind: 'mc', amount: s.mc, value: s.mcValue })
  const unvalued = pieces.filter(p => p.value === null).length
  const value = t.frozen && s.value !== null ? s.value : pieces.reduce((sum, p) => sum + (p.value ?? 0), 0)
  return { team, owner: s.owner, accepted: s.accepted, pieces, value, unvalued }
}

/** A trade with every piece named and valued, and who comes out ahead. Within 5% of the bigger side is "even". */
export function fillTrade(given: TradeCard, players: Player[] | null | undefined, file: TradeFile | null | undefined): Filled {
  const byId = new Map((players ?? []).map(p => [String(p.id), p]))
  const picks = new Map((file?.picks ?? []).map(p => [`${p.year}-${p.rnd}-${p.orig}`, p]))
  // Approved, and the latest pull from Madden shows every player on his new team: it's been made in game.
  const inGame = madeInGame(given, id => { const p = byId.get(id); return p ? { name: p.name, team: p.team } : null })
  const t: TradeCard = inGame ? { ...given, status: 'done' } : given
  const a = fillSide(t, t.teams[0], byId, picks), b = fillSide(t, t.teams[1], byId, picks)
  const top = Math.max(a.value, b.value), gap = Math.abs(a.value - b.value)
  const note = a.unvalued || b.unvalued ? ' (some pieces have no value yet)' : ''
  let winner: string | null = null, verdict: string
  if (top === 0) verdict = `Nothing valued on the table yet${note}`
  else if (gap <= 0.05 * top) verdict = `Even: about ${fmtValue((a.value + b.value) / 2)} each way${note}`
  else {
    winner = a.value > b.value ? b.team : a.team          // whoever SENDS less gets more than they give
    verdict = `Leans ${winner} by ${fmtValue(gap)}${note}`
  }
  return { trade: t, a, b, inGame, winner, gap, verdict }
}

/** GET one of the site's own server functions. `token`: the member's sign-in, when there is one. */
export async function askSite<T>(path: string, token?: string | null): Promise<T> {
  // Signed in, the answer is about you: never one the browser kept from before you signed in (some are cacheable).
  const r = await fetch(path, token ? { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' } : undefined)
  // The dev server has no server functions: it answers every address with the site's own page.
  if (!(r.headers.get('content-type') ?? '').includes('json')) throw new Error(import.meta.env.DEV ? 'This comes from the site’s server, which the local dev server doesn’t run. It works on the published site.' : 'This isn’t connected on the site yet.')
  const body = await r.json().catch(() => ({})) as T & { message?: string }
  if (!r.ok) throw new Error(body.message ?? `The server said ${r.status}`)
  return body
}

export type Loaded<T> = { data: T | null; error: string | null; loading: boolean }

/** Load something about trades, again when who is signed in changes, and every `every` seconds while that's set
 *  (a trade being voted on). Works signed out, and on a build with no sign-in at all. */
export function useLoad<T>(key: string, load: () => Promise<T>, every = 0): Loaded<T> & { reload: () => void } {
  const { backend, me, loading: signingIn } = useAuth()
  // Only who is signed in matters, not the member object (it is replaced each time the database pushes a change).
  const myId = me?.id ?? null
  const ready = !signingIn          // wait until we know who is asking, so the page isn't loaded twice
  const [state, setState] = useState<Loaded<T> & { key: string }>({ key, data: null, error: null, loading: true })
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (!ready) return
    let alive = true
    setState(s => (s.key === key ? { ...s, loading: true } : { key, data: null, error: null, loading: true }))
    load().then(data => { if (alive) setState({ key, data, error: null, loading: false }) })
      // A refresh in the background that fails keeps what's on screen.
      .catch(e => { if (alive) setState(s => (s.key === key && s.data && turn > 0 ? { ...s, loading: false } : { key, data: null, error: e instanceof Error ? e.message : String(e), loading: false })) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, backend, myId, turn])
  useEffect(() => {
    if (!every) return
    const t = setInterval(() => { if (document.visibilityState === 'visible') setTurn(n => n + 1) }, every * 1000)
    return () => clearInterval(t)
  }, [every])
  const reload = useCallback(() => setTurn(n => n + 1), [])
  return state.key === key ? { ...state, reload } : { data: null, error: null, loading: true, reload }
}

const LIVE: TradeStatus[] = ['open', 'pending']

let changedAt = 0
/** A request about a trade (a vote, a force, a cancel) has just been answered: the next read skips the server's few seconds of cache. */
export const tradeChanged = () => { changedAt = Date.now() }
const NO_ROLES: TradeRoles = { committee: false, override: false }

/** One trade ("T12"), and what the signed-in member may do with it (`me`). Refreshes itself while it can still change. */
export function useTrade(id: string) {
  const { backend } = useAuth()
  const [live, setLive] = useState(false)
  const r = useLoad<TradeDetail>(`trade:${id}`, () => {
    const fresh = Date.now() - changedAt < 10000
    return backend ? backend.trade(id, fresh)
      : askSite<{ trade: TradeCard; me?: TradeRoles }>(`/api/trades?id=${encodeURIComponent(id)}${fresh ? '&fresh=1' : ''}`).then(x => ({ ...x.trade, me: x.me ?? NO_ROLES }))
  }, live ? 30 : 0)
  const status = r.data?.status
  useEffect(() => { setLive(!!status && LIVE.includes(status)) }, [status])
  return r
}

/** Every trade you may see, newest first, and what the signed-in member may do on them (`me`, from the same answer: the
 *  list is read per member, only the bot's records behind it are cached). After a vote or force (tradeChanged) the next
 *  read skips the server's few seconds of cache. */
export function useTrades() {
  const { backend } = useAuth()
  const r = useLoad<TradeListing>('trades', () => {
    const fresh = Date.now() - changedAt < 10000
    return backend ? backend.trades(fresh)
      : askSite<{ trades: TradeCard[]; me?: TradeRoles }>(`/api/trades${fresh ? '?fresh=1' : ''}`).then(x => ({ trades: x.trades, me: x.me ?? NO_ROLES }))
  }, 60)
  const { data: listing } = r
  return useMemo(() => ({ ...r, data: listing ? listing.trades : null, me: listing ? listing.me : NO_ROLES }), [r.error, r.loading, r.reload, listing])  // eslint-disable-line react-hooks/exhaustive-deps
}
