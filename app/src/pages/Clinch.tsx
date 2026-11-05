import { Link } from 'react-router-dom'
import { sf, useFiles, useSeason, type ClinchFile, type OddsNow } from '../lib/data'
import { recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { phaseOf } from '../lib/phase'
import { Card, Loading, Logo, PageHead, TeamTag } from '../components/ui'
import { Meter } from '../components/charts'
import { Term } from '../components/Term'
import { pct } from '../lib/format'

const GOAL_ORDER = ['seed1', 'division', 'playoffs']

// This week's clinching and elimination scenarios (posts/clinch.py): every one a mathematical guarantee.
export default function Clinch() {
  const { season } = useSeason()
  const { league, recs } = useLeague()
  const ph = phaseOf(league)
  const f = useFiles<{ clinch: ClinchFile | null; odds: OddsNow | null }>({ clinch: sf(season, 'clinch'), odds: sf(season, 'odds') })
  if (!f) return <Loading />
  if (!f.clinch) return (
    <div><PageHead eyebrow={`${league.year} season`} title="Clinch scenarios" />
      <div className="empty">{ph.name === 'regular'
        ? `Clinch scenarios start once week ${ph.clinchFrom} is up next. Until then, the playoff odds tell the story.`
        : 'Nothing left to clinch this regular season.'} <Link to="/playoffs">Playoff odds →</Link></div></div>
  )
  const C = f.clinch
  const confs = [...new Set(C.rows.map(r => r.conf))].sort()
  const lockBadge = (label: string, list: string[], cls: string) => list.length > 0 && (
    <div style={{ marginBottom: 10 }}>
      <div className="label" style={{ marginBottom: 6 }}>{label}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>{list.map(t => <span key={t} className={`chip`}><Logo team={t} size={18} />{t}<span className={`pill ${cls}`} style={{ marginLeft: 2 }}>{cls === 'out' ? 'OUT' : 'IN'}</span></span>)}</div>
    </div>
  )
  return (
    <div>
      <PageHead eyebrow={`${league.year} season · week ${C.week}`} title="Clinch scenarios">
        What week {C.week} can decide. Every <Term k="clinch">scenario</Term> is a guarantee; the percentage is how likely the model says it is to happen.
      </PageHead>

      <Card title="Already decided" className="section" >
        {lockBadge('Clinched a division', C.clinched.division, 'in')}
        {lockBadge('Clinched a playoff spot', C.clinched.playoffs.filter(t => !C.clinched.division.includes(t)), 'in')}
        {lockBadge('Eliminated', C.clinched.out, 'out')}
      </Card>

      <div className="grid g2 section">
        {confs.map(conf => (
          <div key={conf}>
            <h2 className="display" style={{ fontSize: 26, marginBottom: 12 }}>{conf}</h2>
            <div className="grid" style={{ gap: 12 }}>
              {[...new Set(C.rows.filter(r => r.conf === conf).map(r => r.team))].map(team => {
                const rows = C.rows.filter(r => r.team === team).sort((a, b) => Number(a.elim) - Number(b.elim) || GOAL_ORDER.indexOf(a.goal) - GOAL_ORDER.indexOf(b.goal))
                const o = f.odds?.teams[team]
                return (
                  <Card key={team} title={<TeamTag team={team} size={28} sub={recStr(recs.get(team))} />} right={o ? <span className="muted" style={{ fontSize: 13 }}>Playoffs {pct(o.po)}</span> : undefined}>
                    {rows.map(r => (
                      <div key={r.goal + r.elim} style={{ marginBottom: 8 }}>
                        <div style={{ fontWeight: 700, color: r.elim ? 'var(--bad)' : 'var(--good)' }}>{r.head[0].toUpperCase() + r.head.slice(1)} with:</div>
                        {r.scenarios.map(s => (
                          <div key={s.text} className="scenario">
                            <span>{s.text}</span>
                            <Meter value={s.p} color={r.elim ? 'var(--loss)' : 'var(--win)'} />
                            <span className="num" style={{ textAlign: 'right', fontWeight: 700 }}>{pct(s.p)}</span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </Card>
                )
              })}
              {!C.rows.some(r => r.conf === conf) && <div className="empty">Nothing in the {conf} can be decided this week.</div>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
