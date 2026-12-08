// Types for outs.js (the bot's out list and the CPU odds rule), shared by the server function and the site's pages.

export type Out = { team: string; since: number | null; back: number | null }
export const HUMAN_VS_CPU: number
export const CPU_VS_HUMAN: number
export function outsView(doc: unknown): Out[]
export function cpuThatWeek(team: string, week: number, owners: Record<string, string>, outs: Out[]): boolean
export function fixedHwp(home: string, away: string, week: number, owners: Record<string, string>, outs: Out[]): number | null
export function applyCpuOdds<L extends { teams: { name: string; owner: string }[]; games: { home: string; away: string; week: number; status: string; line?: unknown }[] }>(league: L, outs: Out[]): L
export function outLabel(team: string, outs: Out[]): string | null
