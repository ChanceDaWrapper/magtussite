import { sf, useFiles, useSeason, type OddsNow } from '../lib/data'
import { recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { Card, Loading, Logo, PageHead, TeamTag, slug } from '../components/ui'
import { Term } from '../components/Term'
import { ordinal, pct } from '../lib/format'
import { teamWash } from '../lib/look'

// The race for the No. 1 pick, from the same simulations as the playoff odds (posts/draft.py's draft order).
export default function Tank() {
  const { season } = useSeason()
  const { league, recs, teams } = useLeague()
  const f = useFiles<{ odds: OddsNow | null }>({ odds: sf(season, 'odds') })
  if (!f) return <Loading />
  const rows = Object.entries(f.odds?.teams ?? {}).filter(([, o]) => o.draft).map(([team, o]) => ({ team, o, d: o.draft! }))
  if (!rows.length) return (
    <div><PageHead eyebrow={`${league.year} season`} title="Tank-O-Meter" />
      <div className="empty">The draft order is set once the season’s over: see the offseason pages.</div></div>
  )
  rows.sort((a, b) => b.d.p1 - a.d.p1 || a.d.avg - b.d.avg)
  const board = rows.slice(0, 10)
  const lead = board[0]
  const order = [...rows].sort((a, b) => a.d.avg - b.d.avg)
  const t = teams.get(lead.team)
  const tag = (r: typeof rows[number], i: number) => {
    const rec = recs.get(r.team)
    if (i === 0) return r.d.p1 >= 0.3 ? 'Full tank' : 'Pole position'
    if (r.d.p1 < 0.0005 && r.d.p5 < 0.01) return 'Out of gas'
    if (rec && rec.w === 0 && rec.gp >= 2) return 'Bottomed out'
    if (r.d.sosRank && r.d.sosRank <= 6) return 'Brutal road left'
    if (r.d.sosRank && r.d.sosRank >= 27) return 'Soft landing ahead'
    if (r.d.p1 < 0.03) return 'Running on fumes'
    return r.d.p1 >= 0.1 ? 'Floor it' : 'Idling'
  }
  const segs = (d: { p1: number; p3: number; p5: number; p10: number }) => [
    { v: d.p1, c: 'var(--seq-7)', l: 'No. 1' }, { v: d.p3 - d.p1, c: 'var(--seq-5)', l: 'No. 2-3' },
    { v: d.p5 - d.p3, c: 'var(--seq-3)', l: 'No. 4-5' }, { v: d.p10 - d.p5, c: 'var(--seq-2)', l: 'No. 6-10' },
  ]
  return (
    <div>
      <PageHead eyebrow={`${league.year} season · the ${league.year + 1} draft`} title="Tank-O-Meter">
        The race for the No. 1 pick, from {(f.odds?.sims ?? 10000).toLocaleString()} simulated rest-of-seasons. Non-playoff teams pick first, worst record first,
        ties to the weaker schedule.
      </PageHead>

      <section className="hero team-hero fade-in" style={{ background: teamWash(t) }}>
        <img className="big-logo" src={`/logos/${slug(lead.team)}.png`} alt="" />
        <div className="label">On the clock: the favorite for No. 1</div>
        <h1 className="display" style={{ fontSize: 'clamp(36px, 7vw, 64px)', marginTop: 6 }}>{lead.team}</h1>
        <div className="stat-tiles">
          <div className="tile"><div className="label"><Term k="pick1">No. 1 odds</Term></div><div className="v">{pct(lead.d.p1)}</div></div>
          <div className="tile"><div className="label">Top 3</div><div className="v">{pct(lead.d.p3)}</div></div>
          <div className="tile"><div className="label">Record</div><div className="v">{recStr(recs.get(lead.team))}</div><div className="d">{lead.o.wins.toFixed(1)} projected wins</div></div>
          <div className="tile"><div className="label"><Term k="sosLeft">Schedule left</Term></div><div className="v">{lead.d.sosRank ? ordinal(lead.d.sosRank) : '—'}</div><div className="d">{lead.d.left} games left</div></div>
        </div>
      </section>

      <Card title="The board" sub="Odds of each draft slot: darkest = No. 1">
        <div className="tank-row label" style={{ borderBottom: '1px solid var(--border)' }}>
          <span>#</span><span>Team</span><span>Pick odds</span><span className="r">No. 1</span><span className="hide-sm r"><Term k="avgPick">Avg pick</Term></span><span className="hide-sm r">Sched. left</span>
        </div>
        {board.map((r, i) => (
          <div key={r.team} className="tank-row">
            <span className="label">{i + 1}</span>
            <span style={{ minWidth: 0 }}><TeamTag team={r.team} sub={recStr(recs.get(r.team))} /><div className="muted" style={{ fontSize: 12 }}>{tag(r, i)}</div></span>
            <span className="stack" title={segs(r.d).map(s => `${s.l}: ${pct(s.v)}`).join(' · ')}>{segs(r.d).map(s => s.v > 0.002 && <i key={s.l} style={{ width: `${s.v * 100}%`, background: s.c }} />)}</span>
            <b className="num" style={{ textAlign: 'right' }}>{pct(r.d.p1)}</b>
            <span className="hide-sm num" style={{ textAlign: 'right' }}>{r.d.avg.toFixed(1)}</span>
            <span className="hide-sm num muted" style={{ textAlign: 'right' }}>{r.d.sosRank ? ordinal(r.d.sosRank) : '—'}</span>
          </div>
        ))}
        <div className="legend">{segs(lead.d).map(s => <span key={s.l} className="item"><span className="sw" style={{ background: s.c, height: 10, width: 10, borderRadius: 3 }} />{s.l}</span>)}</div>
      </Card>

      <Card title="Projected draft order" sub="Every team by its average pick" className="section">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: '4px 16px' }}>
          {order.map((r, i) => (
            <div key={r.team} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 0', borderBottom: '1px solid var(--border)' }}>
              <span className="label" style={{ width: 22 }}>{i + 1}</span><Logo team={r.team} size={22} /><b>{r.team}</b>
              <span className="muted num" style={{ marginLeft: 'auto', fontSize: 13 }}>{r.d.avg.toFixed(1)}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  )
}
