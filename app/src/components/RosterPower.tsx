import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Player } from '../lib/data'
import { pct, signed } from '../lib/format'
import { Card, DevPill, Logo, Tabs } from './ui'

// Roster power: what each team's starters are worth in points a game, using the ratings that have actually gone
// with winning in this league (roster_model.json, refit every build). Every group's starters are scored on a few
// key ratings, compared with the league, and multiplied by what that group has been worth.

export type RosterModel = {
  seasons: number[]; lambda: number
  fit: Record<'off' | 'def', { r2: number; holdout: number | null; ovrHoldout: number | null; sd: number }>
  groups: { key: string; pos: string[]; n: number; ratings: string[]; side: 'off' | 'def'; w: number }[]
}
export type GroupVal = { key: string; side: 'off' | 'def'; rating: number; z: number; pts: number; rank: number; starters: Player[]; next: Player | null; drop: number | null }
export type TeamVal = { team: string; groups: Record<string, GroupVal>; off: number; def: number; total: number; rank: number; offRank: number; defRank: number }

const COLORS: Record<string, string> = {
  QB: '#5b8def', RB: '#3fb6c9', WR: '#2a78d6', TE: '#7ba7ff', OL: '#1f5fb8',
  EDGE: '#e8763a', DT: '#c9542a', LB: '#eda100', CB: '#e34948', S: '#b03a6e',
}
const RATING_NAME: Record<string, string> = {
  throwAccShort: 'Short acc', throwAccMid: 'Mid acc', throwOnRun: 'On the run', throwUnderPressure: 'Under pressure', speed: 'Speed', accel: 'Accel',
  release: 'Release', routeRunShort: 'Short routes', catch: 'Catch', passBlock: 'Pass block', passBlockFinesse: 'PB finesse', passBlockPower: 'PB power',
  finesseMoves: 'Finesse moves', powerMoves: 'Power moves', strength: 'Strength', blockShed: 'Block shed', zoneCover: 'Zone', pursuit: 'Pursuit',
  manCover: 'Man', press: 'Press', changeOfDirection: 'COD',
}
const keyAvg = (p: Player, ratings: string[]) => ratings.reduce((a, k) => a + (p.ratings?.[k] ?? 50), 0) / ratings.length

export function valuate(players: Player[], model: RosterModel): Map<string, TeamVal> {
  const by = new Map<string, Player[]>()
  for (const p of players) if (p.team) (by.get(p.team) ?? by.set(p.team, []).get(p.team)!).push(p)
  const teams = [...by.keys()]
  const raw = new Map<string, Record<string, { rating: number; starters: Player[]; next: Player | null }>>()
  for (const t of teams) {
    const ro = by.get(t)!
    const g: Record<string, { rating: number; starters: Player[]; next: Player | null }> = {}
    for (const m of model.groups) {
      const at = ro.filter(p => m.pos.includes(p.pos)).sort((a, b) => b.ovr - a.ovr)
      const st = at.slice(0, m.n)
      g[m.key] = { rating: st.length ? st.reduce((a, p) => a + keyAvg(p, m.ratings), 0) / st.length : 50, starters: st, next: at[m.n] ?? null }
    }
    raw.set(t, g)
  }
  const out = new Map<string, TeamVal>()
  const stats = Object.fromEntries(model.groups.map(m => {
    const v = teams.map(t => raw.get(t)![m.key].rating)
    const mu = v.reduce((a, b) => a + b, 0) / v.length
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / v.length) || 1
    return [m.key, { mu, sd, sorted: [...v].sort((a, b) => b - a) }]
  }))
  for (const t of teams) {
    const groups: Record<string, GroupVal> = {}
    let off = 0, def = 0
    for (const m of model.groups) {
      const r = raw.get(t)![m.key], s = stats[m.key]
      const z = (r.rating - s.mu) / s.sd, pts = m.w * z
      const nextKey = r.next ? keyAvg(r.next, m.ratings) : null
      const worst = r.starters.length ? Math.min(...r.starters.map(p => keyAvg(p, m.ratings))) : null
      groups[m.key] = { key: m.key, side: m.side, rating: r.rating, z, pts, rank: 1 + s.sorted.filter(x => x > r.rating).length, starters: r.starters, next: r.next,
        drop: nextKey !== null && worst !== null ? nextKey - worst : null }
      if (m.side === 'off') off += pts; else def += pts
    }
    out.set(t, { team: t, groups, off, def, total: off + def, rank: 0, offRank: 0, defRank: 0 })
  }
  const all = [...out.values()]
  const rk = (get: (x: TeamVal) => number) => new Map([...all].sort((a, b) => get(b) - get(a)).map((x, i) => [x.team, i + 1]))
  const a = rk(x => x.total), o = rk(x => x.off), d = rk(x => x.def)
  for (const x of all) { x.rank = a.get(x.team)!; x.offRank = o.get(x.team)!; x.defRank = d.get(x.team)! }
  return out
}

