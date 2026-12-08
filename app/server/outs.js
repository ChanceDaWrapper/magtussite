// Who is out (their team plays as a CPU team), and the fixed odds a CPU side gets.
//
// The bot saves its out list as the "activity_outs" document, id "current" (Magtus Bot: bot/site_outs.py):
//   { outs: [{ team, since_week, return_week }], at }     return_week null: out until an admin marks them in
// It has no Discord ids or names, and this file only ever lets those three fields through.
//
// Odds. The league's model gives every game a win chance (league.json: game.line.hwp). Where one side is a CPU team
// that week (no owner, or out and not back yet) the model is replaced by a fixed rule: a person against a CPU is
// 90% / 10%, CPU against CPU is 50 / 50. Person against person keeps the model's number.

export const HUMAN_VS_CPU = 0.9
export const CPU_VS_HUMAN = 0.1

/** The bot's document as a clean list: [{ team, since, back }]. Anything malformed is dropped, never thrown. */
export function outsView(doc) {
  const rows = doc && Array.isArray(doc.outs) ? doc.outs : []
  const week = n => (Number.isInteger(n) && n >= 1 && n <= 18 ? n : null)
  const seen = new Set()
  const out = []
  for (const r of rows) {
    const team = r && typeof r.team === 'string' ? r.team.trim() : ''
    if (!team || seen.has(team)) continue
    seen.add(team)
    out.push({ team, since: week(r.since_week), back: week(r.return_week) })
  }
  return out
}

/** Is this team a CPU team in `week` (1-based)? No owner, or out until a week after this one (or until marked in). */
export function cpuThatWeek(team, week, owners, outs) {
  if (!owners[team]) return true
  const o = outs.find(x => x.team === team)
  return !!o && (o.back === null || week < o.back)
}

/** The home team's win chance when a side is a CPU team that week, or null when the model's number stands. */
export function fixedHwp(home, away, week, owners, outs) {
  const h = cpuThatWeek(home, week, owners, outs), a = cpuThatWeek(away, week, owners, outs)
  if (h && a) return 0.5
  if (h) return CPU_VS_HUMAN
  if (a) return HUMAN_VS_CPU
  return null
}

/** league.json with the fixed odds on every game still to play (spread and scores stay the model's). Returns the same
 *  object, changed. Games already played keep the line they were played under. */
export function applyCpuOdds(league, outs) {
  const owners = Object.fromEntries((league.teams || []).map(t => [t.name, t.owner || '']))
  for (const g of league.games || []) {
    if (g.status !== 'upcoming' || !g.line) continue
    const p = fixedHwp(g.home, g.away, g.week, owners, outs)
    if (p !== null) g.line = { ...g.line, hwp: p, cpu: true }
  }
  return league
}

/** What to show next to a team that is out: "CPU until Wk 10", or "CPU" with no return week. Null: not out. */
export function outLabel(team, outs) {
  const o = outs.find(x => x.team === team)
  return o ? (o.back ? `CPU until Wk ${o.back}` : 'CPU') : null
}
