import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Game, League, OddsWeek, Team } from '../lib/data'
import { isPlayed } from '../lib/derive'
import { buildModel, rollDice, simulate, type SimResult } from '../lib/whatif'
import { Card, Logo } from './ui'

// What a game does to both teams' playoff chances. Before kickoff: the odds now, with a win and with a loss.
// After: the season replayed from the start of that week twice, once with the real result and once flipped,
// so the swing is this game's alone (the week's other games are simulated the same way both times).
// The official odds before and after the week sit underneath when they were saved.

const SIMS = 3000
type Out = { base: SimResult | null; home: SimResult; away: SimResult }
const pc = (p: number) => (p >= 0.995 && p < 1 ? '>99%' : p > 0 && p < 0.005 ? '<1%' : `${Math.round(p * 100)}%`)
const sw = (d: number) => { const k = Math.round(d * 100); return `${k > 0 ? '+' : k < 0 ? '−' : '±'}${Math.abs(k)}` }

export default function OddsImpact({ g, league, teams, hist }: { g: Game; league: League; teams: Map<string, Team>; hist?: OddsWeek[] | null }) {
  const played = isPlayed(g)
  const [out, setOut] = useState<Out | null>(null)
  useEffect(() => {
    if (g.playoff) return
    const id = setTimeout(() => {
      const m = buildModel(league, played ? g.week : undefined)
      if (!m.games.some(x => x.id === g.id)) return
      const dice = rollDice(m, SIMS, g.id % 100000)
      setOut({ base: played ? null : simulate(m, new Map(), dice), home: simulate(m, new Map([[g.id, 'h']]), dice), away: simulate(m, new Map([[g.id, 'a']]), dice) })
    }, 30)
    return () => clearTimeout(id)
  }, [g, league, played])
  if (g.playoff) return null
  const before = hist?.find(w => w.week === g.week - 1), after = hist?.find(w => w.week === g.week)
  const homeWon = played && (g.hs ?? 0) > (g.as ?? 0)
  const metrics: [string, 'po' | 'div' | 'bye'][] = [['Playoffs', 'po'], ['Division', 'div'], ['No. 1 seed', 'bye']]

  const side = (name: string, isHome: boolean) => {
    const t = teams.get(name)!
    if (!out) return <div key={name} className="oi-team"><div className="oi-head"><Logo team={name} size={30} /><b>{name}</b></div><div className="muted">Simulating…</div></div>
    const win = (isHome ? out.home : out.away)[name], lose = (isHome ? out.away : out.home)[name]
    const now = out.base?.[name]
    const won = played ? (isHome ? homeWon : !homeWon) : null
    // the headline: whichever race this game moves most
    const [bigLabel, bigKey] = metrics.reduce((a, m) => (Math.abs(win[m[1]] - lose[m[1]]) > Math.abs(win[a[1]] - lose[a[1]]) ? m : a))
    const swing = win[bigKey] - lose[bigKey]
    return (
      <div key={name} className="oi-team" style={{ ['--tc' as string]: t.bright }}>
        <div className="oi-head">
          <Logo team={name} size={30} /><b>{name}</b>
          {played ? <span className={`pill ${won ? 'in' : 'out'}`}>{won ? 'Won' : 'Lost'}</span> : null}
          <span className="oi-swing num" title={`${bigLabel} odds with a win minus with a loss`}>{Math.round(swing * 100)}<small>pt swing · {bigLabel.toLowerCase()}</small></span>
        </div>
        {metrics.map(([label, k]) => {
          const w = win[k], l = lose[k], n = now?.[k]
          if (w < 0.005 && l < 0.005 && k !== 'po') return null
          return (
            <div key={k} className="oi-row">
              <span className="label">{label}</span>
              <div className="oi-track">
                <i className="oi-range" style={{ left: `${Math.min(w, l) * 100}%`, width: `${Math.abs(w - l) * 100}%` }} />
                <i className={`oi-dot lose ${played && !won ? 'real' : ''}`} style={{ left: `${l * 100}%` }} title={`With a loss: ${pc(l)}`} />
                {n !== undefined && <i className="oi-dot now" style={{ left: `${n * 100}%` }} title={`Now: ${pc(n)}`} />}
                <i className={`oi-dot win ${played && won ? 'real' : ''}`} style={{ left: `${w * 100}%` }} title={`With a win: ${pc(w)}`} />
              </div>
              <span className="num oi-vals"><span className="bad">{pc(l)}</span>{n !== undefined && <span className="muted"> · {pc(n)} · </span>}{n === undefined && <span className="muted"> → </span>}<span className="good">{pc(w)}</span></span>
            </div>
          )
        })}
        {played && before && after && before.teams[name] && after.teams[name] && (
          <div className="oi-official muted">
            Official playoff odds: {pc(before.teams[name].po)} before week {g.week} → <b style={{ color: 'var(--ink)' }}>{pc(after.teams[name].po)}</b> after ({sw(after.teams[name].po - before.teams[name].po)}, every week {g.week} result included)
          </div>
        )}
      </div>
    )
  }
  return (
    <Card className="section" title={played ? 'What this result was worth' : 'What’s at stake'}
      sub={played
        ? `The season replayed from the start of week ${g.week}, once with this result and once with it flipped · red = with a loss, green = with a win, the solid one happened`
        : 'Each team’s chances with a win (green) and a loss (red), white = now · from simulating the rest of the season'}
      right={!played ? <Link to={`/what-if`} className="label">What-If Machine →</Link> : undefined}>
      <div className="oi-grid">{side(g.away, false)}{side(g.home, true)}</div>
    </Card>
  )
}
