import { createContext, useContext, useEffect, useState } from 'react'
import { applyCpuOdds } from '../../server/outs.js'
import { loadOuts } from './outs'

// ---------- TYPES (web/build_data.py writes these) ----------
export type Team = {
  name: string; abbr: string; city: string; conf: string; div: string; owner: string; ownerTag?: string; ovr: number
  color: string; color2: string; bright: string; logo: string; seed: number | null
  offYds: number; offPass: number; offRush: number; defYds: number; defPass: number; defRush: number
  offYdsRank: number; defYdsRank: number; offPassRank: number; offRushRank: number; defPassRank: number; defRushRank: number
  toDiff: number; capSpent: number; capRoom: number; capAvail: number
}
/** cpu: hwp is the fixed CPU rule (90/10, 50/50), not the model's (server/outs.js applyCpuOdds) */
export type Line = { spread: number; hp: number; ap: number; hwp: number; cpu?: boolean }
export type Game = {
  id: number; week: number; label: string; playoff: boolean; home: string; away: string
  status: 'final' | 'simmed' | 'fw' | 'upcoming'; hs: number | null; as: number | null
  gotw: boolean; rivalry: string | null; line?: Line
}
/** Where the season is (site_extras.phase_of): drives which pages and sections show */
export type PhaseName = 'preseason' | 'regular' | 'playoffs' | 'offseason'
export type Phase = { name: PhaseName; next: number | null; played: number; tankFrom: number; clinchFrom: number }
export type League = { season: number; year: number; madden?: string; week: number; statWeeks: number[]; phase?: Phase; teams: Team[]; games: Game[]; built: string }
export type PowerRow = { week: number; rank: number; team: string; power: number; off: number; def: number; record: string }
export type Lock = { playoffs: number; division: number }
export type OddsTeam = { po: number; div: number; bye: number; wins: number; lock: Lock }
export type OddsWeek = { week: number; teams: Record<string, OddsTeam> }
export type DraftOdds = { p1: number; p3: number; p5: number; p10: number; avg: number; sosLeft: number | null; sosRank: number | null; left: number }
export type OddsNowTeam = OddsTeam & { sb: number; conf: number; rd2: number; rd3?: number; seeds: number[]; winDist: Record<string, number>; draft?: DraftOdds | null }
/** playoffs: true once the regular season is over (site_extras.playoff_odds: the bracket with played games locked in) */
export type OddsNow = { done: boolean; sims?: number; playoffs?: boolean; played?: number; teams: Record<string, OddsNowTeam> }
/** id: EA's rosterId, unique within one season only (EA hands it to a rookie once its player is gone).
 *  uid: the same person in every season and Madden (player_ids.py); join seasons on it, link by it across seasons. */
export type Player = {
  id: number; uid?: string | null; name: string; first: string; last: string; team: string | null; pos: string; group: string
  ovr: number; dev: string; age: number; yrs: number; num: number; ht: number; wt: number; college: string | null
  draft: [number | null, number | null]; rookieYear: number | null; salary: number | null; years: number | null
  left: number | null; capHit: number | null; injury: string | null; injuryWeeks: number | null
  img: string | null; ratings: Record<string, number>
  /** the league's trade value (trade_values.py), on the trade builder's pick chart like trade.json's picks (No. 1 pick = 3000); rostered players only */
  tv?: number
}
export type Table = { cols: string[]; rows: (number | string | null)[][] }
/** the kinds with game logs */
export type GameKind = 'passing' | 'rushing' | 'receiving' | 'defense' | 'kicking' | 'punting'
/** blocking is hand-collected (data/manual/): season totals only, and only for seasons that have the file */
export type Kind = GameKind | 'blocking'
export type Stats = Record<GameKind, Table> & { blocking?: Table }
/** site_extras.cards_payload: every rating and the rest of a player's card. */
export type CardInfo = {
  scheme: number | null; bonus: number | null; cutSave: number | null; cutPen: number | null; trade: number | null
  legacy: number | null; xp: number | null; grades: Record<string, number>; born: [number | null, number | null, number | null]
  home: string | null; ir: boolean; ps: boolean; block: boolean
  abilities: [string, string, number | null][]
  history: [number, number | null, number | null, string | null][]   // year, OVR, dev (0-3), team
}
export type CardsFile = { cols: string[]; rows: Record<string, (number | null)[]>; info: Record<string, CardInfo>
  abilities: Record<string, { desc: string; on: string; off: string; passive: boolean }> }
