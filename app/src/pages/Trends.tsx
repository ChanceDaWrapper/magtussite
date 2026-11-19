import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { scaleLinear } from 'd3-scale'
import { useFiles } from '../lib/data'
import { Card, Loading, Logo, PageHead, Tabs, slug } from '../components/ui'
import { Tip, useWidth } from '../components/charts'

// League trends: how the league plays, season by season and Madden by Madden. Each trait pairs how much a team
// does something (x) with how well it works for them (y). Scores exist for every saved season; box-score style
// only for the seasons this site built stats for (trends.json, build_data.trends_payload).

type TeamRow = Record<string, number | null>
type Season = { madden: string; year: number; games: number; full: boolean; teams: Record<string, TeamRow> }
type TrendsFile = { current: string; seasons: Season[] }
type TabKey = 'off' | 'def' | 'score'
type Axis = { key: string; label: string; fmt: (v: number) => string; pct?: boolean; invert?: boolean }
type Trait = { key: string; tab: TabKey; label: string; desc: string; x: Axis; y: Axis; box: boolean }

const P = (v: number) => `${(v * 100).toFixed(1)}%`
const P0 = (v: number) => `${Math.round(v * 100)}%`
const F1 = (v: number) => v.toFixed(1)
const F2 = (v: number) => v.toFixed(2)
const ax = (key: string, label: string, fmt: (v: number) => string, o: Partial<Axis> = {}): Axis => ({ key, label, fmt, ...o })

