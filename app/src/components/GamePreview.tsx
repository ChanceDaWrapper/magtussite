import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { propsFor, type Game, type GotwFile, type League, type OddsNow, type Player, type PowerRow, type PropsFile, type RecordsFile, type Team } from '../lib/data'
import { isPlayed, records, recStr, type TeamRecord } from '../lib/derive'
import { ordinal, pct, signed } from '../lib/format'
import { Avatar, Card, DevPill, Logo } from './ui'
import { GotwHero } from '../pages/HomeParts'
import { valuate, type RosterModel } from './RosterPower'
import { tierOf } from './TeamRoster'
import { watchList, type UsageFile } from '../lib/usage'
import { ownerLabel, useOuts } from '../lib/outs'

// The preview of a game not played yet. Everything here is read from the site's data files, so every upload
// (new rosters, a new power week, new odds, new props, the record book) refreshes it on its own.

type Props = {
  g: Game; league: League; teams: Map<string, Team>; recs: Map<string, TeamRecord>; players: Player[]
  power: PowerRow[] | null; odds: OddsNow | null; gotw: GotwFile | null; props: PropsFile | null; records: RecordsFile | null
  model: RosterModel | null; prevLeague: League | null; usage: UsageFile | null
}

const GROUPS: [string, string][] = [['QB', 'Quarterback'], ['RB', 'Backfield'], ['WR', 'Receivers'], ['TE', 'Tight end'], ['OL', 'Offensive line'],
  ['EDGE', 'Edge rush'], ['DT', 'Interior D-line'], ['LB', 'Linebackers'], ['CB', 'Corners'], ['S', 'Safeties']]

