// Types for picks.js, for the demo backend (src/lib/live/demo.ts). /api/picks is the other user.
import type { LeaguePicks, PickAction } from './league.js'
import type { TradeFile } from '../src/lib/trades'

/** The pick ledger, as the bot's picks.py describes it. */
export type PickLedger = { version: number; years: number[]; picks: Record<string, unknown>; [more: string]: unknown }
export class PickError extends Error {}
export function changePicks(action: PickAction, payload: Record<string, unknown>, ledger: PickLedger | null,
  who: { by: string; byId?: string | null; teams: string[]; sitePicks: TradeFile['picks'] | null; now: number }):
  { message: string; what: string; doc: PickLedger | null; landed: ((doc: PickLedger) => boolean) | null }
export function ledgerView(doc: PickLedger | null, member: boolean): LeaguePicks | null
