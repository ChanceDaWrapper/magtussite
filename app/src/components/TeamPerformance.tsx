import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { scaleLinear } from 'd3-scale'
import type { DrivesFile, Team } from '../lib/data'
import type { TeamGame, TeamRecord } from '../lib/derive'
import { driveRows } from '../lib/drives'
import { recStr } from '../lib/derive'
import { Card, Logo, Tabs } from './ui'
import { Tip, useWidth } from './charts'

// Week by week: one bar per game for the chosen measure, our pregame expectation drawn behind it as a dashed
// box (from the game line), the league average as a dashed rule, and the schedule underneath.

type Key = 'diff' | 'pf' | 'pa' | 'score' | 'ypp'
type Col = { week: number; label: string; opp: string | null; home: boolean; game: TeamGame | null; upcoming: boolean; bye: boolean; id: number | null }

const signedInt = (v: number) => (v > 0 ? `+${Math.round(v)}` : v < 0 ? `−${Math.round(-v)}` : '0')
const SPEC: Record<Key, { label: string; desc: string; fmt: (v: number) => string; good: 1 | -1; zero: boolean; exp: string | null }> = {
  diff: { label: 'Point differential', desc: 'Points scored minus points allowed. The dashed box is the margin our line expected going in, so a bar that clears its box beat expectations.', fmt: signedInt, good: 1, zero: true, exp: 'Our line' },
  pf: { label: 'Points scored', desc: 'Points the offense (and everyone else) put up, against the score our model projected before kickoff.', fmt: v => String(Math.round(v)), good: 1, zero: false, exp: 'Projected' },
  pa: { label: 'Points allowed', desc: 'Points given up, against the score our model projected the opponent to put up. Shorter is better.', fmt: v => String(Math.round(v)), good: -1, zero: false, exp: 'Projected' },
  score: { label: 'Scoring drives', desc: 'Share of offensive drives that ended in a touchdown or field goal: the closest box-score stand-in for success rate.', fmt: v => `${Math.round(v * 100)}%`, good: 1, zero: false, exp: null },
  ypp: { label: 'Yards per play', desc: 'Offensive yards per play (passes, sacks and runs): how efficiently the offense moved, whatever the score.', fmt: v => v.toFixed(1), good: 1, zero: false, exp: null },
}

