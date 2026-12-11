// What a trade value is about worth as a draft pick: "≈ late 2nd". The chart is trade-values.json's
// "pick_online_by_overall" (the scale players.json "tv" is on, No. 1 pick = 3000), copied to pick_chart.json so the
// site doesn't fetch it; server/pickequiv.test.mjs fails if the copy drifts from the original.
import chart from './pick_chart.json'

const ORD = ['th', 'st', 'nd', 'rd', 'th', 'th', 'th', 'th']

/** The overall pick (1-based) whose chart value is nearest `value`; past 224 means below the last 7th-round pick. */
function nearestOverall(value: number): number {
  let lo = 0, hi = chart.length - 1
  while (lo < hi) { const mid = (lo + hi) >> 1; if (chart[mid] > value) lo = mid + 1; else hi = mid }
  if (lo > 0 && Math.abs(chart[lo - 1] - value) <= Math.abs(chart[lo] - value)) lo--
  return lo + 1
}

/** "≈ early 1st" ... "≈ late 7th", "≈ the No. 1 pick", "≈ below a 7th", "≈ not worth a pick" (value 0). Thirds of a
 *  round as the MC hint words them (server/trades.js mcPick): slots 1-10 early, 11-21 mid, 22-32 late. */
export function pickEquiv(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return ''
  if (value <= 0) return '≈ not worth a pick'
  const overall = nearestOverall(value)
  if (overall === 1) return '≈ the No. 1 pick'
  if (overall > 224) return '≈ below a 7th'
  const rnd = Math.ceil(overall / 32), slot = overall - (rnd - 1) * 32
  return `≈ ${slot <= 10 ? 'early' : slot <= 21 ? 'mid' : 'late'} ${rnd}${ORD[rnd]}`
}
