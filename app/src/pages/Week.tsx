import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type AllWeekPick, type ClinchFile, type NewsWeek, type Player, type PotwPick, type RecordsFile, type ReportCard, type WeekEntry } from '../lib/data'
import { isPlayed, playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { phaseOf } from '../lib/phase'
import { gradeColor, scorigamiWeek, teamWash, type Verdict } from '../lib/look'
import { Avatar, Card, GameCard, Loading, Logo, PageHead, Tabs, slug } from '../components/ui'
import { Scatter, TipRow } from '../components/charts'
import { Term } from '../components/Term'
import { ordinal, signed } from '../lib/format'

// The week hub: everything that happened in one week, and (for the latest week) what's next.
export default function Week() {
  const { season } = useSeason()
  const { league } = useLeague()
  const nav = useNavigate()
  const ph = phaseOf(league)
  const f = useFiles<{ weeks: WeekEntry[] | null; news: NewsWeek[] | null; records: RecordsFile; players: Player[]; clinch: ClinchFile | null }>({
    weeks: sf(season, 'weeks'), news: sf(season, 'news'), records: 'records.json', players: sf(season, 'players'),
    clinch: sf(season, 'clinch'),
  })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const played = useMemo(() => [...new Set(league.games.filter(g => isPlayed(g)).map(g => g.week))].sort((a, b) => a - b), [league])
  const labelOf = (w: number) => league.games.find(g => g.week === w)?.label ?? `Week ${w}`
  const params = useParams()
  const week = params.n ? Number(params.n) : played[played.length - 1]
  const verdicts = useMemo(() => (f?.records && week ? scorigamiWeek(f.records.games, league.year, week) : []), [f, week, league.year])
  if (!f) return <Loading />
  if (!week) return <div className="empty">No games played yet this season. The week hub fills in after week 1.</div>

  const entry = f.weeks?.find(w => w.week === week)
  const news = f.news?.find(w => w.week === week)
  const games = league.games.filter(g => g.week === week)
  const latest = week === played[played.length - 1]
  const i = played.indexOf(week)
  const go = (w: number) => nav(`/week/${w}`)

  const finals = games.filter(g => isPlayed(g))
  const pts = finals.reduce((s, g) => s + (g.hs ?? 0) + (g.as ?? 0), 0)
  const big = [...finals].sort((a, b) => Math.abs((b.hs ?? 0) - (b.as ?? 0)) - Math.abs((a.hs ?? 0) - (a.as ?? 0)))[0]
  const upsets = finals.filter(g => g.status === 'final' && g.line && Math.abs(g.line.spread) >= 3 &&
    ((g.line.spread > 0) !== ((g.hs ?? 0) > (g.as ?? 0))) && g.hs !== g.as)
  const fresh = verdicts.filter(v => v.times === 0)
  const lead = news?.stories[0]

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · the week hub`} title={labelOf(week)}
        right={
          <div className="week-bar">
            <button className="icon-btn" disabled={i <= 0} onClick={() => go(played[i - 1])} aria-label="Previous week">‹</button>
            <select className="select" value={week} onChange={e => go(Number(e.target.value))} aria-label="Week">
              {[...played].reverse().map(w => <option key={w} value={w}>{labelOf(w)}</option>)}
            </select>
            <button className="icon-btn" disabled={i >= played.length - 1} onClick={() => go(played[i + 1])} aria-label="Next week">›</button>
          </div>
        }>
        {lead ? <>Lead story: <Link to={`/news?w=${week}`} style={{ fontWeight: 700 }}>{lead.head}</Link></> : 'Every result, the best players, how every team graded and the scorigami check.'}
      </PageHead>

      <div className="summary">
        <div className="tile"><div className="label">Games</div><div className="v">{finals.length}</div><div className="d">{finals.filter(g => g.status === 'final').length} played · {finals.filter(g => g.status !== 'final').length} sims / force wins</div></div>
        <div className="tile"><div className="label">Points a game</div><div className="v">{finals.length ? (pts / finals.length).toFixed(1) : '—'}</div><div className="d">{pts} in all</div></div>
        {big && <Link to={`/games/${big.id}`} className="tile"><div className="label">Biggest win</div><div className="v">{Math.abs((big.hs ?? 0) - (big.as ?? 0))} pts</div><div className="d">{(big.hs ?? 0) > (big.as ?? 0) ? big.home : big.away} over {(big.hs ?? 0) > (big.as ?? 0) ? big.away : big.home}</div></Link>}
        <div className="tile"><div className="label">Upsets</div><div className="v">{upsets.length}</div><div className="d">{upsets.length ? upsets.map(g => ((g.hs ?? 0) > (g.as ?? 0) ? g.home : g.away)).join(', ') : 'The favorites held'}</div></div>
        <a href="#scorigami" className="tile"><div className="label"><Term k="scorigami">Scorigami</Term></div><div className="v">{fresh.length}</div><div className="d">{fresh.length ? fresh.map(v => `${v.hi}-${v.lo}`).join(', ') : 'No new final scores'}</div></a>
      </div>

      <div className="jump">
        <a href="#scores">Scores</a><a href="#potw">Players of the Week</a><a href="#allweek">All-Week Team</a>
        <a href="#report">Report cards</a><a href="#scorigami">Scorigami</a>
        {latest && (ph.inSeason || ph.name === 'playoffs') && <a href="#next">Next week</a>}
      </div>

      <section id="scores">
        <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>Scores</h2><Link to={`/news?w=${week}`} className="label">Read the stories →</Link></div>
        <div className="scores">{games.map(g => <GameCard key={g.id} g={g} />)}</div>
      </section>

      {entry?.potw && (
        <section id="potw" className="section">
          <h2><Term k="potw">Players of the Week</Term></h2>
          <div className="grid g3">
            {(['offense', 'defense', 'rookie'] as const).map(k => entry.potw?.[k] && <PotwCard key={k} kind={k} pick={entry.potw[k]!} players={players} />)}
          </div>
        </section>
      )}

      {entry?.allWeek && <AllWeek picks={entry.allWeek} units={entry.units} players={players} />}

      {entry?.cards && <Report cards={entry.cards} />}

      <section id="scorigami" className="section">
        <h2><Term k="scorigami">Scorigami</Term> watch</h2>
        <Card sub={`Every week ${week} final checked against all ${f.records.games.length.toLocaleString()} saved games, every Madden`}>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
            {verdicts.map(v => <ScoreTile key={`${v.g.home}${v.g.away}`} v={v} />)}
          </div>
          {!verdicts.length && <div className="empty">This week isn’t in the record book yet.</div>}
        </Card>
      </section>

      {latest && (ph.inSeason || ph.name === 'playoffs') && <NextWeek clinch={ph.clinch ? f.clinch : null} />}
    </div>
  )
}

function PotwCard({ kind, pick, players }: { kind: 'offense' | 'defense' | 'rookie'; pick: PotwPick; players: Map<number, Player> }) {
  const { teams } = useLeague()
  const t = teams.get(pick.team)
  const p = players.get(pick.id)
  return (
    <div className="potw fade-in" style={{ background: teamWash(t) }}>
      <img className="ghost-logo" src={`/logos/${slug(pick.team)}.png`} alt="" />
      <div className="label">{kind === 'offense' ? 'Offensive' : kind === 'defense' ? 'Defensive' : 'Rookie'} player of the week</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 12 }}>
        <Avatar player={p} size={74} />
        <div style={{ minWidth: 0 }}>
          <Link to={`/players/${pick.id}`} className="display" style={{ fontSize: 26, display: 'block' }}>{pick.name}</Link>
          <div className="muted" style={{ fontSize: 13 }}>{pick.pos} · {pick.team}</div>
        </div>
      </div>
      <div style={{ marginTop: 'auto', paddingTop: 14, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ fontSize: 14, maxWidth: '70%' }}>{pick.line}</div>
        <div style={{ textAlign: 'right' }}><div className="big">{pick.pts.toFixed(1)}</div><div className="label">points</div></div>
      </div>
      {pick.next.length > 0 && (
        <div className="muted" style={{ fontSize: 12.5, marginTop: 10, borderTop: '1px solid rgba(255,255,255,.18)', paddingTop: 8 }}>
          Next: {pick.next.slice(0, 3).map(n => `${players.get(n.id)?.name ?? '?'} ${n.pts.toFixed(1)}`).join(' · ')}
        </div>
      )}
    </div>
  )
}

const OFF_ROWS: [string, number][][] = [[['WR', 0], ['WR', 1], ['TE', 0], ['WR', 2]], [['QB', 0], ['RB', 0], ['K', 0]]]
const DEF_ROWS: [string, number][][] = [[['EDGE', 0], ['DT', 0], ['DT', 1], ['EDGE', 1]], [['LB', 0], ['LB', 1]], [['CB', 0], ['S', 0], ['S', 1], ['CB', 1]]]

function AllWeek({ picks, units, players }: { picks: AllWeekPick[]; units?: WeekEntry['units']; players: Map<number, Player> }) {
  const [side, setSide] = useState<'off' | 'def'>('off')
  const { teams } = useLeague()
  const at = (slot: string, i: number) => picks.find(p => p.slot === slot && p.i === i)
  const chip = (slot: string, i: number) => {
    const p = at(slot, i)
    if (!p) return <div key={`${slot}${i}`} className="chip-player" style={{ opacity: .4 }}><span className="spot">{slot}</span></div>
    return (
      <Link key={`${slot}${i}`} to={p.id ? `/players/${p.id}` : '#'} className="chip-player" title={p.line}>
        <Avatar player={p.id ? players.get(p.id) : undefined} size={34} />
        <span className="who"><span className="spot">{slot}</span><b>{p.name}</b><small>{teams.get(p.team)?.abbr ?? p.team} · {p.line}</small></span>
        <span className="pts">{p.pts.toFixed(0)}</span>
      </Link>
    )
  }
  const unit = units?.[side === 'off' ? 'ol' : 'def']
  return (
    <section id="allweek" className="section">
      <div className="card-head">
        <h2 className="display" style={{ fontSize: 26 }}><Term k="allweek">All-Week Team</Term></h2>
        <Tabs value={side} onChange={setSide} options={[{ v: 'off', label: 'Offense' }, { v: 'def', label: 'Defense' }]} />
      </div>
      <div className="field fade-in" key={side}>
        {(side === 'off' ? OFF_ROWS : DEF_ROWS).map((row, ri) => (
          <div key={ri}>
            {side === 'def' && ri === 0 && <div className="los" />}
            <div className="field-row">{row.map(([s, i]) => chip(s, i))}</div>
            {side === 'off' && ri === 0 && <div className="los" />}
          </div>
        ))}
      </div>
      {unit && (
        <div className="callout" style={{ marginTop: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Logo team={unit[0]} size={28} />
          <span><b>{side === 'off' ? 'O-line of the week' : 'Defense of the week'}: {unit[0]}</b> · {unit[1]}</span>
        </div>
      )}
    </section>
  )
}

function GradeChip({ g, sm }: { g: string; sm?: boolean }) {
  return <span className={`grade ${sm ? 'sm' : ''}`} style={{ background: gradeColor(g) }}>{g}</span>
}

function Report({ cards }: { cards: ReportCard[] }) {
  const { teams } = useLeague()
  const [view, setView] = useState<'cards' | 'chart'>('cards')
  const sorted = [...cards].sort((a, b) => b.all - a.all)
  return (
    <section id="report" className="section">
      <div className="card-head">
        <h2 className="display" style={{ fontSize: 26 }}><Term k="grade">Report cards</Term></h2>
        <Tabs value={view} onChange={setView} options={[{ v: 'cards', label: 'Cards' }, { v: 'chart', label: 'Chart' }]} />
      </div>
      {view === 'cards' ? (
        <div className="report">
          {sorted.map(c => (
            <div key={c.team} className="rc fade-in">
              <Logo team={c.team} size={34} />
              <div style={{ minWidth: 0 }}>
                <Link to={`/teams/${slug(c.team)}`}><b>{c.team}</b></Link>
                <div className="muted" style={{ fontSize: 12.5 }}>{c.res} {c.pf}-{c.pa} {c.home ? 'vs' : 'at'} {teams.get(c.opp)?.abbr ?? c.opp} · projected {c.pf_p.toFixed(0)}-{c.pa_p.toFixed(0)}</div>
              </div>
              <GradeChip g={c.g} />
              <div className="sides">
                <span>Offense <GradeChip g={c.og} sm /> {signed(c.off)}</span>
                <span>Defense <GradeChip g={c.dg} sm /> {signed(c.def)}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Card sub="Points scored above our projection (right) against points kept off the board (up). Top right = a great all-around week.">
          <Scatter height={420} xLabel="Offense: points vs projection" yLabel="Defense: points saved vs projection" xFmt={v => signed(v, 0)} yFmt={v => signed(v, 0)}
            quadrants={['Did it all', 'Defense carried', 'Rough week', 'Offense carried']}
            points={cards.map(c => ({ id: c.team, x: c.off, y: c.def, color: teams.get(c.team)?.bright ?? 'var(--s1)', logo: `/logos/${slug(c.team)}.png`, label: c.team }))}
            tip={p => {
              const c = cards.find(x => x.team === p.id)!
              return <><div className="tip-title">{c.team} · {c.g}</div><TipRow label={`${c.res} ${c.pf}-${c.pa} vs ${c.opp}`} /><TipRow label="Offense" value={`${c.og} (${signed(c.off)})`} /><TipRow label="Defense" value={`${c.dg} (${signed(c.def)})`} /></>
            }} />
        </Card>
      )}
    </section>
  )
}

function ScoreTile({ v }: { v: Verdict }) {
  const g = v.g
  const homeWon = g.hs >= g.as
  const [w, l] = homeWon ? [g.home, g.away] : [g.away, g.home]
  return (
    <div className="game-card" style={{ borderColor: v.times === 0 ? 'var(--accent)' : undefined, cursor: 'default' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Logo team={w} size={22} /><b>{v.hi}</b><span className="muted">–</span><b>{v.lo}</b><Logo team={l} size={22} />
        {v.times === 0 ? <span className="pill gold" style={{ marginLeft: 'auto' }}>Scorigami!</span> : <span className="muted" style={{ marginLeft: 'auto', fontSize: 12.5 }}>{v.times}× before</span>}
      </div>
      <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
        {v.times === 0 ? `The ${ordinal(v.unique + 1)} different final score in league history` : v.last ? `Last: ${v.last.year} week ${v.last.week}, ${v.last.home} vs ${v.last.away}` : ''}
      </div>
    </div>
  )
}

function NextWeek({ clinch }: { clinch: ClinchFile | null }) {
  const { league } = useLeague()
  const next = league.phase?.next
  if (!next) return null
  const games = league.games.filter(g => g.week === next)
  const gotw = games.find(g => g.gotw)
  return (
    <section id="next" className="section">
      <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>{league.games.find(g => g.week === next)?.label ?? `Week ${next}`}: up next</h2>
        <span className="label"><Link to="/props">Props →</Link> · <Link to="/gotw">GOTW slate →</Link></span></div>
      {gotw && <div className="callout" style={{ marginBottom: 12 }}>Game of the Week: <b>{gotw.away} at {gotw.home}</b>{gotw.line ? ` · ${Math.round(gotw.line.hwp * 100)}% ${gotw.home}` : ''}</div>}
      <div className="scores">{games.map(g => <GameCard key={g.id} g={g} />)}</div>
      {clinch && clinch.rows.length > 0 && (
        <Card title="What this week can decide" sub={<Term k="clinch">Clinch and elimination scenarios</Term>} right={<Link to="/clinch" className="label">Every scenario →</Link>} className="section">
          <div className="grid g2">
            {clinch.rows.slice(0, 8).map(r => (
              <div key={r.team + r.goal + r.elim} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <Logo team={r.team} size={26} />
                <div style={{ minWidth: 0 }}>
                  <b>{r.team} {r.head}</b>
                  <div className="muted" style={{ fontSize: 13 }}>{r.scenarios[0].text} ({Math.round(r.scenarios[0].p * 100)}% likely)</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </section>
  )
}