export default function TeamPerformance({ team, rec, recs, drives, title }: { team: Team; rec: TeamRecord; recs: Map<string, TeamRecord>; drives: DrivesFile | null; title?: string }) {
  const nav = useNavigate()
  const [key, setKey] = useState<Key>('diff')
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const exact = !!drives?.exact
  const drv = useMemo(() => driveRows(exact ? drives : null), [drives, exact])

  const cols: Col[] = useMemo(() => {
    const out: Col[] = []
    const reg = rec.games.filter(g => !g.playoff)
    for (let w = 1; w <= 18; w++) {
      const g = reg.find(x => x.week === w)
      const u = rec.upcoming.find(x => x.week === w && !x.playoff)
      if (g) out.push({ week: w, label: String(w), opp: g.opp, home: g.home, game: g, upcoming: false, bye: false, id: g.id })
      else if (u) out.push({ week: w, label: String(w), opp: u.home === team.name ? u.away : u.home, home: u.home === team.name, game: null, upcoming: true, bye: false, id: u.id })
      else out.push({ week: w, label: String(w), opp: null, home: false, game: null, upcoming: false, bye: true, id: null })
    }
    for (const g of rec.games.filter(x => x.playoff)) out.push({ week: g.week, label: g.label.slice(0, 3).toUpperCase(), opp: g.opp, home: g.home, game: g, upcoming: false, bye: false, id: g.id })
    return out
  }, [rec, team.name])

  const drvFor = (week: number, t: string) => drv.find(r => r.week === week && r.team === t)
  const value = (c: Col, k: Key = key): number | null => {
    const g = c.game
    if (!g) return null
    if (k === 'diff') return g.pf - g.pa
    if (k === 'pf') return g.pf
    if (k === 'pa') return g.pa
    const d = drvFor(c.week, team.name)
    if (!d) return null
    if (k === 'score') return d.drives ? (d.td + d.fgm) / d.drives : null
    return d.plays ? d.yards / d.plays : null
  }
  const expected = (c: Col, k: Key = key): number | null => {
    const l = c.game?.line
    if (!l || !c.game) return null
    const mine = c.game.home ? l.hp : l.ap, theirs = c.game.home ? l.ap : l.hp
    if (k === 'diff') return c.game.spreadFor ?? mine - theirs
    if (k === 'pf') return mine
    if (k === 'pa') return theirs
    return null
  }
  // league average for the rule: every team's regular-season games
  const league = useMemo(() => {
    const games = [...recs.values()].flatMap(r => r.games.filter(g => !g.playoff))
    const ppg = games.length ? games.reduce((a, g) => a + g.pf, 0) / games.length : 0
    const tot = drv.filter(r => r.week <= 18).reduce((a, r) => ({ d: a.d + (r.drives || 0), s: a.s + (r.td || 0) + (r.fgm || 0), y: a.y + (r.yards || 0), p: a.p + (r.plays || 0) }), { d: 0, s: 0, y: 0, p: 0 })
    return { diff: 0, pf: ppg, pa: ppg, score: tot.d ? tot.s / tot.d : null, ypp: tot.p ? tot.y / tot.p : null } as Record<Key, number | null>
  }, [recs, drv])

  const spec = SPEC[key]
  const tabs = (Object.keys(SPEC) as Key[]).filter(k => exact || (k !== 'score' && k !== 'ypp')).map(k => ({ v: k, label: SPEC[k].label }))
  const played = cols.filter(c => c.game && value(c) !== null)
  const vals = played.map(c => value(c)!)
  const exps = played.map(c => expected(c)).filter((x): x is number => x !== null)

  // geometry
  const ml = 46, mr = 6, h = 250, mt = 14, mb = 10
  const n = cols.length
  const iw = Math.max(10, width - ml - mr), cw = iw / n
  const hi = Math.max(...vals, ...exps, league[key] ?? 0, key === 'score' ? 0.5 : key === 'ypp' ? 6 : 14)
  const lo = spec.zero ? Math.min(...vals, ...exps, -14) : 0
  const ys = scaleLinear().domain(spec.zero ? [lo * 1.08, hi * 1.08] : [0, hi * 1.08]).range([h - mb, mt]).nice()
  const ticks = ys.ticks(6)
  const firstUp = cols.findIndex(c => c.upcoming)
  const avgLine = league[key]
  const color = (v: number) => {
    if (key === 'diff') return v > 0 ? 'var(--win)' : v < 0 ? 'var(--loss)' : 'var(--axis)'
    const a = avgLine ?? 0
    return spec.good * (v - a) >= 0 ? 'var(--win)' : 'var(--loss)'
  }

  // summary
  const best = played.length ? played.reduce((a, c) => (spec.good * value(c)! > spec.good * value(a)! ? c : a)) : null
  const worst = played.length ? played.reduce((a, c) => (spec.good * value(c)! < spec.good * value(a)! ? c : a)) : null
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
  const last4 = mean(vals.slice(-4)), season = mean(vals)
  const vsExp = mean(played.map(c => { const e = expected(c); return e === null ? null : spec.good * (value(c)! - e) }).filter((x): x is number => x !== null))
  const fmtAvg = (v: number | null) => (v === null ? '—' : key === 'score' ? `${Math.round(v * 100)}%` : key === 'ypp' ? v.toFixed(2) : key === 'diff' ? (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1).replace('-', '−')) : v.toFixed(1))

  const hc = hover !== null ? cols[hover] : null
  return (
    <Card title={title ?? 'Team performance'} className="perf-card" right={<Tabs value={key} onChange={setKey} options={tabs} />}>
      <p className="perf-desc"><b>{spec.label}</b> {spec.desc.charAt(0).toLowerCase() + spec.desc.slice(1)}</p>
      <div className="perf-legend">
        <span><i className="sw" style={{ background: 'var(--win)' }} /><i className="sw" style={{ background: 'var(--loss)' }} />{spec.label}</span>
        {spec.exp && <span><i className="sw dash" />{spec.exp}</span>}
        {!spec.zero && avgLine !== null && <span><i className="sw rule" />League avg {fmtAvg(avgLine)}</span>}
      </div>
      <div className="perf-scroll">
        <div className="perf-inner">
          <div className="chart" ref={ref} style={{ height: h }}>
            {width > 0 && (
              <svg width={width} height={h}>
                {firstUp >= 0 && <rect x={ml + firstUp * cw} y={mt - 6} width={(n - firstUp) * cw} height={h - mt - mb + 6} fill="var(--surface-2)" rx={6} />}
                {ticks.map(t => (
                  <g key={t}>
                    <line className="gridline" x1={ml} x2={ml + iw} y1={ys(t)} y2={ys(t)} />
                    <text x={ml - 8} y={ys(t)} dy="0.32em" textAnchor="end">{key === 'score' ? `${Math.round(t * 100)}%` : key === 'diff' ? signedInt(t) : t}</text>
                  </g>
                ))}
                {spec.zero && <line x1={ml} x2={ml + iw} y1={ys(0)} y2={ys(0)} stroke="var(--ink-2)" strokeWidth={1} />}
                {!spec.zero && avgLine !== null && <line x1={ml} x2={ml + iw} y1={ys(avgLine)} y2={ys(avgLine)} stroke="var(--ink-2)" strokeDasharray="2 4" strokeWidth={1.5} />}
                {cols.map((c, i) => {
                  const v = value(c), e = expected(c)
                  const bw = Math.min(30, cw * 0.62), x = ml + i * cw + (cw - bw) / 2
                  const base = ys(spec.zero ? 0 : ys.domain()[0])
                  const dim = hover !== null && hover !== i ? 0.45 : 1
                  return (
                    <g key={i} opacity={dim}>
                      {e !== null && <rect x={x - 3} y={Math.min(ys(e), base)} width={bw + 6} height={Math.max(1, Math.abs(ys(e) - base))} rx={4}
                        fill={color(e)} fillOpacity={0.08} stroke={color(e)} strokeDasharray="2 2.5" strokeWidth={1.2} />}
                      {v !== null && <rect x={x} y={Math.min(ys(v), base)} width={bw} height={Math.max(1.5, Math.abs(ys(v) - base))} rx={3} fill={color(v)} />}
                      {c.bye && <text x={x + bw / 2} y={base - 6} textAnchor="middle" className="muted" style={{ fontSize: 10 }}>BYE</text>}
                      {c.game && v === null && <text x={x + bw / 2} y={base - 6} textAnchor="middle" className="muted" style={{ fontSize: 9.5 }}>{c.game.status === 'fw' ? 'FW' : 'SIM'}</text>}
                      <rect x={ml + i * cw} y={0} width={cw} height={h} fill="transparent" style={{ cursor: c.id ? 'pointer' : 'default' }}
                        onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onClick={() => c.id && c.game && nav(`/games/${c.id}`)} />
                    </g>
                  )
                })}
              </svg>
            )}
            {hc && hc.opp && (() => {
              const v = value(hc), e = expected(hc)
              return (
                <Tip x={ml + (hover! + 0.5) * cw} y={v !== null ? ys(v) : h / 2} width={width}>
                  <div className="tip-title">{hc.game?.label ?? `Week ${hc.week}`} · {hc.home ? 'vs' : 'at'} {hc.opp}</div>
                  {hc.game && <div style={{ fontSize: 13 }}><b>{hc.game.res} {hc.game.pf}–{hc.game.pa}</b></div>}
                  {v !== null && <div style={{ fontSize: 13 }}>{spec.label}: <b>{spec.fmt(v)}</b></div>}
                  {e !== null && <div className="muted" style={{ fontSize: 12.5 }}>{spec.exp}: {spec.fmt(e)}</div>}
                  {hc.upcoming && <div className="muted" style={{ fontSize: 12.5 }}>Not played yet</div>}
                  {hc.game && v === null && <div className="muted" style={{ fontSize: 12.5 }}>{hc.game.status === 'fw' ? 'Force win' : 'Simmed'}: no box score</div>}
                </Tip>
              )
            })()}
          </div>
          <div className="perf-table" style={{ gridTemplateColumns: `${ml}px repeat(${n}, minmax(0, 1fr))`, marginRight: mr }}>
            <span className="ph">Week</span>{cols.map((c, i) => <span key={i} className={`wk${hover === i ? ' on' : ''}`}>{c.label}</span>)}
            <span className="ph">Opp</span>{cols.map((c, i) => (
              <span key={i} className={`opp${hover === i ? ' on' : ''}`}>
                {c.opp ? <Link to={c.id && c.game ? `/games/${c.id}` : '#'} onClick={e => { if (!c.game) e.preventDefault() }}>
                  <small className="muted">{c.home ? 'vs' : '@'}</small><Logo team={c.opp} size={18} />
                  {c.game ? <b className={c.game.res === 'W' ? 'good' : c.game.res === 'L' ? 'bad' : ''}>{c.game.pf}-{c.game.pa}</b> : <b className="muted">--</b>}
                </Link> : <b className="muted">BYE</b>}
              </span>
            ))}
            {spec.exp && <><span className="ph">{spec.exp === 'Our line' ? 'Line' : 'Proj'}</span>{cols.map((c, i) => { const e = expected(c); return <span key={i} className={`muted${hover === i ? ' on' : ''}`}>{e === null ? '--' : spec.fmt(e)}</span> })}</>}
            <span className="ph">{key === 'diff' ? 'Diff' : key === 'pf' ? 'Pts' : key === 'pa' ? 'Opp' : key === 'score' ? 'Score' : 'YPP'}</span>
            {cols.map((c, i) => { const v = value(c); return <span key={i} className={`${v === null ? 'muted' : ''}${hover === i ? ' on' : ''}`} style={v !== null ? { color: color(v), fontWeight: 700 } : undefined}>{v === null ? '--' : spec.fmt(v)}</span> })}
          </div>
        </div>
      </div>
      {played.length > 0 && (
        <div className="perf-sum">
          <div><span className="label">Best game</span><span className="d">Week {best!.week} {best!.home ? 'vs' : '@'} <Logo team={best!.opp!} size={16} /></span><b>{spec.fmt(value(best!)!)}</b></div>
          <div><span className="label">Worst game</span><span className="d">Week {worst!.week} {worst!.home ? 'vs' : '@'} <Logo team={worst!.opp!} size={16} /></span><b>{spec.fmt(value(worst!)!)}</b></div>
          <div><span className="label">Last 4 games</span><span className="d">rolling average</span><b>{fmtAvg(last4)}</b></div>
          <div><span className="label">Season average</span><span className="d">{recStr(rec)} record</span><b>{fmtAvg(season)}</b></div>
          {spec.exp && <div><span className="label">Vs expectation</span><span className="d">{vsExp === null ? 'no lines' : `${vsExp >= 0 ? 'better' : 'worse'} than projected`}</span><b className={vsExp === null ? '' : vsExp >= 0 ? 'good' : 'bad'}>{vsExp === null ? '—' : `${vsExp >= 0 ? '+' : '−'}${Math.abs(vsExp).toFixed(1)}`}</b></div>}
          {!spec.exp && avgLine !== null && season !== null && <div><span className="label">Vs league</span><span className="d">league average {fmtAvg(avgLine)}</span><b className={spec.good * (season - avgLine) >= 0 ? 'good' : 'bad'}>{key === 'score' ? `${season - avgLine >= 0 ? '+' : '−'}${Math.abs(Math.round((season - avgLine) * 100))} pts` : `${season - avgLine >= 0 ? '+' : '−'}${Math.abs(season - avgLine).toFixed(2)}`}</b></div>}
        </div>
      )}
      {!played.length && <div className="empty" style={{ padding: 12 }}>No games played yet.</div>}
    </Card>
  )
}
