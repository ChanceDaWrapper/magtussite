import { createContext, useContext, useEffect, useState } from 'react'

// ---------- TYPES (web/build_data.py writes these) ----------
export type Team = {
  name: string; abbr: string; city: string; conf: string; div: string; owner: string; ovr: number
  color: string; color2: string; bright: string; logo: string; seed: number | null
  offYds: number; offPass: number; offRush: number; defYds: number; defPass: number; defRush: number
  offYdsRank: number; defYdsRank: number; offPassRank: number; offRushRank: number; defPassRank: number; defRushRank: number
  toDiff: number; capSpent: number; capRoom: number; capAvail: number
}
export type Line = { spread: number; hp: number; ap: number; hwp: number }
export type Game = {
  id: number; week: number; label: string; playoff: boolean; home: string; away: string
  status: 'final' | 'simmed' | 'fw' | 'upcoming'; hs: number | null; as: number | null
  gotw: boolean; rivalry: string | null; line?: Line
}
export type League = { season: number; year: number; week: number; statWeeks: number[]; teams: Team[]; games: Game[]; built: string }
export type PowerRow = { week: number; rank: number; team: string; power: number; off: number; def: number; record: string }
export type Lock = { playoffs: number; division: number }
export type OddsTeam = { po: number; div: number; bye: number; wins: number; lock: Lock }
export type OddsWeek = { week: number; teams: Record<string, OddsTeam> }
export type OddsNowTeam = OddsTeam & { sb: number; conf: number; rd2: number; seeds: number[]; winDist: Record<string, number> }
export type OddsNow = { done: boolean; sims?: number; teams: Record<string, OddsNowTeam> }
export type Player = {
  id: number; name: string; first: string; last: string; team: string | null; pos: string; group: string
  ovr: number; dev: string; age: number; yrs: number; num: number; ht: number; wt: number; college: string | null
  draft: [number | null, number | null]; rookieYear: number | null; salary: number | null; years: number | null
  left: number | null; capHit: number | null; injury: string | null; injuryWeeks: number | null
  img: string | null; ratings: Record<string, number>
}
export type Table = { cols: string[]; rows: (number | string | null)[][] }
export type Kind = 'passing' | 'rushing' | 'receiving' | 'defense' | 'kicking' | 'punting'
export type Stats = Record<Kind, Table>
export type MvpCase = { standout: number; value: number; record: number; qb: number; standout_z: number; value_z: number; proj_wins: number }
export type AwardsFile = {
  history: { week: number; races: Record<string, Record<string, number>> }[]
  now: null | { note: string; races: { key: string; title: string; odds: { id: string; p: number }[] }[]; mvpCase?: Record<string, MvpCase> }
}
/** core/team_value.py: production, value over a replacement starter, share of his team's offense */
export type ValueRow = { id: number; team: string; group: string; g: number; prod: number; repl: number; value: number; share: number; z: number | null; teamProd: number }
/** core/drives.py: one row per team per played game (exact) or season totals per team */
export type DrivesFile = { exact: boolean; cols: string[]; rows: (number | string | null)[][]; downsWeeks: number[] }
/** The game model's projected score for every matchup: pts[home][away] = [home pts, away pts] */
export type Matchups = { teams: string[]; pts: ([number, number] | null)[][]; sd: number }
export type RecordsFile = {
  games: { year: number; week: number; home: string; away: string; hs: number; as: number; madden: string; ho: string | null; ao: string | null; how: string | null }[]
  careers: Table
  drafts: Table
  champions?: Champion[]
}
/** Data/league_records/champions.csv: every Magtus Bowl as posted in the league Discord */
export type Champion = {
  bowl: number; name: string; posted: string | null; winner_team: string | null; winner_owner: string | null; winner_score: number
  loser_team: string | null; loser_owner: string | null; loser_score: number; mvp_position: string | null; mvp: string | null
  madden: string | null; year: number | null
}
export type IndexFile = { seasons: { season: number; year: number; week: number }[]; current: number; built: string; league: string }

// ---------- LOADING ----------
const cache = new Map<string, Promise<unknown>>()

export function fetchJson<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    const p = fetch(`/data/${path}`).then(r => {
      if (!r.ok) throw new Error(`${path}: ${r.status}`)
      return r.json()
    })
    p.catch(() => cache.delete(path))
    cache.set(path, p)
  }
  return cache.get(path) as Promise<T>
}

/** Load several files at once; null until all are in. Missing files come back as null values. */
export function useFiles<T extends Record<string, unknown>>(paths: { [K in keyof T]: string | null }): T | null {
  const key = JSON.stringify(paths)
  const [state, setState] = useState<{ key: string; data: T } | null>(null)
  useEffect(() => {
    let alive = true
    const entries = Object.entries(paths) as [string, string | null][]
    Promise.all(entries.map(([, p]) => (p ? fetchJson(p).catch(() => null) : Promise.resolve(null)))).then(values => {
      if (!alive) return
      const data = Object.fromEntries(entries.map(([k], i) => [k, values[i]])) as T
      setState({ key, data })
    })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return state && state.key === key ? state.data : null
}

// ---------- SEASON ----------
export const SeasonContext = createContext<{ season: number; current: number; index: IndexFile | null; setSeason: (s: number) => void }>(
  { season: 0, current: 0, index: null, setSeason: () => {} })

export function useSeason() {
  return useContext(SeasonContext)
}

/** A file of the selected season: s<N>/<name>.json */
export function sf(season: number, name: string) {
  return `s${season}/${name}.json`
}

// ---------- TABLE ROWS ----------
export function rowsOf<T = Record<string, number | string | null>>(t: Table | undefined | null): T[] {
  if (!t) return []
  return t.rows.map(r => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])) as T)
}