/** abilities.py: who qualifies for which ability (a player's id -> his row; ability -> who qualifies). */
export type AbilityGap = { attr: string; have: number; need: number; short: number }
export type AbilityPlayer = {
  best: string | null; calc: number | null; ovr_match: 'exact' | 'close' | 'off'; arch: Record<string, number>; equipped: string[]
  eligible: { ability: string; type: string; tier: string; slots: string; rating: number | null; estimated?: boolean }[]
  close: { ability: string; type: string; tier: string; slots: string; missing: AbilityGap[]; estimated?: boolean }[]
  missing?: { ability: string; reason: string }[]
}
export type AbilitiesFile = {
  players: Record<string, AbilityPlayer>
  index: Record<string, { id: number; pos: string; tier: string; rating: number | null; estimated?: boolean; has?: boolean; can?: boolean }[]>
  unknown: Record<string, string[]>; catalog: Record<string, [string, string][]>; positions: Record<string, string>
}
export type MvpCase = { standout: number; value: number; record: number; qb: number; rookie?: number; standout_z: number; value_z: number; proj_wins: number }
export type AwardsFile = {
  history: { week: number; races: Record<string, Record<string, number>> }[]
  now: null | { note: string; races: { key: string; title: string; odds: { id: string; p: number }[] }[]; mvpCase?: Record<string, MvpCase> }
}
/** core/team_value.py: production, value over a replacement starter, share of his team's offense */
export type ValueRow = { id: number; team: string; group: string; g: number; prod: number; repl: number; value: number; share: number; z: number | null; teamProd: number }
/** core/drives.py: one row per team per played game (exact) or season totals per team */
export type DrivesFile = { exact: boolean; cols: string[]; rows: (number | string | null)[][]; downsWeeks: number[] }
/** build_data.py team_style_payload: the style / league boards' numbers per team (regular season).
 *  W-L-T triples; ats = [cover, miss, push]; ou = [over, under, push]; mix = [week, dropbacks, carries]. */
export type TeamStyle = {
  close: [number, number]; blowout: [number, number]
  splits: Record<'home' | 'away' | 'div' | 'nondiv' | 'conf' | 'nonconf', [number, number, number]>
  ats: [number, number, number]; ou: [number, number, number]; mix: [number, number, number][]
  luck?: number; wins?: number; xw?: number; sos?: number
}
export type TeamStyleFile = { close: number; blowout: number; teams: Record<string, TeamStyle> }
/** The game model's projected score for every matchup: pts[home][away] = [home pts, away pts] */
export type Matchups = { teams: string[]; pts: ([number, number] | null)[][]; sd: number }
export type RecordsFile = {
  games: { year: number; week: number; home: string; away: string; hs: number; as: number; madden: string; ho: string | null; ao: string | null; how: string | null }[]
  /** older builds kept these here; now in careers.json */
  careers?: Table
  drafts?: Table
  champions?: Champion[]
  brackets?: Bracket[]
  awards?: AwardWin[]
  /** gamertag -> league name (Data/league_records/owners.csv) */
  owners?: Record<string, string>
}
/** careers.json: every player-season line and every draft class, kept forever */
export type CareersFile = { careers: Table; drafts: Table }
/** One saved season's playoffs (Data/league_records/games.csv + seeds.csv), kept forever */
export type Bracket = {
  madden: string; year: number; bowl: number | null
  teams: Record<string, { conf: string | null; seed: number | null; owner: string | null; inferred: boolean }>
  games: { round: string; week: number; home: string; away: string; hs: number; as: number; how: string | null }[]
}
/** Data/league_records/awards.csv: season = the Magtus Bowl number */
export type AwardWin = { season: number; award: string; pos: string; player: string; line: string; madden: string | null; year: number | null }
/** Data/league_records/champions.csv: every Magtus Bowl as posted in the league Discord */
export type Champion = {
  bowl: number; name: string; posted: string | null; winner_team: string | null; winner_owner: string | null; winner_score: number
  loser_team: string | null; loser_owner: string | null; loser_score: number; mvp_position: string | null; mvp: string | null
  madden: string | null; year: number | null
}
/** One league-season. `season` is its number on the site, counting every Madden's seasons in order; `idx` is EA's
 *  season index inside its own Madden. `prev` is the season before it in the same Madden (null for an edition's
 *  first: a new Madden is a new franchise, so there is no "last season"). `dir` is its data folder ('m27/s2'). */
