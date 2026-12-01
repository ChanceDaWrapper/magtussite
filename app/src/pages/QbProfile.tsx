import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useFiles, type CareersFile } from '../lib/data'
import { useLeague } from '../lib/league'
import { careerGrades, lineOf, metrics, OE, pctileAmong, rankAmong, splitGrader, tierOf, type Metrics, type Qb, type QbGame } from '../lib/qb'
import { leagueStrength } from '../lib/lineup'
import { ordinal } from '../lib/format'
import { Avatar, Loading, Logo, logoOf, slug } from '../components/ui'
import { LineChart, Radar, Scatter, TipRow } from '../components/charts'
import { GradeBadge, p1, pm1, tierVar, useQbSeason } from './QbAnnual'

const SECTIONS = [
  ['season', 'Grade by season'], ['eff', 'Efficiency'], ['week', 'Grade by week'], ['dist', 'Distribution'], ['profile', 'Grading profile'],
  ['splits', 'Situations'], ['compare', 'Side by side'], ['cpoe', 'Ratings vs reality'], ['skills', 'Skill profile'], ['protection', 'Protection'],
  ['rushing', 'Rushing'], ['security', 'Ball security'], ['targets', 'Where the ball goes'], ['clutch', 'Crunch time'], ['log', 'Game log'],
] as const

function Section({ n, id, title, note, children, right }: { n: number; id: string; title: string; note?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="qp-sec fade-in" id={id}>
      <div className="qp-sec-head">
        <span className="qp-num">{String(n).padStart(2, '0')}</span>
        <div className="qp-sec-t"><h2 className="display">{title}</h2>{note && <p>{note}</p>}</div>
        {right}
      </div>
      {children}
    </section>
  )
}

