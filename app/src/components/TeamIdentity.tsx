import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Team } from '../lib/data'
import { GROUPS, METRICS, pctileLabel, type Identity, type Metric, type Side } from '../lib/identity'
import { ordinal } from '../lib/format'
import { Card, Logo, Tabs, slug } from './ui'
import { Tip, useWidth } from './charts'

// The identity wheel: one wedge per trait, as long as the team's percentile among all 32, grouped and colored
// by part of the game, with the logo in the hub. The three highest wedges are the team's "signature".

const groupOf = new Map(GROUPS.map(g => [g.key, g]))

function Wheel({ team, id, side, sig }: { team: Team; id: Identity; side: Side; sig: Set<string> }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const ms = METRICS.filter(m => m.side === side)
  const n = ms.length, step = (2 * Math.PI) / n
  const narrow = width < 520
  const R = Math.max(60, Math.min(narrow ? width / 2 - 62 : width / 2 - 110, 210))
  const pad = narrow ? 40 : 48
  const h = 2 * R + pad * 2 + 10
  const cx = width / 2, cy = R + pad + 4, r0 = R * 0.17
  const ang = (i: number) => -Math.PI / 2 + i * step
  const at = (a: number, r: number) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r] as const
  const wedge = (i: number, rIn: number, rOut: number, gap = 0.012) => {
    const a0 = ang(i) + gap, a1 = ang(i + 1) - gap
    const [x0, y0] = at(a0, rOut), [x1, y1] = at(a1, rOut), [x2, y2] = at(a1, rIn), [x3, y3] = at(a0, rIn)
    return `M${x0},${y0} A${rOut},${rOut} 0 0 1 ${x1},${y1} L${x2},${y2} A${rIn},${rIn} 0 0 0 ${x3},${y3} Z`
  }
  const len = (p: number | null) => r0 + (R - r0) * (0.1 + 0.9 * (p ?? 0))
  const st = ms.map(m => id.standing(team.name, m.key))
  const hv = hover !== null ? { m: ms[hover], s: st[hover] } : null
  return (
    <div className="chart idw" ref={ref} style={{ height: h }}>
      {width > 0 && (
        <svg width={width} height={h} role="img" aria-label={`${team.name} ${side === 'off' ? 'offensive' : 'defensive'} identity`}>
          {ms.map((m, i) => <path key={`bg${m.key}`} d={wedge(i, r0, R, 0.004)} fill={groupOf.get(m.group)!.color} opacity={0.07} />)}
          {[0.25, 0.5, 0.75].map(f => <circle key={f} cx={cx} cy={cy} r={len(f)} fill="none" className="gridline" strokeDasharray="3 4" />)}
          {ms.map((m, i) => {
            const g = groupOf.get(m.group)!
            const p = st[i].pctile
            return (
              <path key={m.key} d={wedge(i, r0, len(p))} fill={g.color} opacity={hover === null || hover === i ? 0.92 : 0.45}
                style={{ transition: 'opacity .15s' }} />
            )
          })}
          {/* group boundaries */}
          {GROUPS.filter(g => g.side === side).map(g => {
            const i = ms.findIndex(m => m.group === g.key)
            const [x, y] = at(ang(i), R + 4)
            return <line key={g.key} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--surface)" strokeWidth={2.5} />
          })}
          {ms.map((m, i) => {
            const mid = ang(i) + step / 2, p = st[i].pctile
            const r = len(p) > r0 + 46 ? len(p) - 14 : len(p) + 13
            const [x, y] = at(mid, r)
            const g = groupOf.get(m.group)!
            return (
              <g key={`c${m.key}`} pointerEvents="none">
                <rect x={x - 17} y={y - 9} width={34} height={18} rx={4} fill="var(--surface)" stroke={g.color} strokeWidth={1.2} />
                <text x={x} y={y} dy="0.34em" textAnchor="middle" style={{ fontSize: 10.5, fontWeight: 700, fill: 'var(--ink)' }}>{pctileLabel(p)}</text>
              </g>
            )
          })}
          {ms.map((m, i) => {
            const mid = ang(i) + step / 2
            const [x, y] = at(mid, R + (narrow ? 12 : 16))
            const c = Math.cos(mid)
            const anchor = Math.abs(c) < 0.2 ? 'middle' : c > 0 ? 'start' : 'end'
            const g = groupOf.get(m.group)!
            const on = sig.has(m.key)
            const label = narrow ? m.label.replace(' targets', '').replace('After the catch', 'YAC') : m.label
            const w = label.length * (narrow ? 5.6 : 6.4) + 14
            const bx = anchor === 'middle' ? x - w / 2 : anchor === 'start' ? x - 4 : x - w + 4
            return (
              <g key={`l${m.key}`}>
                {on && <rect x={bx} y={y - 10} width={w} height={20} rx={10} fill={g.color} opacity={0.16} />}
                <text x={anchor === 'middle' ? x : anchor === 'start' ? x + 3 : x - 3} y={y} dy="0.34em" textAnchor={anchor}
                  style={{ fontSize: narrow ? 10 : 11, fontWeight: 700, letterSpacing: '.03em', textTransform: 'uppercase', fill: on ? g.color : hover === i ? 'var(--ink)' : 'var(--ink-2)' }}>{label}</text>
              </g>
            )
          })}
          <circle cx={cx} cy={cy} r={r0 - 3} fill="var(--surface)" stroke="var(--border)" />
          <image href={`/${team.logo}`} x={cx - r0 * 0.62} y={cy - r0 * 0.62} width={r0 * 1.24} height={r0 * 1.24} />
          {ms.map((m, i) => <path key={`h${m.key}`} d={wedge(i, r0, R + 10, 0)} fill="transparent" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />)}
        </svg>
      )}
      {hv && (() => {
        const [x, y] = at(ang(hover!) + step / 2, len(hv.s.pctile))
        return (
          <Tip x={x} y={y} width={width}>
            <div className="tip-title">{hv.m.label}</div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4, maxWidth: 230 }}>{hv.m.note}</div>
            <div style={{ fontSize: 13 }}><b>{hv.s.v === null ? '—' : hv.m.fmt(hv.s.v)}</b> · {pctileLabel(hv.s.pctile)} percentile · {hv.s.rank ? `${ordinal(hv.s.rank)} of ${hv.s.n}` : '—'}</div>
          </Tip>
        )
      })()}
    </div>
  )
}