export type SeasonEntry = { season: number; key?: string; madden?: string; idx?: number; year: number; week: number; phase?: Phase; dir?: string; prev?: number | null }
export type IndexFile = { seasons: SeasonEntry[]; current: number; madden?: string; built: string; league: string }

// ---------- THE WEEK (site_extras.py) ----------
export type ReportCard = { team: string; opp: string; home: boolean; res: 'W' | 'L' | 'T'; pf: number; pa: number; pf_p: number; pa_p: number
  off: number; def: number; all: number; og: string; dg: string; g: string }
export type AllWeekPick = { slot: string; i: number; id: number | null; name: string; team: string; pos: string; pts: number; line: string }
export type PotwPick = { id: number; name: string; team: string; pos: string; pts: number; line: string; next: { id: number; pts: number }[] }
export type WeekEntry = { week: number; cards?: ReportCard[]; allWeek?: AllWeekPick[]; units?: { ol: [string, string] | null; def: [string, string] | null }
  potw?: Partial<Record<'offense' | 'defense' | 'rookie', PotwPick>> }
export type Story = { gameId: number; home: string; away: string; hs: number; as: number; kick: string | null; head: string; body: string | null
  star: number | null; starName: string | null; score: number | null; fw?: boolean
  /** core/newsroom.py: subhead, the story in paragraphs, its angles, how the game was decided, the two owners */
  dek?: string; paras?: string[]; tags?: string[]; how?: string; owners?: (string | null)[]; written?: boolean }
export type Storyline = { kind: string; color: string; head: string; sub: string; team: string | null; player: number | null }
export type NewsWeek = { week: number; stories: Story[]; storylines: Storyline[]; written: boolean }
export type Prop = { id: number; name: string; pos?: string; team: string; m: string; line?: number; o: string; u?: string; proj?: number; avg?: number; mu?: number; p?: number }
export type PropsWeek = { week: number; games: { home: string; away: string; gotw: boolean; props: Prop[] }[] }
/** The coming week's props, and during the regular season the week after it (posted early for the next Game of the Week). */
export type PropsFile = PropsWeek & { next?: PropsWeek }
/** One week's props from the file, whether it's the coming week or the early one. */
export const propsFor = (f: PropsFile | null | undefined, week: number): PropsWeek | null =>
  !f ? null : f.week === week ? f : f.next?.week === week ? f.next : null
export type GotwGame = { home: string; away: string; score: number; spread: number; total: number; hwp: number; div: boolean; rematch: boolean; set: boolean; chosen?: boolean; label?: string | null; wins?: number }
export type GotwFile = { weeks: { week: number; pick: number | null; picks?: number[]; recommended?: number | null; label?: string | null; posted?: boolean; games: GotwGame[] }[]; projWins: Record<string, number>; maxFeatures: number | null; featured: Record<string, number[]> }
export type ClinchFile = { week: number; rows: { team: string; conf: string; goal: string; elim: boolean; head: string; scenarios: { text: string; p: number }[] }[]
  clinched: { seed1: string[]; division: string[]; playoffs: string[]; out: string[] } }

