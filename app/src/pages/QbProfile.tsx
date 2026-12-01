import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useFiles, type CareersFile } from '../lib/data'
import { useLeague } from '../lib/league'
import { careerGrades, lineOf, metrics, pctileAmong, rankAmong, splitGrader, tierOf, type Metrics, type Qb, type QbGame } from '../lib/qb'
import { leagueStrength } from '../lib/lineup'
import { ordinal } from '../lib/format'
import { Loading, Logo, logoOf, slug } from '../components/ui'
import { Scatter, TipRow } from '../components/charts'
import { GradeBadge, p1, useQbSeason } from './QbAnnual'

const SECTIONS = [
  ['season', 'Grade by season'], ['ppa', 'Yards per attempt'], ['week', 'Grade by week'], ['dist', 'Game grade distribution'], ['profile', 'Grading profile'],
  ['splits', 'Grades by situation'], ['compare', 'Side by side'], ['accuracy', 'Accuracy'], ['stable', 'Stable & unstable'], ['protection', 'Protection'],
  ['rushing', 'Rushing'], ['security', 'Ball security'], ['targets', 'Where the ball goes'], ['clutch', 'Close games'], ['log', 'Game log'],
] as const

const gradeColor = (g: number) => `var(--${tierOf(g).cls})`

function Section({ n, id, title, note, children }: { n: number; id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="qp-sec fade-in" id={id}>
      <div className="qp-sec-head"><span className="qp-num">{String(n).padStart(2, '0')}</span><h2>{title}</h2></div>
      {note && <div className="qp-note">{note}</div>}
      {children}
    </section>
  )
}

function Ring({ value, max = 100, top, sub, color, size = 150 }: { value: number; max?: number; top: ReactNode; sub?: ReactNode; color: string; size?: number }) {
  const r = size / 2 - 12, c = 2 * Math.PI * r, k = Math.max(0, Math.min(1, value / max))
  return (
    <div className="qp-ring" style={{ width: size, height: size }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-3)" strokeWidth={14} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={14} strokeDasharray={`${c * k} ${c}`} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <div className="qp-ring-in"><b className="num">{top}</b>{sub && <span>{sub}</span>}</div>
    </div>
  )
}
const RankChip = ({ r, n }: { r: number | null; n: number }) => (r ? <span className={`qp-rk ${r <= Math.ceil(n / 4) ? 'top' : r > n - Math.ceil(n / 4) ? 'low' : ''}`}><b>{ordinal(r)}</b> of {n}</span> : <span className="qp-rk">—</span>)

