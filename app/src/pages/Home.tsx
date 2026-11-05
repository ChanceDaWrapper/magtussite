import { Link } from 'react-router-dom'
import { useMemo } from 'react'
import { sf, useFiles, useSeason, type AwardsFile, type OddsNow, type Player, type PowerRow, type Stats } from '../lib/data'
import { isPlayed, lastPlayedWeek, nextWeek, playerMap, recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { CAT, fmtCat, leaders, seasonLines, statLine } from '../lib/stats'
import { american, pct } from '../lib/format'
import { Avatar, Card, GameCard, Loading, Logo, PlayerTag, TeamTag, slug } from '../components/ui'
import { Meter, Spark } from '../components/charts'

export default function Home() {
  const { season } = useSeason()
  const { league, recs, teams } = useLeague()
  const f = useFiles<{ power: PowerRow[]; odds: OddsNow | null; awards: AwardsFile | null; players: Player[]; stats: Stats }>({
    power: sf(season, 'power'), odds: sf(season, 'odds'), awards: sf(season, 'awards'),
    players: sf(season, 'players'), stats: sf(season, 'stats'),
  })
  const players = useMemo(() => (f ? playerMap(f.players ?? []) : new Map()), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  if (!f) return <Loading />

  const last = lastPlayedWeek(league)
  const next = nextWeek(league)
  const lastGames = league.games.filter(g => g.week === last && isPlayed(g))
  const nextGames = next ? league.games.filter(g => g.week === next) : []
  const weeks = [...new Set((f.power ?? []).map(r => r.week))].sort((a, b) => a - b)
  const nowWeek = weeks[weeks.length - 1]
  const power = (f.power ?? []).filter(r => r.week === nowWeek).sort((a, b) => a.rank - b.rank)
  const prevRank = new Map((f.power ?? []).filter(r => r.week === nowWeek - 1).map(r => [r.team, r.rank]))
  const rankHist = (team: string) => weeks.map(w => f.power.find(r => r.week === w && r.team === team)?.rank ?? null)

  const odds = f.odds && !f.odds.done ? f.odds.teams : null
  const sbOrder = odds ? Object.entries(odds).sort((a, b) => b[1].sb - a[1].sb).slice(0, 8) : []
  const best = [...recs.values()].sort((a, b) => b.pct - a.pct || (b.pf - b.pa) - (a.pf - a.pa))[0]
  const mvp = f.awards?.now?.races.find(r => r.key === 'MVP')?.odds[0]
  const mvpPlayer = mvp ? players.get(Number(mvp.id)) : undefined
  const top = power[0]

  const leaderCats = ['passYds', 'rushYds', 'recYds', 'sacks', 'ints', 'tds']

  return (
    <div>
      <section className="hero fade-in">
        <div className="label eyebrow">{league.year} season · {next ? `Week ${next} up next` : 'Season complete'}</div>
        <h1 className="display" style={{ fontSize: 'clamp(40px, 7vw, 76px)', marginTop: 6 }}>The Magtus League</h1>
        <p className="ink2" style={{ maxWidth: 640, margin: '10px 0 0' }}>
          Every score, every stat and every model the league runs on: power rankings, playoff odds from 10,000 simulated seasons,
          award races and box scores, updated every week.
        </p>
        <div className="stat-tiles">
          {top && (
            <Link to={`/teams/${slug(top.team)}`} className="tile">
              <div className="label">No. 1 in power</div>
              <div className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={top.team} size={30} />{top.team}</div>
              <div className="d">{top.record} · {top.power > 0 ? '+' : ''}{top.power.toFixed(1)} pts vs average</div>
            </Link>
          )}
          {best && (
            <Link to={`/teams/${slug(best.team)}`} className="tile">
              <div className="label">Best record</div>
              <div className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={best.team} size={30} />{recStr(best)}</div>
              <div className="d">{best.team} · {best.pf - best.pa > 0 ? '+' : ''}{best.pf - best.pa} point margin</div>
            </Link>
          )}
          {sbOrder[0] && (
            <Link to="/playoffs" className="tile">
              <div className="label">Super Bowl favorite</div>
              <div className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={sbOrder[0][0]} size={30} />{pct(sbOrder[0][1].sb)}</div>
              <div className="d">{sbOrder[0][0]} · {american(sbOrder[0][1].sb)}</div>
            </Link>
          )}
          {mvpPlayer && mvp && (
            <Link to="/awards" className="tile">
              <div className="label">MVP favorite</div>
              <div className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Avatar player={mvpPlayer} size={30} />{pct(mvp.p)}</div>
              <div className="d">{mvpPlayer.name} · {mvpPlayer.team}</div>
            </Link>
          )}
        </div>
      </section>

      <div className="grid explore" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginBottom: 8 }}>
        {[
          ['/mvp', 'MVP value', 'Who carries his team, and why the favorite is the favorite'],
          ['/drives', 'Drives', 'How every possession ends, team by team'],
          ['/matchup', 'Matchup machine', 'Any two teams: the line and the tale of the tape'],
          ['/compare', 'Compare players', 'Up to three players side by side'],
          ['/owners', 'Owners', 'Every owner’s record and head-to-heads'],
          ['/records', 'Record book', 'Scorigami, champions and all-time records'],
        ].map(([to, title, sub]) => (
          <Link key={to} to={to} className="game-card" style={{ padding: '12px 14px' }}>
            <div className="display" style={{ fontSize: 18 }}>{title} <span className="muted">→</span></div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>{sub}</div>
          </Link>
        ))}
      </div>

      {lastGames.length > 0 && (
        <div className="section">
          <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>Week {last} results</h2><Link to="/schedule" className="label">Full schedule →</Link></div>
          <div className="scores">{lastGames.map(g => <GameCard key={g.id} g={g} />)}</div>
        </div>
      )}

      <div className="grid g-main section">
        <Card title="Power rankings" sub={`After week ${nowWeek}`} right={<Link to="/power" className="label">All 32 →</Link>} flush>
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th className="rank">#</th><th>Team</th><th className="r">Record</th><th className="r">Power</th><th className="c">Trend</th><th className="r">Move</th></tr></thead>
              <tbody>
                {power.slice(0, 10).map(r => {
                  const p = prevRank.get(r.team)
                  const mv = p ? p - r.rank : 0
                  const t = teams.get(r.team)
                  return (
                    <tr key={r.team}>
                      <td className="rank">{r.rank}</td>
                      <td><TeamTag team={r.team} /></td>
                      <td className="r">{r.record}</td>
                      <td className="r strong">{r.power > 0 ? '+' : ''}{r.power.toFixed(1)}</td>
                      <td className="c"><Spark values={rankHist(r.team)} invert domain={[1, 32]} color={t?.bright} /></td>
                      <td className={`r ${mv > 0 ? 'move-up' : mv < 0 ? 'move-down' : 'muted'}`}>{mv > 0 ? `▲${mv}` : mv < 0 ? `▼${-mv}` : '–'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
        <Card title="Super Bowl odds" sub={odds ? `${(f.odds?.sims ?? 0).toLocaleString()} simulated seasons` : 'Season complete'} right={<Link to="/playoffs" className="label">Playoff odds →</Link>}>
          {sbOrder.map(([team, o]) => (
            <div key={team} style={{ display: 'grid', gridTemplateColumns: '1fr 120px 48px', gap: 10, alignItems: 'center', padding: '6px 0' }}>
              <TeamTag team={team} />
              <Meter value={o.sb} max={sbOrder[0][1].sb} color={teams.get(team)?.bright} />
              <span className="num" style={{ textAlign: 'right', fontWeight: 700 }}>{pct(o.sb)}</span>
            </div>
          ))}
          {!odds && <div className="empty">The regular season is over.</div>}
        </Card>
      </div>

      {f.awards?.now && (
        <div className="section">
          <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>Award favorites</h2><Link to="/awards" className="label">Award races →</Link></div>
          <div className="grid g4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))' }}>
            {f.awards.now.races.map(r => {
              const lead = r.odds[0]
              const p = lead ? players.get(Number(lead.id)) : undefined
              return (
                <Link to="/awards" key={r.key} className="card" style={{ display: 'block' }}>
                  <div className="label">{r.key}</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 10 }}>
                    <Avatar player={p} size={52} />
                    <div style={{ minWidth: 0 }}>
                      <b style={{ display: 'block' }}>{p?.name ?? '—'}</b>
                      <small className="muted">{p?.pos} · {p?.team}</small>
                    </div>
                    <div className="display" style={{ marginLeft: 'auto', fontSize: 26 }}>{lead ? pct(lead.p) : '—'}</div>
                  </div>
                  <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>{statLine(p, lines.get(Number(lead?.id)))}</div>
                </Link>
              )
            })}
          </div>
        </div>
      )}

      <div className="section">
        <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>Stat leaders</h2><Link to="/stats" className="label">All stats →</Link></div>
        <div className="grid g3">
          {leaderCats.map(k => {
            const cat = CAT[k]
            const top3 = leaders(lines, players, cat, 4)
            return (
              <Card key={k} title={cat.label}>
                {top3.map((l, i) => (
                  <div className="leader-row" key={l.id}>
                    <span className="label" style={{ width: 14 }}>{i + 1}</span>
                    <PlayerTag player={l.player} size={i === 0 ? 40 : 32} />
                    <span className="v">{fmtCat(cat, l.value)}</span>
                  </div>
                ))}
              </Card>
            )
          })}
        </div>
      </div>

      {nextGames.length > 0 && (
        <div className="section">
          <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>Week {next} lines</h2><span className="sub muted">Model spread · home win chance</span></div>
          <div className="scores">{nextGames.map(g => <GameCard key={g.id} g={g} />)}</div>
        </div>
      )}
    </div>
  )
}
