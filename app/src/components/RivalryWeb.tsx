import { useMemo, useState } from 'react'
import type { Team } from '../lib/data'
import { OwnerLink } from './ui'

// Every owner-vs-owner series as a web: owners around a circle, a curve for each pair that has played,
// thicker the more they've met. Pick an owner and their curves turn green (they lead), red (they trail)
// or grey (tied); everyone else's fade back.

export type WebOwner = { owner: string; w: number; l: number; vs: Map<string, [number, number]> }

export default function RivalryWeb({ owners, current, teams, selected, onPick }: {
  owners: WebOwner[]; current: Map<string, string>; teams: Map<string, Team>; selected: string | null; onPick: (o: string) => void
}) {
  const [hover, setHover] = useState<string | null>(null)
  const focus = hover ?? selected
  const nodes = useMemo(() => {
    const list = owners.filter(o => [...o.vs.values()].some(([a, b]) => a + b > 0))
    // group by current conference, then by win %, so neighbours on the circle are comparable
    const confOf = (o: WebOwner) => teams.get(current.get(o.owner) ?? '')?.conf ?? 'ZZZ'
    return list.sort((a, b) => confOf(a).localeCompare(confOf(b)) || (b.w / Math.max(1, b.w + b.l)) - (a.w / Math.max(1, a.w + a.l)))
  }, [owners, current, teams])
  const S = 640, C = S / 2, R = S / 2 - 92
  const pos = new Map(nodes.map((o, i) => { const t = -Math.PI / 2 + (2 * Math.PI * i) / nodes.length; return [o.owner, { x: C + R * Math.cos(t), y: C + R * Math.sin(t), t }] }))
  const edges = useMemo(() => {
    const out: { a: string; b: string; aw: number; bw: number }[] = []
    const names = new Set(nodes.map(n => n.owner))
    for (const o of nodes) for (const [them, [w, l]] of o.vs) if (names.has(them) && o.owner < them && w + l > 0) out.push({ a: o.owner, b: them, aw: w, bw: l })
    return out
  }, [nodes])
  const maxN = Math.max(1, ...edges.map(e => e.aw + e.bw))
  const on = (e: { a: string; b: string }) => !!focus && (e.a === focus || e.b === focus)
  const ordered = [...edges].sort((x, y) => Number(on(x)) - Number(on(y)))
  const me = nodes.find(n => n.owner === focus)
  const series = me ? [...me.vs.entries()].filter(([o, [w, l]]) => pos.has(o) && w + l > 0) : []
  const most = [...series].sort((a, b) => (b[1][0] + b[1][1]) - (a[1][0] + a[1][1]))[0]
  const owns = series.filter(([, [w, l]]) => w + l >= 2 && w > l).sort((a, b) => (b[1][0] - b[1][1]) - (a[1][0] - a[1][1]))[0]
  const nemesis = series.filter(([, [w, l]]) => w + l >= 2 && l > w).sort((a, b) => (b[1][1] - b[1][0]) - (a[1][1] - a[1][0]))[0]
  const tot = series.reduce((a, [, [w, l]]) => [a[0] + w, a[1] + l], [0, 0])

  return (
    <div className="web-wrap">
      <svg viewBox={`0 0 ${S} ${S}`} className="web-svg" role="img" aria-label="Owner head-to-head web" onMouseLeave={() => setHover(null)}>
        {ordered.map(e => {
          const p = pos.get(e.a)!, q = pos.get(e.b)!, n = e.aw + e.bw, act = on(e)
          let stroke = 'var(--axis)'
          if (act) { const mine = e.a === focus ? e.aw : e.bw, theirs = n - mine; stroke = mine > theirs ? 'var(--good)' : mine < theirs ? 'var(--bad)' : 'var(--muted)' }
          // pull each curve toward the centre, less for neighbours so short chords stay short
          const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2, k = 0.55
          return <path key={`${e.a}|${e.b}`} d={`M${p.x} ${p.y} Q${mx + (C - mx) * k} ${my + (C - my) * k} ${q.x} ${q.y}`} fill="none" stroke={stroke}
            strokeWidth={0.8 + (n / maxN) * 6} strokeOpacity={focus ? (act ? 0.95 : 0.12) : 0.35} strokeLinecap="round" />
        })}
        {nodes.map(o => {
          const p = pos.get(o.owner)!, team = teams.get(current.get(o.owner) ?? ''), isF = o.owner === focus, isSel = o.owner === selected
          const cos = Math.cos(p.t), sin = Math.sin(p.t), lx = p.x + cos * 18, ly = p.y + sin * 18 + 4
          const anchor = cos > 0.25 ? 'start' : cos < -0.25 ? 'end' : 'middle'
          const faded = focus && !isF && !me?.vs.has(o.owner)
          return (
            <g key={o.owner} className="web-node" tabIndex={0} role="button" aria-label={`${o.owner}, ${o.w}-${o.l}`} aria-pressed={isSel}
              onMouseEnter={() => setHover(o.owner)} onFocus={() => setHover(o.owner)} onBlur={() => setHover(null)}
              onClick={() => onPick(o.owner)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(o.owner) } }} opacity={faded ? 0.35 : 1}>
              <circle cx={p.x} cy={p.y} r={isF ? 11 : 7.5} fill={team?.bright ?? 'var(--muted)'} stroke={isSel ? 'var(--ink)' : 'var(--surface)'} strokeWidth={isSel ? 3 : 2} />
              <text x={lx} y={sin > 0.9 ? ly + 6 : sin < -0.9 ? ly - 8 : ly} textAnchor={anchor} className={`web-label ${isF ? 'on' : ''}`}>{o.owner.length > 14 ? `${o.owner.slice(0, 13)}…` : o.owner}</text>
            </g>
          )
        })}
      </svg>
      <div className="web-side">
        {me ? <>
          <div className="label">{hover && hover !== selected ? 'Hovering' : 'Selected'}</div>
          <div className="web-name display"><OwnerLink name={me.owner} /></div>
          <div className="muted num">{tot[0]}-{tot[1]} against other owners · {series.length} different opponents</div>
          <div className="web-facts">
            {most && <div><span className="label">Most played</span><b>{most[0]}</b><span className="num">{most[1][0]}-{most[1][1]}</span></div>}
            {owns && <div><span className="label">Owns</span><b>{owns[0]}</b><span className="num good">{owns[1][0]}-{owns[1][1]}</span></div>}
            {nemesis && <div><span className="label">Nemesis</span><b>{nemesis[0]}</b><span className="num bad">{nemesis[1][0]}-{nemesis[1][1]}</span></div>}
          </div>
        </> : <div className="muted">Hover or tap an owner to light up their rivalries.</div>}
        <div className="web-legend">
          <span><i style={{ background: 'var(--good)' }} />Leads the series</span>
          <span><i style={{ background: 'var(--bad)' }} />Trails</span>
          <span><i style={{ background: 'var(--muted)' }} />Tied</span>
          <span className="muted">Thicker = more games</span>
        </div>
      </div>
    </div>
  )
}
