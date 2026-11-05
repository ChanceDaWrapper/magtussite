import { Link } from 'react-router-dom'
import { sf, useFiles, useSeason, type OddsNow, type PowerRow } from '../lib/data'
import { divisions, recStr, standingsOrder } from '../lib/derive'
import { useLeague } from '../lib/league'
import { pct } from '../lib/format'
import { Loading, Logo, PageHead, slug } from '../components/ui'

export default function Teams() {
  const { season } = useSeason()
  const { league, recs } = useLeague()
  const f = useFiles<{ power: PowerRow[]; odds: OddsNow | null }>({ power: sf(season, 'power'), odds: sf(season, 'odds') })
  if (!f) return <Loading />
  const lastWeek = Math.max(0, ...(f.power ?? []).map(r => r.week))
  const rank = new Map((f.power ?? []).filter(r => r.week === lastWeek).map(r => [r.team, r.rank]))
  const live = f.odds && !f.odds.done ? f.odds.teams : null
  return (
    <div>
      <PageHead eyebrow={`${league.year} season`} title="Teams">All 32 franchises. Pick one for its schedule, roster, stats and odds.</PageHead>
      {['AFC', 'NFC'].map(conf => (
        <div key={conf} className="section">
          <h2>{conf}</h2>
          <div className="grid g4">
            {divisions(league.teams).filter(([d]) => d.startsWith(conf)).map(([d, ts]) => (
              <div key={d}>
                <div className="label" style={{ marginBottom: 8 }}>{d}</div>
                <div className="grid" style={{ gap: 8 }}>
                  {standingsOrder(ts, recs).map(t => (
                    <Link key={t.name} to={`/teams/${slug(t.name)}`} className="game-card"
                      style={{ display: 'flex', alignItems: 'center', gap: 12, background: `linear-gradient(100deg, ${t.color}33, transparent 70%), var(--surface)` }}>
                      <Logo team={t.name} size={42} />
                      <div style={{ minWidth: 0 }}>
                        <b style={{ display: 'block' }}>{t.city} {t.name}</b>
                        <small className="muted">{recStr(recs.get(t.name))} · {t.owner || 'CPU'}</small>
                      </div>
                      <div style={{ marginLeft: 'auto', textAlign: 'right' }}>
                        <div className="display" style={{ fontSize: 20 }}>#{rank.get(t.name) ?? '—'}</div>
                        {live && <small className="muted">{pct(live[t.name]?.po, live[t.name]?.lock.playoffs)}</small>}
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
