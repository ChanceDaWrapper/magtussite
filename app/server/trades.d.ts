// Types for trades.js, so the site's demo backend (src/lib/live/demo.ts) can run the same rules as the server.
import type { TradeCard } from '../src/lib/live/types'

/** The bot's own record of a trade (see the top of trades.js). */
export type TradeDoc = Record<string, unknown>
export type Viewer = { discordId?: string | null; team: string | null; role: string; perms: string[] } | null

export const STATUSES: string[]
export const BUILD_HOURS: number
export const MC_POINTS: [number, number][]
export function mcValue(mc: unknown): number
export function isDraft(doc: TradeDoc): boolean
export function gone(doc: TradeDoc, now?: number): boolean
export function lean(approve: number, veto: number): 'approve' | 'veto' | 'split' | null
export function inTrade(doc: TradeDoc, me: Viewer): boolean
export function sight(doc: TradeDoc, me: Viewer, now?: number): { names: boolean } | null
export function tradeView(doc: TradeDoc, me: Viewer, now?: number): TradeCard | null
export function tradeList(docs: TradeDoc[], me: Viewer, now?: number): TradeCard[]
export function madeInGame(view: TradeCard, rosterOf: (id: string) => { name: string; team: string | null } | null,
  pickOwner: (key: string) => string | null | undefined): boolean
