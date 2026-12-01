import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { sf, useFiles, useSeason, type Player, type Table } from '../lib/data'
import { useLeague } from '../lib/league'
import { buildQbSeason, tierOf, type Qb, type QbSeason } from '../lib/qb'
import { Card, Loading, Logo, SortTable, logoOf } from '../components/ui'
export const p1 = (v: number) => `${(v * 100).toFixed(1)}%`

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

export default function QbAnnual() {
  const { league, teams } = useLeague()
  const { S, loading } = useQbSeason()
  const [q, setQ] = useState('')
  const [view, setView] = useState<'cards' | 'board'>('cards')
  if (loading) return <Loading />
  const head = (
    <header className="qa-hero fade-in">
      <div className="qa-kicker">The definitive Magtus quarterback evaluation</div>
      <h1 className="qa-title display">{league.year} QB <span>Annual</span></h1>
      <p className="qa-dek">Every passer, graded from every box score: accuracy, explosiveness, ball security, pressure, rushing and the
        close games. Pick a quarterback to open his full profile.</p>
    </header>
  )
  if (!S) return <div>{head}<div className="empty">No game logs for this season yet, so there's nothing to grade. Pick another season at the top.</div></div>
  const match = (x: Qb) => !q || `${x.player?.name ?? ''} ${x.team}`.toLowerCase().includes(q.toLowerCase())
  const ranked = S.qualified.filter(match)
  const others = S.qbs.filter(x => !x.qualified && x.m.db >= 8 && match(x)).sort((a, b) => b.m.db - a.m.db)

  return (
    <div>
      {head}
      <div className="qa-tools">
        <input className="input qa-search" placeholder="Search quarterbacks…" value={q} onChange={e => setQ(e.target.value)} aria-label="Search quarterbacks" />
        <div className="tabs" role="tablist">
          <button className={view === 'cards' ? 'on' : ''} onClick={() => setView('cards')}>Cards</button>
          <button className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>Leaderboard</button>
        </div>
      </div>

      {view === 'cards' ? (
        <div className="qa-grid">
          {ranked.map(x => {
            const t = teams.get(x.team)
            return (
              <Link key={x.id} to={`/qbs/${x.id}`} className="qa-card" style={{ ['--tc' as string]: t?.color ?? '#333', ['--tc2' as string]: t?.color2 ?? '#111' }}>
                <div className="qa-photo">
                  <img className="qa-mark" src={logoOf(x.team)} alt="" loading="lazy" />
                  {x.player?.img ? <img className="qa-face" src={x.player.img} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.visibility = 'hidden' }} />
                    : <span className="qa-init display">{x.player ? `${x.player.first[0]}${x.player.last[0]}` : '?'}</span>}
                  <span className="qa-rank num">#{x.rank}</span>
                </div>
                <div className="qa-foot">
                  <b>{x.player?.name ?? 'Unknown'}</b>
                  <span className="qa-team"><Logo team={x.team} size={14} />{x.team}</span>
                  <GradeBadge g={x.grade} />
                </div>
              </Link>
            )
          })}
        </div>
      ) : (
        <Card flush title="Leaderboard" sub={`${S.qualified.length} qualifying passers (${S.minDb}+ dropbacks) · click a column to sort`}>
          <SortTable rows={ranked} rowKey={x => x.id} initial="grade" rank cols={[
            { key: 'name', label: 'Quarterback', value: x => x.player?.name ?? '', desc: false, render: x => <Link to={`/qbs/${x.id}`} className="team-tag"><Logo team={x.team} size={20} /><b>{x.player?.name}</b></Link> },
            { key: 'grade', label: 'Grade', align: 'r', value: x => x.grade, render: x => <GradeBadge g={x.grade} /> },
            { key: 'db', label: 'Dropbacks', align: 'r', value: x => x.m.db },
            { key: 'adjCmp', label: 'Adj comp %', align: 'r', value: x => x.m.adjCmp, render: x => p1(x.m.adjCmp), title: 'Completion % counting dropped passes as catches' },
            { key: 'ypa', label: 'Y/A', align: 'r', value: x => x.m.ypa, render: x => x.m.ypa.toFixed(1) },
            { key: 'anya', label: 'ANY/A', align: 'r', value: x => x.m.anya, render: x => x.m.anya.toFixed(2), title: 'Adjusted net yards per dropback: TDs +20, picks −45, sacks −6.5 (estimated)' },
            { key: 'aypAdj', label: 'Adj yds/play', align: 'r', value: x => x.m.aypAdj, render: x => x.m.aypAdj.toFixed(2), title: 'Passing and rushing per play, adjusted for the defenses faced' },
            { key: 'td', label: 'TD %', align: 'r', value: x => x.m.tdPct, render: x => p1(x.m.tdPct) },
            { key: 'int', label: 'INT %', align: 'r', value: x => -x.m.intPct, render: x => p1(x.m.intPct) },
            { key: 'sack', label: 'Sack %', align: 'r', value: x => -x.m.sackPct, render: x => p1(x.m.sackPct) },
            { key: 'rtg', label: 'Rating', align: 'r', value: x => x.m.rating, render: x => x.m.rating.toFixed(1) },
            { key: 'rush', label: 'Rush yds', align: 'r', value: x => x.line.ryds },
          ]} />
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
          <p>Each quarterback gets a 0–100 grade blended from six parts, each compared with every other qualifying passer this season:</p>
          <ul>
            <li><b>45% Adjusted yards per play</b>, passing and rushing together. Touchdowns count +20 yards, interceptions and fumbles −45, sacks about −6.5. It's adjusted for the defenses faced.</li>
            <li><b>15% Adjusted completion %</b>. A dropped pass counts as a completion, because the throw was there.</li>
            <li><b>12% Interception rate</b> and <b>8% sack rate</b>: fewer is better.</li>
            <li><b>10% Touchdown rate</b> and <b>10% rushing value</b> per game.</li>
          </ul>
          <p>An average starter grades about 70, and one standard deviation is about 11 points, so 80+ is a top-tier season and 90+ is rare. Single games are graded the same
            way against every start this season. Splits are graded on the season scale, and ranks are among the {S.qualified.length} qualifiers.</p>
        </div>
      </Card>
    </div>
  )
}
