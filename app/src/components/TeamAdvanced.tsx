import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { scaleBand, scaleLinear } from 'd3-scale'
import type { DrivesFile, PowerRow, Team, TeamStyle, TeamStyleFile } from '../lib/data'
import type { TeamGame, TeamRecord } from '../lib/derive'
import { aggregate, driveRows, rates } from '../lib/drives'
import { ordinal, pct, signed } from '../lib/format'
import { Card, Logo, Tabs, slug } from './ui'
import { Scatter, Tip, TipRow, useWidth, type SPoint } from './charts'

// The advanced team section: the numbers behind Side Scripts' style and league boards (team_style_payload in
// build_data.py: luck, splits, close games, records against our lines, run/pass mix) plus the drives and power
// ratings the site already has, drawn as a team "DNA" radar, a league landscape, an every-game strip, situations
// and the play-calling mix. Regular season only, like the boards.

type Metrics = {
  team: string; off: number; def: number; power: number; ppd: number | null; ppdA: number | null; ypp: number | null; yppA: number | null
  to: number; clutch: number | null; passRate: number | null; winPct: number; wins: number; xw: number | null
  luck: number | null; sos: number | null; sd: number; ppg: number
}

/** Each team's season numbers, from power (latest week), drives, records and the style file. */
function useMetrics(teams: Team[], power: PowerRow[], style: TeamStyleFile | null, drives: DrivesFile | null, recs: Map<string, TeamRecord>) {
  return useMemo(() => {
    const last = Math.max(0, ...power.map(r => r.week))
    const pw = new Map(power.filter(r => r.week === last).map(r => [r.team, r]))
    const rows = driveRows(drives).filter(r => r.week <= 18)
    const off = aggregate(rows, 'off'), def = aggregate(rows, 'def')
    const out = new Map<string, Metrics>()
    for (const t of teams) {
      const p = pw.get(t.name), s = style?.teams[t.name], r = recs.get(t.name)
      const o = off.get(t.name), d = def.get(t.name)
      const reg = (r?.games ?? []).filter(g => !g.playoff)
      const pts = reg.map(g => g.pf)
      const ppg = pts.length ? pts.reduce((a, b) => a + b, 0) / pts.length : 0
      const sd = pts.length ? Math.sqrt(pts.reduce((a, b) => a + (b - ppg) ** 2, 0) / pts.length) : 0
      const drop = s?.mix.reduce((a, m) => a + m[1], 0) ?? 0, car = s?.mix.reduce((a, m) => a + m[2], 0) ?? 0
      const closeN = s ? s.close[0] + s.close[1] : 0
      const w = reg.filter(g => g.res === 'W').length, ti = reg.filter(g => g.res === 'T').length
      out.set(t.name, {
        team: t.name, off: p?.off ?? 0, def: p?.def ?? 0, power: p?.power ?? 0,
        // an older season's drive file may only have the offense's totals: unknown, not zero
        ppd: o?.drives ? rates(o).ppd : null, ppdA: d?.drives ? rates(d).ppd : null,
        ypp: o?.plays ? o.yards / o.plays : null, yppA: d?.plays ? d.yards / d.plays : null,
        to: t.toDiff ?? 0, clutch: closeN ? s!.close[0] / closeN : null,
        passRate: drop + car ? drop / (drop + car) : null,
        winPct: reg.length ? (w + ti / 2) / reg.length : 0, wins: s?.wins ?? w + ti / 2, xw: s?.xw ?? null,
        luck: s?.luck ?? null, sos: s?.sos ?? null, sd, ppg,
      })
    }
    return out
  }, [teams, power, style, drives, recs])
}

/** Rank (1 = best) and percentile (1 = best) of one team on one number, among the teams that have it. */
function standing(all: Map<string, Metrics>, team: string, get: (m: Metrics) => number | null, high = true) {
  const vals = [...all.values()].map(m => ({ t: m.team, v: get(m) })).filter((x): x is { t: string; v: number } => x.v !== null && !isNaN(x.v))
  const mine = vals.find(x => x.t === team)
  if (!mine) return { rank: null as number | null, pctile: 0.5, n: vals.length }
  const better = vals.filter(x => (high ? x.v > mine.v : x.v < mine.v)).length
  return { rank: better + 1, pctile: vals.length > 1 ? 1 - better / (vals.length - 1) : 0.5, n: vals.length }
}

