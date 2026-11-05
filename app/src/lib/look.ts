import type { RecordsFile, Team } from './data'

// Shared looks so every page reads the same: grades, team color washes, scorigami checks.

/** A report-card / pick grade's color: A's in the win blue, C's neutral, D-F in the loss red. */
export function gradeColor(g: string) {
  // Fixed mid-dark shades (white text reads on them in light and dark mode): blue for good, gray, red for bad.
  const L = g[0]
  if (L === 'A') return g === 'A+' ? '#184f95' : g === 'A' ? '#215fad' : '#2a70c4'
  if (L === 'B') return '#4a6f9c'
  if (L === 'C') return '#6c6a65'
  return L === 'D' ? '#a8504d' : '#c42b2b'
}
export const GRADE_ORDER = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F']
export const gradeRank = (g: string) => { const i = GRADE_ORDER.indexOf(g); return i < 0 ? 99 : i }

/** A team-colored background (dark enough for white text). */
export function teamWash(t: Team | undefined, angle = 135) {
  if (!t) return 'linear-gradient(135deg, #1b2131, #0b0e16)'
  return `linear-gradient(${angle}deg, color-mix(in srgb, ${t.color} 88%, #000) 0%, color-mix(in srgb, ${t.color} 55%, #05070f) 60%, color-mix(in srgb, ${t.color2} 45%, #05070f) 100%)`
}

// ---------- SCORIGAMI ----------
type G = RecordsFile['games'][number]
const edition = (m: string) => Number(/(\d+)/.exec(m ?? '')?.[1] ?? 0)

/** Every saved game in the order it was played (Madden edition, then season, then week). */
export function inOrder(games: G[]) {
  return games.map((g, i) => ({ g, i })).sort((a, b) =>
    edition(a.g.madden) - edition(b.g.madden) || a.g.year - b.g.year || a.g.week - b.g.week || a.i - b.i).map(x => x.g)
}

export type Verdict = { g: G; hi: number; lo: number; times: number; last: G | null; unique: number }

/** For every game of one season week: how many times its final score happened before it, and the latest. */
export function scorigamiWeek(games: G[], year: number, week: number): Verdict[] {
  const all = inOrder(games)
  const latest = Math.max(...all.map(g => edition(g.madden)))
  const seen = new Map<string, G[]>()
  const out: Verdict[] = []
  for (const g of all) {
    const hi = Math.max(g.hs, g.as), lo = Math.min(g.hs, g.as)
    const k = `${hi}-${lo}`
    if (edition(g.madden) === latest && g.year === year && g.week === week) {
      const before = seen.get(k) ?? []
      out.push({ g, hi, lo, times: before.length, last: before[before.length - 1] ?? null, unique: seen.size })
    }
    if (!seen.has(k)) seen.set(k, [])
    seen.get(k)!.push(g)
  }
  return out.sort((a, b) => a.times - b.times || b.hi + b.lo - (a.hi + a.lo))
}
