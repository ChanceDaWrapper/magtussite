import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { sf, useFiles, useSeason, type DrivesFile } from '../lib/data'
import { aggregate, driveRows, OUTCOMES, rates, total } from '../lib/drives'
import { useLeague } from '../lib/league'
import { pct, signed } from '../lib/format'
import { Card, Loading, PageHead, SortTable, Tabs, TeamTag, logoOf, slug } from '../components/ui'
import { OutcomeBar } from '../components/DriveBar'
import { LineChart, Scatter, TipRow } from '../components/charts'
import { Term } from '../components/Term'

type Side = 'off' | 'def'

export default function Drives() {
  const { season } = useSeason()
  const { league, teams } = useLeague()
  const nav = useNavigate()
  const f = useFiles<{ drives: DrivesFile | null }>({ drives: sf(season, 'drives') })
  const [side, setSide] = useState<Side>('off')
  const [sortBy, setSortBy] = useState<'score' | 'ppd' | 'td' | 'to'>('score')
  const [team, setTeam] = useState<string>('')
  const rows = useMemo(() => driveRows(f?.drives ?? null), [f])
  const weeks = useMemo(() => [...new Set(rows.map(r => r.week).filter(w => w !== null))].sort((a, b) => a - b), [rows])
  const [range, setRange] = useState<[number, number] | null>(null)
  if (!f) return <Loading />
  if (!f.drives) return <div><PageHead title="Drives" /><div className="empty">No drive data for this season.</div></div>

  const exact = f.drives.exact
  const span = range ?? (weeks.length ? [weeks[0], weeks[weeks.length - 1]] as [number, number] : undefined)
  const off = aggregate(rows, 'off', span), def = aggregate(rows, 'def', span)
  const agg = side === 'off' || !exact ? off : def
  const list = league.teams.map(t => ({ t, r: rates(agg.get(t.name)), o: rates(off.get(t.name)), d: rates(def.get(t.name)), a: agg.get(t.name) }))
  const good = side === 'off' ? -1 : 1      // offense: high first; defense: low first
  const sorted = [...list].sort((a, b) => (sortBy === 'to' ? -good : good) * (a.r[sortBy] - b.r[sortBy]))
  const lg = rates(total(off))
  const focus = team || list[0]?.t.name
  const teamWeeks = rows.filter(r => r.team === focus || r.opp === focus)

  return (
    <div>
      <PageHead eyebrow={`${league.year} season${exact ? '' : ' · season totals'}`} title="Drives"
        right={exact ? <Tabs value={side} onChange={setSide} options={[{ v: 'off', label: 'Offense' }, { v: 'def', label: 'Defense' }]} /> : undefined}>
        How every possession ended, built from the box scores: touchdown, field goal try, punt, turnover or turnover on downs.
        Only games the owners played count (simmed and force-win games are left out). Drives that end with the half aren’t counted.
      </PageHead>

      <div className="grid g4" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', marginBottom: 16 }}>
        <div className="card"><div className="label">League drives / game</div><div className="display" style={{ fontSize: 30 }}>{lg.dpg.toFixed(1)}</div></div>
        <div className="card"><div className="label">Points per drive</div><div className="display" style={{ fontSize: 30 }}>{lg.ppd.toFixed(2)}</div></div>
        <div className="card"><div className="label">Touchdown rate</div><div className="display" style={{ fontSize: 30 }}>{pct(lg.td)}</div></div>
        <div className="card"><div className="label">Turnover rate</div><div className="display" style={{ fontSize: 30 }}>{pct(lg.to)}</div></div>
      </div>

      <Card title={side === 'off' ? 'How every offense’s drives end' : 'How drives end against every defense'} sub={side === 'off' ? 'Best first' : 'Stingiest first'}
        right={<div className="controls" style={{ margin: 0 }}>
          <Tabs value={sortBy} onChange={setSortBy} options={[{ v: 'score', label: 'Scoring %' }, { v: 'ppd', label: 'Pts / drive' }, { v: 'td', label: 'TD %' }, { v: 'to', label: 'Turnover %' }]} />
          {weeks.length > 1 && (
            <span className="chip" style={{ paddingLeft: 9 }}>Weeks
              <select className="select" style={{ padding: '2px 4px' }} value={span?.[0]} onChange={e => setRange([Number(e.target.value), Math.max(Number(e.target.value), span![1])])}>{weeks.map(w => <option key={w}>{w}</option>)}</select>–
              <select className="select" style={{ padding: '2px 4px' }} value={span?.[1]} onChange={e => setRange([Math.min(span![0], Number(e.target.value)), Number(e.target.value)])}>{weeks.map(w => <option key={w}>{w}</option>)}</select>
            </span>
          )}
        </div>}>
        <div className="legend" style={{ marginTop: 0, marginBottom: 12 }}>
          {OUTCOMES.map(o => <span key={o.key} className="item"><span className="sw" style={{ background: o.color, height: 10, width: 10, borderRadius: 3 }} />{o.label}</span>)}
        </div>
        {sorted.map(({ t, r }) => (
          <div key={t.name} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 92px', gap: 12, alignItems: 'center', padding: '4px 0' }}>
            <TeamTag team={t} size={22} />
            <OutcomeBar r={r} />
            <div style={{ textAlign: 'right' }} className="num"><b>{r.ppd.toFixed(2)}</b> <small className="muted">pts/dr</small></div>
          </div>
        ))}
      </Card>

      {exact && (
        <div className="grid g2 section">
          <Card title={<Term k="drive">Drive efficiency</Term>} sub="Points per drive scored vs allowed · up and right is best (allowed axis flipped)">
            <Scatter height={420} xLabel="Points per drive scored" yLabel="Points per drive allowed (fewer is higher)"
              xFmt={v => v.toFixed(1)} yFmt={v => (-v).toFixed(1)} quadrants={['Elite', 'Defense carries', 'Struggling', 'Shootout team']}
              points={list.map(x => ({ id: x.t.name, x: x.o.ppd, y: -x.d.ppd, color: x.t.bright, logo: logoOf(x.t.name), label: x.t.name }))}
              onPick={id => nav(`/teams/${slug(id)}`)}
              tip={p => { const x = list.find(l => l.t.name === p.id)!; return <><div className="tip-title">{p.label}</div><TipRow label="Scored / drive" value={x.o.ppd.toFixed(2)} /><TipRow label="Allowed / drive" value={x.d.ppd.toFixed(2)} /><TipRow label="Net" value={signed(x.o.ppd - x.d.ppd, 2)} bold /></> }} />
          </Card>
          <Card title={`${focus} drive by drive`} sub="Points per drive each week"
            right={<select className="select" value={focus} onChange={e => setTeam(e.target.value)}>{league.teams.map(t => <option key={t.name}>{t.name}</option>)}</select>}>
            {(() => {
              const ws = [...new Set(teamWeeks.map(r => r.week))].sort((a, b) => a - b)
              const pick = (w: number, own: boolean) => { const r = teamWeeks.find(x => x.week === w && (own ? x.team === focus : x.opp === focus)); return r ? r.points / Math.max(1, r.drives) : null }
              const tm = teams.get(focus)!
              return (
                <>
                  <LineChart height={300} x={ws.map(w => `W${w}`)} curve="monotone" tipFmt={v => v.toFixed(2)} yFmt={v => v.toFixed(1)}
                    series={[{ id: 'o', label: 'Scored per drive', color: 'var(--s1)', values: ws.map(w => pick(w, true)) },
                      { id: 'd', label: 'Allowed per drive', color: 'var(--s2)', values: ws.map(w => pick(w, false)) }]} />
                  <div className="legend"><span className="item"><span className="sw" style={{ background: 'var(--s1)' }} />Scored per drive</span><span className="item"><span className="sw" style={{ background: 'var(--s2)' }} />Allowed per drive</span><span className="muted">{tm.name}: {rates(off.get(focus)).ppd.toFixed(2)} scored, {rates(def.get(focus)).ppd.toFixed(2)} allowed</span></div>
                </>
              )
            })()}
          </Card>
        </div>
      )}

      <div className="section">
        <Card title={side === 'off' ? 'Offense drive stats' : 'Defense drive stats (what opponents did)'} sub="Click a column to sort" flush>
          <SortTable rows={list} rowKey={x => x.t.name} initial="ppd" initialDesc={side === 'off'} rank cols={[
            { key: 'team', label: 'Team', value: x => x.t.name, desc: false, render: x => <TeamTag team={x.t} /> },
            { key: 'drives', label: 'Drives', align: 'r', value: x => x.a?.drives ?? 0 },
            { key: 'dpg', label: 'Per game', align: 'r', value: x => x.r.dpg, render: x => x.r.dpg.toFixed(1) },
            { key: 'td', label: 'TD %', align: 'r', value: x => x.r.td, render: x => pct(x.r.td) },
            { key: 'score', label: 'Score %', align: 'r', value: x => x.r.score, render: x => pct(x.r.score) },
            { key: 'punt', label: 'Punt %', align: 'r', value: x => x.r.punt, render: x => pct(x.r.punt) },
            { key: 'to', label: 'TO %', align: 'r', value: x => x.r.to, render: x => pct(x.r.to) },
            { key: 'ppd', label: 'Pts / drive', align: 'r', strong: true, value: x => x.r.ppd, render: x => x.r.ppd.toFixed(2) },
            { key: 'ypd', label: 'Yds / drive', align: 'r', value: x => x.r.ypd, render: x => x.r.ypd.toFixed(1) },
            { key: 'plays', label: 'Plays / drive', align: 'r', value: x => x.r.playsPd, render: x => x.r.playsPd.toFixed(1) },
            { key: 'adj', label: 'Pace-adj PPG', title: 'Points per drive × the league’s drives per game', align: 'r', value: x => x.r.ppd * lg.dpg, render: x => (x.r.ppd * lg.dpg).toFixed(1) },
          ]} />
        </Card>
      </div>
      {f.drives.downsWeeks.length === 0 && exact && <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Turnovers on downs need the companion app’s team stats export, which isn’t in this season’s files, so they count as 0.</div>}
    </div>
  )
}