const SPOKES: { key: keyof Metrics; label: string; high: boolean; fmt: (v: number) => string; note: string }[] = [
  { key: 'off', label: 'Offense', high: true, fmt: v => `${signed(v)} ppg`, note: 'Points a game vs an average team, adjusted for opponents' },
  { key: 'ppd', label: 'Finishing drives', high: true, fmt: v => `${v.toFixed(2)} pts/drive`, note: 'Points per offensive drive' },
  { key: 'ypp', label: 'Moving the ball', high: true, fmt: v => `${v.toFixed(2)} yds/play`, note: 'Yards per offensive play' },
  { key: 'to', label: 'Turnovers', high: true, fmt: v => `${signed(v, 0)} margin`, note: 'Takeaways minus giveaways' },
  { key: 'def', label: 'Defense', high: true, fmt: v => `${signed(v)} ppg`, note: 'Points a game kept off the board vs average, adjusted for opponents' },
  { key: 'ppdA', label: 'Getting stops', high: false, fmt: v => `${v.toFixed(2)} pts/drive allowed`, note: 'Points per drive allowed (fewer is better)' },
  { key: 'yppA', label: 'Stingy yardage', high: false, fmt: v => `${v.toFixed(2)} yds/play allowed`, note: 'Yards per play allowed (fewer is better)' },
  { key: 'clutch', label: 'One-score games', high: true, fmt: v => `${pct(v)} won`, note: 'Win rate in games decided by one score' },
]

// ---------- THE RADAR ----------
function Radar({ team, other, all, color }: { team: string; other: string | null; all: Map<string, Metrics>; color: string }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const size = Math.min(width, 440), h = size
  const cx = width / 2, cy = h / 2, R = Math.max(20, size / 2 - 64)
  const n = SPOKES.length
  const ang = (i: number) => -Math.PI / 2 + (i * 2 * Math.PI) / n
  const pt = (i: number, f: number) => [cx + Math.cos(ang(i)) * R * f, cy + Math.sin(ang(i)) * R * f] as const
  const get = (k: keyof Metrics) => (m: Metrics) => m[k] as number | null
  const mine = SPOKES.map(s => standing(all, team, get(s.key), s.high))
  const theirs = other ? SPOKES.map(s => standing(all, other, get(s.key), s.high)) : null
  const poly = (st: { pctile: number }[]) => st.map((s, i) => pt(i, 0.08 + 0.92 * s.pctile).join(',')).join(' ')
  const m = all.get(team), o = other ? all.get(other) : null
  return (
    <div className="chart" ref={ref} style={{ height: h }}>
      {width > 0 && (
        <svg width={width} height={h} role="img" aria-label={`${team} percentile ranks`}>
          {[0.25, 0.5, 0.75, 1].map(f => (
            <polygon key={f} points={SPOKES.map((_, i) => pt(i, 0.08 + 0.92 * f).join(',')).join(' ')} fill="none"
              className={f === 0.5 ? 'baseline' : 'gridline'} strokeDasharray={f === 0.5 ? '3 3' : undefined} />
          ))}
          {SPOKES.map((s, i) => {
            const [x, y] = pt(i, 1)
            const [lx, ly] = pt(i, 1.16)
            const anchor = Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end'
            return (
              <g key={s.key}>
                <line className="gridline" x1={cx} y1={cy} x2={x} y2={y} />
                <text x={lx} y={ly} dy="0.32em" textAnchor={anchor} className={hover === i ? 'ink-text' : 'ink2-text'} style={{ fontWeight: 600, fontSize: 12.5 }}>{s.label}</text>
              </g>
            )
          })}
          <text x={cx + 4} y={pt(0, 0.08 + 0.92 * 0.5)[1] - 4} style={{ fontSize: 10.5 }}>avg</text>
          {theirs && <polygon points={poly(theirs)} fill="none" stroke="var(--ink-2)" strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />}
          <polygon points={poly(mine)} fill={color} fillOpacity={0.22} stroke={color} strokeWidth={2} strokeLinejoin="round" />
          {mine.map((s, i) => {
            const [x, y] = pt(i, 0.08 + 0.92 * s.pctile)
            return <circle key={i} cx={x} cy={y} r={hover === i ? 6 : 4.5} fill={color} stroke="var(--surface)" strokeWidth={2} />
          })}
          {SPOKES.map((s, i) => {      // hit wedges, much bigger than the marks
            const a0 = ang(i) - Math.PI / n, a1 = ang(i) + Math.PI / n, rr = R * 1.25
            const d = `M${cx},${cy} L${cx + Math.cos(a0) * rr},${cy + Math.sin(a0) * rr} A${rr},${rr} 0 0 1 ${cx + Math.cos(a1) * rr},${cy + Math.sin(a1) * rr} Z`
            return <path key={s.key} d={d} fill="transparent" onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} />
          })}
        </svg>
      )}
      {hover !== null && m && (() => {
        const s = SPOKES[hover], [x, y] = pt(hover, 0.08 + 0.92 * mine[hover].pctile)
        const v = m[s.key] as number | null, ov = o ? (o[s.key] as number | null) : null
        return (
          <Tip x={x} y={y} width={width}>
            <div className="tip-title">{s.label}</div>
            <div className="muted" style={{ fontSize: 12, marginBottom: 4, maxWidth: 220 }}>{s.note}</div>
            <TipRow color={color} label={team} value={v === null ? '—' : `${s.fmt(v)} · ${mine[hover].rank ? ordinal(mine[hover].rank!) : '—'}`} bold />
            {o && theirs && <TipRow color="var(--ink-2)" label={o.team} value={ov === null ? '—' : `${s.fmt(ov)} · ${theirs[hover].rank ? ordinal(theirs[hover].rank!) : '—'}`} />}
          </Tip>
        )
      })()}
    </div>
  )
}

