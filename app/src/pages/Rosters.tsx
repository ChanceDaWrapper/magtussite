import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type Player } from '../lib/data'
import { useLeague } from '../lib/league'
import { money, signed } from '../lib/format'
import { UNITS, devRank, progression, teamRosters, type Move, type TeamRoster } from '../lib/roster'
import { Card, DevPill, Loading, Logo, PageHead, PlayerTag, SortTable, Tabs, TeamTag, logoOf, type ColDef } from '../components/ui'
import { Columns, Scatter, TipRow, seqColor, seqInk } from '../components/charts'
import RosterPower, { WhatMatters, valuate, type RosterModel, type TeamVal } from '../components/RosterPower'

type Tab = 'units' | 'progress' | 'cap' | 'age'
const TABS: { v: Tab; label: string }[] = [
  { v: 'units', label: 'Position groups' }, { v: 'progress', label: 'Risers & fallers' }, { v: 'cap', label: 'Cap room' }, { v: 'age', label: 'Age curve' },
]

/** The roster lab: every team's position groups, who got better since last season, the cap, and the age curve. */
export default function Rosters() {
  const { season } = useSeason()
  const { league } = useLeague()
  const nav = useNavigate()
  const tab = (useParams().tab ?? 'units') as Tab
  const f = useFiles<{ players: Player[]; before: Player[] | null; model: RosterModel | null }>({ players: sf(season, 'players'), before: season > 0 ? sf(season - 1, 'players') : null, model: 'roster_model.json' })
  const now = useMemo(() => teamRosters(f?.players ?? []), [f])
  const was = useMemo(() => (f?.before ? teamRosters(f.before) : null), [f])
  const vals = useMemo(() => (f?.model && f.players ? valuate(f.players, f.model) : null), [f])
  const valsWas = useMemo(() => (f?.model && f.before ? valuate(f.before, f.model) : null), [f])
  if (!f) return <Loading />
  return (
    <div>
      <PageHead eyebrow={`${league.year} rosters`} title="Roster lab" right={<Tabs value={tab} onChange={t => nav(`/rosters/${t}`)} options={TABS} />}>
        {tab === 'units' && <>What every roster is worth in points a game, built from the ratings that have actually gone with winning in this league, position group by position group. Click any team for its breakdown and the next man up.</>}
        {tab === 'progress' && <>Who gained and lost the most OVR since the {league.year - 1} season, and which teams came out ahead.</>}
        {tab === 'cap' && <>Cap space, the biggest contracts, the best bargains and who has deals running out.</>}
        {tab === 'age' && <>How old each team’s starters are against how good they are: who’s built for now and who’s built for later.</>}
      </PageHead>
      {tab === 'units' && <Units now={now} was={was} vals={vals} valsWas={valsWas} model={f.model} />}
      {tab === 'progress' && (f.before ? <Progress moves={progression(f.players, f.before)} now={now} was={was!} /> : <div className="empty">There’s no earlier season to compare against.</div>)}
      {tab === 'cap' && <Cap players={f.players} />}
      {tab === 'age' && <Age now={now} />}
    </div>
  )
}

