import { useMemo, useState } from 'react'
import { useFiles, type RecordsFile } from '../lib/data'
import { useLeague } from '../lib/league'
import { Card, Loading, Logo, PageHead, SortTable, TeamTag } from '../components/ui'
import { Columns, TipRow } from '../components/charts'

type O = {
  owner: string; w: number; l: number; t: number; pf: number; pa: number; pw: number; pl: number; titles: number
  teams: Map<string, number>; seasons: Set<string>; vs: Map<string, [number, number]>; byYear: Map<string, [number, number]>
}

export default function Owners() {
  const { league } = useLeague()
  const f = useFiles<{ records: RecordsFile }>({ records: 'records.json' })
  const [pick, setPick] = useState<string>('')
  const owners = useMemo(() => {
    const m = new Map<string, O>()
    const get = (o: string) => {
      if (!m.has(o)) m.set(o, { owner: o, w: 0, l: 0, t: 0, pf: 0, pa: 0, pw: 0, pl: 0, titles: 0, teams: new Map(), seasons: new Set(), vs: new Map(), byYear: new Map() })
      return m.get(o)!
    }
    for (const g of f?.records?.games ?? []) {
      if (g.how && g.how !== 'played') continue                   // owners' own games only
      for (const [me, them, team, pf, pa] of [[g.ho, g.ao, g.home, g.hs, g.as], [g.ao, g.ho, g.away, g.as, g.hs]] as [string | null, string | null, string, number, number][]) {
        if (!me) continue
        const o = get(me)
        const res = pf > pa ? 0 : pf < pa ? 1 : 2
        const yr = `${g.year} ${g.madden.replace('Madden ', 'M')}`
        o.seasons.add(yr)
        o.teams.set(team, (o.teams.get(team) ?? 0) + 1)
        if (g.week > 18) {
          if (res === 0) o.pw++; else if (res === 1) o.pl++
          if (g.week === 23 && res === 0) o.titles++
        } else {
          if (res === 0) o.w++; else if (res === 1) o.l++; else o.t++
          o.pf += pf; o.pa += pa
          const y = o.byYear.get(yr) ?? [0, 0]
          y[res === 0 ? 0 : 1] += res === 2 ? 0 : 1
          o.byYear.set(yr, y)
        }
        if (them) {
          const v = o.vs.get(them) ?? [0, 0]
          if (res === 0) v[0]++; else if (res === 1) v[1]++
          o.vs.set(them, v)
        }
      }
    }
    return [...m.values()].filter(o => o.w + o.l + o.t >= 5)
  }, [f])
  if (!f?.records) return <Loading />
  const current = new Map(league.teams.filter(t => t.owner).map(t => [t.owner, t.name]))
  const focus = owners.find(o => o.owner === pick) ?? [...owners].sort((a, b) => b.w - a.w)[0]
  const years = focus ? [...focus.byYear.entries()].sort((a, b) => a[0].localeCompare(b[0])) : []

  return (
    <div>
      <PageHead eyebrow="Head coaches" title="Owners">
        Every owner’s record in games they actually played (simmed and force-win games left out), across every saved season where the owner was recorded.
      </PageHead>
      <Card title="Owner standings" sub="Click a column to sort · click an owner for their history" flush>
        <SortTable rows={owners} rowKey={o => o.owner} initial="w" rank cols={[
          { key: 'owner', label: 'Owner', value: o => o.owner.toLowerCase(), desc: false,
            render: o => <button onClick={() => setPick(o.owner)} style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              {current.get(o.owner) ? <Logo team={current.get(o.owner)!} size={22} /> : <span style={{ width: 22 }} />}<b>{o.owner}</b></button> },
          { key: 'w', label: 'W', align: 'r', strong: true, value: o => o.w },
          { key: 'l', label: 'L', align: 'r', value: o => o.l },
          { key: 'pct', label: 'Pct', align: 'r', value: o => (o.w + o.t / 2) / Math.max(1, o.w + o.l + o.t), render: o => ((o.w + o.t / 2) / Math.max(1, o.w + o.l + o.t)).toFixed(3).replace(/^0/, '') },
          { key: 'ppg', label: 'PPG', align: 'r', value: o => o.pf / Math.max(1, o.w + o.l + o.t), render: o => (o.pf / Math.max(1, o.w + o.l + o.t)).toFixed(1) },
          { key: 'diff', label: 'Margin', align: 'r', value: o => (o.pf - o.pa) / Math.max(1, o.w + o.l + o.t), render: o => { const d = (o.pf - o.pa) / Math.max(1, o.w + o.l + o.t); return <span className={d > 0 ? 'good' : 'bad'}>{d > 0 ? '+' : ''}{d.toFixed(1)}</span> } },
          { key: 'po', label: 'Playoffs', align: 'r', value: o => o.pw + o.pl / 100, render: o => `${o.pw}-${o.pl}` },
          { key: 'titles', label: 'Titles', align: 'r', value: o => o.titles, render: o => (o.titles ? '🏆'.repeat(Math.min(o.titles, 5)) : '—') },
          { key: 'seasons', label: 'Seasons', align: 'r', value: o => o.seasons.size },
        ]} />
      </Card>

      {focus && (
        <div className="grid g-main section">
          <Card title={focus.owner} sub={`${focus.w}-${focus.l}${focus.t ? `-${focus.t}` : ''} in the regular season · ${focus.pw}-${focus.pl} in the playoffs`}
            right={<select className="select" value={focus.owner} onChange={e => setPick(e.target.value)}>{[...owners].sort((a, b) => a.owner.localeCompare(b.owner)).map(o => <option key={o.owner}>{o.owner}</option>)}</select>}>
            <Columns height={220} cols={years.map(([y, r]) => ({ key: y, label: y.split(' ')[0].slice(2), value: r[0] - r[1], color: r[0] >= r[1] ? 'var(--win)' : 'var(--loss)' }))}
              yFmt={v => (v > 0 ? `+${v}` : String(v))}
              tip={c => { const r = focus.byYear.get(c.key)!; return <><div className="tip-title">{c.key}</div><TipRow label="Record" value={`${r[0]}-${r[1]}`} bold /></> }} />
            <div className="legend"><span className="muted">Wins minus losses, season by season</span></div>
            <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {[...focus.teams.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => <span key={t} className="chip" style={{ cursor: 'default' }}><Logo team={t} size={18} />{t} <small className="muted">{n} g</small></span>)}
            </div>
          </Card>
          <Card title="Head to head" sub="Against other owners" flush>
            <table className="t"><tbody>
              {[...focus.vs.entries()].sort((a, b) => (b[1][0] + b[1][1]) - (a[1][0] + a[1][1])).slice(0, 15).map(([o, r]) => (
                <tr key={o}><td>{current.get(o) ? <TeamTag team={current.get(o)!} size={18} link={false} sub={o} /> : o}</td>
                  <td className={`r strong ${r[0] > r[1] ? 'good' : r[0] < r[1] ? 'bad' : ''}`}>{r[0]}-{r[1]}</td></tr>
              ))}
            </tbody></table>
          </Card>
        </div>
      )}
    </div>
  )
}