// ---------- SCHEDULE STRENGTH (site_extras.schedule_payload) ----------
export type ScheduleGame = { week: number; opp: string; home: boolean; oppRating: number | null; res?: 'W' | 'L' | 'T'; pf?: number; pa?: number; winP?: number }
export type ScheduleTeam = {
  rating: number; rank: number; record: string; full: number | null; played: number | null; ahead: number | null
  rankFull: number | null; rankPlayed: number | null; rankAhead: number | null; nPlayed: number; nAhead: number; games: ScheduleGame[]; expLeft: number
  beaten: string[]; quality: number | null; sov: number | null; victims: string | null
  luck: { own: number; avg: number; luck: number; best: string; bestWins: number; worst: string; worstWins: number } | null
}
export type ScheduleFile = { week: number; label: string; preseason: boolean; teams: Record<string, ScheduleTeam> }

// ---------- OFFSEASON ----------
export type DraftPick = { rnd: number; pick: number; overall: number; team: string; now: string | null; name: string; pos: string; id: number | null
  ovr0: number; ovr: number; dev: string; dev0: string; age: number; exp: number; value: number; grade: string
  /** the four parts of the full grade: [std devs vs the slot, letter] */
  parts?: Record<'ovr' | 'dev' | 'ath' | 'sit', [number, string]>; need?: number; fit?: number; ath?: number }
/** drafts.json: every league draft class, kept forever (draft_history.py) */
export type HistPick = { rnd: number; pick: number; overall: number; team: string; now: string | null; status: 'Active' | 'FA' | 'Gone'
  name: string; pos: string; grp: string | null; id: number | null; uid?: string | null; age0: number | null; dev0: string; ovr0: number | null
  dev: string | null; ovr: number | null
  /** OVR at each of the class's stages (draft, season starts/ends, now) */
  path: (number | null)[]
  g: number; line: string | null
  /** production and rating percentiles (0-100) and the live mix of them; w = production's share */
  prod: number | null; rate: number | null; live: number | null; w: number
  r0: (number | null)[] | null; r: (number | null)[] | null
  z0: number | null; grade0: string; z: number | null; grade: string; tier: string | null; redraft: number }
export type HistClassTeam = { team: string; picks: number; score0: number; rank0: number; grade0: string; score: number; rank: number; grade: string
  best: string; worst: string | null; hits: number; ovr0: number | null; ovr: number | null }
/** ratings: draft-day ratings were logged; base: what r0 holds ('Draft', or the first season snapshot when they weren't) */
export type HistClass = { key: string; madden: string; year: number; stages: string[]; ratings: boolean; base: string | null; games: number; picks: HistPick[]; teams: HistClassTeam[] }
export type HistLite = { madden: string; year: number; rnd: number; pick: number; overall: number; team: string; name: string; pos: string; id: number | null; uid?: string | null
  ovr0: number | null; ovr: number | null; live: number | null; z: number | null; grade: string; tier: string | null; line: string | null; gain?: number }
export type DraftsFile = { classes: HistClass[]; keys: Record<string, string[]>
  allTime: { steals: HistLite[]; busts: HistLite[]; risers: HistLite[]
    teams: { team: string; picks: number; classes: number; z: number; hits: number; stars: number; hit: number; gain: number | null }[]
    rounds: { rnd: number; picks: number; hit: number; star: number; ovr0: number; ovr: number; gone: number }[] } | null }
export type TradeItem = { kind: 'player' | 'pick' | 'mc' | 'unknown'; impact: number; now: number; id?: number | null; name?: string; pos?: string; ovr?: number
  rank?: [number, number] | null; year?: number; rnd?: number; slot?: number | null; player?: string | null; mc?: number }
export type TradeSide = { team: string; items: TradeItem[]; then: number; now: number; impact: number; prod: number; talent: number }
export type OffseasonFile = {
  draft?: { year: number; picks: DraftPick[]; teams: { team: string; score: number; rank: number; grade: string; picks: number; avg: number; best: string | null; reach: string | null }[] }
  trades?: { since: string; rows: { n: number; date: string | null; a: TradeSide; b: TradeSide; total: number; winner: string | null; margin: number; heist: boolean }[]
    ledger: { team: string; trades: number; gained: number; given: number; net: number; chart: number }[] }
}