function ListView({ team, id, side }: { team: Team; id: Identity; side: Side }) {
  return (
    <div className="id-list">
      {GROUPS.filter(g => g.side === side).map(g => (
        <div key={g.key}>
          <div className="label id-group"><i style={{ background: g.color }} />{g.label}</div>
          {METRICS.filter(m => m.group === g.key).map(m => {
            const s = id.standing(team.name, m.key)
            return (
              <div key={m.key} className="id-row" title={m.note}>
                <span>{m.label}</span>
                <span className="num muted">{s.v === null ? '—' : m.fmt(s.v)}</span>
                <div className="pbar"><i style={{ width: `${Math.round((s.pctile ?? 0) * 100)}%`, background: g.color }} /><b style={{ left: '50%' }} /></div>
                <span className="num"><b>{pctileLabel(s.pctile)}</b></span>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function Chip({ m }: { m: Metric }) {
  const g = groupOf.get(m.group)!
  return <span className="id-chip" style={{ color: g.color, background: `color-mix(in srgb, ${g.color} 15%, transparent)` }}>{m.label}</span>
}

export default function TeamIdentity({ team, id, teams, title }: { team: Team; id: Identity; teams: Team[]; title?: string }) {
  const [side, setSide] = useState<Side>('off')
  const [view, setView] = useState<'chart' | 'list'>('chart')
  const ms = METRICS.filter(m => m.side === side)
  const top = ms.map(m => ({ m, s: id.standing(team.name, m.key) })).filter(x => x.s.pctile !== null)
    .sort((a, b) => b.s.pctile! - a.s.pctile!).slice(0, 3)
  const sig = new Set(top.map(x => x.m.key))
  const sims = id.similar(team.name, side)
  const known = new Set(teams.map(t => t.name))
  return (
    <Card title={title ?? 'Team identity'} className="id-card"
      sub={side === 'off' ? 'How this offense moves the ball and who gets it, as a percentile of all 32 teams' : 'How this defense covers, rushes and tackles, as a percentile of all 32 teams'}
      right={<Tabs value={side} onChange={setSide} options={[{ v: 'off', label: 'Offense' }, { v: 'def', label: 'Defense' }]} />}>
      <div className="id-wrap">
        <div className="id-main">
          <div className="id-legend">
            {GROUPS.filter(g => g.side === side).map(g => <span key={g.key}><i style={{ background: g.color }} />{g.label}</span>)}
            <span className="id-view"><Tabs value={view} onChange={setView} options={[{ v: 'chart', label: 'Chart' }, { v: 'list', label: 'List' }]} /></span>
          </div>
          {view === 'chart' ? <Wheel team={team} id={id} side={side} sig={sig} /> : <ListView team={team} id={id} side={side} />}
        </div>
        <div className="id-side">
          <h3 className="id-h">{side === 'off' ? 'Offensive' : 'Defensive'} signature</h3>
          <table className="t tight id-sig">
            <thead><tr><th>Trait</th><th className="r">Value</th><th className="r">%ile</th><th className="r">Rank</th></tr></thead>
            <tbody>
              {top.map(({ m, s }) => (
                <tr key={m.key} title={m.note}>
                  <td><Chip m={m} /></td>
                  <td className="r num">{s.v === null ? '—' : m.fmt(s.v)}</td>
                  <td className="r num strong" style={{ color: groupOf.get(m.group)!.color }}>{pctileLabel(s.pctile)}</td>
                  <td className="r"><span className="id-rank">{s.rank ? ordinal(s.rank) : '—'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
          <h3 className="id-h" style={{ marginTop: 18 }}>Most similar {side === 'off' ? 'offenses' : 'defenses'}</h3>
          <table className="t tight">
            <thead><tr><th>Team</th><th className="r" title="How closely their percentile profiles match">Similarity</th></tr></thead>
            <tbody>
              {sims.filter(x => known.has(x.team)).map(x => (
                <tr key={x.team}>
                  <td><Link to={`/teams/${slug(x.team)}`} className="id-team"><Logo team={x.team} size={22} />{x.team}</Link></td>
                  <td className="r num strong">{Math.round(x.sim * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="muted" style={{ fontSize: 12, marginTop: 12 }}>Built from box scores: what a team does and who does it, not how plays were called. Hover a wedge for what it measures.</div>
        </div>
      </div>
    </Card>
  )
}