/** The radar's numbers as a list: the same ranks, readable without the picture. */
function RankList({ team, all, color }: { team: string; all: Map<string, Metrics>; color: string }) {
  const m = all.get(team)
  if (!m) return null
  return (
    <div className="rank-list">
      {SPOKES.map(s => {
        const st = standing(all, team, x => x[s.key] as number | null, s.high)
        const v = m[s.key] as number | null
        return (
          <div key={s.key} className="rank-row" title={s.note}>
            <span className="ink2">{s.label}</span>
            <div className="pbar"><i style={{ width: `${Math.round(st.pctile * 100)}%`, background: color }} /><b style={{ left: '50%' }} /></div>
            <span className="num"><b>{st.rank ? ordinal(st.rank) : '—'}</b> <small className="muted">{v === null ? '' : s.fmt(v)}</small></span>
          </div>
        )
      })}
    </div>
  )
}

// ---------- THE LANDSCAPE ----------
type View = 'ovd' | 'luck' | 'mix' | 'to'
const VIEWS: { v: View; label: string }[] = [{ v: 'ovd', label: 'Offense vs defense' }, { v: 'luck', label: 'Luck' }, { v: 'mix', label: 'Run vs pass' }, { v: 'to', label: 'Turnovers' }]

function Landscape({ team, teams, all }: { team: Team; teams: Team[]; all: Map<string, Metrics> }) {
  const nav = useNavigate()
  const [view, setView] = useState<View>('ovd')
  const byName = new Map(teams.map(t => [t.name, t]))
  const spec = {
    ovd: { x: (m: Metrics) => m.off, y: (m: Metrics) => m.def, xl: 'Offense rating (points a game vs average) →', yl: 'Defense rating →',
      xf: (v: number) => signed(v, 0), yf: (v: number) => signed(v, 0), quads: ['Good at both', 'Defense carries them', 'Struggling on both', 'Offense carries them'] as [string, string, string, string],
      sub: 'Both opponent-adjusted, in points a game vs an average team' },
    luck: { x: (m: Metrics) => m.xw, y: (m: Metrics) => m.wins, xl: 'Expected wins (from points scored and allowed) →', yl: 'Actual wins →',
      xf: (v: number) => v.toFixed(0), yf: (v: number) => v.toFixed(0), quads: ['', 'Luckier than their scoring', '', 'Unluckier than their scoring'] as [string, string, string, string],
      sub: 'Above the dashed line = winning more than their points suggest (Pythagorean)' },
    mix: { x: (m: Metrics) => m.passRate, y: (m: Metrics) => m.power, xl: 'Pass rate (dropbacks ÷ plays) →', yl: 'Power rating →',
      xf: (v: number) => `${Math.round(v * 100)}%`, yf: (v: number) => signed(v, 0), quads: ['Pass-heavy and winning', 'Run-heavy and winning', 'Run-heavy, not winning', 'Pass-heavy, not winning'] as [string, string, string, string],
      sub: 'Has leaning on the pass paid off?' },
    to: { x: (m: Metrics) => m.to, y: (m: Metrics) => m.winPct, xl: 'Turnover margin (takeaways − giveaways) →', yl: 'Win % →',
      xf: (v: number) => signed(v, 0), yf: (v: number) => `${Math.round(v * 100)}%`, quads: ['Winning the ball, winning games', '', '', ''] as [string, string, string, string],
      sub: 'Does protecting the ball win games?' },
  }[view]
  const points: SPoint[] = [...all.values()].flatMap(m => {
    const x = spec.x(m), y = spec.y(m), t = byName.get(m.team)
    if (x === null || y === null || !t) return []
    return [{ id: m.team, x, y, color: m.team === team.name ? team.bright : 'var(--axis)', logo: `/${t.logo}`, label: m.team, size: m.team === team.name ? 34 : 24, tag: m.team === team.name ? t.abbr : undefined }]
  }).sort((a, b) => Number(a.id === team.name) - Number(b.id === team.name))     // this team drawn last, on top
  const tip = (p: SPoint) => {
    const m = all.get(p.id)!
    return <>
      <div className="tip-title">{p.label}</div>
      {view === 'ovd' && <><TipRow label="Offense" value={signed(m.off)} /><TipRow label="Defense" value={signed(m.def)} /><TipRow label="Power" value={signed(m.power)} bold /></>}
      {view === 'luck' && <><TipRow label="Actual wins" value={m.wins} /><TipRow label="Expected wins" value={m.xw?.toFixed(1) ?? '—'} /><TipRow label="Luck" value={m.luck === null ? '—' : `${signed(m.luck)} wins`} bold /></>}
      {view === 'mix' && <><TipRow label="Pass rate" value={pct(m.passRate)} /><TipRow label="Power" value={signed(m.power)} bold /></>}
      {view === 'to' && <><TipRow label="Turnover margin" value={signed(m.to, 0)} /><TipRow label="Win %" value={pct(m.winPct)} bold /></>}
      <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>Click to open the team</div>
    </>
  }
  return (
    <Card title="Around the league" sub={spec.sub} right={<Tabs value={view} onChange={setView} options={VIEWS} />}>
      <Scatter key={view} points={points} height={420} xLabel={spec.xl} yLabel={spec.yl} xFmt={spec.xf} yFmt={spec.yf} quadrants={spec.quads}
        highlight={null} round tip={tip} onPick={id => nav(`/teams/${slug(id)}`)} avgLines={view !== 'luck'} diagonal={view === 'luck'} />
    </Card>
  )
}

