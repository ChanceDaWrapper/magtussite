import type { RecordsFile } from '../lib/data'
import { ownerName, SERIES_FROM, userSeries } from '../lib/series'
import { Card, TeamTag } from './ui'

/** The all-time series between two owners (every saved game they've played each other, any teams), newest first. */
export default function SeriesCard({ records, a, b, limit }: { records: RecordsFile | null; a: string | null; b: string | null; limit?: number }) {
  const s = userSeries(records?.games ?? [], a, b)
  if (!a || !b) {
    return <Card title="All-time series"><div className="muted">The series is kept between owners: {a || b ? 'one of these teams is a CPU team.' : 'both teams are CPU teams.'}</div></Card>
  }
  const na = ownerName(a, records?.owners), nb = ownerName(b, records?.owners)
  const rows = s ? [...s.rows].reverse() : []
  const shown = limit ? rows.slice(0, limit) : rows
  const lead = !s || s.a === s.b ? 'Series tied' : `${s.a > s.b ? na : nb} leads`
  return (
    <Card title="All-time series" flush
      sub={s?.rows.length
        ? <><b>{na}</b> {s.a} – {s.b}{s.t ? `–${s.t}` : ''} <b>{nb}</b> · {lead} · every game between the two owners, whatever teams they had, since Madden {SERIES_FROM}</>
        : `${na} and ${nb} haven’t played each other since Madden ${SERIES_FROM}`}>
      {shown.length > 0 && (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Season</th><th>Week</th><th>{na}</th><th className="r">Score</th><th>{nb}</th></tr></thead>
            <tbody>
              {shown.map((x, i) => {
                const aw = x.aPts > x.bPts, bw = x.bPts > x.aPts
                return (
                  <tr key={i}>
                    <td>{x.year} <small className="muted">{x.madden}</small></td>
                    <td>{x.week > 18 ? 'Playoffs' : `Wk ${x.week}`}{x.how && x.how !== 'played' && <small className="muted"> · {x.how === 'simmed' ? 'sim' : 'force win'}</small>}</td>
                    <td style={{ opacity: bw ? 0.6 : 1 }}><TeamTag team={x.aTeam} size={18} /></td>
                    <td className="r num"><b style={{ opacity: bw ? 0.6 : 1 }}>{x.aPts}</b>–<b style={{ opacity: aw ? 0.6 : 1 }}>{x.bPts}</b></td>
                    <td style={{ opacity: aw ? 0.6 : 1 }}><TeamTag team={x.bTeam} size={18} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {limit && rows.length > limit && <div className="muted" style={{ padding: '10px 18px', fontSize: 13 }}>Latest {limit} of {rows.length} meetings.</div>}
    </Card>
  )
}
