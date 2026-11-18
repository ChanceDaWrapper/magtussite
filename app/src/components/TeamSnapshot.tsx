import { Link } from 'react-router-dom'
import type { DrivesFile, Game, OddsNowTeam, Team } from '../lib/data'
import { recStr, type TeamRecord } from '../lib/derive'
import { aggregate, driveRows } from '../lib/drives'
import { ordinal, pct } from '../lib/format'
import { Card, Logo, slug } from './ui'

// The at-a-glance card under the hero: playoff chances as a gauge with the next game under it, and the offense
// and defense on four numbers each, every bar placed between the league's worst and best with a tick at the
// league average and the rank beside it.

type Bar = { label: string; v: number | null; all: number[]; high: boolean; fmt: (v: number) => string }

function Gauge({ live, color }: { live: OddsNowTeam; color: string }) {
  const rings = [
    { label: 'Playoffs', p: live.po, lock: live.lock.playoffs, op: 1 },
    { label: 'Division title', p: live.div, lock: live.lock.division, op: 0.62 },
    { label: '#1 seed', p: live.seeds?.[0] ?? 0, lock: undefined, op: 0.34 },
  ]
  const W = 168, cx = W / 2, cy = 84
  const arc = (r: number, p: number) => {
    const a0 = Math.PI, a1 = Math.PI + Math.PI * Math.max(0.001, Math.min(1, p))
    const x0 = cx + r * Math.cos(a0), y0 = cy + r * Math.sin(a0), x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1)
    return `M${x0},${y0} A${r},${r} 0 ${p > 1 ? 1 : 0} 1 ${x1},${y1}`
  }
  return (
    <div className="snap-gauge">
      <svg width={W} height={cy + 8} viewBox={`0 0 ${W} ${cy + 8}`} role="img" aria-label={`Playoff chance ${pct(live.po)}`}>
        {rings.map((r, i) => {
          const rad = 74 - i * 15
          return (
            <g key={r.label}>
              <path d={arc(rad, 1)} fill="none" stroke="var(--surface-3)" strokeWidth={10} strokeLinecap="round" />
              {r.p > 0.004 && <path d={arc(rad, r.p)} fill="none" stroke={color} strokeOpacity={r.op} strokeWidth={10} strokeLinecap="round" />}
            </g>
          )
        })}
        <text x={cx} y={cy - 4} textAnchor="middle" style={{ fontFamily: 'Anton, sans-serif', fontSize: 26, fill: 'var(--ink)' }}>{pct(live.po, live.lock.playoffs)}</text>
      </svg>
      <div className="snap-rings">
        {rings.map(r => (
          <div key={r.label}><i style={{ background: color, opacity: r.op }} /><span>{r.label}</span><b>{pct(r.p, r.lock)}</b></div>
        ))}
      </div>
    </div>
  )
}

function Bars({ title, bars, color }: { title: string; bars: Bar[]; color: string }) {
  return (
    <div className="snap-unit">
      <div className="snap-unit-h">{title}</div>
      {bars.map(b => {
        const all = b.all.filter(x => isFinite(x))
        if (b.v === null || !all.length) return <div key={b.label} className="snap-bar"><span>{b.label}</span><div /><b>—</b><em /></div>
        const lo = Math.min(...all), hi = Math.max(...all), span = hi - lo || 1
        const pos = (x: number) => (b.high ? (x - lo) / span : (hi - x) / span)
        const avg = all.reduce((a, x) => a + x, 0) / all.length
        const rank = 1 + all.filter(x => (b.high ? x > b.v! : x < b.v!)).length
        const tone = rank <= 8 ? 'good' : rank >= 25 ? 'bad' : ''
        return (
          <div key={b.label} className="snap-bar">
            <span>{b.label}</span>
            <div className="snap-track"><i style={{ width: `${Math.max(4, pos(b.v) * 100)}%`, background: color }} /><b style={{ left: `${pos(avg) * 100}%` }} title={`League average ${b.fmt(avg)}`} /></div>
            <b className="num">{b.fmt(b.v)}</b>
            <em className={tone}>{ordinal(rank)}</em>
          </div>
        )
      })}
    </div>
  )
}

