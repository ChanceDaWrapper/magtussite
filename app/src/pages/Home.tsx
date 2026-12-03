import { Link } from 'react-router-dom'
import { useMemo, type ReactNode } from 'react'
import { prevSeason, sf, sfPrev, useFiles, useSeason, type AwardsFile, type ClinchFile, type Game, type GotwFile, type NewsWeek, type OddsNow, type League, type OffseasonFile, type Player, type PowerRow, type Stats, type Table, type WeekEntry } from '../lib/data'
import { phaseOf } from '../lib/phase'
import { isPlayed, lastPlayedWeek, nextWeek, playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { CAT, fmtCat, leaders, seasonLines, statLine } from '../lib/stats'
import { pct } from '../lib/format'
import { Avatar, Card, Loading, Logo, PlayerTag, TeamTag, slug } from '../components/ui'
import { Meter, Spark } from '../components/charts'
import { teamRosters } from '../lib/roster'
import { GotwHero, PotwBoard, Preview, Scoreboard, Ticker, type Potw } from './HomeParts'
import { playersOfWeek } from '../lib/potw'
import { watchList, type UsageFile } from '../lib/usage'
import { AllWeek, NextWeek, PotwCard, Report } from '../components/WeekParts'
import { Term } from '../components/Term'

const OFF_POS = new Set(['QB', 'HB', 'FB', 'WR', 'TE', 'LT', 'LG', 'C', 'RG', 'RT'])

export default function Home() {
  const { season } = useSeason()
  const { league, recs, teams } = useLeague()
  const ph = phaseOf(league)
  const pre = ph.name === 'preseason' && prevSeason(season) !== null
  const last = lastPlayedWeek(league)
  const f = useFiles<{ power: PowerRow[]; odds: OddsNow | null; awards: AwardsFile | null; players: Player[]; stats: Stats
    news: NewsWeek[] | null; weeks: WeekEntry[] | null; clinch: ClinchFile | null; off: OffseasonFile | null; gotw: GotwFile | null; usage: UsageFile | null; logs: Record<string, Table> | null
    prevLeague: League | null; prevStats: Stats | null; prevPlayers: Player[] | null; prevNews: NewsWeek[] | null }>({
    power: sf(season, 'power'), odds: sf(season, 'odds'), awards: sf(season, 'awards'),
    players: sf(season, 'players'), stats: sf(season, 'stats'), news: sf(season, 'news'), weeks: sf(season, 'weeks'),
    clinch: ph.clinch ? sf(season, 'clinch') : null, off: ph.offseason ? sf(season, 'offseason') : null,
    gotw: sf(season, 'gotw'), usage: sf(season, 'usage'), logs: last > 0 ? sf(season, 'lastweek') : null,
    // Before week 1 there is nothing of this season's to lead with: last season's champion, leaders and news stand in.
    prevLeague: pre ? sfPrev(season, 'league') : null, prevStats: pre ? sfPrev(season, 'stats') : null, prevPlayers: pre ? sfPrev(season, 'players') : null,
    prevNews: pre ? sfPrev(season, 'news') : null,
  })
  const players = useMemo(() => (f ? playerMap(f.players ?? []) : new Map<number, Player>()), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  const prevLines = useMemo(() => seasonLines(f?.prevStats ?? null), [f])
  const prevPlayers = useMemo(() => playerMap(f?.prevPlayers ?? []), [f])
  const bestRoster = useMemo(() => [...teamRosters(f?.players ?? []).values()].sort((a, b) => b.all - a.all)[0], [f])
  if (!f) return <Loading />

  const next = nextWeek(league)
  const weekEntry = f.weeks?.find(w => w.week === last)
  const lastGames = league.games.filter(g => g.week === last && isPlayed(g))
  const nextGames = next ? league.games.filter(g => g.week === next) : []
  // a week still being played: the ticker keeps the unplayed games (with their lines) and doesn't call it final
  const openGames = lastGames.length ? league.games.filter(g => g.week === last && !isPlayed(g)) : []
  const weeks = [...new Set((f.power ?? []).map(r => r.week))].sort((a, b) => a - b)
  const nowWeek = weeks[weeks.length - 1]
  const power = (f.power ?? []).filter(r => r.week === nowWeek).sort((a, b) => a.rank - b.rank)
  const powerMap = new Map(power.map(r => [r.team, r]))
  const prevRank = new Map((f.power ?? []).filter(r => r.week === nowWeek - 1).map(r => [r.team, r.rank]))
  const rankHist = (team: string) => weeks.map(w => f.power.find(r => r.week === w && r.team === team)?.rank ?? null)
  const rankBy = (get: (r: PowerRow) => number) => new Map([...power].sort((a, b) => get(b) - get(a)).map((r, i) => [r.team, i + 1]))
  const offRank = rankBy(r => r.off), defRank = rankBy(r => r.def)
  const odds = f.odds && !f.odds.done ? f.odds.teams : null
  const sbOrder = odds ? Object.entries(odds).sort((a, b) => b[1].sb - a[1].sb).slice(0, 8) : []
  const useLast = pre && lines.size === 0 && prevLines.size > 0
  const ldLines = useLast ? prevLines : lines, ldPlayers = useLast ? prevPlayers : players

  // ---- this week: the slate, the Game of the Week and the best of the rest ----
  const slate = nextGames.length ? nextGames : lastGames
  const slateLabel = slate[0]?.label ?? ''
  const gw = f.gotw?.weeks.find(w => w.week === (next ?? last))
  const same = (g: Game, m: { home: string; away: string }) => g.home === m.home && g.away === m.away
  const ranked = gw ? [...gw.games].sort((a, b) => b.score - a.score) : []
  const pickMeta = gw ? (gw.pick !== null ? gw.games[gw.pick] : ranked[0]) ?? null : null
  const closeness = (g: Game) => (g.line ? -Math.abs(g.line.spread) : -99) - ((powerMap.get(g.home)?.rank ?? 16) + (powerMap.get(g.away)?.rank ?? 16)) / 8
  // the week's pick (the game set in Madden, else the best GOTW score: site_extras.gotw_payload) first, then the game
  // flagged in Madden, then our own closeness ranking
  const leaguePick = gw?.picks?.length ? slate.find(g => same(g, gw.games[gw.picks![0]])) : undefined
  const gotwGame = leaguePick ?? slate.find(g => g.gotw) ?? (pickMeta ? slate.find(g => same(g, pickMeta)) : undefined) ?? [...slate].sort((a, b) => closeness(b) - closeness(a))[0]
  const meta = gotwGame && gw ? gw.games.find(m => same(gotwGame, m)) ?? null : null
  const restOrder = ranked.length ? ranked.map(m => slate.find(g => same(g, m))).filter((g): g is Game => !!g) : [...slate].sort((a, b) => closeness(b) - closeness(a))
  // only this week's games still to be played: a preview, never a result
  const previews = restOrder.filter(g => g.id !== gotwGame?.id && !isPlayed(g)).slice(0, 4)
  const hookOf = (g: Game) => {
    const m = gw?.games.find(x => same(g, x)), a = powerMap.get(g.away), h = powerMap.get(g.home)
    if (m?.label) return m.label
    if (m?.div) return 'Division game'
    if (a && h && a.rank <= 10 && h.rank <= 10) return 'Top-10 clash'
    if (g.line && Math.abs(g.line.spread) < 2.5) return 'Coin flip'
    if (m?.rematch) return 'Rematch'
    if (g.line && Math.abs(g.line.spread) > 9) return 'Upset watch'
    return 'Featured'
  }
  const watch = (team: string) => watchList(f.usage, team, players, 3)
  const stars = (team: string) => watch(team).map(w => w.player)
  const notes = (team: string) => Object.fromEntries(watch(team).map(w => [w.player.id, { note: w.note, detail: w.detail }]))
  const side = (team: string) => ({ team: teams.get(team)!, rec: recs.get(team), power: powerMap.get(team), odds: odds?.[team], stars: stars(team), notes: notes(team), offRank: offRank.get(team) ?? null, defRank: defRank.get(team) ?? null,
    ovrRank: 1 + league.teams.filter(t => t.ovr > (teams.get(team)?.ovr ?? 0)).length })

  // ---- players of the week: the most dominant game for his position, per conference and side (lib/potw.ts),
  //      or (before any games) the stars to watch ----
  const confOf = (t: string) => teams.get(t)?.conf ?? ''
  const picks = playersOfWeek(f.logs, last, players, teams, league.games)
  const hasPotw = picks.length > 0
  const potw: Potw[] = picks.map(p => ({ label: `${p.conf}${p.side}`, conf: p.conf, side: p.side, player: p.player, name: p.name, team: p.team, pos: p.pos,
    line: p.line, big: `${Math.round(p.score)}`, result: p.result, runnersUp: p.runnersUp.map(r => r.name).filter(Boolean) }))
  if (!hasPotw) for (const conf of ['AFC', 'NFC']) for (const sideName of ['Offense', 'Defense'] as const) {
    const isOff = sideName === 'Offense'
    {
      const best = [...players.values()].filter(p => p.team && confOf(p.team) === conf && OFF_POS.has(p.pos) === isOff).sort((a, b) => b.ovr - a.ovr)[0]
      if (best) potw.push({ label: `${conf}${sideName}`, conf, side: sideName, player: best, name: best.name, team: best.team!, pos: best.pos, line: `${best.age} yrs · ${best.dev} dev · ${best.yrs} yrs pro`, big: `${best.ovr}` })
    }
  }

  // ---- last week's top performers, from the game logs ----
  const perf: { label: string; id: number; v: string }[] = []
  if (f.logs && last) {
    const top = (kind: string, col: string, label: string) => {
      const t = f.logs![kind]
      if (!t) return
      const ci = Object.fromEntries(t.cols.map((c, i) => [c, i]))
      const r = t.rows.filter(x => x[ci.week] === last).sort((a, b) => Number(b[ci[col]]) - Number(a[ci[col]]))[0]
      if (r && Number(r[ci[col]]) > 0) perf.push({ label, id: Number(r[ci.id]), v: String(r[ci[col]]) })
    }
    top('passing', 'yds', 'Pass yards'); top('passing', 'td', 'Pass TDs'); top('rushing', 'yds', 'Rush yards')
    top('receiving', 'yds', 'Rec yards'); top('defense', 'sk', 'Sacks'); top('defense', 'int', 'Picks')
  }

  const newsFile = f.news?.length ? f.news : f.prevNews
  const newsLeague = (f.news?.length ? league : f.prevLeague) ?? league
  const roundOf = (w: number) => newsLeague.games.find(g => g.week === w)?.label ?? `Week ${w}`
  // the five newest stories, across weeks (a playoff week may only have one or two)
  const newsList = newsFile?.length ? [...newsFile].sort((a, b) => b.week - a.week).flatMap(w => w.stories.map(s => ({ s, week: w.week }))).slice(0, 5) : []
  const lastSb = f.prevLeague?.games.find(g => g.week === 23 && isPlayed(g))
  const champ = lastSb ? ((lastSb.hs ?? 0) > (lastSb.as ?? 0) ? lastSb.home : lastSb.away) : null
  const leaderCats = ['passYds', 'rushYds', 'recYds', 'sacks', 'ints', 'tds']

  return (
    <div className="home-page">
      <Ticker games={lastGames.length ? [...lastGames, ...openGames] : nextGames} label={lastGames.length ? `${lastGames[0].label} · ${openGames.length ? 'In progress' : 'Final'}` : `${nextGames[0]?.label ?? ''} · Lines`} teams={teams} />

      <div className="home-top">
        {gotwGame ? <GotwHero g={gotwGame} home={side(gotwGame.home)} away={side(gotwGame.away)} meta={meta} label={`${gotwGame.label} · ${league.year}`} />
          : <section className="card"><h2>The Magtus League</h2><p className="muted">No games on the board yet.</p></section>}
        {slate.length > 0 && <Scoreboard games={slate} title={`${slateLabel}${isPlayed(slate[0]) ? ' results' : ' slate'}`} teams={teams} recs={recs} gotwId={gotwGame?.id ?? null} />}
      </div>

      {previews.length > 0 && (
        <div className="section">
          <div className="card-head"><div><h2 className="display" style={{ fontSize: 26 }}>Matchups to watch</h2><div className="sub muted">The best of the rest of {slateLabel.toLowerCase().startsWith('week') ? slateLabel.toLowerCase() : `the ${slateLabel}`}</div></div><Link to="/gotw" className="label">Every week’s slate →</Link></div>
          <div className="pv-grid">{previews.map(g => <Preview key={g.id} g={g} hook={hookOf(g)} teams={teams} recs={recs} power={powerMap} />)}</div>
        </div>
      )}

      {weekEntry?.potw ? (
        <section className="section">
          <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}><Term k="potw">{`Week ${last} players of the week`}</Term></h2></div>
          <div className="grid g3">
            {(['offense', 'defense', 'rookie'] as const).map(k => weekEntry.potw?.[k] && <PotwCard key={k} kind={k} pick={weekEntry.potw[k]!} players={players} />)}
          </div>
        </section>
      ) : (
        <PotwBoard cards={potw} title={hasPotw ? `Week ${last} players of the week` : 'Stars to watch'}
          sub={hasPotw ? 'The most dominant game for his position on each side of the ball, by conference · the number is his game score' : 'The highest-rated player on each side of the ball, by conference'} />
      )}

      <div className="home-trio section">
        <Card title={f.news?.length ? 'Latest news' : `${league.year - 1} news`} right={<Link to="/news" className="label">All news →</Link>}>
          {newsList.length ? newsList.map(({ s, week }) => (
            <Link key={`${week}-${s.gameId}`} to={`/news?w=${week}`} className="news-row">
              <span className="news-logos"><Logo team={s.away} size={18} /><Logo team={s.home} size={18} /></span>
              <span><b>{s.head}</b><small className="muted">{roundOf(week)}{s.dek ? ` · ${s.dek}` : ''}</small></span>
            </Link>
          )) : <div className="muted">No stories yet this season.</div>}
          {pre && champ && lastSb && (
            <Link to={`/teams/${slug(champ)}`} className="news-row champ">
              <span className="news-logos"><Logo team={champ} size={26} /></span>
              <span><b>Defending champion: {champ}</b><small className="muted">Beat the {champ === lastSb.home ? lastSb.away : lastSb.home} {Math.max(lastSb.hs ?? 0, lastSb.as ?? 0)}–{Math.min(lastSb.hs ?? 0, lastSb.as ?? 0)} in the Super Bowl</small></span>
            </Link>
          )}
        </Card>
        {perf.length > 0 ? (
          <Card title={`Week ${last} top performers`} right={<Link to="/schedule" className="label">Scores →</Link>}>
            {perf.map(p => (
              <div key={p.label} className="leader-row">
                <span className="label" style={{ width: 84 }}>{p.label}</span>
                <PlayerTag player={players.get(p.id)} size={30} />
                <span className="v">{p.v}</span>
              </div>
            ))}
          </Card>
        ) : (
          <Card title={useLast ? `${league.year - 1} leaders` : 'Stat leaders'} right={<Link to="/stats" className="label">All stats →</Link>}>
            {leaderCats.map(k => {
              const cat = CAT[k], l = leaders(ldLines, ldPlayers, cat, 1)[0]
              return l ? (
                <div key={k} className="leader-row">
                  <span className="label" style={{ width: 84 }}>{cat.label}</span>
                  <PlayerTag player={l.player} size={30} />
                  <span className="v">{fmtCat(cat, l.value)}</span>
                </div>
              ) : null
            })}
          </Card>
        )}
        <Card title="Power rankings" sub={nowWeek ? `After week ${nowWeek}` : 'Preseason: built from the rosters'} right={<Link to="/power" className="label">All 32 →</Link>} flush>
          <table className="t tight">
            <tbody>
              {power.slice(0, 10).map(r => {
                const p = prevRank.get(r.team), mv = p ? p - r.rank : 0
                return (
                  <tr key={r.team}>
                    <td className="rank">{r.rank}</td>
                    <td><TeamTag team={r.team} size={20} /></td>
                    <td className="r strong">{r.power > 0 ? '+' : ''}{r.power.toFixed(1)}</td>
                    <td className="c">{weeks.length > 1 ? <Spark values={rankHist(r.team)} invert domain={[1, 32]} color={teams.get(r.team)?.bright} /> : null}</td>
                    <td className={`r ${mv > 0 ? 'move-up' : mv < 0 ? 'move-down' : 'muted'}`}>{mv > 0 ? `▲${mv}` : mv < 0 ? `▼${-mv}` : '–'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      </div>

      <div className="grid g-main section">
        {f.awards?.now ? (
          <Card title="Award races" right={<Link to="/awards" className="label">All races →</Link>}>
            <div className="award-mini">
              {f.awards.now.races.map(r => {
                const lead = r.odds[0], p = lead ? players.get(Number(lead.id)) : undefined
                const ln = lead ? lines.get(Number(lead.id)) : undefined
                return (
                  <Link to="/awards" key={r.key} className="award-row">
                    <span className="label">{r.key}</span>
                    <Avatar player={p} size={36} />
                    <span style={{ minWidth: 0 }}><b>{p?.name ?? '—'}</b><small className="muted">{p ? `${p.pos} · ${p.team}` : ''}{ln ? ` · ${statLine(p, ln)}` : ''}</small></span>
                    <span className="display">{lead ? pct(lead.p) : '—'}</span>
                  </Link>
                )
              })}
            </div>
          </Card>
        ) : <Card title="Award races"><div className="muted">The races start once games are played.</div></Card>}
        <Card title="Super Bowl odds" sub={odds ? `${(f.odds?.sims ?? 0).toLocaleString()} simulated seasons` : 'Season complete'} right={<Link to="/playoffs" className="label">Playoff odds →</Link>}>
          {sbOrder.map(([team, o]) => (
            <div key={team} style={{ display: 'grid', gridTemplateColumns: '1fr 110px 48px', gap: 10, alignItems: 'center', padding: '5px 0' }}>
              <TeamTag team={team} size={20} />
              <Meter value={o.sb} max={sbOrder[0][1].sb} color={teams.get(team)?.bright} />
              <span className="num" style={{ textAlign: 'right', fontWeight: 700 }}>{pct(o.sb)}</span>
            </div>
          ))}
          {!odds && <div className="empty">The regular season is over.</div>}
        </Card>
      </div>

      {weekEntry?.allWeek && <AllWeek picks={weekEntry.allWeek} units={weekEntry.units} players={players} />}
      {weekEntry?.cards && <Report cards={weekEntry.cards} />}
      {(ph.inSeason || ph.name === 'playoffs') && next && <NextWeek clinch={ph.clinch ? f.clinch : null} showGames={slate !== nextGames} />}

      <div className="section">
        <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>Around the league</h2></div>
        <Features ph={ph} f={f} last={last} roster={bestRoster ? { team: bestRoster.team, ovr: bestRoster.all } : null} />
      </div>
    </div>
  )
}

type HomeFiles = { odds: OddsNow | null; news: NewsWeek[] | null; weeks: WeekEntry[] | null; clinch: ClinchFile | null; off: OffseasonFile | null }

/** The front door's feature cards: what matters right now, by where the season is (lib/phase.ts). */
function Features({ ph, f, last, roster }: { ph: ReturnType<typeof phaseOf>; f: HomeFiles; last: number; roster: { team: string; ovr: number } | null }) {
  const { league } = useLeague()
  const news = f.news ? [...f.news].sort((a, b) => b.week - a.week)[0] : null
  const lead = news?.stories.find(x => x.body)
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
    cards.push({ to: '/draft', title: 'The draft', sub: 'Every pick graded', big: bestClass ? <><Logo team={bestClass.team} size={28} />{bestClass.grade} class</> : undefined })
    cards.push({ to: '/offseason/trades', title: 'Trades', sub: 'Who’s winning every deal', big: heist ? <>Heist: {heist.winner}</> : undefined })
    cards.push({ to: '/offseason/futures', title: 'Futures', sub: ph.name === 'preseason' ? 'Win totals and Super Bowl odds' : 'Preseason odds, and how they held up', big: fut ? <><Logo team={fut[0]} size={28} />{fut[1].wins.toFixed(1)} wins</> : undefined })
    cards.push({ to: '/rosters/units', title: 'Roster lab', sub: 'What every roster is worth, group by group', big: roster ? <><Logo team={roster.team} size={28} />{roster.ovr.toFixed(1)} OVR</> : undefined })
  }
  if (last > 0 && !ph.review) cards.push({ to: `/schedule?w=${last}`, title: `Week ${last} scores`, sub: 'Every result, the upsets and the scorigami check' })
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
  cards.push({ to: '/trends', title: 'League trends', sub: 'How the league plays, season by season' })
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
