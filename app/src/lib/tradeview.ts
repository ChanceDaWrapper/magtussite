// Small things the trade pages share (pages/Trades.tsx, pages/Offers.tsx, pages/TradeBuilder.tsx): how a value and a time
// are written, and the site's own files a trade is filled in from.
import { useEffect, useMemo, useState } from 'react'
import { sf, useFiles, useSeason, type Player } from './data'
import { ordinal } from './format'
import { getBackend } from './live/backend'
import type { LeaguePicks, LeagueView } from './live/types'
import { askSite, type Piece, type TradeFile } from './trades'
import { applyLedger } from '../../server/league.js'

/** A whole number (MC amounts). Trade values go through fmtValue (lib/format.ts) instead: it keeps one decimal under 10. */
export const num = (x: number | null | undefined) => (x === null || x === undefined ? '—' : Math.round(x).toLocaleString('en-US'))
export const day = (at: number | null) => (at ? new Date(at * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
/** "5 hours", "40 minutes" until a time (unix seconds). */
export const left = (at: number) => { const m = Math.max(0, Math.round((at * 1000 - Date.now()) / 60000)); return m >= 90 ? `${Math.round(m / 60)} hours` : `${m} minute${m === 1 ? '' : 's'}` }
export const date = (at: number | null) => (at ? new Date(at * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '')

// Who holds each pick: the bot's pick ledger (GET /api/league), asked once a minute at most and shared by every page.
// Not connected, not imported yet, or no answer within 5 seconds: null, and trade.json's owners stand.
let ledgerAsk: Promise<LeaguePicks | null> | null = null, ledgerAt = 0
const LEDGER_FOR = 60_000, LEDGER_WAIT = 5_000
export function pickLedger(): Promise<LeaguePicks | null> {
  if (!ledgerAsk || Date.now() - ledgerAt > LEDGER_FOR) {
    ledgerAt = Date.now()
    const ask = (async () => {
      const b = await getBackend()
      const v = b ? await b.league() : await askSite<LeagueView>('/api/league')
      return v.picks ?? null
    })().catch(() => null)
    ledgerAsk = Promise.race([ask, new Promise<null>(r => setTimeout(() => r(null), LEDGER_WAIT))])
  }
  return ledgerAsk
}
/** After the Admin page changes a pick: the next page asks again. */
export const forgetPickLedger = () => { ledgerAsk = null }

/** The site's own files a trade is filled in from: today's rosters (names, faces, values) and who holds which pick:
 *  trade.json's slots and values with the owners from the bot's pick ledger, the one record the bot trades from
 *  (applyLedger). It waits for the ledger's answer, so a page never offers a pick from the wrong team's list. */
export function useTradeFiles() {
  const { current } = useSeason()
  const files = useFiles<{ players: Player[]; trade: TradeFile }>({ players: sf(current, 'players'), trade: sf(current, 'trade') })
  const [ledger, setLedger] = useState<{ picks: LeaguePicks | null } | null>(null)
  useEffect(() => {
    let alive = true
    void pickLedger().then(picks => { if (alive) setLedger({ picks }) })
    return () => { alive = false }
  }, [])
  return useMemo(() => (files && ledger ? { ...files, trade: applyLedger(files.trade, ledger.picks) } : null), [files, ledger])
}

/** One piece in a few words, for a trade's summary row: "CB Jaycee Horn", "2029 3rd", "150 MC". */
export function pieceText(p: Piece) {
  if (p.kind === 'player') return `${p.pos} ${p.name}`.trim()
  if (p.kind === 'pick') return p.year && p.rnd ? `${p.year} ${ordinal(p.rnd)}` : p.key
  return `${num(p.amount)} MC`
}
