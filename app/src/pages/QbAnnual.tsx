import { useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { sf, useFiles, useSeason, type Player, type Table, type Team } from '../lib/data'
import { useLeague } from '../lib/league'
import { buildQbSeason, tierOf, type Qb, type QbSeason } from '../lib/qb'
import { Card, Loading, Logo, SortTable, logoOf } from '../components/ui'
import { Scatter, TipRow } from '../components/charts'

export const p1 = (v: number) => `${(v * 100).toFixed(1)}%`
export const pm1 = (v: number) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`

/** The season's QB model (players + game logs), shared by the index and the profile pages. */
export function useQbSeason(): { S: QbSeason | null; loading: boolean; players: Player[]; logs: Record<string, Table> | null } {
  const { season } = useSeason()
  const { league, teams } = useLeague()
  const f = useFiles<{ players: Player[]; logs: Record<string, Table> | null }>({ players: sf(season, 'players'), logs: sf(season, 'gamelogs') })
  const S = useMemo(() => (f?.logs && f.players && Object.keys(f.logs).length ? buildQbSeason(f.logs, f.players, league, teams) : null), [f, league, teams])
  return { S: S && S.qualified.length >= 4 ? S : null, loading: !f, players: f?.players ?? [], logs: f?.logs ?? null }
}

export function GradeBadge({ g, big }: { g: number; big?: boolean }) {
  return <span className={`qg ${tierOf(g).cls} ${big ? 'big' : ''}`}>{g.toFixed(1)}</span>
}
export const tierVar = (g: number) => `var(--${tierOf(g).cls})`

/** Game grades as a sparkline, the dots coloured by grade. */
export function Spark({ games, w = 120, h = 30 }: { games: { grade: number }[]; w?: number; h?: number }) {
  if (games.length < 2) return null
  const x = (i: number) => 3 + (i * (w - 6)) / (games.length - 1), y = (g: number) => h - 3 - (Math.max(30, Math.min(100, g)) - 30) / 70 * (h - 6)
  const d = games.map((g, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(g.grade).toFixed(1)}`).join(' ')
  return (
    <svg className="qa-spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} aria-hidden>
      <line x1={0} x2={w} y1={y(70)} y2={y(70)} className="ref" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />
      {games.map((g, i) => <circle key={i} cx={x(i)} cy={y(g.grade)} r={2.4} fill={tierVar(g.grade)} />)}
    </svg>
  )
}

const record = (q: Qb) => { const w = q.games.filter(g => g.res === 'W').length, l = q.games.filter(g => g.res === 'L').length; return `${w}-${l}` }
const face = (q: Qb, cls: string) => (q.player?.img
  ? <img className={cls} src={q.player.img} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.visibility = 'hidden' }} />
  : <span className="qa-init display">{q.player ? `${q.player.first[0]}${q.player.last[0]}` : '?'}</span>)
const tc = (t: Team | undefined) => ({ ['--tc' as string]: t?.color ?? '#333', ['--tc2' as string]: t?.color2 ?? '#111', ['--tcb' as string]: t?.bright ?? '#888' })

const TIERS = [
  { min: 90, label: 'Elite', sub: '90 and up: a season people remember' },
  { min: 80, label: 'High quality', sub: '80s: the top of the league' },
  { min: 70, label: 'Above average', sub: '70s: a starter you win with' },
  { min: 60, label: 'Average', sub: '60s: the middle of the pack' },
  { min: 0, label: 'Below average', sub: 'Under 60: the numbers need help' },
]

