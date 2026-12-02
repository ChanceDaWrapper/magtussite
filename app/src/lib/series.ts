import type { RecordsFile } from './data'

// Head-to-head series between two owners (users), whatever teams they had: the record book's games carry
// each side's owner on the day it was played. Madden 25's games mostly have no owners saved, so the series
// starts with the first edition this league kept with owners (no league was kept for Madden 26).
export const SERIES_FROM = 27

type RG = RecordsFile['games'][number]
export type SeriesGame = RG & { aTeam: string; bTeam: string; aPts: number; bPts: number }
export type Series = { rows: SeriesGame[]; a: number; b: number; t: number }

export function editionNum(m: string | null | undefined) {
  const n = parseInt(String(m ?? '').replace(/\D/g, ''), 10)
  return isNaN(n) ? 0 : n
}

const key = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

/** Every saved game between owners a and b (gamertags, any case), oldest first; null without two owners. */
export function userSeries(games: RG[], a: string | null | undefined, b: string | null | undefined): Series | null {
  const ka = key(a), kb = key(b)
  if (!ka || !kb || ka === kb) return null
  const rows: SeriesGame[] = []
  for (const g of games) {
    if (editionNum(g.madden) < SERIES_FROM) continue
    const h = key(g.ho), w = key(g.ao)
    const aHome = h === ka && w === kb ? true : h === kb && w === ka ? false : null
    if (aHome === null) continue
    rows.push({ ...g, aTeam: aHome ? g.home : g.away, bTeam: aHome ? g.away : g.home, aPts: aHome ? g.hs : g.as, bPts: aHome ? g.as : g.hs })
  }
  rows.sort((x, y) => editionNum(x.madden) - editionNum(y.madden) || x.year - y.year || x.week - y.week)
  return { rows, a: rows.filter(r => r.aPts > r.bPts).length, b: rows.filter(r => r.bPts > r.aPts).length, t: rows.filter(r => r.aPts === r.bPts).length }
}

/** The owner's league name (owners.csv), else the gamertag. */
export function ownerName(tag: string, owners: Record<string, string> | undefined) {
  const k = key(tag)
  const hit = Object.entries(owners ?? {}).find(([t]) => key(t) === k)
  return hit ? hit[1] : tag
}

/** The owners of a saved game (as it was played), falling back to the teams' current owners. */
export function gameOwners(games: RG[], madden: string | undefined, year: number, week: number, home: string, away: string, fallback: [string | null, string | null]) {
  // matched on the Madden too: different editions have seasons in the same calendar years
  const g = games.find(x => (!madden || x.madden === madden) && x.year === year && x.week === week && x.home === home && x.away === away)
  return [g?.ho ?? fallback[0], g?.ao ?? fallback[1]] as [string | null, string | null]
}
