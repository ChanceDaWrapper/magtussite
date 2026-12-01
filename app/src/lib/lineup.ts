import type { Player, Team } from './data'
import { POS_GROUPS } from './derive'

// The lineup: the best OVR at each spot (we don't get the real depth chart). core = counts toward the
// position group's strength (a fullback would drag the backfield's number down).
export type Slot = { pos: string; n: number; core?: boolean }
export const OFFENSE: Slot[] = [{ pos: 'QB', n: 1, core: true }, { pos: 'HB', n: 1, core: true }, { pos: 'FB', n: 1 }, { pos: 'WR', n: 3, core: true }, { pos: 'TE', n: 1, core: true },
  { pos: 'LT', n: 1, core: true }, { pos: 'LG', n: 1, core: true }, { pos: 'C', n: 1, core: true }, { pos: 'RG', n: 1, core: true }, { pos: 'RT', n: 1, core: true }]
export const DEFENSE: Slot[] = [{ pos: 'LEDGE', n: 1, core: true }, { pos: 'DT', n: 2, core: true }, { pos: 'REDGE', n: 1, core: true }, { pos: 'SAM', n: 1, core: true },
  { pos: 'MIKE', n: 1, core: true }, { pos: 'WILL', n: 1, core: true }, { pos: 'CB', n: 3, core: true }, { pos: 'FS', n: 1, core: true }, { pos: 'SS', n: 1, core: true }]
export const SPECIAL: Slot[] = [{ pos: 'K', n: 1, core: true }, { pos: 'P', n: 1, core: true }]
export const GROUP_NAME: Record<string, string> = { QB: 'Quarterback', RB: 'Backfield', WR: 'Receivers', TE: 'Tight end', OL: 'Offensive line', DL: 'Defensive line', LB: 'Linebackers', DB: 'Secondary', K: 'Specialists' }
export const GROUP_SHORT: Record<string, string> = { QB: 'QB', RB: 'RB', WR: 'WR', TE: 'TE', OL: 'OL', DL: 'DL', LB: 'LB', DB: 'DB', K: 'K/P' }

export type Starter = { pos: string; player: Player | null; core: boolean }
// Same-group stand-ins when a team has nobody listed at a spot (an OLB filling in at SAM, say).
const FILL: Record<string, string[]> = { SAM: ['WILL', 'MIKE'], WILL: ['SAM', 'MIKE'], MIKE: ['WILL', 'SAM'], LEDGE: ['REDGE', 'DT'], REDGE: ['LEDGE', 'DT'], DT: ['LEDGE', 'REDGE'],
  FS: ['SS', 'CB'], SS: ['FS', 'CB'], CB: ['FS', 'SS'], LT: ['RT', 'LG'], RT: ['LT', 'RG'], LG: ['RG', 'C'], RG: ['LG', 'C'], C: ['LG', 'RG'], WR: ['TE', 'HB'], TE: ['WR'], HB: ['FB'] }
export function lineup(roster: Player[], slots: Slot[]): Starter[] {
  const out: Starter[] = []
  const used = new Set<number>()
  for (const s of slots) {
    const at = roster.filter(p => p.pos === s.pos).sort((a, b) => b.ovr - a.ovr)
    if (s.pos === 'FB' && !at.length) continue
    for (let i = 0; i < s.n; i++) if (at[i]) { out.push({ pos: s.pos, player: at[i], core: !!s.core }); used.add(at[i].id) } else out.push({ pos: s.pos, player: null, core: !!s.core })
  }
  for (const st of out) {
    if (st.player) continue
    const sub = roster.filter(p => (FILL[st.pos] ?? []).includes(p.pos) && !used.has(p.id)).sort((a, b) => b.ovr - a.ovr)[0]
    if (sub) { st.player = sub; used.add(sub.id) }
  }
  return out
}
export const allSlots = [...OFFENSE, ...DEFENSE, ...SPECIAL]

export function rostersByTeam(players: Player[]) {
  const byTeam = new Map<string, Player[]>()
  for (const p of players) if (p.team) (byTeam.get(p.team) ?? byTeam.set(p.team, []).get(p.team)!).push(p)
  return byTeam
}

/** One team's starter average per position group (0 when a group is empty). */
export function groupAverages(roster: Player[]): Record<string, number> {
  const st = lineup(roster, allSlots).filter(s => s.core && s.player)
  return Object.fromEntries(Object.entries(POS_GROUPS).map(([g, poss]) => {
    const xs = st.filter(s => poss.includes(s.pos)).map(s => s.player!.ovr)
    return [g, xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0]
  }))
}

/** Every team's group averages, plus each team's best player per group. */
export function leagueStrength(players: Player[], teams: Team[]) {
  const byTeam = rostersByTeam(players)
  return teams.map(t => {
    const roster = byTeam.get(t.name) ?? []
    const best = Object.fromEntries(Object.entries(POS_GROUPS).map(([g, poss]) => [g, roster.filter(p => poss.includes(p.pos)).sort((a, b) => b.ovr - a.ovr)[0] ?? null]))
    return { team: t.name, g: groupAverages(roster), best: best as Record<string, Player | null> }
  })
}
