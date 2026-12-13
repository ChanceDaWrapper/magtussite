// Types for balance.js, so the site's pages and demo backend can run the same auto-balance as the server (and the bot).

/** What a team sends in a trade (the same shape as the bot's record of a trade). */
export type BalanceSide = { players: string[]; picks: string[]; mc: number }

export type BalancePlayer = {
  id: string; name: string; team: string; pos: string; group: string
  ovr: number | null; value: number | null; rookie: boolean
}
export type BalancePick = {
  key: string; year: number; rnd: number; orig: string; owner: string; slot: number | null; value: number | null
}

export type BalanceInput = {
  /** The two teams of the trade. */
  teams: [string, string]
  sides: Record<string, BalanceSide>
  /** The team whose pieces are added; null or missing: the lighter side. Anything else but the two teams throws. */
  fill?: string | null
  /** Whether to swap in players at the positions the heavy side sends (step 2). On unless exactly false. */
  replace?: boolean
  /** Both teams' players: value null is unknown (counts 0, never offered). */
  players?: BalancePlayer[]
  picks?: BalancePick[]
  /** Player ids and pick keys that are never offered. */
  locked?: string[]
}

export type BalanceResult = {
  fill: string
  /** Ids of the players to add, in the order they were chosen. */
  players: string[]
  /** Keys of the picks to add, in key order. */
  picks: string[]
  /** What each team sends, before and after the additions, in value (tenths / 10). */
  before: Record<string, number>
  after: Record<string, number>
  /** Whether the sides are within 5% of each other after the additions. */
  even: boolean
  /** "Already even", "That side already sends more", "Even" or "Still leans <team> by <gap>". */
  note: string
}

export const BAND_PERCENT: number
export const MAX_PICKS: number
export function tenths(value: unknown): number
export function even(x: number, y: number): boolean
/** A gap in tenths as the note writes it: one decimal under 10 ("5.9"), then whole units, half up, with commas. */
export function units(gap: number): string
export function suggest(inp: BalanceInput): BalanceResult
