// Types for build.js, so the site's pages and demo backend can run the same Build trade as the server (and the bot).
import type { BalanceSide, BalancePlayer, BalancePick } from './balance'

/** How many players each side sends once built, the anchor's included: "1for1" is 1 and 1, "2for1" is 2 and 1 (the
 *  team building sends 2), "1for2" is 1 and 2. "auto" tries 1for1, 2for1 and 1for2 and keeps the closest. */
export type BuildShape = 'auto' | '2for1' | '1for2'

export type BuildInput = {
  /** The two teams of the trade: the first builds it (the user's team), the second is the partner. */
  teams: [string, string]
  /** The anchor: what is already in the deal. At least one side needs a player. */
  sides: Record<string, BalanceSide>
  /** Missing: "auto". Anything but these three throws. */
  shape?: BuildShape
  /** How many of the best trades to pass over ("Try another" is skip + 1); wraps past the last. Missing: 0. A whole
   *  number from 0 up, or it throws. */
  skip?: number
  /** Both teams' players: value null is unknown (counts 0, never offered). */
  players?: BalancePlayer[]
  picks?: BalancePick[]
  /** Player ids and pick keys that are never offered. */
  locked?: string[]
}

export type BuildResult = {
  /** The shape of the trade chosen; null when there is none ("Put at least one player..." or "No trade fits..."). */
  shape: '1for1' | '2for1' | '1for2' | null
  /** Which of the `count` ranked trades this is (skip % count). */
  index: number
  /** How many trades fit the shape(s), best first. */
  count: number
  /** What to add to each team's side (keyed by team name, both always there): players first, then picks, on the lighter side. */
  add: Record<string, { players: string[]; picks: string[] }>
  /** What each team sends before (the anchor) and after the additions, in value (tenths / 10). */
  before: Record<string, number>
  after: Record<string, number>
  /** Whether the sides are within 5% of each other after the additions. */
  even: boolean
  /** Balance's note ("Already even", "Even" or "Still leans <team> by <gap>"), or the message for an empty result. */
  note: string
}

export function build(inp: BuildInput): BuildResult
