import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { sf, useFiles, useSeason, type AwardsFile, type Game, type Player, type PowerRow, type RecordsFile, type Stats } from '../lib/data'
import { isPlayed, playerMap, recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { CAT, fmtCat, leaders, seasonLines } from '../lib/stats'
import { teamWash } from '../lib/look'
import { Avatar, Card, Loading, Logo, PageHead, PlayerTag, TeamTag, slug } from '../components/ui'
import { pct, signed } from '../lib/format'
import { Term } from '../components/Term'

const RACES: [string, string][] = [['MVP', 'Most Valuable Player'], ['OPOY', 'Offensive Player'], ['DPOY', 'Defensive Player'], ['OROY', 'Offensive Rookie'], ['DROY', 'Defensive Rookie']]
const ROUNDS: [number, string][] = [[23, 'Super Bowl'], [21, 'Conference championships'], [20, 'Divisional round'], [19, 'Wild card round']]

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
  const byConf = (conf: string) => league.teams.filter(t => t.conf === conf && t.seed && t.seed <= 7).sort((a, b) => (a.seed ?? 99) - (b.seed ?? 99))
  const confs = [...new Set(league.teams.map(t => t.conf))].sort()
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
          <div className="tile"><div className="label">Points a game</div><div className="v">{(reg.reduce((s, g) => s + (g.hs ?? 0) + (g.as ?? 0), 0) / (reg.length || 1)).toFixed(1)}</div></div>
          {finalPower[0] && <div className="tile"><div className="label">No. 1 in power</div><div className="v">{finalPower[0].team}</div><div className="d">{finalPower[0].record}</div></div>}
        </div>
      </section>

      {league.games.some(g => g.playoff && isPlayed(g)) && (
        <Card title="The playoffs" className="section">
          {ROUNDS.map(([wk, label]) => {
            const gs = league.games.filter(g => g.week === wk && isPlayed(g))
            if (!gs.length) return null
            return (
              <div key={wk} style={{ marginBottom: 14 }}>
                <div className="label" style={{ marginBottom: 6 }}>{label}</div>
                <div className="scores">
                  {gs.map(g => {
                    const hw = (g.hs ?? 0) > (g.as ?? 0)
                    return (
                      <Link key={g.id} to={`/games/${g.id}`} className="game-card">
                        <div className={`row ${hw ? 'lost' : ''}`}><Logo team={g.away} size={22} /><b>{g.away}</b><span className="score">{g.as}</span></div>
                        <div className={`row ${!hw ? 'lost' : ''}`}><Logo team={g.home} size={22} /><b>{g.home}</b><span className="score">{g.hs}</span></div>
                      </Link>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </Card>
      )}

      <div className="grid g2 section">
        {confs.map(c => (
          <Card key={c} title={`${c} seeds`}>
            {byConf(c).map(t => (
              <div key={t.name} className="bracket-seed"><span className="s">{t.seed}</span><TeamTag team={t} /><span className="num">{recStr(recs.get(t.name))}</span></div>
            ))}
            {!byConf(c).length && <div className="empty">Seeds are set when the regular season ends.</div>}
          </Card>
        ))}
      </div>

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
