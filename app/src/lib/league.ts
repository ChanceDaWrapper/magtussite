import { createContext, useContext } from 'react'
import type { League, Team } from './data'
import type { TeamRecord } from './derive'

// The selected season's league file (teams, games) is used everywhere, so App loads it once.
export type LeagueCtx = { league: League; teams: Map<string, Team>; recs: Map<string, TeamRecord> }
export const LeagueContext = createContext<LeagueCtx | null>(null)
export function useLeague() {
  const ctx = useContext(LeagueContext)
  if (!ctx) throw new Error('league not loaded')
  return ctx
}