export default function QbProfile() {
  const { id } = useParams()
  const nav = useNavigate()
  const { league, teams } = useLeague()
  const { S, loading, players, logs } = useQbSeason()
  const cf = useFiles<{ careers: CareersFile | null }>({ careers: 'careers.json' })
  const [scat, setScat] = useState<'tdint' | 'acc'>('tdint')
  const [cmpTab, setCmpTab] = useState(0)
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

  // ---- splits, graded on the season scale and ranked among qualifiers
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)] ?? 0 }
  const medAllowed = median([...S.allowed.values()])
  type Split = { group: string; label: string; f: (x: QbGame, all: QbGame[]) => boolean }
  const SPLITS: Split[] = [
    { group: 'Location', label: 'Home', f: x => x.home === true }, { group: 'Location', label: 'Away', f: x => x.home === false },
    { group: 'Result', label: 'Wins', f: x => x.res === 'W' }, { group: 'Result', label: 'Losses', f: x => x.res === 'L' },
    { group: 'Opponent', label: 'vs top-half defenses', f: x => (S.allowed.get(x.opp) ?? 0) <= medAllowed }, { group: 'Opponent', label: 'vs bottom-half defenses', f: x => (S.allowed.get(x.opp) ?? 0) > medAllowed },
    { group: 'Division', label: 'Division games', f: x => x.div }, { group: 'Division', label: 'Outside the division', f: x => !x.div },
    { group: 'Game script', label: 'One-score games (8 or less)', f: x => x.pf !== null && Math.abs(x.pf - x.pa!) <= 8 }, { group: 'Game script', label: 'Decided by 9+', f: x => x.pf !== null && Math.abs(x.pf - x.pa!) > 8 },
    { group: 'The line', label: 'As the favorite', f: x => (x.spreadFor ?? 0) > 0 }, { group: 'The line', label: 'As the underdog', f: x => (x.spreadFor ?? 0) < 0 },
    { group: 'Timeline', label: 'First half of his starts', f: (x, all) => all.indexOf(x) < Math.ceil(all.length / 2) }, { group: 'Timeline', label: 'Most recent half', f: (x, all) => all.indexOf(x) >= Math.ceil(all.length / 2) },
  ]
  const splitRows = SPLITS.map(s => {
    const mine = grader(q.games.filter(x => s.f(x, q.games)))
    const others = Q.map(o => grader(o.games.filter(x => s.f(x, o.games)))?.grade).filter((v): v is number => v !== undefined)
    return { ...s, r: mine, rank: mine ? 1 + others.filter(v => v > mine.grade).length : null, n: others.length }
  })
  // wins/losses are left out of the highlights: every passer grades better in his wins, so the rank says little
  const withRank = splitRows.filter(s => s.r && s.r.n >= 2 && s.rank && s.group !== 'Result')
  const best = [...withRank].sort((a, b) => a.rank! / a.n - b.rank! / b.n)[0], worst = [...withRank].sort((a, b) => b.rank! / b.n - a.rank! / a.n)[0]

  // ---- history
  const hist = careerGrades(cf.careers?.careers, q.id, p?.name ?? '').filter(h => h.year < league.year)
  const lgPass = S.qbs.reduce((a, x) => ({ n: a.n + x.line.yds + 20 * x.line.td - 45 * x.line.int, d: a.d + x.line.att }), { n: 0, d: 0 })
  const nowAyA = q.line.att ? (q.line.yds + 20 * q.line.td - 45 * q.line.int) / q.line.att : 0
  const seasons = [...hist.map(h => ({ year: h.year, grade: h.grade, rank: h.rank, n: h.n, ayA: h.ayA, lgAyA: h.lgAyA, team: h.team })),
    { year: league.year, grade: q.grade, rank: q.qualified ? q.rank : 0, n: N, ayA: nowAyA, lgAyA: lgPass.n / Math.max(1, lgPass.d), team: q.team }]

  // ---- targets: his receivers in his games, weighted by his share of the team's throws
  const targets = (() => {
    const t2 = logs?.receiving
    const pm = new Map(players.map(x => [x.id, x]))
    const acc = new Map<number, { tgt: number; rec: number; yds: number; td: number; drp: number; yac: number }>()
    if (t2) {
      const ci = Object.fromEntries(t2.cols.map((c, i) => [c, i]))
      const share = new Map(q.games.map(x => [`${x.team}|${x.week}`, x.share]))
      for (const r of t2.rows) {
        const s = share.get(`${r[ci.team]}|${r[ci.week]}`)
        if (!s) continue
        const o = acc.get(Number(r[ci.id])) ?? { tgt: 0, rec: 0, yds: 0, td: 0, drp: 0, yac: 0 }
        o.tgt += Number(r[ci.tgt] || 0) * s; o.rec += Number(r[ci.rec] || 0) * s; o.yds += Number(r[ci.yds] || 0) * s; o.td += Number(r[ci.td] || 0) * s
        o.drp += Number(r[ci.drp] || 0) * s; o.yac += Number(r[ci.yac] || 0) * s
        acc.set(Number(r[ci.id]), o)
      }
    }
    const rows = [...acc.entries()].map(([pid, v]) => ({ p: pm.get(pid), pid, ...v })).filter(r => r.rec > 0.4).sort((a, b) => b.rec - a.rec || b.yds - a.yds)
    const tot = rows.reduce((a, r) => a + r.rec, 0) || 1
    const grp = (r: (typeof rows)[number]) => (r.p?.pos === 'WR' ? 'Wide receivers' : r.p?.pos === 'TE' ? 'Tight ends' : r.p?.pos === 'HB' || r.p?.pos === 'FB' ? 'Running backs' : 'Others')
    const groups = ['Wide receivers', 'Tight ends', 'Running backs', 'Others'].map(g => ({ g, share: rows.filter(r => grp(r) === g).reduce((a, r) => a + r.rec, 0) / tot })).filter(g => g.share > 0.005)
    return { rows: rows.slice(0, 7), groups, tot }
  })()

  // ---- protection
  const olRank = (() => { const vals = strength.map(s => s.g.OL), me = strength.find(s => s.team === q.team)?.g.OL ?? 0; return strength.length ? rankAmong(vals, me) : null })()
  const ratingRank = (k: string) => { const vals = pool.map(x => x.player?.ratings?.[k] ?? 0); return { v: p?.ratings?.[k] ?? 0, r: rankAmong(vals, p?.ratings?.[k] ?? 0), n: pool.length } }

  const close = q.games.filter(x => x.pf !== null && Math.abs(x.pf - x.pa!) <= 8)
  const closeLine = close.length ? metrics(lineOf(close)) : null
  const closeRec = close.reduce((a, x) => [a[0] + (x.res === 'W' ? 1 : 0), a[1] + (x.res === 'L' ? 1 : 0)], [0, 0])
  const closePool = Q.map(o => { const gs = o.games.filter(x => x.pf !== null && Math.abs(x.pf - x.pa!) <= 8); return gs.length ? { o, m: metrics(lineOf(gs)), g: grader(gs)!.grade } : null }).filter(Boolean) as { o: Qb; m: Metrics; g: number }[]
  const closeRk = (f: (m: Metrics) => number, dir: 1 | -1 = 1) => (closeLine ? rankAmong(closePool.map(c => f(c.m)), f(closeLine), dir) : null)

  const BUCKETS = [[0, 50, '<50'], [50, 60, '50s'], [60, 70, '60s'], [70, 80, '70s'], [80, 90, '80s'], [90, 101, '90+']] as const
  const allGames = S.qbs.flatMap(x => x.games).filter(x => x.att + x.sk >= 10)

  return (
    <div className="qp" style={{ ['--tc' as string]: t?.color ?? '#223', ['--tc2' as string]: t?.color2 ?? '#111' }}>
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
          <div className="qp-sub">{league.year} regular season{q.games.some(x => x.playoff) ? ' & playoffs' : ''} · {p ? `${p.ovr} OVR · ${p.age} yrs · ${p.dev}` : ''}</div>
        </div>
        <div className="qp-face">{p?.img ? <img src={p.img} alt="" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.visibility = 'hidden' }} /> : null}</div>
      </header>
      <div className="qp-kpis">
        <div className="qp-kpi qp-gcard"><Ring size={74} value={q.grade} color={gradeColor(q.grade)} top={q.grade.toFixed(1)} /><div><span className="label">{league.year} QB grade</span><b>{q.qualified ? <>{ordinal(q.rank)} <small>/ {N}</small></> : <small>not ranked</small>}</b><span className="muted">{tierOf(q.grade).label}</span></div></div>
        {[['Attempts', q.line.att], ['Completions', q.line.cmp], ['Yards', q.line.yds.toLocaleString()], ['Touchdowns', q.line.td], ['Interceptions', q.line.int]].map(([l, v]) => <div key={l} className="qp-kpi"><span className="label">{l}</span><b className="num">{v}</b></div>)}
      </div>

      <nav className="qp-chips" aria-label="Sections">{SECTIONS.map(([k, l]) => <a key={k} href={`#${k}`} onClick={e => { e.preventDefault(); document.getElementById(k)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>{l}</a>)}</nav>

      <Section n={1} id="season" title="QB grade by season" note={hist.length ? 'Earlier seasons are graded from season totals only (no sacks, drops or schedule in those files), on the same scale' : undefined}>
        <div className="qp-rings">
          {seasons.map(s => <div key={s.year} className="qp-ring-col"><Ring value={s.grade} color={gradeColor(s.grade)} top={s.grade.toFixed(1)} sub={s.rank ? ordinal(s.rank) : '—'} /><b>{s.year}</b><span className="muted"><Logo team={s.team} size={14} /> {s.team}{s.rank ? ` · of ${s.n}` : ''}</span></div>)}
        </div>
      </Section>

      <Section n={2} id="ppa" title="Adjusted yards per attempt by season" note="Passing yards per attempt with touchdowns worth +20 and interceptions −45, against the league average that season">
        <div className="qp-pairs">
          {(() => { const max = Math.max(...seasons.flatMap(s => [s.ayA, s.lgAyA]), 1); return seasons.map(s => (
            <div key={s.year} className="qp-pair">
              <div className="qp-pair-bars">
                <div style={{ height: `${Math.max(2, (s.ayA / max) * 100)}%` }} className="me"><span className="num">{s.ayA.toFixed(1)}</span></div>
                <div style={{ height: `${Math.max(2, (s.lgAyA / max) * 100)}%` }} className="lg"><span className="num">{s.lgAyA.toFixed(1)}</span></div>
              </div>
              <b>{s.year}</b>
            </div>)) })()}
        </div>
        <div className="qp-legend"><span><i className="me" />{p?.last ?? 'QB'}</span><span><i className="lg" />League average</span></div>
      </Section>

      <Section n={3} id="week" title="QB grade by week" note="Hover a bar for the opponent and stat line · bars are colored by grade, the strip underneath by result">
        <div className="qp-weeks">
          {q.games.map(x => (
            <Link key={x.week} to={x.gameId ? `/games/${x.gameId}` : '#'} className="qp-wk" title={`${x.playoff ? 'Playoffs' : `Week ${x.week}`} ${x.home ? 'vs' : '@'} ${x.opp}${x.res ? ` · ${x.res} ${x.pf}-${x.pa}` : ''}\n${x.cmp}/${x.att}, ${x.yds} yds, ${x.td} TD, ${x.int} INT, ${x.sk} sk${x.ryds ? ` · ${x.ryds} rush yds` : ''}`}>
              <div className="qp-wkbar"><span className="v num">{x.grade.toFixed(1)}</span><i style={{ height: `${Math.max(3, x.grade) * 0.88}%`, background: gradeColor(x.grade) }} /></div>
              <span className={`res ${x.res === 'W' ? 'w' : x.res === 'L' ? 'l' : ''}`} />
              <img src={logoOf(x.opp)} alt={x.opp} width={18} height={18} />
              <small>{x.playoff ? 'PO' : x.week}</small>
            </Link>
          ))}
        </div>
      </Section>

      <Section n={4} id="dist" title="Game grade distribution" note="How his starts (10+ dropbacks) spread across the grade scale, against every start in the league this season">
        {(() => {
          const mine = q.games.filter(x => x.att + x.sk >= 10)
          const rows = BUCKETS.map(([lo, hi, l]) => ({ l, me: mine.filter(x => x.grade >= lo && x.grade < hi).length / Math.max(1, mine.length), lg: allGames.filter(x => x.grade >= lo && x.grade < hi).length / Math.max(1, allGames.length) }))
          const max = Math.max(...rows.flatMap(r => [r.me, r.lg]), 0.01)
          return <div className="qp-hist">{rows.map(r => (
            <div key={r.l} className="qp-hcol"><div className="qp-hbars"><div className="me" style={{ height: `${(r.me / max) * 100}%` }}><span>{Math.round(r.me * 100)}%</span></div><div className="lg" style={{ height: `${(r.lg / max) * 100}%` }} /></div><b>{r.l}</b></div>))}</div>
        })()}
        <div className="qp-legend"><span><i className="me" />{p?.last ?? 'QB'}'s starts</span><span><i className="lg" />League</span></div>
      </Section>

      <Section n={5} id="profile" title="Grading profile" note="Every qualifying passer · hover a point for details, click to open that quarterback">
        <div className="tabs" style={{ marginBottom: 10 }}>
          <button className={scat === 'tdint' ? 'on' : ''} onClick={() => setScat('tdint')}>TD rate vs INT rate</button>
          <button className={scat === 'acc' ? 'on' : ''} onClick={() => setScat('acc')}>Accuracy vs yards per attempt</button>
        </div>
        <Scatter height={380} highlight={String(q.id)} onPick={pid => nav(`/qbs/${pid}`)}
          xLabel={scat === 'tdint' ? 'Touchdown rate' : 'Adjusted completion %'} yLabel={scat === 'tdint' ? 'Interception rate (fewer is higher)' : 'Yards per attempt'}
          xFmt={v => `${(v * 100).toFixed(scat === 'tdint' ? 1 : 0)}%`} yFmt={v => (scat === 'tdint' ? `${(-v * 100).toFixed(1)}%` : v.toFixed(1))}
          quadrants={scat === 'tdint' ? ['Aggressive and careful', 'Careful', 'Struggling', 'Gunslinger'] : ['Accurate and explosive', 'Dink and dunk', 'Struggling', 'Boom or bust']}
          points={pool.map(x => ({ id: String(x.id), x: scat === 'tdint' ? x.m.tdPct : x.m.adjCmp, y: scat === 'tdint' ? -x.m.intPct : x.m.ypa, color: teams.get(x.team)?.bright ?? '#888', logo: logoOf(x.team), label: x.player?.last ?? '', size: x.id === q.id ? 34 : 22, tag: x.id === q.id ? x.player?.last : undefined }))}
          tip={pt => { const x = pool.find(z => String(z.id) === pt.id)!; return <><div className="tip-title">{x.player?.name} · {x.team}</div><TipRow label="Grade" value={x.grade.toFixed(1)} bold /><TipRow label="TD / INT" value={`${p1(x.m.tdPct)} / ${p1(x.m.intPct)}`} /><TipRow label="Adj comp / Y/A" value={`${p1(x.m.adjCmp)} / ${x.m.ypa.toFixed(1)}`} /></> }} />
      </Section>

      <Section n={6} id="splits" title="Grades by situation" note={`Bar length = grade on the season scale · ranks among the ${N} qualifiers`}>
        {best && worst && (
          <div className="qp-hl">
            <div><span className="label">Where he wins</span><b>{best.label}</b><span className="num big" style={{ color: gradeColor(best.r!.grade) }}>{best.r!.grade.toFixed(1)}</span><span className="muted">{ordinal(best.rank!)} of {best.n} quarterbacks</span></div>
            <div><span className="label">Pressure point</span><b>{worst.label}</b><span className="num big" style={{ color: gradeColor(worst.r!.grade) }}>{worst.r!.grade.toFixed(1)}</span><span className="muted">{ordinal(worst.rank!)} of {worst.n} quarterbacks</span></div>
          </div>
        )}
        {[...new Set(SPLITS.map(s => s.group))].map(gname => (
          <div key={gname} className="qp-group">
            <div className="qp-gh">{gname}</div>
            {splitRows.filter(s => s.group === gname).map(s => (
              <div key={s.label} className={`qp-srow ${best && s.label === best.label ? 'star' : ''}`}>
                <div><b>{s.label}</b><small className="muted">{s.r ? `${s.r.n} game${s.r.n > 1 ? 's' : ''} · ${s.r.m.db} dropbacks` : 'No games yet'}</small></div>
                <div className="qp-sbar">{s.r && <i style={{ width: `${s.r.grade}%` }}><span className="num">{s.r.grade.toFixed(1)}</span></i>}</div>
                <RankChip r={s.r ? s.rank : null} n={s.n} />
              </div>
            ))}
          </div>
        ))}
      </Section>

      <Section n={7} id="compare" title="Side by side" note="The same quarterback in two kinds of games">
        {(() => {
          const pairs = [['Wins', 'Losses'], ['Home', 'Away'], ['As the favorite', 'As the underdog'], ['vs top-half defenses', 'vs bottom-half defenses']]
          const [la, lb] = pairs[cmpTab]
          const A = splitRows.find(s => s.label === la)?.r, B = splitRows.find(s => s.label === lb)?.r
          const rows: [string, (m: Metrics) => number, (v: number) => string, 1 | -1][] = [['Adj. completion %', m => m.adjCmp, p1, 1], ['Yards / attempt', m => m.ypa, v => v.toFixed(1), 1], ['ANY/A', m => m.anya, v => v.toFixed(2), 1],
            ['TD rate', m => m.tdPct, p1, 1], ['INT rate', m => m.intPct, p1, -1], ['Sack rate', m => m.sackPct, p1, -1], ['Passer rating', m => m.rating, v => v.toFixed(1), 1]]
          return <>
            <div className="tabs" style={{ marginBottom: 12 }}>{pairs.map((pp, i) => <button key={i} className={i === cmpTab ? 'on' : ''} onClick={() => setCmpTab(i)}>{pp[0]} / {pp[1]}</button>)}</div>
            {!A || !B ? <div className="muted">Not enough games on one side yet.</div> : <>
              <div className="qp-vs">
                <div className="qp-vs-card a"><span className="label">{la}</span><b className="num" style={{ color: gradeColor(A.grade) }}>{A.grade.toFixed(1)}</b><span className="muted">{A.n} games · {A.m.db} dropbacks</span></div>
                <span className="qp-vs-d num">{A.grade - B.grade >= 0 ? '+' : '−'}{Math.abs(A.grade - B.grade).toFixed(1)}</span>
                <div className="qp-vs-card b"><span className="label">{lb}</span><b className="num" style={{ color: gradeColor(B.grade) }}>{B.grade.toFixed(1)}</b><span className="muted">{B.n} games · {B.m.db} dropbacks</span></div>
              </div>
              {rows.map(([l, f, fmt, dir]) => { const a = f(A.m), b = f(B.m), mx = Math.max(Math.abs(a), Math.abs(b), 1e-9); const aw = dir * (a - b) >= 0; return (
                <div key={l} className="qp-cmp">
                  <span className={`num ${aw ? 'win' : ''}`}>{fmt(a)}</span><div className="bar l"><i style={{ width: `${(Math.abs(a) / mx) * 100}%` }} className={aw ? 'win' : ''} /></div>
                  <span className="label">{l}</span>
                  <div className="bar"><i style={{ width: `${(Math.abs(b) / mx) * 100}%` }} className={!aw ? 'win' : ''} /></div><span className={`num ${!aw ? 'win' : ''}`}>{fmt(b)}</span>
                </div>) })}
            </>}
          </>
        })()}
      </Section>

      <Section n={8} id="accuracy" title="Accuracy" note="Madden's accuracy ratings by depth next to what the throws actually did. Drops count as catchable throws">
        <div className="qp-acc">
          <div className="qp-target">
            {(['throwAccDeep', 'throwAccMid', 'throwAccShort'] as const).map((k, i) => { const rr = ratingRank(k); return <div key={k} className={`qp-tr r${i}`} style={{ ['--k' as string]: `${(rr.v - 50) * 2}%` }}><span className="num">{rr.v || '—'}</span></div> })}
            <div className="qp-tlab">{(['Deep', 'Mid', 'Short'] as const).map((l, i) => { const rr = ratingRank(['throwAccDeep', 'throwAccMid', 'throwAccShort'][i]); return <span key={l}>{l} <b>{rr.v}</b> <small>{ordinal(rr.r)}</small></span> })}</div>
          </div>
          <div className="qp-list">
            {([['Adjusted completion %', p1(q.m.adjCmp), rk(x => x.m.adjCmp), true], ['Completion %', p1(q.m.cmpPct), rk(x => x.m.cmpPct), false], ['Passes his receivers dropped', `${Math.round(q.line.drops)} (${p1(q.line.drops / Math.max(1, q.line.att))})`, rk(x => x.line.drops / Math.max(1, x.line.att), -1), false],
              ['Air yards per completion', q.m.airPerCmp.toFixed(1), rk(x => x.m.airPerCmp), false], ['Yards after catch per completion', q.m.yacPerCmp.toFixed(1), rk(x => x.m.yacPerCmp), false], ['Yards per attempt', q.m.ypa.toFixed(1), rk(x => x.m.ypa), false]] as [string, string, number, boolean][])
              .map(([l, v, r, hl]) => <div key={l} className={`qp-li ${hl ? 'hl' : ''}`}><span>{l}</span><b className="num">{v}</b><RankChip r={q.qualified ? r : null} n={N} /></div>)}
          </div>
        </div>
      </Section>

      <Section n={9} id="stable" title="Stable & unstable metrics" note="Percentile vs qualifying quarterbacks">
        <p className="qp-p">Some numbers carry from year to year because they happen on almost every dropback and the quarterback controls them: how accurate he is, how often he takes a sack, how many yards each throw gains. Others swing with a few plays, the receivers and the schedule: touchdowns, interceptions and what happens after the catch. Lean on the first group to judge a passer, and be careful with a season built on the second.</p>
        {([['Stable', [['Adjusted completion %', pc(x => x.m.adjCmp)], ['Sack rate (fewer)', pc(x => x.m.sackPct, -1)], ['Yards per attempt', pc(x => x.m.ypa)], ['Dropbacks per game', pc(x => x.m.dbPerG)], ['Adj. yards per play', pc(x => x.m.aypAdj)]]],
          ['Unstable', [['Touchdown rate', pc(x => x.m.tdPct)], ['Interception rate (fewer)', pc(x => x.m.intPct, -1)], ['Yards after catch / completion', pc(x => x.m.yacPerCmp)], ['Rushing value', pc(x => x.m.rushPerG)], ['Passer rating', pc(x => x.m.rating)]]]] as [string, [string, number][]][])
          .map(([h, rows]) => <div key={h} className="qp-stab"><h3>{h} metrics</h3>{rows.map(([l, v]) => <div key={l} className="qp-prow"><span>{l}</span><div className="qp-pbar"><i style={{ width: `${Math.max(2, v * 100)}%` }} /></div><b className="num">{Math.round(v * 100)}</b></div>)}</div>)}
      </Section>

      <Section n={10} id="protection" title="Protection" note="Sacks are part pass-rush, part offensive line, part quarterback. The line's strength is the starters' average rating">
        <div className="qp-tiles">
          {([['Sacks taken', q.line.sk, null], ['Sack rate', p1(q.m.sackPct), rk(x => x.m.sackPct, -1)], ['Offensive line', olRank ? ordinal(olRank) : '—', null], ['Break sack rating', ratingRank('breakSack').v, ratingRank('breakSack').r], ['Throw under pressure', ratingRank('throwUnderPressure').v, ratingRank('throwUnderPressure').r]] as [string, ReactNode, number | null][])
            .map(([l, v, r]) => <div key={l} className="qp-tile"><b className="num">{v}</b><span className="label">{l}</span>{r ? <RankChip r={r} n={pool.length} /> : l === 'Offensive line' ? <span className="muted">of 32 lines</span> : null}</div>)}
        </div>
        <div className="qp-sackwk">{q.games.map(x => <div key={x.week} title={`Week ${x.week}: ${x.sk} sacks on ${x.att + x.sk} dropbacks`}><i style={{ height: `${Math.min(100, x.sk * 16)}%` }} /><small>{x.sk}</small><span>{x.playoff ? 'PO' : x.week}</span></div>)}</div>
        <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Sacks by week</div>
      </Section>

      <Section n={11} id="rushing" title="Rushing" note="Rushing value: yards, +20 a touchdown, −45 a fumble, per game">
        <div className="qp-rush">
          <div className="qp-ring-col"><Ring value={pc(x => x.m.rushPerG) * 100} color="var(--tc-bright, var(--accent))" top={q.m.rushPerG.toFixed(1)} sub={q.qualified ? ordinal(rk(x => x.m.rushPerG)) : '—'} /><b>Rush value / game</b></div>
          <div className="qp-list">
            {([['Rushing yards', q.line.ryds, rk(x => x.line.ryds)], ['Carries', q.line.ratt, rk(x => x.line.ratt)], ['Yards per carry', q.m.ypc.toFixed(2), rk(x => x.m.ypc)], ['Rushing touchdowns', q.line.rtd, rk(x => x.line.rtd)],
              ['Broken tackles', q.line.btk, rk(x => x.line.btk)], ['20+ yard runs', q.line.x20, rk(x => x.line.x20)], ['Fumbles', q.line.fum, rk(x => x.line.fum, -1)]] as [string, ReactNode, number][])
              .map(([l, v, r]) => <div key={l} className="qp-li"><span>{l}</span><b className="num">{v}</b><RankChip r={q.qualified ? r : null} n={N} /></div>)}
          </div>
        </div>
      </Section>

      <Section n={12} id="security" title="Ball security" note="Giveaways per play (passes and runs) against qualifying passers">
        <div className="qp-tiles">
          {([['Interceptions', q.line.int, null], ['Fumbles', q.line.fum, null], ['Giveaways / 100 plays', (q.m.toPerPlay * 100).toFixed(1), rk(x => x.m.toPerPlay, -1)], ['TD : INT', q.line.int ? (q.line.td / q.line.int).toFixed(1) : `${q.line.td}:0`, rk(x => x.line.td / Math.max(0.5, x.line.int))], ['INT rate', p1(q.m.intPct), rk(x => x.m.intPct, -1)]] as [string, ReactNode, number | null][])
            .map(([l, v, r]) => <div key={l} className="qp-tile"><b className="num">{v}</b><span className="label">{l}</span>{r && q.qualified ? <RankChip r={r} n={N} /> : null}</div>)}
        </div>
        {(() => { const vals = pool.map(x => x.m.toPerPlay), lo = Math.min(...vals), hi = Math.max(...vals), k = hi > lo ? (q.m.toPerPlay - lo) / (hi - lo) : 0.5; return (
          <div className="qp-luck"><div className="qp-luck-bar"><i style={{ left: `${(1 - k) * 100}%` }}><span className="num">{(q.m.toPerPlay * 100).toFixed(1)}</span></i></div><div className="qp-luck-lab"><span>Most giveaways ({(hi * 100).toFixed(1)})</span><span>Safest ({(lo * 100).toFixed(1)})</span></div></div>) })()}
      </Section>

      <Section n={13} id="targets" title="Where the ball goes" note="His receivers' lines in his games (shared by his share of the throws when two passers played). Shares are of his completions: the export has no real targets, depth or location">
        <div className="qp-tgt">
          <div className="qp-share">{targets.groups.map(g => <div key={g.g}><span>{g.g}</span><div className="qp-pbar"><i style={{ width: `${g.share * 100}%` }} /></div><b className="num">{Math.round(g.share * 100)}%</b></div>)}
            <div className="qp-airyac"><span className="label">Yards per completion</span><div className="qp-split"><i style={{ flex: q.m.airPerCmp }}>Air {q.m.airPerCmp.toFixed(1)}</i><i style={{ flex: q.m.yacPerCmp }} className="yac">After catch {q.m.yacPerCmp.toFixed(1)}</i></div></div>
          </div>
          <table className="t tight"><thead><tr><th>Receiver</th><th className="r">Rec</th><th className="r">Share</th><th className="r">Yds</th><th className="r">TD</th><th className="r">Drops</th></tr></thead>
            <tbody>{targets.rows.map(r => <tr key={r.pid}><td>{r.p ? <Link to={`/players/${r.pid}`}>{r.p.name} <small className="muted">{r.p.pos}</small></Link> : r.pid}</td><td className="r num">{Math.round(r.rec)}</td><td className="r num">{Math.round((r.rec / targets.tot) * 100)}%</td><td className="r num">{Math.round(r.yds)}</td><td className="r num">{Math.round(r.td)}</td><td className="r num">{Math.round(r.drp)}</td></tr>)}</tbody></table>
        </div>
      </Section>

      <Section n={14} id="clutch" title="Close games">
        <div className="qp-clutch">
          <div className="qp-cl-top"><div><span className="qp-cl-k">One-score games · {league.year}</span><h3 className="display">Crunch time</h3><span className="muted">Games decided by 8 points or less · bars show his percentile among qualifiers who've played one</span></div>
            <div className="qp-cl-n"><b className="num">{close.length}</b><span>close games · {closeRec[0]}-{closeRec[1]}</span></div></div>
          {closeLine ? ([['QB grade', grader(close)!.grade, (v: number) => v.toFixed(1), closePool.length ? 1 + closePool.filter(c => c.g > grader(close)!.grade).length : null],
            ['Adj. completion %', closeLine.adjCmp, p1, closeRk(m => m.adjCmp)], ['Yards / attempt', closeLine.ypa, (v: number) => v.toFixed(1), closeRk(m => m.ypa)], ['TD rate', closeLine.tdPct, p1, closeRk(m => m.tdPct)],
            ['INT rate', closeLine.intPct, p1, closeRk(m => m.intPct, -1)], ['Passer rating', closeLine.rating, (v: number) => v.toFixed(1), closeRk(m => m.rating)]] as [string, number, (v: number) => string, number | null][])
            .map(([l, v, fmt, r]) => { const k = r && closePool.length > 1 ? 1 - (r - 1) / (closePool.length - 1) : 0.5; return (
              <div key={l} className="qp-cl-row"><span>{l}</span><div className="qp-cl-bar"><i style={{ left: `${k * 100}%` }} /></div><b className="num">{fmt(v)}</b><span className="qp-rk dark">{r ? <><b>{ordinal(r)}</b> of {closePool.length}</> : '—'}</span></div>) })
            : <div className="muted">No one-score games yet.</div>}
        </div>
      </Section>

      <Section n={15} id="log" title="Game log">
        <div className="table-wrap"><table className="t tight"><thead><tr><th>Wk</th><th>Opponent</th><th>Result</th><th className="r">C/Att</th><th className="r">Yds</th><th className="r">TD</th><th className="r">INT</th><th className="r">Sk</th><th className="r">Rush</th><th className="r">Rtg</th><th className="r">Grade</th></tr></thead>
          <tbody>{q.games.map(x => { const m = metrics(lineOf([x])); return (
            <tr key={x.week}><td>{x.playoff ? 'PO' : x.week}</td><td><Link to={`/teams/${slug(x.opp)}`} className="team-tag"><span className="muted">{x.home ? 'vs' : '@'}</span><Logo team={x.opp} size={18} />{x.opp}</Link></td>
              <td>{x.res ? <Link to={x.gameId ? `/games/${x.gameId}` : '#'} className={x.res === 'W' ? 'good' : x.res === 'L' ? 'bad' : ''}>{x.res} {x.pf}-{x.pa}</Link> : '—'}</td>
              <td className="r num">{x.cmp}/{x.att}</td><td className="r num">{x.yds}</td><td className="r num">{x.td}</td><td className="r num">{x.int}</td><td className="r num">{x.sk}</td><td className="r num">{x.ryds}</td><td className="r num">{m.rating.toFixed(1)}</td><td className="r"><GradeBadge g={x.grade} /></td></tr>) })}</tbody></table></div>
      </Section>
    </div>
  )
}