// ---------- THE BOARD ----------
function Diverging({ v, model, scale, onHover }: { v: TeamVal; model: RosterModel; scale: number; onHover: (g: string | null) => void }) {
  // positives stack right of center, negatives left, in the model's group order
  let pos = 0, neg = 0
  const segs = model.groups.map(m => {
    const p = v.groups[m.key].pts
    const w = Math.abs(p) / scale * 50
    const left = p >= 0 ? 50 + pos : 50 - neg - w
    if (p >= 0) pos += w; else neg += w
    return { key: m.key, left, w, p }
  }).filter(s => s.w > 0.15)
  return (
    <div className="rp-bar">
      <b className="rp-mid" />
      {segs.map(s => (
        <i key={s.key} style={{ left: `${s.left}%`, width: `${s.w}%`, background: COLORS[s.key], opacity: s.p >= 0 ? 0.95 : 0.55 }}
          onPointerEnter={() => onHover(s.key)} onPointerLeave={() => onHover(null)} title={`${s.key} ${signed(s.p)} pts`} />
      ))}
    </div>
  )
}

function Detail({ v, other, model, all, onClose, setOther }: { v: TeamVal; other: TeamVal | null; model: RosterModel; all: TeamVal[]; onClose: () => void; setOther: (t: string) => void }) {
  return (
    <Card className="sticky-side rp-detail" title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={v.team} size={26} />{v.team}</span>}
      sub={`${signed(v.total)} pts a game vs an average roster · ${ordinalLite(v.rank)} of ${all.length}`}
      right={<button className="icon-btn" onClick={onClose} title="Close">×</button>}>
      <label className="rp-cmp"><span className="label">Compare</span>
        <select className="select" value={other?.team ?? ''} onChange={e => setOther(e.target.value)}>
          <option value="">Nobody</option>
          {all.filter(x => x.team !== v.team).sort((a, b) => a.team.localeCompare(b.team)).map(x => <option key={x.team} value={x.team}>{x.team}</option>)}
        </select>
      </label>
      <div className="rp-dhead"><span>Group</span><span>Rating</span><span>Pts</span>{other && <span><Logo team={other.team} size={16} /></span>}</div>
      {model.groups.map(m => {
        const g = v.groups[m.key], o = other?.groups[m.key]
        return (
          <details key={m.key} className="rp-group">
            <summary>
              <span><i style={{ background: COLORS[m.key] }} />{m.key}<small>{ordinalLite(g.rank)}</small></span>
              <span className="num">{g.rating.toFixed(1)}</span>
              <b className={`num ${g.pts >= 0 ? 'good' : 'bad'}`}>{signed(g.pts)}</b>
              {o && <b className={`num ${o.pts >= 0 ? 'good' : 'bad'}`}>{signed(o.pts)}</b>}
            </summary>
            <div className="rp-players">
              {g.starters.map(p => (
                <Link key={p.id} to={`/players/${p.id}`} className="rp-p">
                  <span>{p.pos} <b>{p.name}</b> <DevPill dev={p.dev} /></span>
                  <span className="num muted">{Math.round(keyAvg(p, m.ratings))} key · {p.ovr} ovr</span>
                </Link>
              ))}
              {g.next && <div className="rp-p next"><span>Next up: {g.next.pos} {g.next.name}</span><span className={`num ${g.drop !== null && g.drop < -8 ? 'bad' : 'muted'}`}>{g.drop === null ? '' : `${g.drop >= 0 ? '+' : '−'}${Math.abs(Math.round(g.drop))} vs worst starter`}</span></div>}
              <div className="muted" style={{ fontSize: 11.5 }}>Key ratings: {m.ratings.map(k => RATING_NAME[k] ?? k).join(', ')}</div>
            </div>
          </details>
        )
      })}
      <div className="rp-dfoot">
        <span>Offense <b className={v.off >= 0 ? 'good' : 'bad'}>{signed(v.off)}</b>{other && <> vs <b>{signed(other.off)}</b></>}</span>
        <span>Defense <b className={v.def >= 0 ? 'good' : 'bad'}>{signed(v.def)}</b>{other && <> vs <b>{signed(other.def)}</b></>}</span>
      </div>
    </Card>
  )
}
const ordinalLite = (k: number) => { const s = ['th', 'st', 'nd', 'rd'], v = k % 100; return k + (s[(v - 20) % 10] || s[v] || s[0]) }

