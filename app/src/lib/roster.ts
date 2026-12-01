import type { Player } from './data'

// The roster lab's units: who counts as a starter in each position group, so a unit's number is the
// OVR of the players who actually play (five linemen, three corners), not the whole depth chart.
export type Unit = { key: string; label: string; side: 'off' | 'def' | 'st'; slots: [string[], number][] }

export const UNITS: Unit[] = [
  { key: 'QB', label: 'QB', side: 'off', slots: [[['QB'], 1]] },
  { key: 'RB', label: 'RB', side: 'off', slots: [[['HB'], 2]] },
  { key: 'WR', label: 'WR', side: 'off', slots: [[['WR'], 3]] },
  { key: 'TE', label: 'TE', side: 'off', slots: [[['TE'], 1]] },
  { key: 'OL', label: 'OL', side: 'off', slots: [[['LT'], 1], [['LG'], 1], [['C'], 1], [['RG'], 1], [['RT'], 1]] },
  { key: 'EDGE', label: 'Edge', side: 'def', slots: [[['LEDGE'], 1], [['REDGE'], 1]] },
  { key: 'DT', label: 'DT', side: 'def', slots: [[['DT'], 2]] },
  { key: 'LB', label: 'LB', side: 'def', slots: [[['MIKE', 'WILL', 'SAM'], 3]] },
  { key: 'CB', label: 'CB', side: 'def', slots: [[['CB'], 3]] },
  { key: 'S', label: 'S', side: 'def', slots: [[['FS'], 1], [['SS'], 1]] },
  { key: 'ST', label: 'K/P', side: 'st', slots: [[['K'], 1], [['P'], 1]] },
]

export type UnitScore = { ovr: number; players: Player[] }
export type TeamRoster = {
  team: string; units: Record<string, UnitScore>; off: number; def: number; all: number
  starters: Player[]; age: number; xf: number; ss: number; size: number
}

const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0)

/** The starters in one unit: the best players at each slot. */
function pick(roster: Player[], u: Unit): Player[] {
  const out: Player[] = []
  for (const [pos, n] of u.slots) {
    out.push(...roster.filter(p => pos.includes(p.pos)).sort((a, b) => b.ovr - a.ovr).slice(0, n))
  }
  return out
}

/** Every team's units from a players file. Offense and defense are starter-weighted (a unit counts
 *  once per starter), special teams sit outside the overall number. */
export function teamRosters(players: Player[]): Map<string, TeamRoster> {
  const by = new Map<string, Player[]>()
  for (const p of players) if (p.team) (by.get(p.team) ?? by.set(p.team, []).get(p.team)!).push(p)
  const out = new Map<string, TeamRoster>()
  for (const [team, roster] of by) {
    const units: Record<string, UnitScore> = {}
    for (const u of UNITS) { const ps = pick(roster, u); units[u.key] = { ovr: mean(ps.map(p => p.ovr)), players: ps } }
    const side = (s: Unit['side']) => UNITS.filter(u => u.side === s).flatMap(u => units[u.key].players)
    const o = side('off'), d = side('def')
    const starters = [...o, ...d]
    out.set(team, {
      team, units, off: mean(o.map(p => p.ovr)), def: mean(d.map(p => p.ovr)), all: mean(starters.map(p => p.ovr)),
      starters, age: mean(starters.map(p => p.age)), size: roster.length,
      xf: roster.filter(p => p.dev === 'X-Factor').length, ss: roster.filter(p => p.dev === 'Superstar').length,
    })
  }
  return out
}

export type Move = { p: Player; was: number; d: number; devWas: string; teamWas: string | null }
const DEV = ['Normal', 'Star', 'Superstar', 'X-Factor']
export const devRank = (d: string) => Math.max(0, DEV.indexOf(d))

/** How every player still in the league changed since the earlier players file. Matched by permanent id: EA hands a
 *  departed player's rosterId to a rookie, who'd otherwise show up as "88 → 62". */
export function progression(now: Player[], before: Player[]): Move[] {
  const key = (p: Player) => p.uid ?? null
  const was = new Map(before.filter(key).map(p => [key(p), p]))
  const out: Move[] = []
  for (const p of now) {
    const b = key(p) ? was.get(key(p)) : undefined
    if (b) out.push({ p, was: b.ovr, d: p.ovr - b.ovr, devWas: b.dev, teamWas: b.team })
  }
  return out
}
