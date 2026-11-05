import type { League, Phase } from './data'

// The calendar: which pages and sections show depends on where the season is (build_data.py works it out).
export type PhaseInfo = Phase & {
  inSeason: boolean      // games still to play this regular season
  late: boolean          // the tank-o-meter's time (TANK_FROM onward, through the playoffs)
  clinch: boolean        // clinch scenarios (CLINCH_FROM onward, regular season only)
  offseason: boolean     // draft, trades and futures up front (after the Super Bowl, and before week 1)
  review: boolean        // the season review leads (after the Super Bowl)
}

export function phaseOf(league: League): PhaseInfo {
  return phaseInfo(league.phase ?? { name: 'regular', next: null, played: league.week, tankFrom: 12, clinchFrom: 15 })
}

export function phaseInfo(p: Phase): PhaseInfo {
  const next = p.next ?? 99
  return {
    ...p,
    inSeason: p.name === 'regular' || p.name === 'preseason',
    late: (p.name === 'regular' && next >= p.tankFrom) || p.name === 'playoffs',
    clinch: p.name === 'regular' && next >= p.clinchFrom,
    offseason: p.name === 'offseason' || p.name === 'preseason',
    review: p.name === 'offseason',
  }
}