export function WhatMatters({ model }: { model: RosterModel }) {
  const max = Math.max(...model.groups.map(g => g.w), 0.1)
  const f = model.fit
  return (
    <Card title="What wins in this league" sub={`Learned from ${model.seasons.join(' and ')}: points a game a group is worth when its starters are one standard deviation better than average on these ratings`}>
      <div className="rp-weights">
        {(['off', 'def'] as const).map(side => (
          <div key={side}>
            <div className="label" style={{ marginBottom: 6 }}>{side === 'off' ? 'Offense' : 'Defense'}</div>
            {model.groups.filter(g => g.side === side).sort((a, b) => b.w - a.w).map(g => (
              <div key={g.key} className="rp-w">
                <span><i style={{ background: COLORS[g.key] }} />{g.key}</span>
                <div className="rp-wbar"><i style={{ width: `${(g.w / max) * 100}%`, background: COLORS[g.key] }} /></div>
                <b className="num">{g.w ? `±${g.w.toFixed(1)}` : '~0'}</b>
                <small className="muted">{g.ratings.map(k => RATING_NAME[k] ?? k).join(' · ')}</small>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="rp-honest">
        <div><b>Defense:</b> these ratings explain <b>{pct(f.def.holdout ?? f.def.r2)}</b> of how good a defense was in a season the model didn’t see{f.def.ovrHoldout !== null ? <> (OVR alone: {pct(Math.max(0, f.def.ovrHoldout))})</> : null}.</div>
        <div><b>Offense:</b> only <b>{pct(Math.max(0, f.off.holdout ?? f.off.r2))}</b>{f.off.ovrHoldout !== null ? <> (OVR alone: {pct(Math.max(0, f.off.ovrHoldout))})</> : null}. In a league of human players, the offense is mostly whoever holds the controller. That’s why a QB’s ratings barely register here, while pass protection does.</div>
      </div>
    </Card>
  )
}

export default function RosterPower({ vals, model, was }: { vals: Map<string, TeamVal>; model: RosterModel; was: Map<string, TeamVal> | null }) {
  const [sort, setSort] = useState<'total' | 'off' | 'def'>('total')
  const [hover, setHover] = useState<{ team: string; g: string } | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  const [other, setOther] = useState<string>('')
  const all = useMemo(() => [...vals.values()], [vals])
  const rows = [...all].sort((a, b) => b[sort] - a[sort])
  const scale = Math.max(...all.map(v => Math.max(
    model.groups.reduce((s, m) => s + Math.max(0, v.groups[m.key].pts), 0),
    model.groups.reduce((s, m) => s + Math.max(0, -v.groups[m.key].pts), 0))), 1)
  const sel = pick ? vals.get(pick) : null
  return (
    <div className="grid" style={{ gridTemplateColumns: sel ? 'minmax(0, 1fr) 340px' : 'minmax(0, 1fr)', alignItems: 'start' }}>
      <Card title="Roster power" flush sub="Points a game each roster is worth vs an average one · bars split by position group (right = helps, left = hurts) · click a team for the breakdown"
        right={<Tabs value={sort} onChange={setSort} options={[{ v: 'total', label: 'Total' }, { v: 'off', label: 'Offense' }, { v: 'def', label: 'Defense' }]} />}>
        <div className="rp-legend">{model.groups.map(m => <span key={m.key}><i style={{ background: COLORS[m.key] }} />{m.key}</span>)}</div>
        <div className="rp-rows">
          {rows.map((v, i) => {
            const d = was?.get(v.team) ? v.total - was.get(v.team)!.total : null
            const hv = hover?.team === v.team ? v.groups[hover.g] : null
            return (
              <div key={v.team} className={`rp-row${pick === v.team ? ' on' : ''}`} onClick={() => setPick(pick === v.team ? null : v.team)}>
                <span className="rp-rk">{i + 1}</span>
                <span className="rp-team"><Logo team={v.team} size={22} /><b>{v.team}</b></span>
                <span className={`rp-tot num ${v[sort] >= 0 ? 'good' : 'bad'}`}>{signed(v[sort])}</span>
                <Diverging v={v} model={model} scale={scale} onHover={g => setHover(g ? { team: v.team, g } : null)} />
                <span className="rp-split num"><span className={v.off >= 0 ? 'good' : 'bad'}>{signed(v.off)}</span> / <span className={v.def >= 0 ? 'good' : 'bad'}>{signed(v.def)}</span></span>
                <span className={`rp-move num ${d === null ? 'muted' : d >= 0 ? 'good' : 'bad'}`} title="Change since last season">{d === null ? '' : `${d >= 0 ? '▲' : '▼'}${Math.abs(d).toFixed(1)}`}</span>
                {hv && <span className="rp-hover"><b>{hv.key}</b> {signed(hv.pts)} pts · rating {hv.rating.toFixed(1)} · {ordinalLite(hv.rank)}</span>}
              </div>
            )
          })}
        </div>
        <div className="legend" style={{ padding: '6px 16px 14px' }}>
          <span className="item">Off / Def columns split the total</span><span className="item">▲▼ change since last season’s rosters</span>
        </div>
      </Card>
      {sel && <Detail v={sel} other={other ? vals.get(other) ?? null : null} model={model} all={all} onClose={() => setPick(null)} setOther={setOther} />}
    </div>
  )
}