// ---------- EVERY GAME ----------
function GameStrip({ games, all, team }: { games: TeamGame[]; all: Map<string, Metrics>; team: string }) {
  const nav = useNavigate()
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<{ g: TeamGame; x: number; y: number } | null>(null)
  const reg = games.filter(g => !g.playoff)
  if (!reg.length) return null
  const lanes = [{ key: 'pf' as const, label: 'Scored', y: 46 }, { key: 'pa' as const, label: 'Allowed', y: 122 }]
  const h = 170, ml = 76, mr = 16
  const top = Math.max(42, ...reg.flatMap(g => [g.pf, g.pa])) + 4
  const xs = scaleLinear().domain([0, top]).range([ml, Math.max(ml + 10, width - mr)]).nice()
  const leagueAvg = [...all.values()].reduce((a, m) => a + m.ppg, 0) / Math.max(1, all.size)
  const stat = (k: 'pf' | 'pa') => {
    const v = reg.map(g => g[k]), mu = v.reduce((a, b) => a + b, 0) / v.length
    return { mu, sd: Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / v.length) }
  }
  const color = (g: TeamGame) => (g.res === 'W' ? 'var(--win)' : g.res === 'L' ? 'var(--loss)' : 'var(--axis)')
  const sdRank = standing(all, team, m => m.sd, false)
  return (
    <Card title="Every game" sub={`Each dot is a regular-season game · the bar is their average, the band the typical swing (±1 std dev) · dashed = league average · steadiest offense: ${sdRank.rank ? ordinal(sdRank.rank) : '—'} of ${sdRank.n}`}>
      <div className="chart" ref={ref} style={{ height: h }}>
        {width > 0 && (
          <svg width={width} height={h}>
            {xs.ticks(8).map(t => <g key={t}><line className="gridline" x1={xs(t)} x2={xs(t)} y1={14} y2={h - 22} /><text x={xs(t)} y={h - 6} textAnchor="middle">{t}</text></g>)}
            <line className="baseline" strokeDasharray="4 4" x1={xs(leagueAvg)} x2={xs(leagueAvg)} y1={14} y2={h - 22} />
            {lanes.map(lane => {
              const s = stat(lane.key)
              return (
                <g key={lane.key}>
                  <text x={0} y={lane.y - 6} className="ink-text" style={{ fontWeight: 700, fontSize: 13 }}>{lane.label}</text>
                  <text x={0} y={lane.y + 10} className="ink2-text">{s.mu.toFixed(1)} ± {s.sd.toFixed(1)}</text>
                  <rect x={xs(Math.max(0, s.mu - s.sd))} width={Math.max(0, xs(s.mu + s.sd) - xs(Math.max(0, s.mu - s.sd)))} y={lane.y - 18} height={36} rx={6} fill="var(--ink)" opacity={0.07} />
                  <line x1={xs(s.mu)} x2={xs(s.mu)} y1={lane.y - 20} y2={lane.y + 20} stroke="var(--ink)" strokeWidth={2.5} strokeLinecap="round" />
                  {reg.map((g, i) => {
                    const jitter = ((i * 7) % 5 - 2) * 4.5
                    const x = xs(g[lane.key]), y = lane.y + jitter
                    const on = hover?.g.id === g.id
                    return <circle key={g.id} cx={x} cy={y} r={on ? 8 : 6} fill={color(g)} stroke="var(--surface)" strokeWidth={2} opacity={hover && !on ? 0.45 : 0.95}
                      style={{ cursor: 'pointer' }} onPointerEnter={() => setHover({ g, x, y })} onPointerLeave={() => setHover(null)} onClick={() => nav(`/games/${g.id}`)} />
                  })}
                </g>
              )
            })}
          </svg>
        )}
        {hover && <Tip x={hover.x} y={hover.y} width={width}>
          <div className="tip-title">{hover.g.label} · {hover.g.home ? 'vs' : 'at'} {hover.g.opp}</div>
          <TipRow color={color(hover.g)} label={`${hover.g.res} ${hover.g.pf}–${hover.g.pa}`} bold />
          <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>Click for the box score</div>
        </Tip>}
      </div>
      <div className="legend"><span className="item"><span className="sw" style={{ background: 'var(--win)' }} />Win</span><span className="item"><span className="sw" style={{ background: 'var(--loss)' }} />Loss</span></div>
    </Card>
  )
}

