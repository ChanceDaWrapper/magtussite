// What a trade value is about worth as a draft pick: "≈ late 2nd". The chart is the trade builder's, the one trade.json's
// picks and players.json's "tv" are on (No. 1 pick = 3000): Side Scripts core/pick_ledger.py _CHART, overall picks 1-224,
// the next draft at full value. Copied to pick_chart.json so the site doesn't fetch it; server/pickequiv.test.mjs
// fails if the copy drifts from the original.
import chart from './pick_chart.json'

const ORD = ['th', 'st', 'nd', 'rd', 'th', 'th', 'th', 'th']

/** The overall pick (1-based) whose chart value is nearest `value` (a tie goes to the earlier pick). */
function nearestOverall(value: number): number {
  let lo = 0, hi = chart.length - 1
  while (lo < hi) { const mid = (lo + hi) >> 1; if (chart[mid] > value) lo = mid + 1; else hi = mid }
  if (lo > 0 && Math.abs(chart[lo - 1] - value) <= Math.abs(chart[lo] - value)) lo--
  return lo + 1
}

/** "≈ early 1st" ... "≈ late 7th", "≈ the No. 1 pick", "≈ below a 7th" (under the last pick's value), "≈ not worth a
 *  pick" (0). Thirds of a round as the MC hint words them (server/trades.js mcPick): slots 1-10 early, 11-21 mid,
 *  22-32 late. */
export function pickEquiv(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return ''
  if (value <= 0) return '≈ not worth a pick'
  if (value < chart[chart.length - 1]) return '≈ below a 7th'
  const overall = nearestOverall(value)
  if (overall === 1) return '≈ the No. 1 pick'
  const rnd = Math.ceil(overall / 32), slot = overall - (rnd - 1) * 32
  return `≈ ${slot <= 10 ? 'early' : slot <= 21 ? 'mid' : 'late'} ${rnd}${ORD[rnd]}`
}
