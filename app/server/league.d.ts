// Types for league.js, for the Admin page's Draft picks panel and the trade pages (src/lib/tradeview.ts).
import type { TradeFile } from '../src/lib/trades'

export type LeagueAction = 'team.assign' | 'team.unassign'
export type PickAction = 'picks.import' | 'picks.set' | 'picks.transfer'
export type PickRow = { year: number; round: number; pick?: number; orig: string; owner: string }
export type LeaguePicks = {
  years: number[]; importedAt: number | null; importedBy: string | null; version: number | null
  /** "2029-7-Broncos" -> the team that holds it, for every pick the ledger lists */
  owners: Record<string, string>
  /** picks the commissioner's import didn't cover: still with their original team */
  unconfirmed: string[]
}
export type LeagueView = { owners: Record<string, { name: string; discord_id?: string }>; signedIn?: boolean }
/** What a change to the picks answers: done or refused (and why), with the list as it is now. */
export type PicksAnswer = { ok: boolean; message: string; picks: LeaguePicks | null }

export const LEAGUE_ACTIONS: LeagueAction[]
export const PICK_ACTIONS: PickAction[]
export const PERM_OF: Record<LeagueAction | PickAction, string>
export const LEAGUE_RATE_LIMIT: number
export const LEAGUE_RATE_MINUTES: number
export const MAX_ROWS: number
export const MAX_REASON: number
export const MAX_TRANSFER: number
export const MAX_TRANSFER_REASON: number
export const KEY_RE: RegExp
export function checkLeague(action: string, payload: unknown, me: unknown, teams?: string[] | null):
  { payload: Record<string, unknown>; error?: undefined; status?: undefined } | { error: string; status: number; payload?: undefined }
export function leagueView(ownerRows: Record<string, { discord_id: string; name: string }>, me: unknown): LeagueView
export function slotTeams(file: TradeFile | null | undefined, year: number): Record<number, string>
export function readPickFile(text: string, abbr: Record<string, string>): { rows: PickRow[]; problems: string[] }
export function pickDiff(rows: PickRow[], current: (key: string) => string | null | undefined): { key: string; from: string; to: string }[]
export function pickSummary(rows: PickRow[]): { perYear: Record<number, number>; problems: string[] }
export function applyLedger<F extends TradeFile | null | undefined>(file: F, ledger: LeaguePicks | null | undefined): F