// ---------- SITUATIONS ----------
const wl = (r: number[]) => `${r[0]}-${r[1]}${r[2] ? `-${r[2]}` : ''}`
const winp = (r: number[]) => (r[0] + r[1] + (r[2] ?? 0) ? (r[0] + (r[2] ?? 0) / 2) / (r[0] + r[1] + (r[2] ?? 0)) : null)

function Dumbbell({ a, b, la, lb, color }: { a: number[]; b: number[]; la: string; lb: string; color: string }) {
  const pa = winp(a), pb = winp(b)
  return (
    <div className="dumbbell">
      <div className="db-labels"><span><i className="dot" style={{ background: color }} />{la} <b>{wl(a)}</b></span><span>{lb} <b>{wl(b)}</b><i className="dot ring" style={{ borderColor: color }} /></span></div>
      <div className="db-track">
        <b className="mid" />
        {pa !== null && pb !== null && <span className="db-bar" style={{ left: `${Math.min(pa, pb) * 100}%`, width: `${Math.abs(pa - pb) * 100}%` }} />}
        {pa !== null && <i className="dot" title={`${la}: ${pct(pa)}`} style={{ left: `${pa * 100}%`, background: color }} />}
        {pb !== null && <i className="dot ring" title={`${lb}: ${pct(pb)}`} style={{ left: `${pb * 100}%`, borderColor: color }} />}
      </div>
    </div>
  )
}

