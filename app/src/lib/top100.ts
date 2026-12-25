import type { Player, Team } from './data'

/** m27/sN/top100.json: the league's end-of-year Top 100 for that season, typed in by hand. build_data.py writes its
 *  own files into the season folder one by one and never removes this one. A season without the file has no list. */
export type Top100File = { title: string; year: number; players: { rank: number; name: string; team: string }[] }

/** A line of the list, with its team and player in the season's data (left out when they can't be told). */
export type Top100Row = Top100File['players'][number] & { club?: Team; player?: Player }

/** Abbreviations a typed list may use that EA writes differently. */
const ABBR: Record<string, string> = { ARI: 'AZ' }

/** A name stripped down for matching: case, accents, punctuation, spaces and a closing Jr. / Sr. / II-V don't count. */
export function nameKey(name: string) {
  const words = name.normalize('NFD').toLowerCase().split(/[\s-]+/).map(w => w.replace(/[^a-z0-9]/g, '')).filter(Boolean)
  while (words.length > 2 && /^(jr|sr|ii|iii|iv|v)$/.test(words[words.length - 1])) words.pop()
  return words.join('')
}

/** Each line of the list matched by name: the player of that name on the listed team, else the only player of that
 *  name in the league (he may have moved since the list was made). */
export function matchTop100(list: Top100File['players'], players: Player[], teams: Team[]): Top100Row[] {
  const clubs = new Map(teams.map(t => [t.abbr, t]))
  const named = new Map<string, Player[]>()
  for (const p of players) {
    const k = nameKey(p.name)
    named.set(k, [...(named.get(k) ?? []), p])
  }
  return list.map(e => {
    const club = clubs.get(ABBR[e.team] ?? e.team)
    const same = named.get(nameKey(e.name)) ?? []
    return { ...e, club, player: same.find(p => p.team === club?.name) ?? (same.length === 1 ? same[0] : undefined) }
  })
}

/** The ranks in tiers, best first: a tier's color marks its rank numbers, and it heads its group when nothing is
 *  filtered out. */
export const TIERS = [
  { tier: 'gold', label: 'Top 10', from: 1, to: 10 },
  { tier: 'silver', label: '11–25', from: 11, to: 25 },
  { tier: 'bronze', label: '26–50', from: 26, to: 50 },
  { tier: 'plain', label: '51–100', from: 51, to: 100 },
]
export const rankTier = (rank: number) => (TIERS.find(t => rank <= t.to) ?? TIERS[TIERS.length - 1]).tier

/** The side of the ball a position plays on, which colors its chip. */
export function posSide(pos: string): 'off' | 'def' | 'st' {
  if (['LEDGE', 'REDGE', 'DT', 'MIKE', 'WILL', 'SAM', 'CB', 'FS', 'SS'].includes(pos)) return 'def'
  return ['K', 'P', 'LS'].includes(pos) ? 'st' : 'off'
}
