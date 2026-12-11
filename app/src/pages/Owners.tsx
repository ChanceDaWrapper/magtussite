import { useMemo, useState } from 'react'
import { useFiles, type RecordsFile } from '../lib/data'
import { useLeague } from '../lib/league'
import { Card, Loading, Logo, OwnerLink, PageHead, SortTable, TeamTag } from '../components/ui'
import { listedOwners, ownerBook } from '../../server/owners.js'
import { Columns, TipRow } from '../components/charts'
import { roman } from './History'
import RivalryWeb from '../components/RivalryWeb'

const num = (m: string) => Number(m.match(/\d+/)?.[0] ?? 0)

export default function Owners() {
  const { league, teams } = useLeague()
  const f = useFiles<{ records: RecordsFile }>({ records: 'records.json' })
  const [pick, setPick] = useState<string>('')
  const names = f?.records?.owners ?? {}
  const who = (tag: string) => names[tag] ?? tag                   // one person, one row: old gamertags fold in
  const games = f?.records?.games ?? []
  const madden = league.madden ?? [...new Set(games.map(g => g.madden))].sort((a, b) => num(b) - num(a))[0] ?? ''
  const owners = useMemo(() => listedOwners(ownerBook(games, who, madden)), [f, madden])
  const rings = useMemo(() => {
    const m = new Map<string, { n: number; bowls: number[]; team: string | null; cur: number }>()
    for (const c of f?.records?.champions ?? []) {
      if (!c.winner_owner) continue
      const r = m.get(c.winner_owner) ?? { n: 0, bowls: [], team: null, cur: 0 }
      r.n++; r.bowls.push(c.bowl); r.team = c.winner_team ?? r.team
      if (c.madden === madden) r.cur++
      m.set(c.winner_owner, r)
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n || a[1].bowls[0] - b[1].bowls[0])
  }, [f, madden])
  if (!f?.records) return <Loading />
  const current = new Map(league.teams.filter(t => t.owner).map(t => [who(t.ownerTag || t.owner!), t.name]))
  const focus = owners.find(o => o.owner === pick) ?? [...owners].sort((a, b) => b.w - a.w)[0]
  const years = focus ? [...focus.byYear.entries()].sort((a, b) => a[0].localeCompare(b[0])) : []

  return (
    <div>
      <PageHead eyebrow={`Head coaches · ${madden}`} title="Owners">
        Every owner’s record in games they actually played this Madden (simmed and force-win games left out). Earlier Maddens only kept
        their title games, so they count toward the all-time rings below and nothing else.
      </PageHead>
      <Card title="Rivalry web" sub={<><span className="pill era-now">{madden}</span> Every owner-vs-owner series · click an owner to see their history below</>}>
        <RivalryWeb owners={owners} current={current} teams={teams} selected={focus?.owner ?? null}
          onPick={o => { setPick(o); requestAnimationFrame(() => document.getElementById('owner-focus')?.scrollIntoView({ behavior: 'smooth', block: 'start' })) }} />
      </Card>

      <Card className="section" title="Owner standings" sub={<><span className="pill era-now">{madden}</span> Click a column to sort · click an owner for their history</>} flush>
        <SortTable rows={owners} rowKey={o => o.owner} initial="w" rank cols={[
          { key: 'owner', label: 'Owner', value: o => o.owner.toLowerCase(), desc: false,
            render: o => <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button onClick={() => setPick(o.owner)} title="Show their history below" aria-label={`Show ${o.owner}'s history below`} style={{ border: 0, background: 'none', cursor: 'pointer', padding: 0, display: 'flex' }}>
                {current.get(o.owner) ? <Logo team={current.get(o.owner)!} size={22} /> : <span style={{ width: 22 }} />}</button>
              <b><OwnerLink name={o.owner} /></b>
              {[...o.tags].filter(t => t !== o.owner).length > 0 && <small className="muted">{[...o.tags].filter(t => t !== o.owner).join(' · ')}</small>}</span> },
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

      <Card title="All-time rings" sub={<><span className="pill era-old">Every Madden</span> Magtus Bowl winners, the one result kept for every season</>} className="section">
        <div className="rings">
          {rings.map(([o, r]) => (
            <div key={o} className="ring-row">
              {r.team ? <Logo team={r.team} size={22} /> : <span style={{ width: 22 }} />}
              <b><OwnerLink name={o} /></b>
              <span className="muted">{r.bowls.map(roman).join(' · ')}</span>
              <span className="v">{'🏆'.repeat(Math.min(r.n, 6))}{r.n > 6 ? `+${r.n - 6}` : ''}</span>
            </div>
          ))}
        </div>
      </Card>

      {focus && (
        <div className="grid g-main section" id="owner-focus" style={{ scrollMarginTop: 80 }}>
          <Card title={<OwnerLink name={focus.owner} />} sub={`${focus.w}-${focus.l}${focus.t ? `-${focus.t}` : ''} in the regular season · ${focus.pw}-${focus.pl} in the playoffs`}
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
                <tr key={o}><td>{current.get(o) ? <TeamTag team={current.get(o)!} size={18} owner={o} /> : <OwnerLink name={o} />}</td>
                  <td className={`r strong ${r[0] > r[1] ? 'good' : r[0] < r[1] ? 'bad' : ''}`}>{r[0]}-{r[1]}</td></tr>
              ))}
            </tbody></table>
          </Card>
        </div>
      )}
    </div>
  )
}