const TRAITS: Trait[] = [
  { key: 'pass', tab: 'off', label: 'Passing', box: true, desc: 'How pass-heavy offenses are, and how many yards each dropback earns.',
    x: ax('passRate', 'Pass rate (dropbacks ÷ plays)', P, { pct: true }), y: ax('ypd', 'Yards per dropback', F2) },
  { key: 'run', tab: 'off', label: 'Run game', box: true, desc: 'Yards per carry against how often teams ran the ball.',
    x: ax('runRate', 'Run rate (carries ÷ plays)', P, { pct: true }), y: ax('ypc', 'Yards per carry', F2) },
  { key: 'qb', tab: 'off', label: 'QB runs', box: true, desc: 'Share of carries taken by quarterbacks, and what they gained per carry.',
    x: ax('qbRun', 'QB share of carries', P, { pct: true }), y: ax('qbYpc', 'QB yards per carry', F2) },
  { key: 'deep', tab: 'off', label: 'Downfield', box: true, desc: 'Air yards per catch (receiving yards minus yards after the catch) against passer rating.',
    x: ax('air', 'Air yards per catch', F1), y: ax('rating', 'Team passer rating', F1) },
  { key: 'yac', tab: 'off', label: 'After the catch', box: true, desc: 'Share of receiving yards gained after the catch, against yards per dropback.',
    x: ax('yacShare', 'YAC share of receiving yards', P, { pct: true }), y: ax('ypd', 'Yards per dropback', F2) },
  { key: 'te', tab: 'off', label: 'TE usage', box: true, desc: 'Share of targets to tight ends, and the yards each of those targets produced.',
    x: ax('teShare', 'TE share of targets', P, { pct: true }), y: ax('teYpt', 'TE yards per target', F2) },
  { key: 'rb', tab: 'off', label: 'RB receiving', box: true, desc: 'Share of targets to running backs, and the yards each of those targets produced.',
    x: ax('rbShare', 'RB share of targets', P, { pct: true }), y: ax('rbYpt', 'RB yards per target', F2) },
  { key: 'alpha', tab: 'off', label: 'Go-to target', box: true, desc: 'How much of the passing game runs through one target, against passer rating.',
    x: ax('topShare', 'Top target’s share of targets', P, { pct: true }), y: ax('rating', 'Team passer rating', F1) },
  { key: 'btk', tab: 'off', label: 'Broken tackles', box: true, desc: 'Broken tackles per carry against yards per carry.',
    x: ax('btk', 'Broken tackles per carry', P, { pct: true }), y: ax('ypc', 'Yards per carry', F2) },
  { key: 'tempo', tab: 'off', label: 'Tempo', box: true, desc: 'Offensive plays a game against points a game.',
    x: ax('playsPg', 'Plays per game', F1), y: ax('ppg', 'Points per game', F1) },
  { key: 'sacks', tab: 'off', label: 'Sacks taken', box: true, desc: 'Sacks per dropback against points a game. Lower usage is better here.',
    x: ax('sackRate', 'Sacks per dropback', P, { pct: true }), y: ax('ppg', 'Points per game', F1) },

  { key: 'rush', tab: 'def', label: 'Pass rush', box: true, desc: 'Sacks a game against passing yards allowed a game (up = fewer yards allowed).',
    x: ax('sacksPg', 'Sacks per game', F2), y: ax('oPassPg', 'Pass yards allowed / game', F1, { invert: true }) },
  { key: 'blitz', tab: 'def', label: 'Blitz sacks', box: true, desc: 'Share of sacks from linebackers and defensive backs (a blitz proxy), against points allowed.',
    x: ax('blitzShare', 'LB + DB share of sacks', P, { pct: true }), y: ax('papg', 'Points allowed / game', F1, { invert: true }) },
  { key: 'hawk', tab: 'def', label: 'Ball hawks', box: true, desc: 'Passes defended a game against takeaways a game.',
    x: ax('pdPg', 'Passes defended per game', F1), y: ax('takePg', 'Takeaways per game', F2) },
  { key: 'cb', tab: 'def', label: 'Corner coverage', box: true, desc: 'Share of catches allowed charged to cornerbacks, against passing yards allowed.',
    x: ax('cbCov', 'CB share of catches allowed', P, { pct: true }), y: ax('oPassPg', 'Pass yards allowed / game', F1, { invert: true }) },
  { key: 'lb', tab: 'def', label: 'LB coverage', box: true, desc: 'Share of catches allowed charged to linebackers, against passing yards allowed.',
    x: ax('lbCov', 'LB share of catches allowed', P, { pct: true }), y: ax('oPassPg', 'Pass yards allowed / game', F1, { invert: true }) },
  { key: 'front', tab: 'def', label: 'Front seven', box: true, desc: 'Share of tackles made by linemen and linebackers, against rushing yards allowed.',
    x: ax('frontTkl', 'DL + LB share of tackles', P, { pct: true }), y: ax('oRushPg', 'Rush yards allowed / game', F1, { invert: true }) },

  { key: 'scoring', tab: 'score', label: 'Scoring', box: false, desc: 'Points a game against average margin.',
    x: ax('ppg', 'Points per game', F1), y: ax('margin', 'Average margin', v => (v > 0 ? `+${v.toFixed(1)}` : v.toFixed(1))) },
  { key: 'close', tab: 'score', label: 'Close games', box: false, desc: 'Share of games decided by one score (8 or fewer), and the win rate in them.',
    x: ax('closeShare', 'One-score share of games', P, { pct: true }), y: ax('closeWin', 'Win % in one-score games', P0) },
  { key: 'blow', tab: 'score', label: 'Blowouts', box: false, desc: 'Share of games decided by 21 or more, and the win rate in them.',
    x: ax('blowShare', 'Blowout share of games', P, { pct: true }), y: ax('blowWin', 'Win % in blowouts', P0) },
  { key: 'home', tab: 'score', label: 'Home field', box: false, desc: 'Win rate at home against win rate on the road.',
    x: ax('homeWin', 'Home win %', P0), y: ax('awayWin', 'Road win %', P0) },
]