function Pips({ w, l }: { w: number; l: number }) {
  return <span className="pips">{Array.from({ length: w }, (_, i) => <i key={`w${i}`} className="w" />)}{Array.from({ length: l }, (_, i) => <i key={`l${i}`} className="l" />)}</span>
}

/** A record as a bar off 50%. neutral: overs and unders aren't good or bad, so no win/loss colors. */
function VsHalf({ r, labels, rank, neutral }: { r: number[]; labels: [string, string]; rank: number | null; neutral?: boolean }) {
  const p = r[0] + r[1] ? r[0] / (r[0] + r[1]) : 0.5
  const d = p - 0.5
  const fill = neutral ? 'var(--s4)' : d >= 0 ? 'var(--win)' : 'var(--loss)'
  return (
    <div className="vshalf">
      <div className="vh-track"><b className="mid" /><i style={{ left: d >= 0 ? '50%' : `${50 + d * 100}%`, width: `${Math.abs(d) * 100}%`, background: fill }} /></div>
      <div className="vh-text"><b>{wl(r)}</b> <span className="muted">{labels[0]}–{labels[1]}{r[2] ? '–push' : ''} · {pct(p)}{rank ? ` · ${ordinal(rank)}` : ''}</span></div>
    </div>
  )
}

function Situations({ team, s, all, close, blowout, color }: { team: string; s: TeamStyle; all: Map<string, TeamStyle>; close: number; blowout: number; color: string }) {
  const rankBy = (get: (x: TeamStyle) => number) => {
    const mine = get(s)
    return 1 + [...all.entries()].filter(([t, x]) => t !== team && get(x) > mine).length
  }
  const share = (r: number[]) => (r[0] + r[1] ? r[0] / (r[0] + r[1]) : 0.5)
  return (
    <Card title="Situations" sub="Regular season · where they win and where they don't">
      <div className="label" style={{ marginBottom: 8 }}>Splits (win %)</div>
      <Dumbbell a={s.splits.home} b={s.splits.away} la="Home" lb="Away" color={color} />
      <Dumbbell a={s.splits.div} b={s.splits.nondiv} la="Division" lb="Non-division" color={color} />
      <Dumbbell a={s.splits.conf} b={s.splits.nonconf} la="Conference" lb="Other conference" color={color} />
      <div className="grid g2" style={{ marginTop: 18 }}>
        <div>
          <div className="label">One-score games (≤ {close})</div>
          <div className="sit-big">{wl(s.close)}</div>
          <Pips w={s.close[0]} l={s.close[1]} />
        </div>
        <div>
          <div className="label">Blowouts ({blowout}+)</div>
          <div className="sit-big">{wl(s.blowout)}</div>
          <Pips w={s.blowout[0]} l={s.blowout[1]} />
        </div>
      </div>
      <div className="grid g2" style={{ marginTop: 18 }}>
        <div><div className="label" style={{ marginBottom: 6 }}>Against our spread</div><VsHalf r={s.ats} labels={['cover', 'miss']} rank={rankBy(x => share(x.ats))} /></div>
        <div><div className="label" style={{ marginBottom: 6 }}>Over / under our total</div><VsHalf r={s.ou} labels={['over', 'under']} rank={null} neutral /></div>
      </div>
    </Card>
  )
}