export default function GamePreview({ g, league, teams, recs, players, power, odds, gotw, props, records: book, model, prevLeague, usage }: Props) {
  const outs = useOuts()
  const A = teams.get(g.away)!, H = teams.get(g.home)!
  const weeks = [...new Set((power ?? []).map(r => r.week))].sort((a, b) => a - b)
  const now = (power ?? []).filter(r => r.week === weeks.at(-1))
  const pw = new Map(now.map(r => [r.team, r]))
  const rk = (get: (r: PowerRow) => number) => new Map([...now].sort((a, b) => get(b) - get(a)).map((r, i) => [r.team, i + 1]))
  const offRank = rk(r => r.off), defRank = rk(r => r.def)
  const live = odds && !odds.done ? odds.teams : null
  const roster = (t: string) => players.filter(p => p.team === t)
  const side = (t: Team) => ({
    team: t, rec: recs.get(t.name), power: pw.get(t.name), odds: live?.[t.name], stars: watchList(usage, t.name, players, 3).map(w => w.player),
    notes: Object.fromEntries(watchList(usage, t.name, players, 3).map(w => [w.player.id, { note: w.note, detail: w.detail }])),
    offRank: offRank.get(t.name) ?? null, defRank: defRank.get(t.name) ?? null, ovrRank: 1 + league.teams.filter(x => x.ovr > t.ovr).length,
  })
  const gw = gotw?.weeks.find(w => w.week === g.week)
  const meta = gw?.games.find(m => m.home === g.home && m.away === g.away) ?? null
  const isGotw = !!(g.gotw || meta?.chosen)

  // position battles: the roster model's points for each group, side by side
  const vals = useMemo(() => (model ? valuate(players, model) : null), [players, model])
  const va = vals?.get(A.name), vh = vals?.get(H.name)

  // recent form: this season's games, else last season's finish
  const form = (t: string) => (recs.get(t)?.games ?? []).filter(x => !x.playoff).slice(-5)
  const who = (tag: string | null | undefined) => (tag ? book?.owners?.[tag] ?? tag : 'CPU')     // gamertag -> league name
  const prevRecs = useMemo(() => (prevLeague ? records(prevLeague) : null), [prevLeague])
  const lastYear = (t: string) => prevRecs?.get(t)

  // the franchises' meetings in the record book (whoever owned them)
  const meetings = (book?.games ?? []).filter(x => (x.home === g.home && x.away === g.away) || (x.home === g.away && x.away === g.home))
    .sort((a, b) => b.year - a.year || b.week - a.week)
  const wins = (t: string) => meetings.filter(m => (m.home === t ? m.hs > m.as : m.as > m.hs)).length

  const hurt = (t: string) => roster(t).filter(p => p.injury).sort((a, b) => b.ovr - a.ovr)
  const gameProps = propsFor(props, g.week)?.games.find(x => x.home === g.home && x.away === g.away)?.props ?? []
  const topProps = [...gameProps].sort((a, b) => Math.abs((b.proj ?? b.line ?? 0) - (b.line ?? 0)) / Math.max(1, b.line ?? 1) - Math.abs((a.proj ?? a.line ?? 0) - (a.line ?? 0)) / Math.max(1, a.line ?? 1)).slice(0, 8)

  const next = (t: string) => league.games.filter(x => (x.home === t || x.away === t) && !isPlayed(x) && x.week > g.week).sort((a, b) => a.week - b.week)[0]
  const prev = (t: string) => league.games.filter(x => (x.home === t || x.away === t) && x.week < g.week && !x.playoff).sort((a, b) => b.week - a.week)[0]

  const vs = (x: Game, t: string) => (x.home === t ? `vs ${x.away}` : `at ${x.home}`)
  const res = (x: Game, t: string) => { const me = x.home === t ? x.hs! : x.as!, them = x.home === t ? x.as! : x.hs!; return me > them ? 'W' : me < them ? 'L' : 'T' }

  return (
    <div className="gp">
      <GotwHero g={g} away={side(A)} home={side(H)} meta={meta} label={`${league.year} · ${g.label}`} kicker={isGotw ? '★ Game of the Week' : 'Game preview'} onPage />

      {va && vh && model && (
        <Card title="Position battles" sub="What each group is worth in points a game, from the league's roster model · the brighter bar wins the matchup" className="section">
          <div className="gp-battles">
            {GROUPS.map(([k, name]) => {
              const a = va.groups[k], h = vh.groups[k]
              if (!a || !h) return null
              const max = Math.max(1.5, ...GROUPS.map(([kk]) => Math.max(Math.abs(va.groups[kk]?.pts ?? 0), Math.abs(vh.groups[kk]?.pts ?? 0))))
              const aw = a.pts > h.pts, hw = h.pts > a.pts
              const star = (gv: typeof a) => gv.starters[0]
              return (
                <div key={k} className="gp-bt">
                  <span className={`gp-bt-who a${aw ? ' win' : ''}`}>{star(a) ? <Link to={`/players/${star(a).id}`}>{star(a).name}</Link> : '—'}<small>{ordinal(a.rank)}</small></span>
                  <span className={`gp-bt-v${aw ? ' win' : ''}`}>{signed(a.pts)}</span>
                  <div className="gp-bt-track a"><i className={aw ? 'win' : ''} style={{ width: `${(Math.max(0, a.pts + max) / (2 * max)) * 100}%`, background: A.bright }} /></div>
                  <span className="gp-bt-k">{name}</span>
                  <div className="gp-bt-track h"><i className={hw ? 'win' : ''} style={{ width: `${(Math.max(0, h.pts + max) / (2 * max)) * 100}%`, background: H.bright }} /></div>
                  <span className={`gp-bt-v${hw ? ' win' : ''}`}>{signed(h.pts)}</span>
                  <span className={`gp-bt-who h${hw ? ' win' : ''}`}>{star(h) ? <Link to={`/players/${star(h).id}`}>{star(h).name}</Link> : '—'}<small>{ordinal(h.rank)}</small></span>
                </div>
              )
            })}
          </div>
          <div className="gp-bt-sum">
            <span><Logo team={A.name} size={18} />{A.name} roster <b className={va.total >= 0 ? 'good' : 'bad'}>{signed(va.total)}</b> ({ordinal(va.rank)})</span>
            <span>Groups won: <b>{GROUPS.filter(([k]) => (va.groups[k]?.pts ?? 0) > (vh.groups[k]?.pts ?? 0)).length}</b> – <b>{GROUPS.filter(([k]) => (vh.groups[k]?.pts ?? 0) > (va.groups[k]?.pts ?? 0)).length}</b></span>
            <span>{H.name} roster <b className={vh.total >= 0 ? 'good' : 'bad'}>{signed(vh.total)}</b> ({ordinal(vh.rank)})<Logo team={H.name} size={18} /></span>
          </div>
        </Card>
      )}

      <div className="grid g2 section gp-two">
        {[A, H].map(t => {
          const f5 = form(t.name), ly = lastYear(t.name), p = prev(t.name), n = next(t.name)
          return (
            <Card key={t.name} title={<span className="gp-th"><Logo team={t.name} size={24} />{t.name}</span>} sub={`${recStr(recs.get(t.name))} · ${ownerLabel(t, outs, g.week)} · ${t.div}`} className="gp-team" >
              <div className="gp-sec">
                <span className="label">{f5.length ? 'Last five' : `${league.year - 1} finish`}</span>
                {f5.length ? (
                  <div className="gp-form">{f5.map(x => <Link key={x.id} to={`/games/${x.id}`} className={`gp-f ${x.res.toLowerCase()}`} title={`${x.label}: ${x.res} ${x.pf}-${x.pa} ${x.home ? 'vs' : 'at'} ${x.opp}`}><b>{x.res}</b><small>{x.pf}-{x.pa}</small><Logo team={x.opp} size={14} /></Link>)}</div>
                ) : ly ? <div className="gp-ly"><b className="display">{recStr(ly)}</b><span>{ly.pf - ly.pa > 0 ? '+' : ''}{ly.pf - ly.pa} point margin · {ly.games.filter(x => x.playoff).length ? `${ly.games.filter(x => x.playoff && x.res === 'W').length}-${ly.games.filter(x => x.playoff && x.res === 'L').length} in the playoffs` : 'missed the playoffs'}</span></div>
                  : <div className="muted">No games yet.</div>}
              </div>
              <div className="gp-sec">
                <span className="label">Who gets the ball</span>
                {watchList(usage, t.name, players, 5).map(({ player: pl, note, detail }) => (
                  <Link key={pl.id} to={`/players/${pl.id}`} className="gp-pl" title={detail}>
                    <Avatar player={pl} size={28} />
                    <span><b>{pl.name}</b><small>{pl.pos} · {note}</small><i className="gp-why">{detail}</i></span>
                    <DevPill dev={pl.dev} />
                    <span className={`dc-ovr ${tierOf(pl.ovr)}`}>{pl.ovr}</span>
                  </Link>
                ))}
              </div>
              <div className="gp-sec">
                <span className="label">Injury report · {hurt(t.name).length}</span>
                {hurt(t.name).length ? hurt(t.name).slice(0, 4).map(pl => (
                  <Link key={pl.id} to={`/players/${pl.id}`} className="gp-inj"><span><b>{pl.name}</b> <small>{pl.pos}</small></span><span className="bad">{pl.injury}{pl.injuryWeeks ? ` · ${pl.injuryWeeks} wk` : ''}</span></Link>
                )) : <div className="gp-ok">Fully healthy</div>}
              </div>
              <div className="gp-sched">
                {p && isPlayed(p) ? <Link to={`/games/${p.id}`}><small>Last</small><b>{res(p, t.name)} {p.home === t.name ? p.hs : p.as}-{p.home === t.name ? p.as : p.hs}</b><span>{vs(p, t.name)}</span></Link> : <span><small>Last</small><b>—</b></span>}
                {n ? <Link to={`/games/${n.id}`}><small>Next</small><b>{n.label}</b><span>{vs(n, t.name)}</span></Link> : <span><small>Next</small><b>—</b></span>}
                {live?.[t.name] && <Link to="/playoffs"><small>Playoffs</small><b>{pct(live[t.name].po, live[t.name].lock.playoffs)}</b><span>{live[t.name].wins.toFixed(1)} proj. wins</span></Link>}
              </div>
            </Card>
          )
        })}
      </div>

      {topProps.length > 0 && (
        <Card title="Props to watch" sub="The lines where our projection sits furthest from the number" right={<Link to="/props" className="label">Every prop →</Link>} className="section">
          <div className="gp-props">
            {topProps.map((pr, i) => {
              const over = (pr.proj ?? 0) >= (pr.line ?? 0)
              const pl = players.find(x => x.id === pr.id)
              return (
                <Link key={`${pr.id}${pr.m}${i}`} to={`/players/${pr.id}`} className="gp-prop" style={{ ['--pc' as string]: teams.get(pr.team)?.bright ?? 'var(--hue)' }}>
                  <Avatar player={pl} size={34} />
                  <span className="gp-prop-who"><b>{pr.name}</b><small>{pr.pos} · {pr.team}</small></span>
                  <span className="gp-prop-m"><small>{pr.m}</small><b>{pr.line}</b></span>
                  <span className={`gp-prop-lean ${over ? 'over' : 'under'}`}><small>Proj {pr.proj ?? '—'}</small><b>{over ? 'Over' : 'Under'} {over ? pr.o : pr.u}</b></span>
                </Link>
              )
            })}
          </div>
        </Card>
      )}

      <Card title="Franchise history" sub={meetings.length ? `Every saved meeting between the ${A.name} and ${H.name}, whoever owned them` : 'No saved meetings between these franchises yet'} className="section">
        {meetings.length > 0 && (
          <>
            <div className="gp-h2h">
              <span><Logo team={A.name} size={30} /><b className="display">{wins(A.name)}</b></span>
              <div className="gp-h2h-bar"><i style={{ width: `${(wins(A.name) / Math.max(1, meetings.length)) * 100}%`, background: A.bright }} /><i style={{ flex: 1, background: H.bright }} /></div>
              <span><b className="display">{wins(H.name)}</b><Logo team={H.name} size={30} /></span>
            </div>
            <div className="gp-meet">
              {meetings.slice(0, 8).map((m, i) => {
                const hw = m.hs > m.as, winner = hw ? m.home : m.away
                return (
                  <div key={i} className="gp-m">
                    <span className="muted">{m.year} · {m.madden.replace('Madden ', 'M')} · {m.week > 18 ? 'Playoffs' : `Wk ${m.week}`}</span>
                    <span className="gp-m-s"><Logo team={winner} size={18} /><b>{winner}</b> {Math.max(m.hs, m.as)}–{Math.min(m.hs, m.as)}</span>
                    <span className="muted">{who(hw ? m.ho : m.ao)} over {who(hw ? m.ao : m.ho)}</span>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </Card>
    </div>
  )
}