export default function TeamSnapshot({ team, teams, rec, recs, live, next, drives, seed, label }: {
  team: Team; teams: Team[]; rec: TeamRecord; recs: Map<string, TeamRecord>; live: OddsNowTeam | null; next: Game | undefined; drives: DrivesFile | null; seed: string | null; label?: string
}) {
  const played = rec.gp > 0
  const rows = driveRows(drives).filter(r => r.week === null || r.week <= 18)
  const off = aggregate(rows, 'off'), def = aggregate(rows, 'def')
  const names = teams.map(t => t.name)
  const reg = (t: string) => (recs.get(t)?.games ?? []).filter(g => !g.playoff)
  const per = (t: string, f: (g: { pf: number; pa: number }) => number) => { const g = reg(t); return g.length ? g.reduce((a, x) => a + f(x), 0) / g.length : NaN }
  const gpOf = (t: string) => Math.max(1, reg(t).length)
  const tm = new Map(teams.map(t => [t.name, t]))
  const ppd = (m: typeof off, t: string) => { const a = m.get(t); return a?.drives ? a.points / a.drives : NaN }
  const ypp = (m: typeof off, t: string) => { const a = m.get(t); return a?.plays ? a.yards / a.plays : NaN }
  const val = (x: number) => (isFinite(x) ? x : null)
  const offense: Bar[] = [
    { label: 'Points / drive', v: val(ppd(off, team.name)), all: names.map(t => ppd(off, t)), high: true, fmt: v => v.toFixed(2) },
    { label: 'Points / game', v: val(per(team.name, g => g.pf)), all: names.map(t => per(t, g => g.pf)), high: true, fmt: v => v.toFixed(1) },
    { label: 'Yards / game', v: val(team.offYds / gpOf(team.name)), all: names.map(t => (tm.get(t)?.offYds ?? NaN) / gpOf(t)), high: true, fmt: v => v.toFixed(1) },
    { label: 'Yards / play', v: val(ypp(off, team.name)), all: names.map(t => ypp(off, t)), high: true, fmt: v => v.toFixed(2) },
  ]
  const defense: Bar[] = [
    { label: 'Opp points / drive', v: val(ppd(def, team.name)), all: names.map(t => ppd(def, t)), high: false, fmt: v => v.toFixed(2) },
    { label: 'Opp points / game', v: val(per(team.name, g => g.pa)), all: names.map(t => per(t, g => g.pa)), high: false, fmt: v => v.toFixed(1) },
    { label: 'Opp yards / game', v: val(team.defYds / gpOf(team.name)), all: names.map(t => (tm.get(t)?.defYds ?? NaN) / gpOf(t)), high: false, fmt: v => v.toFixed(1) },
    { label: 'Opp yards / play', v: val(ypp(def, team.name)), all: names.map(t => ypp(def, t)), high: false, fmt: v => v.toFixed(2) },
  ]
  const home = next ? next.home === team.name : false
  const opp = next ? (home ? next.away : next.home) : null
  const wp = next?.line ? (home ? next.line.hwp : 1 - next.line.hwp) : null
  return (
    <Card className="snap">
      <div className="snap-wrap">
        <div className="snap-left">
          <div className="snap-h">{live ? 'Playoff probability' : 'Season result'}</div>
          {live ? <Gauge live={live} color={team.bright} /> : (
            <div className="snap-result">
              <div className="snap-done">{seed ?? '—'}</div>
              <div className="muted">{recStr(rec)} in the regular season</div>
              {rec.games.filter(g => g.playoff).length > 0 && (
                <div className="snap-po">{rec.games.filter(g => g.playoff).map(g => (
                  <Link key={g.id} to={`/games/${g.id}`} className={g.res === 'W' ? 'good' : 'bad'}>{g.label}: {g.res} {g.pf}–{g.pa} {g.home ? 'vs' : '@'} <Logo team={g.opp} size={16} /></Link>
                ))}</div>
              )}
            </div>
          )}
          <div className="snap-next">
            <span className="label">{next ? `Next · ${next.label}` : 'Next'}</span>
            {next && opp ? (
              <Link to={`/teams/${slug(opp)}`} className="snap-opp"><small className="muted">{home ? 'vs' : '@'}</small><Logo team={opp} size={22} /><b>{opp}</b>
                {wp !== null && <span className="muted">{pct(wp)} to win</span>}</Link>
            ) : <span className="muted">{live ? 'Bye' : 'Season over'}</span>}
          </div>
        </div>
        {played ? (
          <div className="snap-right">
            <Bars title={label ? `${label} offense` : 'Offense'} bars={offense} color={team.bright} />
            <Bars title={label ? `${label} defense` : 'Defense'} bars={defense} color={team.bright} />
          </div>
        ) : (
          <div className="snap-right snap-empty muted">Offense and defense numbers start after week 1. Every bar sits between the league’s worst and best, with a tick at the league average.</div>
        )}
      </div>
    </Card>
  )
}