// ---------- PLAY CALLING ----------
function PlayMix({ s, all, team }: { s: TeamStyle; all: Map<string, Metrics>; team: Team }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const mix = [...s.mix].sort((a, b) => a[0] - b[0])
  if (mix.length < 2) return null
  const h = 230, m = { l: 36, r: 8, t: 10, b: 24 }
  const iw = Math.max(10, width - m.l - m.r), ih = h - m.t - m.b
  const xs = scaleBand().domain(mix.map(x => String(x[0]))).range([0, iw]).paddingInner(0.22).paddingOuter(0.05)
  const ys = scaleLinear().domain([0, 1]).range([ih, 0])
  const bw = Math.min(26, xs.bandwidth())
  const rates_ = [...all.values()].map(x => x.passRate).filter((x): x is number => x !== null)
  const league = rates_.reduce((a, b) => a + b, 0) / Math.max(1, rates_.length)
  const mine = all.get(team.name)?.passRate ?? null
  const rank = standing(all, team.name, x => x.passRate, true).rank
  const hv = hover !== null ? mix[hover] : null
  return (
    <Card title="Play calling" sub={`Share of offensive plays that were passes (dropbacks = attempts + sacks) vs runs, game by game · season ${pct(mine)} pass, ${rank ? ordinal(rank) : '—'} most pass-heavy · dashed = league average ${pct(league)}`}>
      <div className="chart" ref={ref} style={{ height: h }}>
        {width > 0 && (
          <svg width={width} height={h}>
            <g transform={`translate(${m.l},${m.t})`}>
              {[0, 0.25, 0.5, 0.75, 1].map(t => <g key={t}><line className="gridline" x1={0} x2={iw} y1={ys(t)} y2={ys(t)} /><text x={-8} y={ys(t)} dy="0.32em" textAnchor="end">{Math.round(t * 100)}%</text></g>)}
              {mix.map(([w, d, c], i) => {
                const p = d + c ? d / (d + c) : 0
                const x = xs(String(w))! + (xs.bandwidth() - bw) / 2
                const gap = 1
                return (
                  <g key={w} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} opacity={hover !== null && hover !== i ? 0.5 : 1}>
                    <rect x={xs(String(w))} y={0} width={xs.step()} height={ih} fill="transparent" />
                    <rect x={x} y={ys(p) + gap} width={bw} height={Math.max(0, ih - ys(p) - gap)} rx={3} fill="var(--s1)" />
                    <rect x={x} y={0} width={bw} height={Math.max(0, ys(p) - gap)} rx={3} fill="var(--s2)" />
                    <text x={x + bw / 2} y={ih + 16} textAnchor="middle">{w}</text>
                  </g>
                )
              })}
              <line x1={0} x2={iw} y1={ys(league)} y2={ys(league)} stroke="var(--ink)" strokeWidth={1.5} strokeDasharray="5 4" />
            </g>
          </svg>
        )}
        {hv && <Tip x={m.l + xs(String(hv[0]))! + bw} y={m.t + 20} width={width}>
          <div className="tip-title">Week {hv[0]}</div>
          <TipRow color="var(--s1)" label="Dropbacks" value={hv[1]} />
          <TipRow color="var(--s2)" label="Carries" value={hv[2]} />
          <TipRow label="Pass rate" value={pct(hv[1] + hv[2] ? hv[1] / (hv[1] + hv[2]) : 0)} bold />
        </Tip>}
      </div>
      <div className="legend"><span className="item"><span className="sw" style={{ background: 'var(--s1)' }} />Pass</span><span className="item"><span className="sw" style={{ background: 'var(--s2)' }} />Run</span><span className="item"><span className="sw" style={{ background: 'var(--ink)', height: 2 }} />League average</span></div>
    </Card>
  )
}

/** "2nd luckiest" in the top half, "9th unluckiest" / "unluckiest" in the bottom half. */
function rankWord(rank: number | null, n: number, top: string, bottom: string) {
  if (!rank) return '—'
  if (rank <= n / 2) return rank === 1 ? top : `${ordinal(rank)} ${top}`
  return rank === n ? bottom : `${ordinal(n + 1 - rank)} ${bottom}`
}

