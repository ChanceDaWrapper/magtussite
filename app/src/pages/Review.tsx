import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { sf, useFiles, useSeason, type AwardsFile, type Game, type Player, type PowerRow, type RecordsFile, type Stats } from '../lib/data'
import { isPlayed, playerMap, pointsPerGame, recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { CAT, fmtCat, leaders, seasonLines } from '../lib/stats'
import { teamWash } from '../lib/look'
import { Avatar, Card, Loading, PageHead, PlayerTag, TeamTag, slug } from '../components/ui'
import { Bracket, type BGame, type BTeam } from '../components/Bracket'
import { pct, signed } from '../lib/format'
import { Term } from '../components/Term'

const RACES: [string, string][] = [['MVP', 'Most Valuable Player'], ['OPOY', 'Offensive Player'], ['DPOY', 'Defensive Player'], ['OROY', 'Offensive Rookie'], ['DROY', 'Defensive Rookie']]

// Any season in review: the champion, the bracket, the award races, the leaders, the power race and how our lines did.
export default function Review() {
  const { season } = useSeason()
  const { league, recs, teams } = useLeague()
  const f = useFiles<{ power: PowerRow[]; awards: AwardsFile | null; players: Player[]; stats: Stats; records: RecordsFile }>({
    power: sf(season, 'power'), awards: sf(season, 'awards'), players: sf(season, 'players'), stats: sf(season, 'stats'),
    records: 'records.json',
  })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  if (!f) return <Loading />

  const reg = league.games.filter(g => !g.playoff && isPlayed(g))
  const scoring = pointsPerGame(league)
  const sb = league.games.find(g => g.week === 23 && isPlayed(g))
  const champ = sb ? ((sb.hs ?? 0) > (sb.as ?? 0) ? sb.home : sb.away) : null
  const runner = sb ? (champ === sb.home ? sb.away : sb.home) : null
  const done = !!sb
  const ct = champ ? teams.get(champ) : undefined

  const weeks = [...new Set(f.power.map(r => r.week))].sort((a, b) => a - b)
  const last = weeks[weeks.length - 1]
  const finalPower = f.power.filter(r => r.week === last).sort((a, b) => a.rank - b.rank)
  const pre = new Map(f.power.filter(r => r.week === 0).map(r => [r.team, r.rank]))
  const moves = finalPower.filter(r => pre.has(r.team)).map(r => ({ team: r.team, from: pre.get(r.team)!, to: r.rank, d: pre.get(r.team)! - r.rank })).sort((a, b) => b.d - a.d)

  const lastAwards = f.awards?.history[f.awards.history.length - 1]
  const lined = reg.filter(g => g.line && g.status === 'final')
  const favWon = lined.filter(g => (g.line!.spread > 0) === ((g.hs ?? 0) > (g.as ?? 0)) && g.hs !== g.as).length
  const err = lined.reduce((s, g) => s + Math.abs(((g.hs ?? 0) - (g.as ?? 0)) - g.line!.spread), 0) / (lined.length || 1)
  const highest = [...reg].sort((a, b) => ((b.hs ?? 0) + (b.as ?? 0)) - ((a.hs ?? 0) + (a.as ?? 0)))[0]
  const blowout = [...reg].sort((a, b) => Math.abs((b.hs ?? 0) - (b.as ?? 0)) - Math.abs((a.hs ?? 0) - (a.as ?? 0)))[0]
  const margin = (g: Game) => Math.abs((g.hs ?? 0) - (g.as ?? 0))

  return (
    <div>
      <PageHead eyebrow={`The ${league.year} season`} title="Season review">
        {done ? 'The whole season on one page.' : 'The season so far: this page fills in through the Super Bowl.'}
      </PageHead>

      <section className="hero team-hero fade-in" style={{ background: teamWash(ct) }}>
        {champ && <img className="big-logo" src={`/logos/${slug(champ)}.png`} alt="" />}
        <div className="label">{done ? `${league.year} champions` : 'No champion yet'}</div>
        <h1 className="display" style={{ fontSize: 'clamp(38px, 8vw, 80px)', marginTop: 6 }}>{champ ?? 'To be decided'}</h1>
        {sb && <p style={{ margin: '8px 0 0', fontSize: 17 }}>Beat the {runner} {Math.max(sb.hs ?? 0, sb.as ?? 0)}-{Math.min(sb.hs ?? 0, sb.as ?? 0)} in the Super Bowl{ct?.owner ? ` · ${ct.owner}` : ''}</p>}
        <div className="stat-tiles">
          {champ && <div className="tile"><div className="label">Champion’s record</div><div className="v">{recStr(recs.get(champ))}</div></div>}
          <div className="tile"><div className="label">Games</div><div className="v">{reg.length}</div><div className="d">{reg.filter(g => g.status === 'final').length} played by the owners</div></div>
          <div className="tile"><div className="label">Points per game</div><div className="v">{scoring.ppg.toFixed(1)}</div><div className="d">both teams, games played to the end</div></div>
          {finalPower[0] && <div className="tile"><div className="label">No. 1 in power</div><div className="v">{finalPower[0].team}</div><div className="d">{finalPower[0].record}</div></div>}
        </div>
      </section>

      {(() => {
        const started = league.games.some(g => g.playoff && isPlayed(g))
        const fieldSet = league.phase?.name === 'playoffs' || league.phase?.name === 'offseason'
        const seeded = league.teams.some(t => t.seed && t.seed <= 7)
        if (!started && !seeded) return null
        const bteams: Record<string, BTeam> = Object.fromEntries(league.teams.map(t => [t.name, { seed: t.seed && t.seed <= 7 ? t.seed : null, conf: t.conf, owner: t.owner || null }]))
        const bgames: BGame[] = league.games.filter(g => g.playoff).map(g => ({ week: g.week, home: g.home, away: g.away, id: g.id,
          hs: isPlayed(g) ? g.hs : null, as: isPlayed(g) ? g.as : null, how: g.status }))
        return (
          <Card title={started || fieldSet ? 'The playoffs' : 'The playoff picture'} className="section"
            sub={started ? (done ? `How the ${league.year} title was won` : 'Live: the bracket fills in as the games are played') : fieldSet ? 'The field is set: the wild card round is next' : 'Seeds as they stand today: the bracket fills in once the playoffs start'}
            right={<Link to="/history/brackets" className="label">Every bracket →</Link>}>
            <Bracket teams={bteams} games={bgames} names={f.records?.owners ?? {}} projected={!started && !fieldSet} />
          </Card>
        )
      })()}

      {(() => {
        const won = (f.records?.awards ?? []).filter(a => a.madden === league.madden && a.year === league.year)
        if (!won.length) return null
        const byName = new Map([...players.values()].map(p => [p.name.toLowerCase(), p]))
        return (
          <div className="section">
            <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>The award winners</h2><Link to="/history/awards" className="label">Every season →</Link></div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
              {won.map(a => {
                const p = byName.get(a.player.toLowerCase())
                return (
                  <Card key={a.award + a.player} title={a.award} sub={RACES.find(([k]) => k === a.award)?.[1]}>
                    <div className="leader-row">
                      <Avatar player={p} size={46} />
                      <div className="who">{p ? <Link to={`/players/${p.id}`}><b>{a.player}</b></Link> : <b>{a.player}</b>}<small>{a.pos}{p?.team ? ` · ${p.team}` : ''}</small></div>
                    </div>
                    <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>{a.line}</div>
                  </Card>
                )
              })}
            </div>
          </div>
        )
      })()}

      {lastAwards && (
        <div className="section">
          <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>{done ? 'How the award odds finished' : 'The award races'}</h2><span className="sub muted">Our odds after week {lastAwards.week}{done ? ', the final word' : ''}</span></div>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
            {RACES.filter(([k]) => lastAwards.races[k]).map(([k, label]) => {
              const top = Object.entries(lastAwards.races[k]).sort((a, b) => b[1] - a[1]).slice(0, 3)
              return (
                <Card key={k} title={k} sub={label}>
                  {top.map(([id, p], i) => (
                    <div key={id} className="leader-row">
                      <Avatar player={players.get(Number(id))} size={i ? 30 : 42} />
                      <div className="who"><Link to={`/players/${id}`}><b>{players.get(Number(id))?.name ?? 'Unknown'}</b></Link><small>{players.get(Number(id))?.team}</small></div>
                      <span className="v">{pct(p)}</span>
                    </div>
                  ))}
                </Card>
              )
            })}
          </div>
        </div>
      )}

      <div className="section">
        <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>The leaders</h2><Link to="/stats" className="label">Every stat →</Link></div>
        <div className="grid g3">
          {['passYds', 'rushYds', 'recYds', 'tds', 'sacks', 'ints'].map(k => {
            const cat = CAT[k]
            return (
              <Card key={k} title={cat.label}>
                {leaders(lines, players, cat, 3).map((l, i) => (
                  <div className="leader-row" key={l.id}><span className="label" style={{ width: 14 }}>{i + 1}</span><PlayerTag player={l.player} size={i ? 30 : 38} /><span className="v">{fmtCat(cat, l.value)}</span></div>
                ))}
              </Card>
            )
          })}
        </div>
      </div>

      <div className="grid g2 section">
        <Card title="Rise and fall" sub={<><Term k="power">Power rank</Term> before week 1 against the end</>}>
          {[...moves.slice(0, 4), ...moves.slice(-4).reverse()].map(m => (
            <div key={m.team} className="leader-row">
              <TeamTag team={m.team} />
              <span className="muted" style={{ marginLeft: 'auto', fontSize: 13 }}>#{m.from} → #{m.to}</span>
              <span className={m.d > 0 ? 'move-up' : 'move-down'} style={{ width: 44, textAlign: 'right' }}>{m.d > 0 ? `▲${m.d}` : `▼${-m.d}`}</span>
            </div>
          ))}
        </Card>
        <Card title="How our lines did" sub="Games the owners played">
          <div className="stat-tiles" style={{ marginTop: 0 }}>
            <div className="tile"><div className="label">Favorites won</div><div className="v">{lined.length ? pct(favWon / lined.length) : '—'}</div><div className="d">{favWon} of {lined.length}</div></div>
            <div className="tile"><div className="label">Off by</div><div className="v">{err.toFixed(1)}</div><div className="d">points a game, on average</div></div>
          </div>
          {highest && <div className="callout" style={{ marginTop: 14 }}>Most points: <Link to={`/games/${highest.id}`}><b>{highest.away} {highest.as}, {highest.home} {highest.hs}</b></Link> (week {highest.week})</div>}
          {blowout && <div className="callout" style={{ marginTop: 8 }}>Biggest blowout: <Link to={`/games/${blowout.id}`}><b>{blowout.away} {blowout.as}, {blowout.home} {blowout.hs}</b></Link> ({signed(margin(blowout), 0)}, week {blowout.week})</div>}
        </Card>
      </div>
    </div>
  )
}