function Ring({ value, top, sub, color, size = 150, stroke = 14 }: { value: number; top: ReactNode; sub?: ReactNode; color: string; size?: number; stroke?: number }) {
  const r = size / 2 - stroke, c = 2 * Math.PI * r, k = Math.max(0, Math.min(1, value / 100))
  return (
    <div className="qp-ring" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={stroke} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeDasharray={`${c * k} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ filter: `drop-shadow(0 0 6px ${color})` }} />
      </svg>
      <div className="qp-ring-in"><b className="num">{top}</b>{sub && <span>{sub}</span>}</div>
    </div>
  )
}
const RankChip = ({ r, n }: { r: number | null; n: number }) => (r ? <span className={`qp-rk ${r <= Math.ceil(n / 4) ? 'top' : r > n - Math.ceil(n / 4) ? 'low' : ''}`}><b>{ordinal(r)}</b> of {n}</span> : <span className="qp-rk">—</span>)
/** A 0-1 percentile as a segmented meter, coloured from red to green. */
const Pctl = ({ v }: { v: number }) => <span className="qp-pm" style={{ ['--v' as string]: `${Math.round(v * 100)}%`, ['--c' as string]: v >= 0.75 ? 'var(--good)' : v <= 0.25 ? 'var(--bad)' : 'var(--qg-avg)' }}><i /></span>

export default function QbProfile() {
  const { id } = useParams()
  const nav = useNavigate()
  const { league, teams } = useLeague()
  const { S, loading, players, logs } = useQbSeason()
  const cf = useFiles<{ careers: CareersFile | null }>({ careers: 'careers.json' })
  const [scat, setScat] = useState<'tdint' | 'acc'>('tdint')
  const [cmpPick, setCmpTab] = useState<number | null>(null)
  const q = S?.qbs.find(x => String(x.id) === id)
  const Q = S?.qualified ?? []
  const N = Q.length
  const grader = useMemo(() => (S ? splitGrader(S) : null), [S])
  const strength = useMemo(() => (players.length ? leagueStrength(players, league.teams) : []), [players, league.teams])

  if (loading || !cf) return <Loading />
  if (!S || !q || !grader) return <div className="empty">That quarterback has no passing this season. <Link to="/qbs">Back to the QB Annual</Link></div>
  const p = q.player, t = teams.get(q.team)
  const pool = q.qualified ? Q : [...Q, q]
  const rk = (f: (x: Qb) => number, dir: 1 | -1 = 1) => rankAmong(Q.map(f), f(q), dir)
  const pc = (f: (x: Qb) => number, dir: 1 | -1 = 1) => pctileAmong(pool.map(f), f(q), dir)
  const idx = Q.findIndex(x => x.id === q.id)
  const prev = idx > 0 ? Q[idx - 1] : null, next = idx >= 0 && idx < N - 1 ? Q[idx + 1] : null
  const W = q.games.filter(g => g.res === 'W').length, L = q.games.filter(g => g.res === 'L').length

  // ---- splits
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0 }
  const medAllowed = median([...S.allowed.values()])
  type Split = { group: string; label: string; f: (x: QbGame, all: QbGame[]) => boolean }
  const SPLITS: Split[] = [
    { group: 'Location', label: 'Home', f: x => x.home === true }, { group: 'Location', label: 'Away', f: x => x.home === false },
    { group: 'Result', label: 'Wins', f: x => x.res === 'W' }, { group: 'Result', label: 'Losses', f: x => x.res === 'L' },
    { group: 'Opponent', label: 'Top-half defenses', f: x => (S.allowed.get(x.opp) ?? 0) <= medAllowed }, { group: 'Opponent', label: 'Bottom-half defenses', f: x => (S.allowed.get(x.opp) ?? 0) > medAllowed },
    { group: 'Division', label: 'Division', f: x => x.div }, { group: 'Division', label: 'Non-division', f: x => !x.div },
    { group: 'Game script', label: 'One-score games', f: x => x.pf !== null && Math.abs(x.pf - x.pa!) <= 8 }, { group: 'Game script', label: 'Decided by 9+', f: x => x.pf !== null && Math.abs(x.pf - x.pa!) > 8 },
    { group: 'The line', label: 'Favorite', f: x => (x.spreadFor ?? 0) > 0 }, { group: 'The line', label: 'Underdog', f: x => (x.spreadFor ?? 0) < 0 },
    { group: 'Timeline', label: 'Early starts', f: (x, all) => all.indexOf(x) < Math.ceil(all.length / 2) }, { group: 'Timeline', label: 'Recent starts', f: (x, all) => all.indexOf(x) >= Math.ceil(all.length / 2) },
  ]
  const splitRows = SPLITS.map(s => {
    const mine = grader(q.games.filter(x => s.f(x, q.games)))
    const others = Q.map(o => grader(o.games.filter(x => s.f(x, o.games)))?.grade).filter((v): v is number => v !== undefined)
    return { ...s, r: mine, rank: mine ? 1 + others.filter(v => v > mine.grade).length : null, n: others.length }
  })
  // wins/losses are left out of the highlights: every passer grades better in his wins, so the rank says little
  const withRank = splitRows.filter(s => s.r && s.r.n >= 2 && s.rank && s.group !== 'Result')
  const PAIRS = [['Wins', 'Losses'], ['Home', 'Away'], ['Favorite', 'Underdog'], ['Top-half defenses', 'Bottom-half defenses']]
  const pairOk = PAIRS.map(([a, b]) => !!splitRows.find(s => s.label === a)?.r && !!splitRows.find(s => s.label === b)?.r)
  const cmpTab = cmpPick !== null && pairOk[cmpPick] ? cmpPick : Math.max(0, pairOk.indexOf(true))
  const best = [...withRank].sort((a, b) => a.rank! / a.n - b.rank! / b.n)[0], worst = [...withRank].sort((a, b) => b.rank! / b.n - a.rank! / a.n)[0]

  // ---- history
  const hist = careerGrades(cf.careers?.careers, p?.uid, q.id, p?.name ?? '').filter(h => h.year < league.year)
  const lgPass = S.qbs.reduce((a, x) => ({ n: a.n + x.line.yds + 20 * x.line.td - 45 * x.line.int, d: a.d + x.line.att }), { n: 0, d: 0 })
  const nowAyA = q.line.att ? (q.line.yds + 20 * q.line.td - 45 * q.line.int) / q.line.att : 0
  const seasons = [...hist.map(h => ({ year: h.year, grade: h.grade, rank: h.rank, n: h.n, ayA: h.ayA, lgAyA: h.lgAyA, team: h.team, att: h.att })),
    { year: league.year, grade: q.grade, rank: q.qualified ? q.rank : 0, n: N, ayA: nowAyA, lgAyA: lgPass.n / Math.max(1, lgPass.d), team: q.team, att: q.line.att }]

  // ---- targets
  const targets = (() => {
    const t2 = logs?.receiving
    const pm = new Map(players.map(x => [x.id, x]))
    const acc = new Map<number, { rec: number; yds: number; td: number; yac: number }>()
    if (t2) {
      const ci = Object.fromEntries(t2.cols.map((c, i) => [c, i]))
      const share = new Map(q.games.map(x => [`${x.team}|${x.week}`, x.share]))
      for (const r of t2.rows) {
        const s = share.get(`${r[ci.team]}|${r[ci.week]}`)
        if (!s) continue
        const o = acc.get(Number(r[ci.id])) ?? { rec: 0, yds: 0, td: 0, yac: 0 }
        o.rec += Number(r[ci.rec] || 0) * s; o.yds += Number(r[ci.yds] || 0) * s; o.td += Number(r[ci.td] || 0) * s; o.yac += Number(r[ci.yac] || 0) * s
        acc.set(Number(r[ci.id]), o)
      }
    }
    const rows = [...acc.entries()].map(([pid, v]) => ({ p: pm.get(pid), pid, ...v })).filter(r => r.rec > 0.4).sort((a, b) => b.yds - a.yds)
    const tot = rows.reduce((a, r) => a + r.yds, 0) || 1
    const grp = (r: (typeof rows)[number]) => (r.p?.pos === 'WR' ? 'Wide receivers' : r.p?.pos === 'TE' ? 'Tight ends' : r.p?.pos === 'HB' || r.p?.pos === 'FB' ? 'Running backs' : 'Others')
    const COLORS: Record<string, string> = { 'Wide receivers': 'var(--s1)', 'Tight ends': 'var(--s2)', 'Running backs': 'var(--s3)', Others: 'var(--s7)' }
    const groups = ['Wide receivers', 'Tight ends', 'Running backs', 'Others'].map(g => ({ g, color: COLORS[g], share: rows.filter(r => grp(r) === g).reduce((a, r) => a + r.yds, 0) / tot })).filter(g => g.share > 0.005)
    return { rows: rows.slice(0, 6), groups, tot }
  })()

  const olRank = (() => { const vals = strength.map(s => s.g.OL), me = strength.find(s => s.team === q.team)?.g.OL ?? 0; return strength.length ? rankAmong(vals, me) : null })()
  const ratingRank = (k: string) => { const vals = pool.map(x => x.player?.ratings?.[k] ?? 0); return { v: p?.ratings?.[k] ?? 0, r: rankAmong(vals, p?.ratings?.[k] ?? 0), n: pool.length } }

  const close = q.games.filter(x => x.pf !== null && Math.abs(x.pf - x.pa!) <= 8)
  const closeLine = close.length ? metrics(lineOf(close)) : null
  const closeRec = close.reduce((a, x) => [a[0] + (x.res === 'W' ? 1 : 0), a[1] + (x.res === 'L' ? 1 : 0)], [0, 0])
  const closePool = Q.map(o => { const gs = o.games.filter(x => x.pf !== null && Math.abs(x.pf - x.pa!) <= 8); return gs.length ? { o, m: metrics(lineOf(gs)), g: grader(gs)!.grade } : null }).filter(Boolean) as { o: Qb; m: Metrics; g: number }[]
  const closeRk = (f: (m: Metrics) => number, dir: 1 | -1 = 1) => (closeLine ? rankAmong(closePool.map(c => f(c.m)), f(closeLine), dir) : null)

  const BUCKETS = [[0, 50, 'Under 50', 30], [50, 60, '50s', 55], [60, 70, '60s', 65], [70, 80, '70s', 75], [80, 90, '80s', 85], [90, 101, '90+', 95]] as const
  const allGames = S.qbs.flatMap(x => x.games).filter(x => x.att + x.sk >= 10)
  const starts = q.games.filter(x => x.att + x.sk >= 10)
  const gm = (x: QbGame) => metrics(lineOf([x]))

  // skill radar: percentiles among qualifiers
  const SKILLS: [string, number, 'S' | 'U'][] = [
    ['Accuracy', pc(x => x.m.cmpPct), 'S'], ['Arm', pc(x => x.m.ypa), 'S'], ['Pocket', pc(x => x.m.sackPct, -1), 'S'], ['Efficiency', pc(x => x.m.aypAdj), 'S'],
    ['Volume', pc(x => x.m.dbPerG), 'S'], ['Scoring', pc(x => x.m.tdPct), 'U'], ['Ball security', pc(x => x.m.intPct, -1), 'U'], ['Legs', pc(x => x.m.rushPerG), 'U'],
  ]
  const poolCmpLine = pool.filter(x => x.player?.ratings)

  return (
    <div className="qp" style={{ ['--tc' as string]: t?.color ?? '#223', ['--tc2' as string]: t?.color2 ?? '#111', ['--tcb' as string]: t?.bright ?? '#7aa' }}>
      <div className="qp-top">
        <Link to="/qbs" className="qp-back">‹ QB Annual</Link>
        <div className="qp-switch">
          <select className="select" value={q.id} onChange={e => nav(`/qbs/${e.target.value}`)} aria-label="Pick a quarterback">
            {Q.map(x => <option key={x.id} value={x.id}>#{x.rank} {x.player?.name}</option>)}
            {!q.qualified && <option value={q.id}>{p?.name} (not ranked)</option>}
          </select>
          <button className="select" disabled={!prev} onClick={() => prev && nav(`/qbs/${prev.id}`)} aria-label="Previous quarterback">‹</button>
          <button className="select" disabled={!next} onClick={() => next && nav(`/qbs/${next.id}`)} aria-label="Next quarterback">›</button>
        </div>
      </div>

      <header className="qp-hero">
        <img className="qp-mark" src={logoOf(q.team)} alt="" />
        <div className="qp-id">
          <span className="qp-pill"><Logo team={q.team} size={16} />{q.team} · {league.year} season</span>
          <h1 className="display">{p?.name ?? 'Unknown'}</h1>
          <div className="qp-sub">{p ? `${p.ovr} OVR · ${p.age} yrs · ${p.dev} · ` : ''}{W}-{L} as the starter</div>
          <div className="qp-tags">
            <span style={{ background: tierVar(q.grade) }}>{tierOf(q.grade).label}</span>
            {best && <span>Best: {best.label.toLowerCase()}</span>}
            <span>CPOE {pm1(q.oe.cmp)}</span>
          </div>
        </div>
        <div className="qp-face">{p?.img ? <img src={p.img} alt="" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.visibility = 'hidden' }} /> : null}</div>
      </header>
      <div className="qp-kpis">
        <div className="qp-kpi qp-gcard"><Ring size={78} stroke={9} value={q.grade} color={tierVar(q.grade)} top={q.grade.toFixed(1)} /><div><span className="label">{league.year} QB grade</span><b>{q.qualified ? <>{ordinal(q.rank)} <small>/ {N}</small></> : <small>not ranked</small>}</b></div></div>
        {([['Comp / Att', `${q.line.cmp}/${q.line.att}`, p1(q.m.cmpPct)], ['Yards', q.line.yds.toLocaleString(), `${q.m.ypa.toFixed(1)} per att`], ['Touchdowns', q.line.td, p1(q.m.tdPct)],
          ['Interceptions', q.line.int, p1(q.m.intPct)], ['ANY/A', q.m.anya.toFixed(2), `${q.m.anya - S.league.anya >= 0 ? '+' : '−'}${Math.abs(q.m.anya - S.league.anya).toFixed(2)} vs avg`]] as [string, ReactNode, string][])
          .map(([l, v, s]) => <div key={l} className="qp-kpi"><span className="label">{l}</span><b className="num">{v}</b><small className="muted">{s}</small></div>)}
      </div>

      <nav className="qp-chips" aria-label="Sections">{SECTIONS.map(([k, l], i) => <a key={k} href={`#${k}`} onClick={e => { e.preventDefault(); document.getElementById(k)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}><i>{String(i + 1).padStart(2, '0')}</i>{l}</a>)}</nav>

      <Section n={1} id="season" title="QB grade by season" note={hist.length ? 'Earlier seasons come from season totals only (no sacks, drops or schedule in those files), graded on the same scale.' : 'His seasons in this Madden, graded against every qualifying passer that year.'}>
        <div className="qp-seasons">
          {seasons.map((s, i) => {
            const d = i ? s.grade - seasons[i - 1].grade : null
            return (
              <div key={s.year} className="qp-season" style={{ ['--gc' as string]: tierVar(s.grade) }}>
                <Ring value={s.grade} color={tierVar(s.grade)} top={s.grade.toFixed(1)} sub={s.rank ? `${ordinal(s.rank)} of ${s.n}` : 'not ranked'} />
                <b className="display">{s.year}</b>
                <span className="muted"><Logo team={s.team} size={14} /> {s.team} · {s.att} att</span>
                {d !== null && <span className={`qp-delta ${d >= 0 ? 'up' : 'down'}`}>{d >= 0 ? '▲' : '▼'} {Math.abs(d).toFixed(1)}</span>}
              </div>
            )
          })}
        </div>
      </Section>

      <Section n={2} id="eff" title="Efficiency" note="Adjusted yards per attempt by season (TDs +20, picks −45) against the league, and his adjusted net yards per dropback week by week.">
        <div className="qp-eff">
          <div className="qp-effcards">
            {seasons.map(s => { const d = s.ayA - s.lgAyA; return (
              <div key={s.year} className="qp-effcard">
                <span className="label">{s.year}</span>
                <div className="qp-effbar"><i style={{ width: `${Math.min(100, (s.ayA / 14) * 100)}%` }} /><em style={{ left: `${Math.min(100, (s.lgAyA / 14) * 100)}%` }} title={`League ${s.lgAyA.toFixed(1)}`} /></div>
                <div className="qp-effnums"><b className="num">{s.ayA.toFixed(1)}</b><span className={`num ${d >= 0 ? 'good' : 'bad'}`}>{d >= 0 ? '+' : '−'}{Math.abs(d).toFixed(1)} vs league {s.lgAyA.toFixed(1)}</span></div>
              </div>) })}
          </div>
          <div className="qp-effchart">
            <LineChart height={230} area curve="monotone" x={q.games.map(x => (x.playoff ? 'PO' : `W${x.week}`))} yFmt={v => v.toFixed(0)}
              series={[{ id: 'me', label: p?.last ?? 'QB', color: t?.bright ?? 'var(--s1)', values: q.games.map(x => +gm(x).anya.toFixed(2)) },
                { id: 'lg', label: 'League average', color: 'var(--muted)', values: q.games.map(() => +S.league.anya.toFixed(2)) }]} />
          </div>
        </div>
      </Section>

      <Section n={3} id="week" title="QB grade by week" note="Every start, coloured by grade. The dashed lines are his season grade and a league-average starter (70). Click a bar to open the game.">
        {(() => {
          const H = 230, y = (g: number) => H - (Math.max(0, g) / 100) * H
          return (
            <div className="qp-wk-wrap">
              <div className="qp-wk-ref" style={{ top: y(70) }}><span>avg 70</span></div>
              <div className="qp-wk-ref me" style={{ top: y(q.grade) }}><span>{p?.last} {q.grade.toFixed(1)}</span></div>
              <div className="qp-weeks" style={{ height: H }}>
                {q.games.map(x => (
                  <Link key={x.week} to={x.gameId ? `/games/${x.gameId}` : '#'} className="qp-wk" title={`${x.playoff ? 'Playoffs' : `Week ${x.week}`} ${x.home ? 'vs' : '@'} ${x.opp}${x.res ? ` · ${x.res} ${x.pf}-${x.pa}` : ''}\n${x.cmp}/${x.att}, ${x.yds} yds, ${x.td} TD, ${x.int} INT, ${x.sk} sk${x.ryds ? ` · ${x.ryds} rush yds` : ''}`}>
                    <i style={{ height: `${Math.max(3, x.grade)}%`, ['--gc' as string]: tierVar(x.grade) }}><span className="num">{x.grade.toFixed(0)}</span></i>
                  </Link>
                ))}
              </div>
              <div className="qp-wk-axis">
                {q.games.map(x => (
                  <div key={x.week}>
                    <img src={logoOf(x.opp)} alt={x.opp} width={22} height={22} />
                    <span className={`qp-res ${x.res === 'W' ? 'w' : x.res === 'L' ? 'l' : ''}`}>{x.res ?? '–'}{x.pf !== null ? ` ${x.pf}-${x.pa}` : ''}</span>
                    <small className="num">{x.cmp}/{x.att} · {x.yds}</small>
                    <small className="num">{x.td}-{x.int}</small>
                    <b>{x.playoff ? 'PO' : `W${x.week}`}</b>
                  </div>
                ))}
              </div>
            </div>
          )
        })()}
      </Section>

      <Section n={4} id="dist" title="Game grade distribution" note="How his starts (10+ dropbacks) spread across the grade scale, next to every start in the league this season.">
        {(() => {
          const rows = BUCKETS.map(([lo, hi, l, mid]) => ({ l, mid, me: starts.filter(x => x.grade >= lo && x.grade < hi).length, meP: starts.filter(x => x.grade >= lo && x.grade < hi).length / Math.max(1, starts.length), lg: allGames.filter(x => x.grade >= lo && x.grade < hi).length / Math.max(1, allGames.length) }))
          const max = Math.max(...rows.flatMap(r => [r.meP, r.lg]), 0.01)
          return <>
            <div className="qp-distchips">
              <span style={{ ['--c' as string]: 'var(--qg-elite)' }}><b className="num">{starts.filter(x => x.grade >= 90).length}</b> elite starts</span>
              <span style={{ ['--c' as string]: 'var(--qg-high)' }}><b className="num">{starts.filter(x => x.grade >= 80).length}</b> starts of 80+</span>
              <span style={{ ['--c' as string]: 'var(--qg-low)' }}><b className="num">{starts.filter(x => x.grade < 50).length}</b> clunkers under 50</span>
              <span style={{ ['--c' as string]: 'var(--tcb)' }}>Median start <b className="num">{(starts.map(x => x.grade).sort((a, b) => a - b)[Math.floor(starts.length / 2)] ?? 0).toFixed(1)}</b></span>
            </div>
            <div className="qp-hist">{rows.map(r => (
              <div key={r.l} className="qp-hcol">
                <div className="qp-hbars">
                  <div className="me" style={{ height: `${(r.meP / max) * 100}%`, ['--gc' as string]: tierVar(r.mid) }}><span>{r.me ? `${r.me}` : ''}</span></div>
                  <div className="lg" style={{ height: `${(r.lg / max) * 100}%` }}><span>{Math.round(r.lg * 100)}%</span></div>
                </div>
                <b style={{ color: tierVar(r.mid) }}>{r.l}</b>
              </div>))}</div>
            <div className="qp-legend"><span><i className="me" />{p?.last}'s starts (count)</span><span><i className="lg" />League share</span></div>
          </>
        })()}
      </Section>

      <Section n={5} id="profile" title="Grading profile" note="Every qualifying passer. Hover a point for details, click to open that quarterback."
        right={<div className="tabs">
          <button className={scat === 'tdint' ? 'on' : ''} onClick={() => setScat('tdint')}>TD vs INT rate</button>
          <button className={scat === 'acc' ? 'on' : ''} onClick={() => setScat('acc')}>Comp % vs yards per attempt</button>
        </div>}>
        <Scatter height={400} highlight={String(q.id)} onPick={pid => nav(`/qbs/${pid}`)}
          xLabel={scat === 'tdint' ? 'Touchdown rate' : 'Completion %'} yLabel={scat === 'tdint' ? 'Interception rate (fewer is higher)' : 'Yards per attempt'}
          xFmt={v => `${(v * 100).toFixed(scat === 'tdint' ? 1 : 0)}%`} yFmt={v => (scat === 'tdint' ? `${(-v * 100).toFixed(1)}%` : v.toFixed(1))}
          quadrants={scat === 'tdint' ? ['Aggressive and careful', 'Careful', 'Struggling', 'Gunslinger'] : ['Accurate and explosive', 'Boom or bust', 'Struggling', 'Dink and dunk']}
          points={pool.map(x => ({ id: String(x.id), x: scat === 'tdint' ? x.m.tdPct : x.m.cmpPct, y: scat === 'tdint' ? -x.m.intPct : x.m.ypa, color: teams.get(x.team)?.bright ?? '#888', logo: logoOf(x.team), label: x.player?.last ?? '', size: x.id === q.id ? 34 : 22, tag: x.id === q.id ? x.player?.last : undefined }))}
          tip={pt => { const x = pool.find(z => String(z.id) === pt.id)!; return <><div className="tip-title">{x.player?.name} · {x.team}</div><TipRow label="Grade" value={x.grade.toFixed(1)} bold /><TipRow label="TD / INT" value={`${p1(x.m.tdPct)} / ${p1(x.m.intPct)}`} /><TipRow label="Comp / Y/A" value={`${p1(x.m.cmpPct)} / ${x.m.ypa.toFixed(1)}`} /></> }} />
      </Section>

      <Section n={6} id="splits" title="Grades by situation" note={`Each pair of situations side by side, graded on the season scale. Ranks are among the ${N} qualifiers.`}>
        {best && worst && (
          <div className="qp-hl">
            <div className="good"><span className="label">Where he wins</span><b className="display">{best.label}</b><div><span className="num big" style={{ color: tierVar(best.r!.grade) }}>{best.r!.grade.toFixed(1)}</span><span>{ordinal(best.rank!)} of {best.n} quarterbacks</span></div></div>
            <div className="bad"><span className="label">Pressure point</span><b className="display">{worst.label}</b><div><span className="num big" style={{ color: tierVar(worst.r!.grade) }}>{worst.r!.grade.toFixed(1)}</span><span>{ordinal(worst.rank!)} of {worst.n} quarterbacks</span></div></div>
          </div>
        )}
        <div className="qp-fly">
          {[...new Set(SPLITS.map(s => s.group))].map(gname => {
            const [a, b] = splitRows.filter(s => s.group === gname)
            const side = (s: typeof a, dir: 'l' | 'r') => (
              <div className={`qp-fside ${dir}`}>
                <div className="qp-flab"><b>{s.label}</b><small className="muted">{s.r ? `${s.r.n} g · ${s.r.m.db} db` : 'no games'}</small></div>
                <div className="qp-fbar">{s.r && <i style={{ width: `${s.r.grade}%`, ['--gc' as string]: tierVar(s.r.grade) }}><span className="num">{s.r.grade.toFixed(1)}</span></i>}</div>
                <RankChip r={s.r ? s.rank : null} n={s.n} />
              </div>
            )
            return <div key={gname} className="qp-frow">{side(a, 'l')}<span className="qp-fmid">{gname}</span>{side(b, 'r')}</div>
          })}
        </div>
      </Section>

      <Section n={7} id="compare" title="Side by side" note="The same quarterback in two kinds of games. The brighter side wins each line."
        right={<div className="tabs">{PAIRS.map((pp, i) => <button key={i} disabled={!pairOk[i]} title={pairOk[i] ? undefined : 'No games on one side yet'} className={i === cmpTab ? 'on' : ''} onClick={() => setCmpTab(i)}>{pp[0].split(' ')[0]} / {pp[1].split(' ')[0]}</button>)}</div>}>
        {(() => {
          const [la, lb] = PAIRS[cmpTab]
          const A = splitRows.find(s => s.label === la)?.r, B = splitRows.find(s => s.label === lb)?.r
          const rows: [string, (m: Metrics) => number, (v: number) => string, 1 | -1][] = [['Completion %', m => m.cmpPct, p1, 1], ['Yards / attempt', m => m.ypa, v => v.toFixed(1), 1], ['ANY/A', m => m.anya, v => v.toFixed(2), 1],
            ['TD rate', m => m.tdPct, p1, 1], ['INT rate', m => m.intPct, p1, -1], ['Sack rate', m => m.sackPct, p1, -1], ['Passer rating', m => m.rating, v => v.toFixed(1), 1], ['Rush value / game', m => m.rushPerG, v => v.toFixed(1), 1]]
          if (!A || !B) return <div className="muted">Not enough games on one side yet.</div>
          const aWins = rows.filter(([, f, , dir]) => dir * (f(A.m) - f(B.m)) > 0).length
          return (
            <div className="qp-versus">
              <div className="qp-vcard a"><span className="label">{la}</span><b className="num" style={{ color: tierVar(A.grade) }}>{A.grade.toFixed(1)}</b><span>{A.n} games · {A.m.db} dropbacks</span><em>Better in {aWins} of {rows.length}</em></div>
              <div className="qp-vrows">
                {rows.map(([l, f, fmt, dir]) => {
                  const a = f(A.m), b = f(B.m), mx = Math.max(Math.abs(a), Math.abs(b), 1e-9), aw = dir * (a - b) > 0, bw = dir * (b - a) > 0
                  return (
                    <div key={l} className="qp-vrow">
                      <span className={`num ${aw ? 'win' : ''}`}>{fmt(a)}</span>
                      <div className="bar l"><i style={{ width: `${(Math.abs(a) / mx) * 100}%` }} className={aw ? 'win a' : ''} /></div>
                      <span className="lab">{l}</span>
                      <div className="bar"><i style={{ width: `${(Math.abs(b) / mx) * 100}%` }} className={bw ? 'win b' : ''} /></div>
                      <span className={`num ${bw ? 'win' : ''}`}>{fmt(b)}</span>
                    </div>
                  )
                })}
              </div>
              <div className="qp-vcard b"><span className="label">{lb}</span><b className="num" style={{ color: tierVar(B.grade) }}>{B.grade.toFixed(1)}</b><span>{B.n} games · {B.m.db} dropbacks</span><em>Better in {rows.length - aWins} of {rows.length}</em></div>
            </div>
          )
        })()}
      </Section>

      <Section n={8} id="cpoe" title="Ratings vs reality" note="What his Madden ratings say he should produce, from a fit across every passer this season, against what he actually did. Green means he's beating his ratings.">
        <div className="qp-cpoe">
          <div className="qp-cpoe-hero" style={{ ['--c' as string]: q.oe.cmp >= 0 ? 'var(--good)' : 'var(--bad)' }}>
            <span className="label">Completion % over expected</span>
            <b className="num">{pm1(q.oe.cmp)}</b>
            <span>{p1(q.m.cmpPct)} actual · {p1(q.exp.cmp)} expected from his accuracy</span>
            {q.qualified && <RankChip r={rk(x => x.oe.cmp)} n={N} />}
            <div className="qp-target">
              {(['throwAccDeep', 'throwAccMid', 'throwAccShort'] as const).map((k, i) => { const rr = ratingRank(k); return <div key={k} className={`qp-tr r${i}`} style={{ ['--k' as string]: `${Math.max(0, (rr.v - 60) * 2.5)}%` }}><span className="num">{rr.v || '—'}</span></div> })}
              <div className="qp-tlab">{(['Deep', 'Mid', 'Short'] as const).map((l, i) => { const rr = ratingRank(['throwAccDeep', 'throwAccMid', 'throwAccShort'][i]); return <span key={l}>{l} <b>{rr.v}</b> <small>{ordinal(rr.r)}</small></span> })}</div>
            </div>
          </div>
          <div className="qp-oe">
            {OE.map(o => {
              const ev = q.exp[o.key], av = o.key === 'cmp' ? q.m.cmpPct : o.key === 'ypa' ? q.m.ypa : o.key === 'sack' ? q.m.sackPct : o.key === 'int' ? q.m.intPct : q.m.rushPerG
              const good = o.dir * q.oe[o.key] >= 0
              const vals = pool.flatMap(x => [x.exp[o.key], o.y(x.m)]), lo = Math.min(...vals), hi = Math.max(...vals), pos = (v: number) => `${hi > lo ? ((v - lo) / (hi - lo)) * 100 : 50}%`
              return (
                <div key={o.key} className={`qp-oerow ${good ? 'good' : 'bad'}`}>
                  <div className="qp-oelab"><b>{o.label}</b><small className="muted">{o.rating}</small></div>
                  <div className="qp-db">
                    <i className="seg" style={{ left: `min(${pos(ev)}, ${pos(av)})`, width: `${Math.abs(parseFloat(pos(av)) - parseFloat(pos(ev)))}%` }} />
                    <i className="exp" style={{ left: pos(ev) }} title={`Expected ${o.fmt(ev)}`} />
                    <i className="act" style={{ left: pos(av) }} title={`Actual ${o.fmt(av)}`} />
                  </div>
                  <span className="num qp-oev">{o.fmt(ev)} → <b>{o.fmt(av)}</b></span>
                  <span className="num qp-oed">{o.ofmt(q.oe[o.key])}</span>
                  <RankChip r={q.qualified ? rk(x => x.oe[o.key], o.dir) : null} n={N} />
                </div>
              )
            })}
            <div className="qp-legend left"><span><i className="exp" />Expected from ratings</span><span><i className="act" />Actual</span></div>
          </div>
        </div>
        <div className="qp-cpoe-chart">
          <Scatter height={320} diagonal highlight={String(q.id)} onPick={pid => nav(`/qbs/${pid}`)} xLabel="Expected completion % (from accuracy ratings)" yLabel="Actual completion %"
            xFmt={v => `${(v * 100).toFixed(0)}%`} yFmt={v => `${(v * 100).toFixed(0)}%`} quadrants={['', 'Beating his ratings', '', 'Below his ratings']}
            points={poolCmpLine.map(x => ({ id: String(x.id), x: x.exp.cmp, y: x.m.cmpPct, color: teams.get(x.team)?.bright ?? '#888', logo: logoOf(x.team), label: x.player?.last ?? '', size: x.id === q.id ? 32 : 20, tag: x.id === q.id ? x.player?.last : undefined }))}
            tip={pt => { const x = poolCmpLine.find(z => String(z.id) === pt.id)!; return <><div className="tip-title">{x.player?.name}</div><TipRow label="Expected" value={p1(x.exp.cmp)} /><TipRow label="Actual" value={p1(x.m.cmpPct)} /><TipRow label="CPOE" value={pm1(x.oe.cmp)} bold /></> }} />
        </div>
      </Section>

      <Section n={9} id="skills" title="Skill profile" note="Percentile among qualifying passers on eight skills. Stable skills (S) carry over from year to year. Unstable ones (U) swing with a handful of plays, the receivers and the schedule.">
        <div className="qp-skills">
          <div className="qp-radar"><Radar size={440} min={0} max={100} axes={SKILLS.map(s => `${s[0]} (${s[2]})`)}
            series={[{ id: 'me', label: p?.last ?? 'QB', color: t?.bright ?? 'var(--s1)', values: SKILLS.map(s => Math.round(s[1] * 100)), fill: true }, { id: 'avg', label: 'Median', color: 'var(--muted)', values: SKILLS.map(() => 50), dash: true }]} /></div>
          <div className="qp-skilllist">
            {(['S', 'U'] as const).map(k => (
              <div key={k}>
                <div className="qp-gh">{k === 'S' ? 'Stable skills' : 'Unstable skills'}</div>
                {SKILLS.filter(s => s[2] === k).map(([l, v]) => <div key={l} className="qp-skill"><span>{l}</span><Pctl v={v} /><b className="num" style={{ color: v >= 0.75 ? 'var(--good)' : v <= 0.25 ? 'var(--bad)' : 'var(--ink)' }}>{Math.round(v * 100)}</b></div>)}
              </div>
            ))}
          </div>
        </div>
      </Section>

      <Section n={10} id="protection" title="Protection" note="Sacks are part pass rush, part offensive line, part quarterback. The line rank is the starters' average rating.">
        <div className="qp-tiles">
          {([['Sacks taken', q.line.sk, null, 'var(--bad)'], ['Sack rate', p1(q.m.sackPct), rk(x => x.m.sackPct, -1), 'var(--tcb)'], ['Offensive line', olRank ? ordinal(olRank) : '—', null, 'var(--s1)'], ['Break sack rating', ratingRank('breakSack').v, ratingRank('breakSack').r, 'var(--s3)'], ['Throw under pressure', ratingRank('throwUnderPressure').v, ratingRank('throwUnderPressure').r, 'var(--s7)']] as [string, ReactNode, number | null, string][])
            .map(([l, v, r, c]) => <div key={l} className="qp-tile" style={{ ['--c' as string]: c }}><b className="num">{v}</b><span className="label">{l}</span>{r ? <RankChip r={r} n={pool.length} /> : l === 'Offensive line' ? <span className="muted">of 32 lines</span> : null}</div>)}
        </div>
        <div className="qp-sackwk">{q.games.map(x => { const db = x.att + x.sk; return <div key={x.week} title={`Week ${x.week}: ${x.sk} sacks on ${db} dropbacks`}><i style={{ height: `${Math.min(100, (x.sk / Math.max(1, db)) * 500)}%` }} /><small>{x.sk}</small><span>{x.playoff ? 'PO' : x.week}</span></div> })}</div>
        <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Sacks by week (bar height = sack rate that game)</div>
      </Section>

      <Section n={11} id="rushing" title="Rushing" note="Rushing value = yards, +20 per touchdown, −45 per fumble.">
        <div className="qp-rush">
          <div className="qp-ring-col"><Ring value={pc(x => x.m.rushPerG) * 100} color="var(--tcb)" top={q.m.rushPerG.toFixed(1)} sub={q.qualified ? ordinal(rk(x => x.m.rushPerG)) : '—'} /><b>Rush value / game</b><small className="muted">speed {p?.ratings?.speed ?? '—'} · {q.oe.rush >= 0 ? '+' : '−'}{Math.abs(q.oe.rush).toFixed(1)} vs expected</small></div>
          <div className="qp-meters">
            {([['Rushing yards', q.line.ryds, pc(x => x.line.ryds), rk(x => x.line.ryds)], ['Carries', q.line.ratt, pc(x => x.line.ratt), rk(x => x.line.ratt)], ['Yards per carry', q.m.ypc.toFixed(2), pc(x => x.m.ypc), rk(x => x.m.ypc)], ['Rushing TDs', q.line.rtd, pc(x => x.line.rtd), rk(x => x.line.rtd)],
              ['Broken tackles', q.line.btk, pc(x => x.line.btk), rk(x => x.line.btk)], ['20+ yard runs', q.line.x20, pc(x => x.line.x20), rk(x => x.line.x20)], ['Fumbles', q.line.fum, pc(x => x.line.fum, -1), rk(x => x.line.fum, -1)]] as [string, ReactNode, number, number][])
              .map(([l, v, pv, r]) => <div key={l} className="qp-meter"><span>{l}</span><Pctl v={pv} /><b className="num">{v}</b><RankChip r={q.qualified ? r : null} n={N} /></div>)}
          </div>
        </div>
      </Section>

      <Section n={12} id="security" title="Ball security" note="Giveaways per play, passes and runs together, against every qualifying passer.">
        <div className="qp-tiles">
          {([['Interceptions', q.line.int, null, 'var(--bad)'], ['Fumbles', q.line.fum, null, 'var(--qg-avg)'], ['Giveaways / 100 plays', (q.m.toPerPlay * 100).toFixed(1), rk(x => x.m.toPerPlay, -1), 'var(--tcb)'], ['TD : INT', q.line.int ? (q.line.td / q.line.int).toFixed(1) : `${q.line.td}:0`, rk(x => x.line.td / Math.max(0.5, x.line.int)), 'var(--good)'], ['INT rate vs expected', pm1(q.oe.int), rk(x => x.oe.int, -1), 'var(--s7)']] as [string, ReactNode, number | null, string][])
            .map(([l, v, r, c]) => <div key={l} className="qp-tile" style={{ ['--c' as string]: c }}><b className="num">{v}</b><span className="label">{l}</span>{r && q.qualified ? <RankChip r={r} n={N} /> : null}</div>)}
        </div>
        {(() => { const vals = pool.map(x => x.m.toPerPlay), lo = Math.min(...vals), hi = Math.max(...vals), k = hi > lo ? (q.m.toPerPlay - lo) / (hi - lo) : 0.5; return (
          <div className="qp-luck"><div className="qp-luck-bar">{pool.map(x => <u key={x.id} style={{ left: `${(1 - (hi > lo ? (x.m.toPerPlay - lo) / (hi - lo) : 0.5)) * 100}%` }} />)}<i style={{ left: `${(1 - k) * 100}%` }}><span className="num">{(q.m.toPerPlay * 100).toFixed(1)}</span></i></div><div className="qp-luck-lab"><span>Most giveaways ({(hi * 100).toFixed(1)})</span><span>Safest ({(lo * 100).toFixed(1)})</span></div></div>) })()}
      </Section>

      <Section n={13} id="targets" title="Where the ball goes" note="His receivers' production in his games, split by his share of the throws when two passers played. The export has no real targets, depth or location, so this is by yards.">
        <div className="qp-tgt">
          <div className="qp-donut-wrap">
            {(() => { let acc = 0; const R = 70, C = 2 * Math.PI * R; return (
              <svg viewBox="0 0 200 200" className="qp-donut">
                <circle cx={100} cy={100} r={R} fill="none" stroke="var(--surface-3)" strokeWidth={26} />
                {targets.groups.map(g => { const len = g.share * C, el = <circle key={g.g} cx={100} cy={100} r={R} fill="none" stroke={g.color} strokeWidth={26} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-acc} transform="rotate(-90 100 100)" />; acc += len; return el })}
                <text x={100} y={96} textAnchor="middle" className="qp-dn-v">{Math.round(targets.tot).toLocaleString()}</text><text x={100} y={116} textAnchor="middle" className="qp-dn-l">receiving yds</text>
              </svg>) })()}
            <div className="qp-dlegend">{targets.groups.map(g => <span key={g.g}><i style={{ background: g.color }} />{g.g}<b className="num">{Math.round(g.share * 100)}%</b></span>)}</div>
            <div className="qp-airyac"><span className="label">Yards per completion</span><div className="qp-split"><i style={{ flex: q.m.airPerCmp }}>Air {q.m.airPerCmp.toFixed(1)}</i><i style={{ flex: q.m.yacPerCmp }} className="yac">After catch {q.m.yacPerCmp.toFixed(1)}</i></div></div>
          </div>
          <div className="qp-recs">
            {targets.rows.map((r, i) => (
              <Link key={r.pid} to={`/players/${r.pid}`} className="qp-rec">
                <span className="qp-rec-n display">{i + 1}</span>
                <Avatar player={r.p} size={42} />
                <div className="qp-rec-b"><b>{r.p?.name ?? r.pid} <small className="muted">{r.p?.pos}</small></b>
                  <div className="qp-rec-bar"><i style={{ width: `${(r.yds / Math.max(1, targets.rows[0].yds)) * 100}%` }} /></div>
                  <small className="muted num">{Math.round(r.rec)} rec · {Math.round(r.yds)} yds · {Math.round(r.td)} TD · {r.rec ? (r.yds / r.rec).toFixed(1) : '0'} per catch</small></div>
                <b className="num qp-rec-s">{Math.round((r.yds / targets.tot) * 100)}%</b>
              </Link>
            ))}
          </div>
        </div>
      </Section>

      <Section n={14} id="clutch" title="Crunch time" note="Games decided by 8 points or fewer, ranked among qualifiers who've played one.">
        <div className="qp-clutch">
          <div className="qp-cl-top"><div><span className="qp-cl-k">One-score games · {league.year}</span><h3 className="display">Clutch time</h3><span className="muted">The dot is his percentile. The arrow compares with all of his games.</span></div>
            <div className="qp-cl-n"><b className="num">{closeRec[0]}-{closeRec[1]}</b><span>in {close.length} close games</span><div className="qp-cl-pips">{close.map(x => <i key={x.week} className={x.res === 'W' ? 'w' : 'l'} title={`Week ${x.week} ${x.res} ${x.pf}-${x.pa}`} />)}</div></div></div>
          {closeLine ? ([['QB grade', grader(close)!.grade, q.grade, (v: number) => v.toFixed(1), closePool.length ? 1 + closePool.filter(c => c.g > grader(close)!.grade).length : null, 1],
            ['Completion %', closeLine.cmpPct, q.m.cmpPct, p1, closeRk(m => m.cmpPct), 1], ['Yards / attempt', closeLine.ypa, q.m.ypa, (v: number) => v.toFixed(1), closeRk(m => m.ypa), 1], ['TD rate', closeLine.tdPct, q.m.tdPct, p1, closeRk(m => m.tdPct), 1],
            ['INT rate', closeLine.intPct, q.m.intPct, p1, closeRk(m => m.intPct, -1), -1], ['Passer rating', closeLine.rating, q.m.rating, (v: number) => v.toFixed(1), closeRk(m => m.rating), 1]] as [string, number, number, (v: number) => string, number | null, 1 | -1][])
            .map(([l, v, all, fmt, r, dir]) => { const k = r && closePool.length > 1 ? 1 - (r - 1) / (closePool.length - 1) : 0.5; const up = dir * (v - all) >= 0; return (
              <div key={l} className="qp-cl-row"><span>{l}</span><div className="qp-cl-bar"><i style={{ left: `${k * 100}%` }} /></div><b className="num">{fmt(v)}</b><em className={up ? 'up' : 'down'}>{up ? '▲' : '▼'} {fmt(Math.abs(v - all)).replace('−', '')}</em><span className="qp-rk dark">{r ? <><b>{ordinal(r)}</b> of {closePool.length}</> : '—'}</span></div>) })
            : <div className="muted">No one-score games yet.</div>}
        </div>
      </Section>

      <Section n={15} id="log" title="Game log" note="Every game, with the grade shaded by tier.">
        <div className="table-wrap"><table className="t qp-log"><thead><tr><th>Week</th><th>Opponent</th><th>Result</th><th className="r">C/Att</th><th>Yards</th><th className="r">TD</th><th className="r">INT</th><th className="r">Sk</th><th className="r">Rush</th><th className="r">Rtg</th><th className="r">Grade</th></tr></thead>
          <tbody>{q.games.map(x => { const m = gm(x), maxY = Math.max(...q.games.map(g => g.yds), 1); return (
            <tr key={x.week}><td><b>{x.playoff ? 'PO' : `W${x.week}`}</b></td><td><Link to={`/teams/${slug(x.opp)}`} className="team-tag"><span className="muted">{x.home ? 'vs' : '@'}</span><Logo team={x.opp} size={20} />{x.opp}</Link></td>
              <td>{x.res ? <Link to={x.gameId ? `/games/${x.gameId}` : '#'} className={`qp-res ${x.res === 'W' ? 'w' : x.res === 'L' ? 'l' : ''}`}>{x.res} {x.pf}-{x.pa}</Link> : '—'}</td>
              <td className="r num">{x.cmp}/{x.att}</td><td><span className="qp-ybar"><i style={{ width: `${(x.yds / maxY) * 100}%` }} /><b className="num">{x.yds}</b></span></td><td className="r num">{x.td}</td><td className="r num">{x.int}</td><td className="r num">{x.sk}</td><td className="r num">{x.ryds}</td><td className="r num">{m.rating.toFixed(1)}</td><td className="r"><GradeBadge g={x.grade} /></td></tr>) })}</tbody></table></div>
      </Section>
    </div>
  )
}