export default function QbAnnual() {
  const { league, teams } = useLeague()
  const nav = useNavigate()
  const { S, loading } = useQbSeason()
  const [q, setQ] = useState('')
  const [view, setView] = useState<'cards' | 'board'>('cards')
  if (loading) return <Loading />
  const head = (extra?: ReactNode) => (
    <header className="qa-hero fade-in">
      <div className="qa-kicker">The definitive Magtus quarterback evaluation</div>
      <h1 className="qa-title display">{league.year} QB <span>Annual</span></h1>
      <p className="qa-dek">Every passer, graded from every box score and measured against his own ratings. Pick a quarterback to open his full profile.</p>
      {extra}
    </header>
  )
  if (!S) return <div>{head()}<div className="empty">No game logs for this season yet, so there's nothing to grade. Pick another season at the top.</div></div>
  const Q = S.qualified
  const match = (x: Qb) => !q || `${x.player?.name ?? ''} ${x.team}`.toLowerCase().includes(q.toLowerCase())
  const ranked = Q.filter(match)
  const others = S.qbs.filter(x => !x.qualified && x.m.db >= 8 && match(x)).sort((a, b) => b.m.db - a.m.db)
  const avgGrade = Q.reduce((a, x) => a + x.grade, 0) / Q.length
  const top3 = Q.slice(0, 3)
  const leader = (f: (x: Qb) => number, dir: 1 | -1 = 1) => [...Q].sort((a, b) => dir * (f(b) - f(a)))[0]
  const LEADERS: { label: string; q: Qb; v: string; sub: string }[] = [
    { label: 'Passing yards', q: leader(x => x.line.yds), v: '', sub: '' },
    { label: 'Touchdown passes', q: leader(x => x.line.td), v: '', sub: '' },
    { label: 'ANY/A', q: leader(x => x.m.anya), v: '', sub: 'adj. net yards / dropback' },
    { label: 'CPOE', q: leader(x => x.oe.cmp), v: '', sub: 'completion % over his ratings' },
    { label: 'Rushing yards', q: leader(x => x.line.ryds), v: '', sub: '' },
    { label: 'Toughest to sack', q: leader(x => x.m.sackPct, -1), v: '', sub: 'lowest sack rate' },
  ].map((l, i) => ({ ...l, v: [String(l.q.line.yds.toLocaleString()), String(l.q.line.td), l.q.m.anya.toFixed(2), pm1(l.q.oe.cmp), String(l.q.line.ryds), p1(l.q.m.sackPct)][i] }))

  const strip = (
    <div className="qa-strip">
      <div><b className="num">{Q.length}</b><span>qualifying passers</span></div>
      <div><b className="num">{S.minDb}+</b><span>dropbacks to qualify</span></div>
      <div><b className="num">{p1(S.league.cmpPct)}</b><span>league completion %</span></div>
      <div><b className="num">{S.league.anya.toFixed(2)}</b><span>league ANY/A</span></div>
      <div><b className="num">{Q.filter(x => x.grade >= 80).length}</b><span>graded 80 or better</span></div>
    </div>
  )

  return (
    <div className="qa">
      {head(strip)}

      {!q && (
        <section className="qa-podium">
          {[top3[1], top3[0], top3[2]].filter(Boolean).map(x => {
            const t = teams.get(x.team)
            return (
              <Link key={x.id} to={`/qbs/${x.id}`} className={`qa-pod r${x.rank}`} style={tc(t)}>
                <img className="qa-mark" src={logoOf(x.team)} alt="" />
                <span className="qa-pod-rank display">{x.rank}</span>
                <div className="qa-pod-face">{face(x, 'qa-face')}</div>
                <div className="qa-pod-body">
                  <div className="qa-pod-name"><b className="display">{x.player?.name}</b><span><Logo team={x.team} size={16} />{x.team} · {record(x)}</span></div>
                  <div className="qa-pod-grade"><span className="label">Grade</span><b className="num" style={{ color: tierVar(x.grade) }}>{x.grade.toFixed(1)}</b></div>
                  <div className="qa-pod-stats">
                    <div><b className="num">{x.line.yds.toLocaleString()}</b><span>yds</span></div>
                    <div><b className="num">{x.line.td}-{x.line.int}</b><span>TD-INT</span></div>
                    <div><b className="num">{x.m.anya.toFixed(1)}</b><span>ANY/A</span></div>
                    <div><b className="num">{pm1(x.oe.cmp)}</b><span>CPOE</span></div>
                  </div>
                  <Spark games={x.games} w={220} h={34} />
                </div>
              </Link>
            )
          })}
        </section>
      )}

      {!q && (
        <section className="qa-leaders">
          {LEADERS.map(l => (
            <Link key={l.label} to={`/qbs/${l.q.id}`} className="qa-lead" style={tc(teams.get(l.q.team))}>
              <span className="label">{l.label}</span>
              <div className="qa-lead-row"><div className="qa-lead-face">{face(l.q, 'qa-lf')}</div><div><b className="num">{l.v}</b><span>{l.q.player?.last}{l.sub ? ` · ${l.sub}` : ''}</span></div></div>
            </Link>
          ))}
        </section>
      )}

      <div className="qa-tools">
        <input className="input qa-search" placeholder="Search quarterbacks…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search quarterbacks" />
        <div className="tabs" role="tablist">
          <button className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Tiers</button>
          <button className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>Leaderboard</button>
        </div>
      </div>

      {view === 'cards' ? TIERS.map((tier, ti) => {
        const hi = ti ? TIERS[ti - 1].min : 101
        const list = ranked.filter(x => x.grade >= tier.min && x.grade < hi)
        if (!list.length) return null
        return (
          <section key={tier.label} className={`qa-tier ${tierOf(tier.min + 0.1).cls}`}>
            <div className="qa-tier-head"><b className="display">{tier.label}</b><span>{tier.sub}</span><span className="qa-tier-n num">{list.length}</span></div>
            <div className="qa-grid">
              {list.map(x => {
                const t = teams.get(x.team)
                return (
                  <Link key={x.id} to={`/qbs/${x.id}`} className="qa-card" style={tc(t)}>
                    <div className="qa-photo">
                      <img className="qa-mark" src={logoOf(x.team)} alt="" loading="lazy" />
                      {face(x, 'qa-face')}
                      <span className="qa-rank num">#{x.rank}</span>
                      <span className="qa-cgrade num" style={{ background: tierVar(x.grade) }}>{x.grade.toFixed(1)}</span>
                    </div>
                    <div className="qa-foot">
                      <b>{x.player?.name ?? 'Unknown'}</b>
                      <span className="qa-team"><Logo team={x.team} size={14} />{x.team} · {record(x)}</span>
                      <span className="qa-line num">{x.line.yds.toLocaleString()} yds · {x.line.td}-{x.line.int} · {x.m.anya.toFixed(1)} ANY/A</span>
                      <Spark games={x.games} w={150} h={26} />
                    </div>
                  </Link>
                )
              })}
            </div>
          </section>
        )
      }) : (
        <Card flush title="Leaderboard" sub={`${Q.length} qualifying passers (${S.minDb}+ dropbacks) · click a column to sort`}>
          <SortTable rows={ranked} rowKey={x => x.id} initial="grade" rank cols={[
            { key: 'name', label: 'Quarterback', value: x => x.player?.name ?? '', desc: false, render: x => <Link to={`/qbs/${x.id}`} className="team-tag"><Logo team={x.team} size={20} /><b>{x.player?.name}</b></Link> },
            { key: 'grade', label: 'Grade', align: 'r', value: x => x.grade, render: x => <GradeBadge g={x.grade} /> },
            { key: 'trend', label: 'By game', render: x => <span style={{ color: 'var(--ink-2)' }}><Spark games={x.games} w={96} h={22} /></span> },
            { key: 'db', label: 'Dropbacks', align: 'r', value: x => x.m.db },
            { key: 'cmp', label: 'Comp %', align: 'r', value: x => x.m.cmpPct, render: x => p1(x.m.cmpPct) },
            { key: 'cpoe', label: 'CPOE', align: 'r', value: x => x.oe.cmp, render: x => <span className={x.oe.cmp >= 0 ? 'good' : 'bad'}>{pm1(x.oe.cmp)}</span>, title: 'Completion % over what his accuracy ratings predict' },
            { key: 'ypa', label: 'Y/A', align: 'r', value: x => x.m.ypa, render: x => x.m.ypa.toFixed(1) },
            { key: 'anya', label: 'ANY/A', align: 'r', value: x => x.m.anya, render: x => x.m.anya.toFixed(2), title: 'Adjusted net yards per dropback: TDs +20, picks −45, sacks −6.5 (estimated)' },
            { key: 'td', label: 'TD %', align: 'r', value: x => x.m.tdPct, render: x => p1(x.m.tdPct) },
            { key: 'int', label: 'INT %', align: 'r', value: x => -x.m.intPct, render: x => p1(x.m.intPct) },
            { key: 'sack', label: 'Sack %', align: 'r', value: x => -x.m.sackPct, render: x => p1(x.m.sackPct) },
            { key: 'rtg', label: 'Rating', align: 'r', value: x => x.m.rating, render: x => x.m.rating.toFixed(1) },
            { key: 'rush', label: 'Rush yds', align: 'r', value: x => x.line.ryds },
          ]} />
        </Card>
      )}

      {!q && (
        <Card className="section qa-land" title="The landscape" sub="Efficiency against accuracy over expected · up and right is where the best seasons live · click a logo to open that quarterback">
          <Scatter height={420} xLabel="ANY/A (adjusted net yards per dropback)" yLabel="Completion % over expected" xFmt={v => v.toFixed(1)} yFmt={v => `${(v * 100).toFixed(0)}%`}
            quadrants={['Accurate and explosive', 'Accurate, short', 'Struggling', 'Big plays, misses']} onPick={id => nav(`/qbs/${id}`)}
            points={Q.map(x => ({ id: String(x.id), x: x.m.anya, y: x.oe.cmp, color: teams.get(x.team)?.bright ?? '#888', logo: logoOf(x.team), label: x.player?.last ?? '', size: x.rank <= 5 ? 30 : 22, tag: x.rank <= 5 ? x.player?.last : undefined }))}
            tip={pt => { const x = Q.find(z => String(z.id) === pt.id)!; return <><div className="tip-title">#{x.rank} {x.player?.name} · {x.team}</div><TipRow label="Grade" value={x.grade.toFixed(1)} bold /><TipRow label="ANY/A" value={x.m.anya.toFixed(2)} /><TipRow label="CPOE" value={pm1(x.oe.cmp)} /></> }} />
          <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>Average grade among qualifiers: {avgGrade.toFixed(1)}</div>
        </Card>
      )}

      {others.length > 0 && (
        <Card className="section" title="Not enough dropbacks yet" sub={`Under ${S.minDb} dropbacks: graded, but not ranked`}>
          <div className="qa-others">
            {others.map(x => <Link key={x.id} to={`/qbs/${x.id}`} className="chip"><Logo team={x.team} size={16} />{x.player?.name ?? x.id}<small className="muted">{x.m.db} db</small><GradeBadge g={x.grade} /></Link>)}
          </div>
        </Card>
      )}

      <Card className="section" title="How the grade works" sub="Box scores only: the export has no play-by-play">
        <div className="qa-method">
          <div className="qa-weights">
            {[['45%', 'Adjusted yards per play', 'Passing and rushing together. TDs +20 yards, picks and fumbles −45, sacks −6.5. Adjusted for the defenses faced.'],
              ['15%', 'Completion %', 'How often the ball is caught.'], ['12%', 'Interception rate', 'Fewer is better.'], ['10%', 'Touchdown rate', 'Finishing drives.'],
              ['10%', 'Rushing value', 'Yards, TDs and fumbles on the ground, per game.'], ['8%', 'Sack rate', 'Fewer is better.']].map(([w, l, d]) => (
              <div key={l}><b className="num">{w}</b><span><strong>{l}</strong>{d}</span></div>
            ))}
          </div>
          <p>Each part is compared with every other qualifying passer this season. An average starter grades about 70 and one standard deviation is about 11 points, so 80+ is a top-tier season and 90+ is rare.
            Single games are graded the same way against every start this season. <b>CPOE</b> (completion % over expected) compares a passer's completion % with what quarterbacks with his accuracy ratings complete across the league.</p>
        </div>
      </Card>
    </div>
  )
}
