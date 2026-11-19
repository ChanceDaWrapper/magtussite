import type { Player } from './data'

/** build_data.usage_payload: each team's projected workload per player (s<N>/usage.json). */
export type UsagePick = { id: number; grp: string; slot: string; metric: string; share: number; basis: 'season' | 'returning' | 'slot'; perGame: number; reason: string; score: number }
export type UsageFile = { season: number; teams: Record<string, UsagePick[]> }

const UNIT: Record<string, string> = { dropbacks: 'dropbacks', touches: 'touches', targets: 'targets', impact: 'playmaking pts' }
export type Watch = { player: Player; note: string; detail: string; basis: UsagePick['basis'] | 'ovr' }

/** The players to watch on one team: who's projected to get the ball (the usage file), the best defender for
 *  balance, and OVR as the fallback when there's no usage file yet. */
export function watchList(usage: UsageFile | null | undefined, team: string, players: Map<number, Player> | Player[], n = 3): Watch[] {
  const get = (id: number) => (players instanceof Map ? players.get(id) : players.find(p => p.id === id))
  const picks = usage?.teams[team] ?? []
  if (picks.length) {
    const off = picks.filter(x => x.metric !== 'impact'), def = picks.filter(x => x.metric === 'impact')
    const chosen = [...off.slice(0, Math.max(1, n - 1)), ...def.slice(0, 1)]
    for (const x of picks) if (chosen.length < n && !chosen.includes(x)) chosen.push(x)
    return chosen.slice(0, n).flatMap(x => {
      const p = get(x.id)
      if (!p) return []
      const note = x.metric === 'impact' ? `${x.perGame.toFixed(1)} ${UNIT.impact}/g` : `~${Math.round(x.perGame)} ${UNIT[x.metric]}/g · ${x.slot}`
      return [{ player: p, note, detail: x.reason, basis: x.basis }]
    })
  }
  const roster = (players instanceof Map ? [...players.values()] : players).filter(p => p.team === team).sort((a, b) => b.ovr - a.ovr)
  return roster.slice(0, n).map(p => ({ player: p, note: `${p.ovr} OVR`, detail: 'Highest-rated on the roster', basis: 'ovr' as const }))
}
