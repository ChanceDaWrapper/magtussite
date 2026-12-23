import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type Kind, type Player, type Stats, type Table, type ValueRow } from '../lib/data'
import { playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { COL_LABEL, KIND_LABEL, passerRating, seasonLines, v } from '../lib/stats'
import { Card, DevPill, Loading, PageHead, PlayerTag, Tabs } from '../components/ui'
import { LineChart, Meter } from '../components/charts'
import { PlayerSearch } from '../components/Search'

const SLOTS = ['var(--s1)', 'var(--s2)', 'var(--s3)']
type Logs = Record<Kind, Table>

export default function Compare() {
  const { season } = useSeason()
  const { league } = useLeague()
  const [params, setParams] = useSearchParams()
  const ids = (params.get('ids') ?? '').split(',').map(Number).filter(Boolean).slice(0, 3)
  const f = useFiles<{ players: Player[]; stats: Stats; logs: Logs; value: ValueRow[] | null }>({
    players: sf(season, 'players'), stats: sf(season, 'stats'), logs: sf(season, 'gamelogs'), value: sf(season, 'value'),
  })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  const [kindPick, setKindPick] = useState<Kind | null>(null)
  const [col, setCol] = useState<string>('yds')
  const [cumulative, setCumulative] = useState(true)
  if (!f) return <Loading />

  const chosen = ids.map(id => players.get(id)).filter((p): p is Player => !!p)
  const setIds = (next: number[]) => setParams({ ids: next.join(',') }, { replace: true })
  const kinds = (Object.keys(KIND_LABEL) as Kind[]).filter(k => chosen.some(p => lines.get(p.id)?.[k]))
  const kind = kindPick && kinds.includes(kindPick) ? kindPick : kinds[0]
  const cols = kind ? (f.stats[kind]?.cols ?? []).filter(c => !['id', 'team'].includes(c)) : []
  const chartCol = cols.includes(col) ? col : cols.find(c => c !== 'g') ?? 'yds'
  const weeks = league.statWeeks
  const logT = kind ? f.logs?.[kind] : undefined
  const series = chosen.map((p, i) => {
    const ci = logT ? Object.fromEntries(logT.cols.map((c, j) => [c, j])) : {}
    const byWeek = new Map<number, number>()
    for (const r of logT?.rows ?? []) if (r[0] === p.id) byWeek.set(r[1] as number, Number(r[ci[chartCol]] ?? 0))
    let acc = 0
    return { id: String(p.id), label: p.name, color: SLOTS[i], values: weeks.map(w => { const x = byWeek.get(w); if (cumulative) { acc += x ?? 0; return acc } return x ?? null }) }
  })
  const value = new Map((f.value ?? []).map(x => [x.id, x]))
  const ratingKeys = [...new Set(chosen.flatMap(p => Object.keys(p.ratings ?? {})))]

  return (
    <div>
      <PageHead eyebrow={`${league.year} season`} title="Compare players"
        right={chosen.length < 3 ? <PlayerSearch playersOnly placeholder="Add a player…" onPick={p => !ids.includes(p.id) && setIds([...ids, p.id])} width={260} /> : undefined}>
        Up to three players side by side: season stats, week-by-week, ratings and value to their teams.
      </PageHead>
      {!chosen.length && <div className="card empty">Search for a player above to start a comparison.</div>}
      {chosen.length > 0 && (
        <>
          <div className="grid g3">
            {chosen.map((p, i) => (
              <div key={p.id} className="card" style={{ borderTop: `4px solid ${SLOTS[i]}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <PlayerTag player={p} size={56} sub={`${p.pos} · ${p.team ?? 'FA'} · ${p.ovr} OVR`} />
                  <button className="icon-btn" title="Remove" onClick={() => setIds(ids.filter(x => x !== p.id))}>×</button>
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 10 }}><DevPill dev={p.dev} /><span className="pill">Age {p.age}</span><span className="pill">{p.yrs === 0 ? 'Rookie' : `${p.yrs} yrs`}</span></div>
                {value.get(p.id) && (
                  <div className="kv" style={{ marginTop: 12 }}>
                    <dt>Value over replacement</dt><dd>{value.get(p.id)!.value.toFixed(0)}</dd>
                    <dt>Share of team offense</dt><dd>{(value.get(p.id)!.share * 100).toFixed(1)}%</dd>
                  </div>
                )}
              </div>
            ))}
          </div>

          {kind && (
            <div className="section">
              <Card title="Season stats" right={kinds.length > 1 ? <Tabs value={kind} onChange={setKindPick} options={kinds.map(k => ({ v: k, label: KIND_LABEL[k] }))} /> : undefined} flush>
                <div className="table-wrap">
                  <table className="t">
                    <thead><tr><th>Stat</th>{chosen.map((p, i) => <th key={p.id} className="r"><span style={{ display: 'inline-block', width: 10, height: 3, background: SLOTS[i], marginRight: 6, verticalAlign: 'middle' }} />{p.last}</th>)}</tr></thead>
                    <tbody>
                      {[...cols, ...(kind === 'passing' ? ['rating'] : [])].map(c => {
                        const vals = chosen.map(p => (c === 'rating' ? passerRating(lines.get(p.id)?.passing) : v(lines.get(p.id)?.[kind], c)))
                        const best = c === 'int' || c === 'fum' || c === 'drp' || c === 'sk' || c === 'sa' ? Math.min(...vals) : Math.max(...vals)
                        return (
                          <tr key={c} onClick={() => c !== 'rating' && setCol(c)} style={{ cursor: 'pointer', background: c === chartCol ? 'var(--surface-2)' : undefined }}>
                            <td className="ink2">{c === 'rating' ? 'Passer rating' : COL_LABEL[c] ?? c}</td>
                            {vals.map((x, i) => <td key={i} className={`r ${x === best && chosen.length > 1 ? 'strong' : ''}`}>{Number.isInteger(x) ? x.toLocaleString() : x.toFixed(1)}</td>)}
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}

          {kind && logT && weeks.length > 1 && (
            <div className="section">
              <Card title={`${COL_LABEL[chartCol] ?? chartCol} by week`} sub="Click a row in the table to chart another stat"
                right={<Tabs value={cumulative ? 'c' : 'w'} onChange={x => setCumulative(x === 'c')} options={[{ v: 'c', label: 'Running total' }, { v: 'w', label: 'Each game' }]} />}>
                <LineChart height={300} x={weeks.map(w => `W${w}`)} series={series} curve={cumulative ? 'monotone' : 'linear'} yFmt={x => x.toLocaleString()} tipFmt={x => x.toLocaleString()} />
                <div className="legend">{series.map(s => <span key={s.id} className="item"><span className="sw" style={{ background: s.color }} />{s.label}</span>)}</div>
              </Card>
            </div>
          )}

          {ratingKeys.length > 0 && (
            <div className="section">
              <Card title="Ratings">
                {ratingKeys.map(k => (
                  <div key={k} style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: 12, alignItems: 'center', padding: '5px 0' }}>
                    <span className="ink2" style={{ fontSize: 13 }}>{k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())}</span>
                    <div style={{ display: 'grid', gap: 3 }}>
                      {chosen.map((p, i) => (
                        <div key={p.id} style={{ display: 'grid', gridTemplateColumns: '1fr 30px', gap: 8, alignItems: 'center' }}>
                          <Meter value={p.ratings?.[k] ?? 0} max={99} color={SLOTS[i]} height={6} /><small className="num" style={{ textAlign: 'right' }}>{p.ratings?.[k] ?? '—'}</small>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </Card>
            </div>
          )}
        </>
      )}
    </div>
  )
}