// ---------- LOADING ----------
const cache = new Map<string, Promise<unknown>>()

export function fetchJson<T>(path: string): Promise<T> {
  if (!cache.has(path)) {
    let p: Promise<unknown> = fetch(`/data/${path}`).then(r => {
      if (!r.ok) throw new Error(`${path}: ${r.status}`)
      return r.json()
    })
    // A game with a CPU side (no owner, or out) gets the fixed odds, with the bot's live out list (lib/outs.ts).
    if (path.endsWith('/league.json')) p = p.then(async l => applyCpuOdds(l as League, await loadOuts()))
    p.catch(() => cache.delete(path))
    cache.set(path, p)
  }
  return cache.get(path) as Promise<T>
}

/** Forget every file loaded so far (new data was published: the next read fetches it again). */
export function clearCache() {
  cache.clear()
}

/** A file straight from the server, skipping this page's memory and the browser's cache (to see if it changed). */
export function fetchFresh<T>(path: string): Promise<T> {
  return fetch(`/data/${path}?t=${Date.now()}`, { cache: 'no-store' }).then(r => {
    if (!r.ok) throw new Error(`${path}: ${r.status}`)
    return r.json()
  })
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

/** A player page link: by permanent id when known (it means the same person in whatever season is picked),
 *  else by this season's rosterId. */
export const playerHref = (p: { id?: number | null; uid?: string | null }) => `/players/${p.uid ?? p.id}`

/** careers.json rows of one person: by uid (the column at the end), or for a row-set without uids, by rosterId. */
export function careerRowsOf(t: Table | undefined, uid: string | null | undefined, rid?: number) {
  if (!t) return []
  const ui = t.cols.indexOf('uid'), ri = t.cols.indexOf('rosterId')
  const rows = uid && ui >= 0 ? t.rows.filter(r => r[ui] === uid) : rid !== undefined ? t.rows.filter(r => r[ri] === rid && (ui < 0 || r[ui] == null)) : []
  return rows.map(r => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])) as Record<string, number | string | null>)
}

// Where each season's files live, from index.json (set once it loads). Every Madden has its own folder, so a new
// Madden's season 0 never lands on an old one.
let seasonDirs: Record<number, string> = {}
let seasonPrev: Record<number, number | null> = {}
export function setSeasons(index: IndexFile) {
  seasonDirs = Object.fromEntries(index.seasons.map(s => [s.season, s.dir ?? `s${s.season}`]))
  seasonPrev = Object.fromEntries(index.seasons.map(s => [s.season, s.prev === undefined ? (s.season > 0 ? s.season - 1 : null) : s.prev]))
}

/** A file of a season: <its folder>/<name>.json (m27/s2/players.json) */
export function sf(season: number, name: string) {
  return `${seasonDirs[season] ?? `s${season}`}/${name}.json`
}

/** The season before this one in the same Madden, or null when there isn't one (an edition's first season). */
export function prevSeason(season: number): number | null {
  return seasonPrev[season] ?? null
}

/** A file of last season (same Madden), or null when there is no last season: useFiles reads null as "no file". */
export function sfPrev(season: number, name: string): string | null {
  const p = prevSeason(season)
  return p === null ? null : sf(p, name)
}

/** "M27" from "Madden 27" */
export const editionTag = (madden?: string | null) => { const m = /\d+/.exec(madden ?? ''); return m ? `M${m[0]}` : '' }

/** How a season reads in a picker: "2028", or "M27 · 2028" once the site holds more than one Madden. */
export function seasonLabel(s: SeasonEntry, index: IndexFile | null) {
  const many = new Set((index?.seasons ?? []).map(x => x.madden ?? '')).size > 1
  return many && s.madden ? `${editionTag(s.madden)} · ${s.year}` : String(s.year)
}

// ---------- TABLE ROWS ----------
export function rowsOf<T = Record<string, number | string | null>>(t: Table | undefined | null): T[] {
  if (!t) return []
  return t.rows.map(r => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])) as T)
}