// ---------- POSITION GROUPS ----------
function Units({ now, was, vals, valsWas, model }: { now: Map<string, TeamRoster>; was: Map<string, TeamRoster> | null; vals: Map<string, TeamVal> | null; valsWas: Map<string, TeamVal> | null; model: RosterModel | null }) {
  const { teams } = useLeague()
  const [sort, setSort] = useState('all')
  const [pick, setPick] = useState<{ team: string; unit: string } | null>(null)
  const [mode, setMode] = useState<'ovr' | 'rank'>('ovr')
  const cols = [{ key: 'all', label: 'Team' }, { key: 'off', label: 'Off' }, { key: 'def', label: 'Def' }, ...UNITS.map(u => ({ key: u.key, label: u.label }))]
  const val = (r: TeamRoster, k: string) => (k === 'all' ? r.all : k === 'off' ? r.off : k === 'def' ? r.def : r.units[k].ovr)
  const list = [...now.values()]
  const ranks = useMemo(() => {
    const m = new Map<string, Map<string, number>>()
    for (const c of cols) {
      const order = [...list].sort((a, b) => val(b, c.key) - val(a, c.key))
      m.set(c.key, new Map(order.map((r, i) => [r.team, i + 1])))
    }
    return m
  }, [now])   // eslint-disable-line react-hooks/exhaustive-deps
  const rows = [...list].sort((a, b) => val(b, sort) - val(a, sort))
  const sel = pick ? now.get(pick.team) : null
  const selUnit = pick ? UNITS.find(u => u.key === pick.unit) : null
  const n = list.length
  const best = (k: string) => [...list].sort((a, b) => val(b, k) - val(a, k))[0]
  return (
    <>
      {vals && model ? (() => {
        const vs = [...vals.values()]
        const top = (get: (v: TeamVal) => number) => [...vs].sort((x, y) => get(y) - get(x))[0]
        const tiles: [string, TeamVal, number, string][] = [
          ['Best roster', top(v => v.total), top(v => v.total).total, 'pts a game vs average'],
          ['Best offense', top(v => v.off), top(v => v.off).off, 'from the offensive groups'],
          ['Best defense', top(v => v.def), top(v => v.def).def, 'from the defensive groups'],
          ['Best pass protection', top(v => v.groups.OL?.pts ?? 0), top(v => v.groups.OL?.pts ?? 0).groups.OL?.pts ?? 0, 'the most valuable offensive group'],
          ['Best secondary', top(v => (v.groups.CB?.pts ?? 0) + (v.groups.S?.pts ?? 0)), (() => { const t = top(v => (v.groups.CB?.pts ?? 0) + (v.groups.S?.pts ?? 0)); return (t.groups.CB?.pts ?? 0) + (t.groups.S?.pts ?? 0) })(), 'corners + safeties'],
        ]
        return (
          <>
            <div className="stat-tiles summary" style={{ marginTop: 0, marginBottom: 14 }}>
              {tiles.map(([label, v, x, d]) => (
                <div className="tile" key={label}>
                  <div className="label">{label}</div>
                  <div className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={v.team} size={28} />{signed(x)}</div>
                  <div className="d">{v.team} · {d}</div>
                </div>
              ))}
            </div>
            <RosterPower vals={vals} model={model} was={valsWas} />
            <div className="section"><WhatMatters model={model} /></div>
            <div className="section" />
          </>
        )
      })() : (
        <div className="stat-tiles summary" style={{ marginTop: 0, marginBottom: 14 }}>
        {[['Best roster', 'all'], ['Best offense', 'off'], ['Best defense', 'def'], ['Best line', 'OL'], ['Best secondary', 'CB']].map(([label, k]) => {
          const b = best(k)
          return b && (
            <div className="tile" key={k}>
              <div className="label">{label}</div>
              <div className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={b.team} size={28} />{val(b, k).toFixed(1)}</div>
              <div className="d">{b.team}</div>
            </div>
          )
        })}
      </div>
      )}
      <div className="grid" style={{ gridTemplateColumns: sel ? 'minmax(0, 1fr) 300px' : 'minmax(0, 1fr)', alignItems: 'start' }}>
        <Card title="Starters by OVR" sub="The plain view: every group’s average starter OVR · click a column to sort, a cell to see who’s in it" flush
          right={<Tabs value={mode} onChange={setMode} options={[{ v: 'ovr', label: 'OVR' }, { v: 'rank', label: 'Rank' }]} />}>
          <div className="table-wrap">
            <table className="t heat">
              <thead><tr>
                <th className="rank">#</th>
                {cols.map(c => (
                  <th key={c.key} className={`${c.key === 'all' ? '' : 'c'} sortable ${sort === c.key ? 'sorted' : ''}`} onClick={() => setSort(c.key)}>
                    {c.label}{sort === c.key ? ' ↓' : ''}
                  </th>
                ))}
              </tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.team}>
                    <td className="rank">{i + 1}</td>
                    <td><TeamTag team={r.team} sub={<span className="num">{r.all.toFixed(1)}{was?.get(r.team) ? <span className={r.all - was.get(r.team)!.all >= 0 ? 'move-up' : 'move-down'}> {signed(r.all - was.get(r.team)!.all)}</span> : null}</span>} /></td>
                    {cols.slice(1).map(c => {
                      const rk = ranks.get(c.key)!.get(r.team)!
                      const k = 1 - (rk - 1) / Math.max(1, n - 1)
                      const on = pick?.team === r.team && pick.unit === c.key
                      const can = c.key !== 'off' && c.key !== 'def'
                      return (
                        <td key={c.key} className="c" style={{ padding: 2 }}>
                          <button className={`heat-cell ${on ? 'on' : ''}`} disabled={!can} title={`${r.team} ${c.label}: ${val(r, c.key).toFixed(1)} (${rk} of ${n})`}
                            style={{ background: seqColor(Math.max(0.08, k)), color: seqInk(k) }} onClick={() => setPick(on ? null : { team: r.team, unit: c.key })}>
                            {mode === 'ovr' ? val(r, c.key).toFixed(0) : rk}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="legend" style={{ padding: '0 18px 14px' }}>
            <span className="item">Color runs from the league’s worst at a group to its best</span>
            <span className="item">Off and Def count every starter once · K/P is left out of the overall number</span>
          </div>
        </Card>
        {sel && selUnit && (
          <Card title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={sel.team} size={24} />{selUnit.label}</span>}
            sub={`${sel.units[selUnit.key].ovr.toFixed(1)} · ${ranks.get(selUnit.key)!.get(sel.team)} of ${n}`} className="sticky-side"
            right={<button className="icon-btn" onClick={() => setPick(null)} title="Close">×</button>}>
            {sel.units[selUnit.key].players.map(p => (
              <div className="leader-row" key={p.id}>
                <PlayerTag player={p} size={34} sub={<>{p.pos} · age {p.age} <DevPill dev={p.dev} /></>} />
                <span className="v">{p.ovr}</span>
              </div>
            ))}
            {!sel.units[selUnit.key].players.length && <div className="muted">Nobody on the roster here.</div>}
            <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
              League average: {(list.reduce((s, r) => s + r.units[selUnit.key].ovr, 0) / n).toFixed(1)} · best: {best(selUnit.key).team} {val(best(selUnit.key), selUnit.key).toFixed(1)}
            </div>
            {(() => { const t = teams.get(sel.team); return t ? <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>{t.city} {t.name} · {sel.xf} X-Factors, {sel.ss} Superstars</div> : null })()}
          </Card>
        )}
      </div>
    </>
  )
}

// ---------- RISERS & FALLERS ----------
function Progress({ moves, now, was }: { moves: Move[]; now: Map<string, TeamRoster>; was: Map<string, TeamRoster> }) {
  const { teams, league } = useLeague()
  const [team, setTeam] = useState('')
  const [minOvr, setMinOvr] = useState(70)
  const pool = moves.filter(m => m.p.team && (!team || m.p.team === team) && Math.max(m.p.ovr, m.was) >= minOvr)
  const up = [...pool].filter(m => m.d > 0).sort((a, b) => b.d - a.d || b.p.ovr - a.p.ovr).slice(0, 15)
  const down = [...pool].filter(m => m.d < 0).sort((a, b) => a.d - b.d || b.was - a.was).slice(0, 15)
  const devUp = moves.filter(m => m.p.team && (!team || m.p.team === team) && devRank(m.p.dev) > devRank(m.devWas)).sort((a, b) => devRank(b.p.dev) - devRank(a.p.dev) || b.p.ovr - a.p.ovr)
  const net = [...now.values()].filter(r => was.has(r.team)).map(r => ({ team: r.team, d: r.all - was.get(r.team)!.all, off: r.off - was.get(r.team)!.off, def: r.def - was.get(r.team)!.def }))
    .sort((a, b) => b.d - a.d)
  const row = (m: Move) => (
    <div className="leader-row" key={m.p.id}>
      <PlayerTag player={m.p} size={34} sub={<>{m.p.pos} · {m.p.team}{m.teamWas && m.teamWas !== m.p.team ? ` (from ${m.teamWas})` : ''} · age {m.p.age}</>} />
      <span className="num muted" style={{ fontSize: 13 }}>{m.was} → <b style={{ color: 'var(--ink)' }}>{m.p.ovr}</b></span>
      <span className={`v ${m.d > 0 ? 'move-up' : 'move-down'}`} style={{ minWidth: 44, textAlign: 'right' }}>{signed(m.d, 0)}</span>
    </div>
  )
  return (
    <>
      <Card title="Who got better" sub={`Change in the starters’ average OVR since the ${league.year - 1} season: trades, the draft, progression and age all count`}>
        <Columns height={240} yFmt={v => signed(v)}
          cols={net.map(t => ({ key: t.team, label: teams.get(t.team)?.abbr ?? t.team, value: t.d, color: t.d >= 0 ? 'var(--win)' : 'var(--loss)' }))}
          onPick={c => setTeam(team === c.key ? '' : c.key)}
          tip={c => { const t = net.find(x => x.team === c.key)!; return <><div className="tip-title">{t.team}</div><TipRow label="Starters" value={signed(t.d)} bold /><TipRow label="Offense" value={signed(t.off)} /><TipRow label="Defense" value={signed(t.def)} /><TipRow label="Now" value={now.get(t.team)!.all.toFixed(1)} /></> }} />
      </Card>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', margin: '14px 0' }}>
        <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team">
          <option value="">All teams</option>
          {[...teams.values()].sort((a, b) => a.name.localeCompare(b.name)).map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
        </select>
        <Tabs value={String(minOvr)} onChange={v => setMinOvr(Number(v))} options={[{ v: '0', label: 'Everyone' }, { v: '70', label: '70+ OVR' }, { v: '80', label: '80+' }, { v: '90', label: '90+' }]} />
      </div>
      <div className="grid g2">
        <Card title="Biggest risers">{up.length ? up.map(row) : <div className="muted">Nobody went up.</div>}</Card>
        <Card title="Biggest fallers">{down.length ? down.map(row) : <div className="muted">Nobody went down.</div>}</Card>
      </div>
      {devUp.length > 0 && (
        <div className="section">
          <Card title="Development upgrades" sub="Players whose development trait went up">
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 4 }}>
              {devUp.slice(0, 24).map(m => (
                <div className="leader-row" key={m.p.id}>
                  <PlayerTag player={m.p} size={32} sub={<>{m.p.pos} · {m.p.team} · {m.p.ovr} OVR</>} />
                  <span style={{ whiteSpace: 'nowrap' }}><small className="muted">{m.devWas} →</small> <DevPill dev={m.p.dev} /></span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </>
  )
}

// ---------- CAP ----------
function Cap({ players }: { players: Player[] }) {
  const { league, teams } = useLeague()
  const by = useMemo(() => {
    const m = new Map<string, Player[]>()
    for (const p of players) if (p.team) (m.get(p.team) ?? m.set(p.team, []).get(p.team)!).push(p)
    return m
  }, [players])
  type R = { team: string; avail: number; spent: number; top: Player | undefined; topShare: number; expiring: number; expOvr: number }
  const rows: R[] = league.teams.map(t => {
    const ps = [...(by.get(t.name) ?? [])].sort((a, b) => (b.capHit ?? 0) - (a.capHit ?? 0))
    const exp = ps.filter(p => p.left === 1)
    return { team: t.name, avail: t.capAvail, spent: t.capSpent, top: ps[0], topShare: t.capSpent ? ps.slice(0, 5).reduce((s, p) => s + (p.capHit ?? 0), 0) / t.capSpent : 0,
      expiring: exp.length, expOvr: exp.filter(p => p.ovr >= 80).length }
  })
  const order = [...rows].sort((a, b) => b.avail - a.avail)
  const signedOn = players.filter(p => p.team && (p.capHit ?? 0) > 0)
  const big = [...signedOn].sort((a, b) => (b.capHit ?? 0) - (a.capHit ?? 0)).slice(0, 12)
  const bargain = [...signedOn].filter(p => p.ovr >= 85).sort((a, b) => (a.capHit ?? 0) / (a.ovr - 70) - (b.capHit ?? 0) / (b.ovr - 70)).slice(0, 12)
  const walk = players.filter(p => p.team && p.left === 1 && p.ovr >= 80).sort((a, b) => b.ovr - a.ovr).slice(0, 12)
  const cols: ColDef<R>[] = [
    { key: 'team', label: 'Team', value: r => r.team, render: r => <TeamTag team={r.team} /> },
    { key: 'avail', label: 'Cap space', value: r => r.avail, align: 'r', strong: true, render: r => <span className={r.avail < 0 ? 'move-down' : ''}>{r.avail < 0 ? `−${money(-r.avail)}` : money(r.avail)}</span> },
    { key: 'spent', label: 'Spent', value: r => r.spent, align: 'r', render: r => money(r.spent) },
    { key: 'top5', label: 'Top 5 share', value: r => r.topShare, align: 'r', title: 'Share of the cap spent on the five biggest cap hits', render: r => `${(r.topShare * 100).toFixed(0)}%` },
    { key: 'top', label: 'Biggest hit', value: r => r.top?.capHit ?? 0, render: r => r.top ? <span>{r.top.name} <small className="muted">{money(r.top.capHit)}</small></span> : '—' },
    { key: 'exp', label: 'Expiring', value: r => r.expiring, align: 'r', title: 'Players in the last year of their deal' },
    { key: 'exp80', label: '80+ expiring', value: r => r.expOvr, align: 'r' },
  ]
  const line = (p: Player, right: string) => (
    <div className="leader-row" key={p.id}><PlayerTag player={p} size={32} sub={<>{p.pos} · {p.team} · {p.ovr} OVR · age {p.age}</>} /><span className="v" style={{ fontSize: 17 }}>{right}</span></div>
  )
  return (
    <>
      <Card title="Cap space" sub="Room under the cap right now">
        <Columns height={240} yFmt={v => `${(v / 1e6).toFixed(0)}M`}
          cols={order.map(r => ({ key: r.team, label: teams.get(r.team)?.abbr ?? r.team, value: r.avail, color: teams.get(r.team)?.bright ?? 'var(--s1)' }))}
          tip={c => { const r = rows.find(x => x.team === c.key)!; return <><div className="tip-title">{r.team}</div><TipRow label="Cap space" value={money(r.avail)} bold /><TipRow label="Spent" value={money(r.spent)} /><TipRow label="Biggest hit" value={r.top ? `${r.top.name} ${money(r.top.capHit)}` : '—'} /></> }} />
      </Card>
      <div className="grid g3 section">
        <Card title="Biggest cap hits">{big.map(p => line(p, money(p.capHit)))}</Card>
        <Card title="Best bargains" sub="85+ OVR on the smallest cap hits">{bargain.map(p => line(p, money(p.capHit)))}</Card>
        <Card title="Contract years" sub="The best players on the last year of a deal">{walk.length ? walk.map(p => line(p, String(p.ovr))) : <div className="muted">Nobody notable.</div>}</Card>
      </div>
      <div className="section"><Card title="Every team’s books" flush><SortTable rows={rows} cols={cols} initial="avail" rowKey={r => r.team} rank /></Card></div>
    </>
  )
}

// ---------- AGE ----------
function Age({ now }: { now: Map<string, TeamRoster> }) {
  const { teams } = useLeague()
  const nav = useNavigate()
  const list = [...now.values()]
  type R = TeamRoster & { u25: number; o30: number }
  const rows: R[] = list.map(r => ({ ...r, u25: r.starters.filter(p => p.age <= 24).length, o30: r.starters.filter(p => p.age >= 30).length }))
  const cols: ColDef<R>[] = [
    { key: 'team', label: 'Team', value: r => r.team, render: r => <TeamTag team={r.team} /> },
    { key: 'age', label: 'Starter age', value: r => r.age, align: 'r', strong: true, render: r => r.age.toFixed(1) },
    { key: 'all', label: 'Starter OVR', value: r => r.all, align: 'r', render: r => r.all.toFixed(1) },
    { key: 'u25', label: '24 and under', value: r => r.u25, align: 'r', title: 'Starters aged 24 or younger' },
    { key: 'o30', label: '30 and over', value: r => r.o30, align: 'r', title: 'Starters aged 30 or older' },
    { key: 'xf', label: 'X-Factors', value: r => r.xf, align: 'r' },
    { key: 'ss', label: 'Superstars', value: r => r.ss, align: 'r' },
  ]
  return (
    <>
      <Card title="Age against talent" sub="Each team’s 24 starters · click a team for its page">
        <Scatter height={440} xLabel="Average starter age" yLabel="Average starter OVR" xFmt={v => v.toFixed(1)} yFmt={v => v.toFixed(0)}
          quadrants={['Win now', 'Young and loaded', 'Rebuilding', 'Old and thin']}
          points={list.map(r => ({ id: r.team, x: r.age, y: r.all, color: teams.get(r.team)?.bright ?? 'var(--s1)', logo: logoOf(r.team), label: r.team }))}
          onPick={id => nav(`/teams/${id.toLowerCase().replace(/ /g, '-')}`)}
          tip={p => { const r = now.get(p.id)!; return <><div className="tip-title">{r.team}</div><TipRow label="Starter age" value={r.age.toFixed(1)} /><TipRow label="Starter OVR" value={r.all.toFixed(1)} /><TipRow label="Offense / defense" value={`${r.off.toFixed(1)} / ${r.def.toFixed(1)}`} /><TipRow label="X-Factors" value={r.xf} /></> }} />
      </Card>
      <div className="section"><Card title="Youngest to oldest" flush><SortTable rows={rows} cols={cols} initial="age" initialDesc={false} rowKey={r => r.team} rank /></Card></div>
    </>
  )
}
