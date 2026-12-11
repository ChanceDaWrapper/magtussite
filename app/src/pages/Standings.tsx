import { useMemo, useState } from 'react'
import { sf, useFiles, useSeason, type OddsNow, type Team } from '../lib/data'
import { divisions, recStr, splitStr, standingsOrder, type Res, type TeamRecord } from '../lib/derive'
import { useLeague } from '../lib/league'
import { signed } from '../lib/format'
import { Card, Loading, Odds, PageHead, Tabs, TeamTag } from '../components/ui'

function Last5({ res }: { res: Res[] }) {
  return (
    <span style={{ display: 'inline-flex', gap: 3 }}>
      {res.map((r, i) => (
        <span key={i} title={r} style={{ width: 16, height: 16, borderRadius: 4, display: 'grid', placeItems: 'center', fontSize: 10, fontWeight: 700,
          background: r === 'W' ? 'var(--win)' : r === 'L' ? 'var(--loss)' : 'var(--axis)', color: '#fff' }}>{r}</span>
      ))}
    </span>
  )
}

function StandingsTable({ teams, recs, odds, seeds, cutAfter }: {
  teams: Team[]; recs: Map<string, TeamRecord>; odds: OddsNow | null; seeds?: boolean; cutAfter?: number
}) {
  const live = odds && !odds.done ? odds.teams : null
  return (
    <div className="table-wrap">
      <table className="t">
        <thead>
          <tr>
            {seeds && <th className="rank">Seed</th>}
            <th>Team</th><th className="r">W-L</th><th className="r">Pct</th><th className="r">PF</th><th className="r">PA</th>
            <th className="r">Diff</th><th className="r">Home</th><th className="r">Away</th><th className="r">Div</th><th className="r">Conf</th>
            <th className="c">Streak</th><th className="c">Last 5</th>{live && <th className="r">Playoffs</th>}{live && <th className="r">Division</th>}
          </tr>
        </thead>
        <tbody>
          {teams.map((t, i) => {
            const r = recs.get(t.name)!
            const o = live?.[t.name]
            const diff = r.pf - r.pa
            return (
              <tr key={t.name} className={cutAfter !== undefined && i === cutAfter - 1 ? 'cut' : ''}>
                {seeds && <td className="rank">{i < 7 ? i + 1 : ''}</td>}
                <td><TeamTag team={t} owner={t.owner} sub={t.owner ? undefined : 'CPU'} /></td>
                <td className="r strong">{recStr(r)}</td>
                <td className="r">{r.pct.toFixed(3).replace(/^0/, '')}</td>
                <td className="r">{r.pf}</td><td className="r">{r.pa}</td>
                <td className={`r ${diff > 0 ? 'good' : diff < 0 ? 'bad' : ''}`}>{signed(diff, 0)}</td>
                <td className="r">{splitStr(r.home)}</td><td className="r">{splitStr(r.away)}</td>
                <td className="r">{splitStr(r.div)}</td><td className="r">{splitStr(r.conf)}</td>
                <td className="c">{r.streak}</td>
                <td className="c"><Last5 res={r.last5} /></td>
                {live && <td className="r"><Odds p={o?.po ?? 0} lock={o?.lock.playoffs} /></td>}
                {live && <td className="r"><Odds p={o?.div ?? 0} lock={o?.lock.division} /></td>}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export default function Standings() {
  const { season } = useSeason()
  const { league, recs } = useLeague()
  const [view, setView] = useState<'div' | 'conf' | 'league'>('div')
  const f = useFiles<{ odds: OddsNow | null }>({ odds: sf(season, 'odds') })
  const divs = useMemo(() => divisions(league.teams), [league])
  if (!f) return <Loading />

  // Conference seeding: division leaders first (1-4), then the best of the rest (5-7). Order is by
  // record; Madden's own tiebreakers decide real ties, so this is a guide, not the official seeding.
  const confView = (conf: string) => {
    const inConf = league.teams.filter(t => t.conf === conf)
    const leadersByDiv = divs.filter(([d]) => d.startsWith(conf)).map(([, ts]) => standingsOrder(ts, recs)[0])
    const winners = standingsOrder(leadersByDiv, recs)
    const rest = standingsOrder(inConf.filter(t => !winners.includes(t)), recs)
    return [...winners, ...rest]
  }

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · through week ${league.week}`} title="Standings" seasons
        right={<Tabs value={view} onChange={setView} options={[{ v: 'div', label: 'Division' }, { v: 'conf', label: 'Conference' }, { v: 'league', label: 'League' }]} />}>
        Ordered by record, division record, then point margin. Playoff and division odds come from the simulations on the Playoff Odds page.
      </PageHead>
      {view === 'div' && (
        <div className="grid g2">
          {divs.map(([d, ts]) => (
            <Card key={d} title={d} flush>
              <StandingsTable teams={standingsOrder(ts, recs)} recs={recs} odds={f.odds} />
            </Card>
          ))}
        </div>
      )}
      {view === 'conf' && (
        <div className="grid">
          {['AFC', 'NFC'].map(c => (
            <Card key={c} title={`${c} playoff picture`} sub="Seeds 1–4 are division leaders · dashed line = playoff cut" flush>
              <StandingsTable teams={confView(c)} recs={recs} odds={f.odds} seeds cutAfter={7} />
            </Card>
          ))}
        </div>
      )}
      {view === 'league' && (
        <Card title="All 32 teams" flush>
          <StandingsTable teams={standingsOrder(league.teams, recs)} recs={recs} odds={f.odds} seeds={false} />
        </Card>
      )}
    </div>
  )
}
