import { Link } from 'react-router-dom'
import { useMemo, type ReactNode } from 'react'
import { sf, useFiles, useSeason, type AwardsFile, type ClinchFile, type NewsWeek, type OddsNow, type League, type OffseasonFile, type Player, type PowerRow, type Stats, type WeekEntry } from '../lib/data'
import { phaseOf } from '../lib/phase'
import { isPlayed, lastPlayedWeek, nextWeek, playerMap, recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { CAT, fmtCat, leaders, seasonLines, statLine } from '../lib/stats'
import { american, pct } from '../lib/format'
import { Avatar, Card, GameCard, Loading, Logo, PlayerTag, TeamTag, slug } from '../components/ui'
import { Meter, Spark } from '../components/charts'
import { teamRosters } from '../lib/roster'

export default function Home() {
  const { season } = useSeason()
  const { league, recs, teams } = useLeague()
  const ph = phaseOf(league)
  const pre = ph.name === 'preseason' && season > 0
  const f = useFiles<{ power: PowerRow[]; odds: OddsNow | null; awards: AwardsFile | null; players: Player[]; stats: Stats
    news: NewsWeek[] | null; weeks: WeekEntry[] | null; clinch: ClinchFile | null; off: OffseasonFile | null
    prevLeague: League | null; prevStats: Stats | null; prevPlayers: Player[] | null }>({
    power: sf(season, 'power'), odds: sf(season, 'odds'), awards: sf(season, 'awards'),
    players: sf(season, 'players'), stats: sf(season, 'stats'), news: sf(season, 'news'), weeks: sf(season, 'weeks'),
    clinch: ph.clinch ? sf(season, 'clinch') : null, off: ph.offseason ? sf(season, 'offseason') : null,
    // Before week 1 there is nothing of this season's to lead with: last season's champion and leaders stand in.
    prevLeague: pre ? sf(season - 1, 'league') : null, prevStats: pre ? sf(season - 1, 'stats') : null, prevPlayers: pre ? sf(season - 1, 'players') : null,
  })
  const players = useMemo(() => (f ? playerMap(f.players ?? []) : new Map()), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  const prevLines = useMemo(() => seasonLines(f?.prevStats ?? null), [f])
  const prevPlayers = useMemo(() => playerMap(f?.prevPlayers ?? []), [f])
  const bestRoster = useMemo(() => [...teamRosters(f?.players ?? []).values()].sort((a, b) => b.all - a.all)[0], [f])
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
  const lastSb = f.prevLeague?.games.find(g => g.week === 23 && isPlayed(g))
  const champ = lastSb ? ((lastSb.hs ?? 0) > (lastSb.as ?? 0) ? lastSb.home : lastSb.away) : null
  // Leaders: this season's once there are stats, else last season's
  const useLast = pre && lines.size === 0 && prevLines.size > 0
  const ldLines = useLast ? prevLines : lines, ldPlayers = useLast ? prevPlayers : players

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
          {pre && champ && lastSb ? (
            <Link to={`/teams/${slug(champ)}`} className="tile">
              <div className="label">Defending champion</div>
              <div className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={champ} size={30} />{champ}</div>
              <div className="d">Beat the {champ === lastSb.home ? lastSb.away : lastSb.home} {Math.max(lastSb.hs ?? 0, lastSb.as ?? 0)}–{Math.min(lastSb.hs ?? 0, lastSb.as ?? 0)}</div>
            </Link>
          ) : best && (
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

      <Features ph={ph} f={f} players={players} last={last} roster={bestRoster ? { team: bestRoster.team, ovr: bestRoster.all } : null} />

      {lastGames.length > 0 && (
        <div className="section">
          <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>Week {last} results</h2><Link to="/schedule" className="label">Full schedule →</Link></div>
          <div className="scores">{lastGames.map(g => <GameCard key={g.id} g={g} />)}</div>
        </div>
      )}

      <div className="grid g-main section">
        <Card title="Power rankings" sub={nowWeek ? `After week ${nowWeek}` : 'Preseason: built from the rosters'} right={<Link to="/power" className="label">All 32 →</Link>} flush>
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
        <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>{useLast ? `${league.year - 1} stat leaders` : 'Stat leaders'}</h2><Link to="/stats" className="label">All stats →</Link></div>
        <div className="grid g3">
          {leaderCats.map(k => {
            const cat = CAT[k]
            const top3 = leaders(ldLines, ldPlayers, cat, 4)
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

type HomeFiles = { odds: OddsNow | null; news: NewsWeek[] | null; weeks: WeekEntry[] | null; clinch: ClinchFile | null; off: OffseasonFile | null }

/** The front door's feature cards: what matters right now, by where the season is (lib/phase.ts). */
function Features({ ph, f, players, last, roster }: { ph: ReturnType<typeof phaseOf>; f: HomeFiles; players: Map<number, Player>; last: number; roster: { team: string; ovr: number } | null }) {
  const { league } = useLeague()
  const news = f.news ? [...f.news].sort((a, b) => b.week - a.week)[0] : null
  const lead = news?.stories.find(x => x.body)
  const wk = f.weeks?.find(w => w.week === last)
  const potw = wk?.potw?.offense
  const next = ph.next
  const gotw = next ? league.games.find(g => g.week === next && g.gotw) : undefined
  const odds = f.odds && !f.odds.done ? f.odds.teams : null
  const tank = odds ? Object.entries(odds).filter(([, o]) => o.draft).sort((a, b) => (b[1].draft!.p1) - (a[1].draft!.p1))[0] : undefined
  const sb = league.games.find(g => g.week === 23 && isPlayed(g))
  const champ = sb ? ((sb.hs ?? 0) > (sb.as ?? 0) ? sb.home : sb.away) : null
  const heist = f.off?.trades?.rows.find(r => r.heist)
  const bestClass = f.off?.draft?.teams[0]
  const fut = odds ? Object.entries(odds).sort((a, b) => b[1].wins - a[1].wins)[0] : undefined
  type F = { to: string; title: string; sub: string; big?: ReactNode }
  const cards: F[] = []
  if (ph.review) cards.push({ to: '/review', title: 'Season review', sub: 'The champion, the races, the record book', big: champ ? <><Logo team={champ} size={28} />{champ}</> : undefined })
  if (ph.offseason) {
    cards.push({ to: '/offseason/draft', title: 'The draft', sub: 'Every pick graded', big: bestClass ? <><Logo team={bestClass.team} size={28} />{bestClass.grade} class</> : undefined })
    cards.push({ to: '/offseason/trades', title: 'Trades', sub: 'Who’s winning every deal', big: heist ? <>Heist: {heist.winner}</> : undefined })
    cards.push({ to: '/offseason/futures', title: 'Futures', sub: ph.name === 'preseason' ? 'Win totals and Super Bowl odds' : 'Preseason odds, and how they held up', big: fut ? <><Logo team={fut[0]} size={28} />{fut[1].wins.toFixed(1)} wins</> : undefined })
    cards.push({ to: '/rosters/units', title: 'Roster lab', sub: 'Position groups, risers and fallers, cap room', big: roster ? <><Logo team={roster.team} size={28} />{roster.ovr.toFixed(1)} OVR</> : undefined })
  }
  if (last > 0 && !ph.review) cards.push({ to: `/week/${last}`, title: `Week ${last} hub`, sub: 'All-Week Team, report cards, scorigami', big: potw ? <><Avatar player={players.get(potw.id)} size={28} />{potw.name.split(' ').slice(-1)[0]} {potw.pts.toFixed(0)} pts</> : undefined })
  if (lead) cards.push({ to: `/news?w=${news!.week}`, title: `Week ${news!.week} news`, sub: lead.head })
  const nextLabel = next ? (league.games.find(g => g.week === next)?.label ?? `week ${next}`) : ''
  if (ph.name === 'playoffs' && odds) {
    const fav = Object.entries(odds).sort((a, b) => b[1].sb - a[1].sb)[0]
    cards.unshift({ to: '/playoffs', title: 'The playoffs', sub: `The bracket and every team's road to the title`, big: fav ? <><Logo team={fav[0]} size={28} />{pct(fav[1].sb)}</> : undefined })
  }
  if ((ph.inSeason || ph.name === 'playoffs') && next) cards.push({ to: '/props', title: 'Player props', sub: `Every line for ${nextLabel.toLowerCase().startsWith('week') ? nextLabel.toLowerCase() : 'the ' + nextLabel + ' round'}` })
  if (ph.inSeason && next) cards.push({ to: '/gotw', title: 'Game of the Week', sub: 'The slate for every week left', big: gotw ? <><Logo team={gotw.away} size={24} /><span className="muted">at</span><Logo team={gotw.home} size={24} /></> : undefined })
  if (ph.clinch && f.clinch) cards.push({ to: '/clinch', title: 'Clinch scenarios', sub: `What week ${f.clinch.week} can decide`, big: <>{f.clinch.rows.length} on the line</> })
  if (ph.late && tank) cards.push({ to: '/tank', title: 'Tank-O-Meter', sub: 'The race for the No. 1 pick', big: <><Logo team={tank[0]} size={28} />{pct(tank[1].draft!.p1)}</> })
  if (!cards.length) return null
  return (
    <div className="feature-grid" style={{ marginBottom: 8 }}>
      {cards.map(c => (
        <Link key={c.to} to={c.to} className="feature fade-in">
          <div className="display">{c.title} <span className="muted">→</span></div>
          <div className="fsub">{c.sub}</div>
          {c.big && <div className="big">{c.big}</div>}
        </Link>
      ))}
    </div>
  )
}
