import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AllWeekPick, ClinchFile, Player, PotwPick, ReportCard, WeekEntry } from '../lib/data'
import { useLeague } from '../lib/league'
import { gradeColor, teamWash, type Verdict } from '../lib/look'
import { Avatar, Card, GameCard, Logo, Tabs, slug } from './ui'
import { Scatter, TipRow } from './charts'
import { Term } from './Term'
import { ordinal, signed } from '../lib/format'

// The week's showcase pieces (once the week hub page, now on Home and Scores): players of the week,
// the All-Week Team, report cards, the scorigami check and what's up next.
export function PotwCard({ kind, pick, players }: { kind: 'offense' | 'defense' | 'rookie'; pick: PotwPick; players: Map<number, Player> }) {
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
          <div className="muted" style={{ fontSize: 13 }}>{pick.pos} Â· {pick.team}</div>
        </div>
      </div>
      <div style={{ marginTop: 'auto', paddingTop: 14, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ fontSize: 14, maxWidth: '70%' }}>{pick.line}</div>
        <div style={{ textAlign: 'right' }}><div className="big">{pick.pts.toFixed(1)}</div><div className="label">points</div></div>
      </div>
      {pick.next.length > 0 && (
        <div className="muted" style={{ fontSize: 12.5, marginTop: 10, borderTop: '1px solid rgba(255,255,255,.18)', paddingTop: 8 }}>
          Next: {pick.next.slice(0, 3).map(n => `${players.get(n.id)?.name ?? '?'} ${n.pts.toFixed(1)}`).join(' Â· ')}
        </div>
      )}
    </div>
  )
}

const OFF_ROWS: [string, number][][] = [[['WR', 0], ['WR', 1], ['TE', 0], ['WR', 2]], [['QB', 0], ['RB', 0], ['K', 0]]]
const DEF_ROWS: [string, number][][] = [[['EDGE', 0], ['DT', 0], ['DT', 1], ['EDGE', 1]], [['LB', 0], ['LB', 1]], [['CB', 0], ['S', 0], ['S', 1], ['CB', 1]]]

export function AllWeek({ picks, units, players }: { picks: AllWeekPick[]; units?: WeekEntry['units']; players: Map<number, Player> }) {
  const [side, setSide] = useState<'off' | 'def'>('off')
  const { teams } = useLeague()
  const at = (slot: string, i: number) => picks.find(p => p.slot === slot && p.i === i)
  const chip = (slot: string, i: number) => {
    const p = at(slot, i)
    if (!p) return <div key={`${slot}${i}`} className="chip-player" style={{ opacity: .4 }}><span className="spot">{slot}</span></div>
    return (
      <Link key={`${slot}${i}`} to={p.id ? `/players/${p.id}` : '#'} className="chip-player" title={p.line}>
        <Avatar player={p.id ? players.get(p.id) : undefined} size={34} />
        <span className="who"><span className="spot">{slot}</span><b>{p.name}</b><small>{teams.get(p.team)?.abbr ?? p.team} Â· {p.line}</small></span>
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
          <span><b>{side === 'off' ? 'O-line of the week' : 'Defense of the week'}: {unit[0]}</b> Â· {unit[1]}</span>
        </div>
      )}
    </section>
  )
}

export function GradeChip({ g, sm }: { g: string; sm?: boolean }) {
  return <span className={`grade ${sm ? 'sm' : ''}`} style={{ background: gradeColor(g) }}>{g}</span>
}

export function Report({ cards }: { cards: ReportCard[] }) {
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
                <div className="muted" style={{ fontSize: 12.5 }}>{c.res} {c.pf}-{c.pa} {c.home ? 'vs' : 'at'} {teams.get(c.opp)?.abbr ?? c.opp} Â· projected {c.pf_p.toFixed(0)}-{c.pa_p.toFixed(0)}</div>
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
              return <><div className="tip-title">{c.team} Â· {c.g}</div><TipRow label={`${c.res} ${c.pf}-${c.pa} vs ${c.opp}`} /><TipRow label="Offense" value={`${c.og} (${signed(c.off)})`} /><TipRow label="Defense" value={`${c.dg} (${signed(c.def)})`} /></>
            }} />
        </Card>
      )}
    </section>
  )
}

export function ScoreTile({ v }: { v: Verdict }) {
  const g = v.g
  const homeWon = g.hs >= g.as
  const [w, l] = homeWon ? [g.home, g.away] : [g.away, g.home]
  return (
    <div className="game-card" style={{ borderColor: v.times === 0 ? 'var(--accent)' : undefined, cursor: 'default' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Logo team={w} size={22} /><b>{v.hi}</b><span className="muted">â€“</span><b>{v.lo}</b><Logo team={l} size={22} />
        {v.times === 0 ? <span className="pill gold" style={{ marginLeft: 'auto' }}>Scorigami!</span> : <span className="muted" style={{ marginLeft: 'auto', fontSize: 12.5 }}>{v.times}Ã— before</span>}
      </div>
      <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>
        {v.times === 0 ? `The ${ordinal(v.unique + 1)} different final score in league history` : v.last ? `Last: ${v.last.year} week ${v.last.week}, ${v.last.home} vs ${v.last.away}` : ''}
      </div>
    </div>
  )
}

export function NextWeek({ clinch, showGames = true }: { clinch: ClinchFile | null; showGames?: boolean }) {
  const { league } = useLeague()
  const next = league.phase?.next
  if (!next) return null
  const games = league.games.filter(g => g.week === next)
  const gotw = games.find(g => g.gotw)
  return (
    <section id="next" className="section">
      <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>{league.games.find(g => g.week === next)?.label ?? `Week ${next}`}: up next</h2>
        <span className="label"><Link to="/props">Props â†’</Link> Â· <Link to="/gotw">GOTW slate â†’</Link></span></div>
      {gotw && <div className="callout" style={{ marginBottom: 12 }}>Game of the Week: <b>{gotw.away} at {gotw.home}</b>{gotw.line ? ` Â· ${Math.round(gotw.line.hwp * 100)}% ${gotw.home}` : ''}</div>}
      {showGames && <div className="scores">{games.map(g => <GameCard key={g.id} g={g} />)}</div>}
      {clinch && clinch.rows.length > 0 && (
        <Card title="What this week can decide" sub={<Term k="clinch">Clinch and elimination scenarios</Term>} right={<Link to="/clinch" className="label">Every scenario â†’</Link>} className="section">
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