// ---------- THE SECTION ----------
function Tile({ label, value, sub, children }: { label: string; value: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return <div className="adv-tile"><div className="label">{label}</div><div className="v">{value}</div>{sub && <div className="d">{sub}</div>}{children}</div>
}

export default function TeamAdvanced({ team, teams, power, style, drives, recs }: {
  team: Team; teams: Team[]; power: PowerRow[]; style: TeamStyleFile | null; drives: DrivesFile | null; recs: Map<string, TeamRecord>
}) {
  const all = useMetrics(teams, power, style, drives, recs)
  const [other, setOther] = useState<string>('')
  const m = all.get(team.name)
  const s = style?.teams[team.name]
  if (!m || !power.length) return null
  const luckRank = standing(all, team.name, x => x.luck, true)
  const sosRank = standing(all, team.name, x => x.sos, true)
  const styleMap = new Map(Object.entries(style?.teams ?? {}))
  const rec = recs.get(team.name)
  const others = teams.filter(t => t.name !== team.name).sort((a, b) => a.name.localeCompare(b.name))
  return (
    <div>
      <div className="adv-tiles">
        <Tile label="Luck" value={m.luck === null ? '—' : `${signed(m.luck)} wins`}
          sub={m.xw === null ? '' : `${m.wins} won vs ${m.xw.toFixed(1)} expected · ${rankWord(luckRank.rank, luckRank.n, 'luckiest', 'unluckiest')}`}>
          {m.luck !== null && <div className="luck-meter"><b className="mid" /><i style={{ left: m.luck >= 0 ? '50%' : `${50 + Math.max(-3, m.luck) / 6 * 100}%`, width: `${Math.min(3, Math.abs(m.luck)) / 6 * 100}%`, background: m.luck >= 0 ? 'var(--win)' : 'var(--loss)' }} /></div>}
        </Tile>
        <Tile label="Schedule faced" value={m.sos === null ? '—' : signed(m.sos)}
          sub={`avg opponent rating · ${rankWord(sosRank.rank, sosRank.n, 'hardest', 'easiest')}`} />
        <Tile label="Points per drive" value={m.ppd === null ? '—' : m.ppd.toFixed(2)}
          sub={m.ppd === null || m.ppdA === null ? 'Drives against them weren’t tracked this season' : `${m.ppdA.toFixed(2)} allowed · net ${signed(m.ppd - m.ppdA, 2)}`} />
        <Tile label="Yards per play" value={m.ypp === null ? '—' : m.ypp.toFixed(2)}
          sub={m.ypp === null || m.yppA === null ? 'Plays against them weren’t tracked this season' : `${m.yppA.toFixed(2)} allowed · net ${signed(m.ypp - m.yppA, 2)}`} />
      </div>

      <div className="tp-row" style={{ marginTop: 16 }}>
        <Card title="Team DNA" sub="Where they rank on each part of the game · the middle ring is league average · hover a row for what it measures"
          right={
            <label className="cmp-pick">
              <span className="label">Compare</span>
              <select value={other} onChange={e => setOther(e.target.value)} aria-label="Compare with another team">
                <option value="">Nobody</option>
                {others.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
              </select>
            </label>
          }>
          <div className="dna-wrap">
            <div className="dna">
              <Radar team={team.name} other={other || null} all={all} color={team.bright} />
              <div className="legend" style={{ justifyContent: 'center' }}>
                <span className="item"><Logo team={team.name} size={16} />{team.name}</span>
                {other && <span className="item"><span className="sw dashed" />{other}</span>}
              </div>
            </div>
            <div>
              <div className="label" style={{ marginBottom: 6 }}>The ranks · of 32</div>
              <RankList team={team.name} all={all} color={team.bright} />
              {rec && <div className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>Power rating {signed(m.power)} (offense {signed(m.off)}, defense {signed(m.def)}), points a game vs an average team.</div>}
            </div>
          </div>
        </Card>
      </div>

      <div style={{ marginTop: 16 }}>
        <Landscape team={team} teams={teams} all={all} />
      </div>

      {rec && <div style={{ marginTop: 16 }}><GameStrip games={rec.games} all={all} team={team.name} /></div>}

      {s && (
        <div className="grid g2" style={{ marginTop: 16 }}>
          <Situations team={team.name} s={s} all={styleMap} close={style!.close} blowout={style!.blowout} color={team.bright} />
          <PlayMix s={s} all={all} team={team} />
        </div>
      )}
    </div>
  )
}