const edition = (m: string) => Number(m.match(/\d+/)?.[0] ?? 0)
const short = (s: Season) => `${s.year} · M${edition(s.madden)}`
const val = (row: TeamRow | undefined, key: string): number | null => {
  if (!row) return null
  if (key === 'runRate') return row.passRate === null || row.passRate === undefined ? null : 1 - row.passRate
  const v = row[key]
  return v === null || v === undefined || !isFinite(v) ? null : v
}
const avgOf = (s: Season, key: string) => {
  const xs = Object.values(s.teams).map(r => val(r, key)).filter((x): x is number => x !== null)
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

function Spark({ values, up }: { values: (number | null)[]; up: boolean }) {
  const pts = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] !== null)
  if (pts.length < 2) return <svg width={70} height={28} />
  const lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1])), n = values.length - 1 || 1
  const x = (i: number) => 2 + (i / n) * 66, y = (v: number) => 25 - ((v - lo) / (hi - lo || 1)) * 21
  const d = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p[0])},${y(p[1])}`).join(' ')
  const c = up ? 'var(--good)' : 'var(--bad)'
  return (
    <svg width={70} height={28} aria-hidden>
      <path d={`${d} L${x(pts.at(-1)![0])},27 L${x(pts[0][0])},27 Z`} fill={c} opacity={0.12} />
      <path d={d} fill="none" stroke={c} strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  )
}

function Plot({ season, trait, onPick }: { season: Season; trait: Trait; onPick: (t: string) => void }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<string | null>(null)
  const pts = Object.entries(season.teams).flatMap(([t, r]) => {
    const x = val(r, trait.x.key), y = val(r, trait.y.key)
    return x === null || y === null ? [] : [{ t, x, y }]
  })
  const h = width < 600 ? 380 : 500
  const m = { l: 56, r: 16, t: 14, b: 44 }
  const iw = Math.max(10, width - m.l - m.r), ih = h - m.t - m.b
  const ext = (a: number[]) => { const lo = Math.min(...a), hi = Math.max(...a), d = (hi - lo) * 0.08 || 1; return [lo - d, hi + d] as [number, number] }
  const xs = scaleLinear().domain(ext(pts.map(p => p.x))).range([0, iw]).nice()
  const yd = ext(pts.map(p => p.y))
  const ys = scaleLinear().domain(trait.y.invert ? [yd[1], yd[0]] : yd).range([ih, 0]).nice()
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / (a.length || 1)
  const xm = mean(pts.map(p => p.x)), ym = mean(pts.map(p => p.y))
  const size = width < 600 ? 22 : 30
  const hp = pts.find(p => p.t === hover)
  const q = (s: string) => (width < 600 ? null : <text className="ink2-text" style={{ fontSize: 10.5, letterSpacing: '.05em', fontWeight: 600 }}>{s}</text>)
  return (
    <div className="chart" ref={ref} style={{ height: h }}>
      {width > 0 && pts.length > 0 && (
        <svg width={width} height={h}>
          <g transform={`translate(${m.l},${m.t})`}>
            <rect x={0} y={0} width={iw} height={ih} fill="none" stroke="var(--border)" />
            {ys.ticks(5).map(t => <g key={`y${t}`}><line className="gridline" strokeDasharray="3 4" x1={0} x2={iw} y1={ys(t)} y2={ys(t)} /><text x={-8} y={ys(t)} dy="0.32em" textAnchor="end">{trait.y.fmt(t)}</text></g>)}
            {xs.ticks(6).map(t => <g key={`x${t}`}><line className="gridline" strokeDasharray="3 4" y1={0} y2={ih} x1={xs(t)} x2={xs(t)} /><text y={ih + 16} x={xs(t)} textAnchor="middle">{trait.x.fmt(t)}</text></g>)}
            <line x1={xs(xm)} x2={xs(xm)} y1={0} y2={ih} stroke="var(--ink-2)" opacity={0.5} />
            <line x1={0} x2={iw} y1={ys(ym)} y2={ys(ym)} stroke="var(--ink-2)" opacity={0.5} />
            <g transform={`translate(8,16)`}>{q('LOW USAGE · HIGH RESULT')}</g>
            <g transform={`translate(${iw - 8},16)`} textAnchor="end">{q('HIGH USAGE · HIGH RESULT')}</g>
            <g transform={`translate(8,${ih - 8})`}>{q('LOW USAGE · LOW RESULT')}</g>
            <g transform={`translate(${iw - 8},${ih - 8})`} textAnchor="end">{q('HIGH USAGE · LOW RESULT')}</g>
            {pts.sort((a, b) => Number(a.t === hover) - Number(b.t === hover)).map(p => (
              <image key={p.t} href={`/logos/${slug(p.t)}.png`} x={xs(p.x) - size / 2} y={ys(p.y) - size / 2} width={size} height={size}
                opacity={hover && hover !== p.t ? 0.35 : 1} style={{ cursor: 'pointer', transition: 'opacity .15s' }}
                onPointerEnter={() => setHover(p.t)} onPointerLeave={() => setHover(null)} onClick={() => onPick(p.t)} />
            ))}
          </g>
          <text x={m.l + iw / 2} y={h - 6} textAnchor="middle" className="ink-text" style={{ fontWeight: 700, fontSize: 11.5, letterSpacing: '.04em', textTransform: 'uppercase' }}>{trait.x.label}</text>
          <text transform={`translate(13,${m.t + ih / 2}) rotate(-90)`} textAnchor="middle" className="ink-text" style={{ fontWeight: 700, fontSize: 11.5, letterSpacing: '.04em', textTransform: 'uppercase' }}>{trait.y.label}{trait.y.invert ? ' (reversed)' : ''}</text>
        </svg>
      )}
      {hp && (
        <Tip x={m.l + xs(hp.x)} y={m.t + ys(hp.y)} width={width}>
          <div className="tip-title" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Logo team={hp.t} size={18} />{hp.t}</div>
          <div style={{ fontSize: 13 }}>{trait.x.label}: <b>{trait.x.fmt(hp.x)}</b></div>
          <div style={{ fontSize: 13 }}>{trait.y.label}: <b>{trait.y.fmt(hp.y)}</b></div>
        </Tip>
      )}
    </div>
  )
}

function Evolution({ seasons, trait }: { seasons: Season[]; trait: Trait }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const vals = seasons.map(s => avgOf(s, trait.x.key))
  const h = 170, m = { l: 44, r: 10, t: 10, b: 30 }
  const iw = Math.max(10, width - m.l - m.r), ih = h - m.t - m.b
  const known = vals.filter((v): v is number => v !== null)
  if (known.length < 1) return null
  const lo = Math.min(...known), hi = Math.max(...known), pad = (hi - lo) * 0.25 || Math.abs(hi) * 0.05 || 1
  const ys = scaleLinear().domain([lo - pad, hi + pad]).range([ih, 0]).nice()
  const x = (i: number) => (seasons.length > 1 ? (i / (seasons.length - 1)) * iw : iw / 2)
  const pts = vals.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] !== null)
  const d = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p[0])},${ys(p[1])}`).join(' ')
  // Madden bands: a shaded block behind every other Madden
  const bands: { from: number; to: number; m: string }[] = []
  seasons.forEach((s, i) => { const b = bands.at(-1); if (b && b.m === s.madden) b.to = i; else bands.push({ from: i, to: i, m: s.madden }) })
  return (
    <div className="chart" ref={ref} style={{ height: h }}>
      {width > 0 && (
        <svg width={width} height={h}>
          <g transform={`translate(${m.l},${m.t})`}>
            {bands.length > 1 && bands.map((b, k) => (
              <g key={b.m}>
                {k % 2 === 1 && <rect x={x(b.from) - (iw / Math.max(1, seasons.length - 1)) / 2} y={0} width={(x(b.to) - x(b.from)) + iw / Math.max(1, seasons.length - 1)} height={ih} fill="var(--surface-2)" />}
                <text x={(x(b.from) + x(b.to)) / 2} y={10} textAnchor="middle" style={{ fontSize: 10, fontWeight: 700 }} className="ink2-text">M{edition(b.m)}</text>
              </g>
            ))}
            {ys.ticks(4).map(t => <g key={t}><line className="gridline" strokeDasharray="3 4" x1={0} x2={iw} y1={ys(t)} y2={ys(t)} /><text x={-6} y={ys(t)} dy="0.32em" textAnchor="end">{trait.x.fmt(t)}</text></g>)}
            {seasons.map((s, i) => <text key={i} x={x(i)} y={ih + 16} textAnchor="middle" style={{ fontSize: 10 }}>’{String(s.year).slice(2)}</text>)}
            <path d={d} fill="none" stroke="var(--s1)" strokeWidth={2} strokeLinejoin="round" />
            {pts.map(p => <circle key={p[0]} cx={x(p[0])} cy={ys(p[1])} r={3.5} fill="var(--s1)" stroke="var(--surface)" strokeWidth={1.5}><title>{`${short(seasons[p[0]])}: ${trait.x.fmt(p[1])}`}</title></circle>)}
          </g>
        </svg>
      )}
    </div>
  )
}

