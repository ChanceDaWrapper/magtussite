// Small things the trade pages share (pages/Trades.tsx, pages/Offers.tsx, pages/TradeBuilder.tsx): how a value and a time
// are written, and the site's own files a trade is filled in from.
import { sf, useFiles, useSeason, type Player } from './data'
import { ordinal } from './format'
import type { Piece, TradeFile } from './trades'

/** A whole number (MC amounts). Trade values go through fmtValue (lib/format.ts) instead: it keeps one decimal under 10. */
export const num = (x: number | null | undefined) => (x === null || x === undefined ? '—' : Math.round(x).toLocaleString('en-US'))
export const day = (at: number | null) => (at ? new Date(at * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
/** "5 hours", "40 minutes" until a time (unix seconds). */
export const left = (at: number) => { const m = Math.max(0, Math.round((at * 1000 - Date.now()) / 60000)); return m >= 90 ? `${Math.round(m / 60)} hours` : `${m} minute${m === 1 ? '' : 's'}` }
export const date = (at: number | null) => (at ? new Date(at * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '')

/** The site's own files a trade is filled in from: today's rosters (names, faces, values) and who holds which pick. */
export function useTradeFiles() {
  const { current } = useSeason()
  return useFiles<{ players: Player[]; trade: TradeFile }>({ players: sf(current, 'players'), trade: sf(current, 'trade') })
}

/** One piece in a few words, for a trade's summary row: "CB Jaycee Horn", "2029 3rd", "150 MC". */
export function pieceText(p: Piece) {
  if (p.kind === 'player') return `${p.pos} ${p.name}`.trim()
  if (p.kind === 'pick') return p.year && p.rnd ? `${p.year} ${ordinal(p.rnd)}` : p.key
  return `${num(p.amount)} MC`
}
