// Small things the trade pages share (pages/Trades.tsx, pages/Offers.tsx, pages/TradeBuilder.tsx): how a value and a time
// are written, and the site's own files a trade is filled in from.
import { useEffect, useMemo, useState } from 'react'
import { sf, useFiles, useSeason, type Player } from './data'
import { ago, ordinal } from './format'
import { getBackend } from './live/backend'
import type { LeaguePicks } from './live/types'
import { askSite, type Piece, type TradeFile } from './trades'
import { applyLedger } from '../../server/league.js'

/** A whole number (MC amounts). Trade values go through fmtValue (lib/format.ts) instead: it keeps one decimal under 10. */
export const num = (x: number | null | undefined) => (x === null || x === undefined ? '—' : Math.round(x).toLocaleString('en-US'))
export const day = (at: number | null) => (at ? new Date(at * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
/** "5 hours", "40 minutes" until a time (unix seconds). */
export const left = (at: number) => { const m = Math.max(0, Math.round((at * 1000 - Date.now()) / 60000)); return m >= 90 ? `${Math.round(m / 60)} hours` : `${m} minute${m === 1 ? '' : 's'}` }
export const date = (at: number | null) => (at ? new Date(at * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '')

// Who holds each pick: the pick ledger (GET /api/picks; the site and the bot share it), asked once a minute at most and
// shared by every page. "Not imported yet" (picks null, no problem) is an answer: trade.json's owners stand. Not being
// able to read it is a problem, and the pages say so (`problem`): they show the last list this browser saw, or without
// one trade.json's owners, and it's asked again every 20 seconds until it answers.
export type PickNews = { picks: LeaguePicks | null; problem: 'old' | 'none' | null; at: number }
const LEDGER_FOR = 60_000, LEDGER_AGAIN = 20_000, LEDGER_WAIT = 8_000, KEPT = 'pickLedger'
let news: PickNews | null = null, asking: Promise<PickNews> | null = null, turn = 0
const watchers = new Set<(n: PickNews) => void>()
const tell = (n: PickNews) => { news = n; watchers.forEach(f => f(n)); return n }

/** The last list this browser saw. The demo backend never keeps one: its picks are made up. */
function lastSeen(): PickNews | null {
  if (news && news.problem !== 'none') return news
  try {
    const k = JSON.parse(localStorage.getItem(KEPT) ?? 'null') as { at: number; picks: LeaguePicks | null } | null
    return k && typeof k.at === 'number' && (k.picks === null || (typeof k.picks?.owners === 'object' && Array.isArray(k.picks.years))) ? { picks: k.picks, at: k.at, problem: 'old' } : null
  } catch { return null }
}
/** The list as it is now: just read, or in the answer to a change. Every page showing picks gets it at once. */
export function rememberPicks(picks: LeaguePicks | null): PickNews {
  turn++                                              // anything still being read is older than this
  asking = null
  void getBackend().then(b => { if (b?.kind !== 'demo') localStorage.setItem(KEPT, JSON.stringify({ at: Date.now(), picks })) }).catch(() => { /* no room, or storage is off */ })
  return tell({ picks, problem: null, at: Date.now() })
}
/** Who holds each pick now. `fresh`: ask even if it was read a moment ago. Never rejects. */
export function pickLedger(fresh = false): Promise<PickNews> {
  if (!fresh && news && !news.problem && Date.now() - news.at < LEDGER_FOR) return Promise.resolve(news)
  if (asking && !fresh) return asking
  const mine = ++turn
  /** Something newer is being read, or is in. */
  const newer = () => asking ?? news ?? { picks: null, problem: 'none' as const, at: 0 }
  const failed = () => {
    if (mine !== turn) return newer()
    asking = null
    const old = lastSeen()
    return tell(old ? { ...old, problem: 'old' } : { picks: null, problem: 'none', at: 0 })
  }
  const ask = (async () => {
    const b = await getBackend()
    const picks = b ? await b.picks() : (await askSite<{ picks: LeaguePicks | null }>('/api/picks')).picks
    if (picks === undefined) throw new Error('no picks in the answer')
    return mine === turn ? rememberPicks(picks) : newer()
  })()
  let timer = 0
  const late = new Promise<never>((_, no) => { timer = window.setTimeout(() => no(new Error('no answer')), LEDGER_WAIT) })
  asking = Promise.race([ask, late]).catch(failed).finally(() => window.clearTimeout(timer))
  return asking
}

/** Who holds each pick, kept up to date while the page is open (null while it's first being read). */
export function usePickLedger(): PickNews | null {
  const [now, setNow] = useState<PickNews | null>(null)
  useEffect(() => {
    let alive = true
    watchers.add(setNow)
    void pickLedger().then(n => { if (alive) setNow(n) })
    return () => { alive = false; watchers.delete(setNow) }
  }, [])
  const problem = !!now?.problem
  useEffect(() => {
    if (!problem) return
    const t = window.setInterval(() => void pickLedger(), LEDGER_AGAIN)
    return () => window.clearInterval(t)
  }, [problem])
  return now
}
/** What to tell someone looking at picks when the list couldn't be loaded (components/PicksNotice.tsx). */
export const pickNote = (n: PickNews | null): string | null => (!n?.problem ? null
  : n.problem === 'old' ? `The draft pick list couldn’t be loaded just now. This is how it was ${ago(n.at)}, so a pick that has moved since shows its old team. Trying again.`
    : 'The draft pick list couldn’t be loaded just now, so some picks may show the wrong team. Trying again.')

/** The site's own files a trade is filled in from: today's rosters (names, faces, values) and who holds which pick:
 *  trade.json's slots and values with the owners from the pick ledger, the one record the site and the bot trade from
 *  (applyLedger). It waits for the ledger's answer, so a page never offers a pick from the wrong team's list. `notice`:
 *  what to show (PicksNotice) when the ledger couldn't be read. */
export function useTradeFiles() {
  const { current } = useSeason()
  const files = useFiles<{ players: Player[]; trade: TradeFile }>({ players: sf(current, 'players'), trade: sf(current, 'trade') })
  const ledger = usePickLedger()
  return useMemo(() => (files && ledger ? { ...files, trade: applyLedger(files.trade, ledger.picks), notice: pickNote(ledger) } : null), [files, ledger])
}

/** One piece in a few words, for a trade's summary row: "CB Jaycee Horn", "2029 3rd", "150 MC". */
export function pieceText(p: Piece) {
  if (p.kind === 'player') return `${p.pos} ${p.name}`.trim()
  if (p.kind === 'pick') return p.year && p.rnd ? `${p.year} ${ordinal(p.rnd)}` : p.key
  return `${num(p.amount)} MC`
}