export default function Trends() {
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const f = useFiles<{ trends: TrendsFile | null }>({ trends: 'trends.json' })
  const all = useMemo(() => f?.trends?.seasons ?? [], [f])
  const maddens = useMemo(() => [...new Set(all.map(s => s.madden))].sort((a, b) => edition(b) - edition(a)), [all])
  const scope = sp.get('m') ?? 'all'
  const tab = (sp.get('tab') as TabKey) ?? 'off'
  const set = (k: string, v: string | null) => { const n = new URLSearchParams(sp); if (v === null) n.delete(k); else n.set(k, v); setSp(n, { replace: true }) }
  if (!f) return <Loading />
  if (!all.length) return <div className="empty">No trends file yet (build_data.py writes trends.json).</div>

  const inScope = all.filter(s => scope === 'all' || s.madden === scope)
  const tabTraits = TRAITS.filter(t => t.tab === tab)
  const boxSeasons = inScope.filter(s => s.full)
  const seasonsFor = (t: Trait) => (t.box ? boxSeasons : inScope)
  const usable = tabTraits.filter(t => seasonsFor(t).length > 0)
  const trait = usable.find(t => t.key === sp.get('t')) ?? usable[0]
  const pool = trait ? seasonsFor(trait) : []
  const season = pool.find(s => short(s) === sp.get('s')) ?? pool.at(-1)

  const tabs: { v: TabKey; label: string }[] = [{ v: 'off', label: 'Offense' }, { v: 'def', label: 'Defense' }, { v: 'score', label: 'Scoring' }]
  const scopeOpts = [{ v: 'all', label: 'Every Madden' }, ...maddens.map(m => ({ v: m, label: m }))]

  // the trait strip: league average now, change since the first season in scope, sparkline
  const card = (t: Trait) => {
    const ss = seasonsFor(t)
    const series = ss.map(s => avgOf(s, t.x.key))
    const now = series.at(-1) ?? null, first = series.find(v => v !== null) ?? null
    const delta = now !== null && first !== null && ss.length > 1 ? now - first : null
    const fmtD = (d: number) => (t.x.pct ? `${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(1)} pts` : `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(t.x.fmt(1).includes('.') ? 2 : 1)}`)
    const on = trait?.key === t.key
    return (
      <button key={t.key} className={`tr-card${on ? ' on' : ''}`} disabled={!ss.length} onClick={() => set('t', t.key)}>
        <div className="tr-card-l">
          <b>{t.label}</b>
          <small>{now === null ? 'no data in scope' : `${t.x.fmt(now)} league avg`}</small>
        </div>
        <div className="tr-card-r">
          {delta !== null && <b className={delta >= 0 ? 'good' : 'bad'}>{fmtD(delta)}</b>}
          {delta !== null && <small>since ’{String(ss[0].year).slice(2)}</small>}
        </div>
        <Spark values={series} up={(delta ?? 0) >= 0} />
      </button>
    )
  }

  const rows = season && trait ? Object.entries(season.teams).flatMap(([t, r]) => {
    const x = val(r, trait.x.key), y = val(r, trait.y.key)
    return x === null || y === null ? [] : [{ t, x, y }]
  }) : []
  const mx = rows.reduce((a, r) => a + r.x, 0) / (rows.length || 1), my = rows.reduce((a, r) => a + r.y, 0) / (rows.length || 1)
  const better = (a: number, b: number) => (trait?.y.invert ? a < b : a > b)
  const top5 = rows.filter(r => r.x >= mx && better(r.y, my) || (r.y === my && r.x >= mx)).sort((a, b) => (trait?.y.invert ? a.y - b.y : b.y - a.y)).slice(0, 5)
  const corr = (() => {
    if (rows.length < 4) return null
    const sx = Math.sqrt(rows.reduce((a, r) => a + (r.x - mx) ** 2, 0)), sy = Math.sqrt(rows.reduce((a, r) => a + (r.y - my) ** 2, 0))
    const c = rows.reduce((a, r) => a + (r.x - mx) * (r.y - my), 0) / (sx * sy || 1)
    return trait?.y.invert ? -c : c
  })()
  const corrWord = corr === null ? '' : Math.abs(corr) < 0.15 ? 'barely matters' : corr > 0 ? (corr > 0.45 ? 'pays off strongly' : 'tends to pay off') : (corr < -0.45 ? 'hurts badly' : 'tends to hurt')

  return (
    <div>
      <PageHead eyebrow="Season by season, Madden by Madden" title="League trends"
        right={<div className="tr-controls">
          <select className="select" value={scope} onChange={e => { const n = new URLSearchParams(sp); n.set('m', e.target.value); n.delete('s'); setSp(n, { replace: true }) }} aria-label="Which Maddens">
            {scopeOpts.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
          <Tabs value={tab} onChange={v => { const n = new URLSearchParams(sp); n.set('tab', v); n.delete('t'); setSp(n, { replace: true }) }} options={tabs} />
        </div>}>
        How the league plays and what works. Each trait plots how much a team does something against how well it went for them.
        Scores go back to {all[0].madden} {all[0].year}; style numbers come from box scores, which this site has for {all.filter(s => s.full).map(short).join(', ') || 'no seasons yet'}.
      </PageHead>

      {!usable.length ? (
        <div className="empty">No box-score seasons in {scope}: only scores were kept, so try the Scoring tab.</div>
      ) : trait && season && (
        <>
          <div className="tr-strip">{tabTraits.map(card)}</div>
          <div className="tr-main">
            <Card className="tr-plot" title={`${trait.label} · ${season.year}`} sub={<>{season.madden}{season.games < 272 ? ` · ${season.games} games saved` : ''} · logos are teams, the lines are league averages</>}
              right={<select className="select" value={short(season)} onChange={e => set('s', e.target.value)} aria-label="Season">
                {[...pool].reverse().map(s => <option key={short(s)} value={short(s)}>{s.year} · {s.madden}</option>)}
              </select>}>
              <Plot season={season} trait={trait} onPick={t => nav(`/teams/${slug(t)}`)} />
            </Card>
            <Card className="tr-side" title={trait.label} sub={trait.desc}>
              {corr !== null && <div className="tr-verdict"><span className="label">In {season.year}</span> doing more of it <b>{corrWord}</b> <span className="muted">(correlation {corr >= 0 ? '+' : '−'}{Math.abs(corr).toFixed(2)})</span></div>}
              <h3 className="tr-h">Top 5: high usage, high result</h3>
              <table className="t tight">
                <thead><tr><th>Team</th><th className="r">Usage</th><th className="r">Result</th></tr></thead>
                <tbody>
                  {top5.map(r => (
                    <tr key={r.t} style={{ cursor: 'pointer' }} onClick={() => nav(`/teams/${slug(r.t)}`)}>
                      <td><span className="tr-team"><Logo team={r.t} size={22} />{r.t}</span></td>
                      <td className="r num">{trait.x.fmt(r.x)}</td>
                      <td className="r num strong good">{trait.y.fmt(r.y)}</td>
                    </tr>
                  ))}
                  {!top5.length && <tr><td colSpan={3} className="muted">Nobody is above average on both.</td></tr>}
                </tbody>
              </table>
              <h3 className="tr-h" style={{ marginTop: 16 }}>League evolution</h3>
              <div className="muted" style={{ fontSize: 12, marginBottom: 4 }}>League average {trait.x.label.toLowerCase()}, {pool.length > 1 ? `${pool[0].year} to ${pool.at(-1)!.year}` : `${pool[0].year} only so far`}</div>
              <Evolution seasons={pool} trait={trait} />
            </Card>
          </div>

          <Card title="Season by season" sub={`League averages for every ${tab === 'off' ? 'offensive' : tab === 'def' ? 'defensive' : 'scoring'} trait · click a row to plot it`} className="section" flush>
            <div className="tr-table-wrap">
              <table className="t tight tr-table">
                <thead><tr><th>Trait</th><th>Measure</th>{(tab === 'score' ? inScope : boxSeasons).map(s => <th key={short(s)} className="r">{s.year}<small> M{edition(s.madden)}</small></th>)}</tr></thead>
                <tbody>
                  {usable.map(t => {
                    const ss = tab === 'score' ? inScope : boxSeasons
                    return (
                      <tr key={t.key} className={t.key === trait.key ? 'me' : ''} style={{ cursor: 'pointer' }} onClick={() => set('t', t.key)}>
                        <td><b>{t.label}</b></td>
                        <td className="muted">{t.x.label}</td>
                        {ss.map(s => { const v = avgOf(s, t.x.key); return <td key={short(s)} className="r num">{v === null ? '—' : t.x.fmt(v)}</td> })}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  )
}
