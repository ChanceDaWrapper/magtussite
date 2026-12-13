import { useMemo, useState } from 'react'
import { sf, useFiles, useSeason, type OddsNow, type OddsWeek } from '../lib/data'
import { divisions, recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { american, pct } from '../lib/format'
import { Card, Loading, Logo, Odds, PageHead, SortTable, Tabs, TeamTag, logoOf } from '../components/ui'
import { Heatmap, LineChart, Meter, TipRow } from '../components/charts'
import { Term } from '../components/Term'
import { Bracket, type BGame, type BTeam } from '../components/Bracket'
import { isPlayed } from '../lib/derive'

// Division rivals often share colors (three blue AFC East teams), so the race charts use the
// chart palette, with logos at the line ends.
const SLOTS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)']

export default function Playoffs() {
  const { season } = useSeason()
  const { league, teams, recs } = useLeague()
  const f = useFiles<{ odds: OddsNow | null; hist: OddsWeek[] | null }>({ odds: sf(season, 'odds'), hist: sf(season, 'odds_history') })
  const [conf, setConf] = useState<'AFC' | 'NFC'>('AFC')
  const [metric, setMetric] = useState<'po' | 'div' | 'bye'>('po')
  const [team, setTeam] = useState<string | null>(null)
  const divs = useMemo(() => divisions(league.teams), [league])
  if (!f) return <Loading />

  const playoffs = !!f.odds?.playoffs
  const live = f.odds && !f.odds.done && !playoffs ? f.odds.teams : null
  const hist = f.hist ?? []
  const xLabels = hist.map(h => (h.week === 0 ? 'PRE' : `W${h.week}`))
  const inConf = league.teams.filter(t => t.conf === conf)
  const rows = inConf.map(t => ({ t, o: live?.[t.name], r: recs.get(t.name)! }))
  const byPo = [...rows].sort((a, b) => (b.o?.po ?? 0) - (a.o?.po ?? 0) || (b.o?.wins ?? 0) - (a.o?.wins ?? 0))
  const focus = team ?? byPo[0]?.t.name
  const fo = focus ? live?.[focus] : undefined
  const metricLabel = { po: 'Make playoffs', div: 'Win division', bye: 'No. 1 seed' }[metric]

  return (
    <div>
      <PageHead eyebrow={live ? `${(f.odds?.sims ?? 0).toLocaleString()} simulated seasons` : league.games.length ? 'Final' : 'No schedule yet'} title="Playoff odds"
        right={<Tabs value={conf} onChange={v => { setConf(v); setTeam(null) }} options={[{ v: 'AFC', label: 'AFC' }, { v: 'NFC', label: 'NFC' }]} />}>
        The rest of the season and the playoffs, played out thousands of times with the same game model as the weekly lines.
        IN and OUT mean it’s mathematically decided.
      </PageHead>

      {playoffs && f.odds && <PlayoffRun odds={f.odds} />}

      {playoffs ? null : live ? (
        <Card title={`${conf} odds`} sub="Click a column to sort" flush>
          <SortTable rows={byPo} rowKey={r => r.t.name} initial="po" cols={[
            { key: 'team', label: 'Team', value: r => r.t.name, render: r => <button className="chip" style={{ border: 0, background: 'none', padding: 0 }} onClick={() => setTeam(r.t.name)}><TeamTag team={r.t} link={false} sub={r.t.div.replace(conf + ' ', '')} /></button>, desc: false },
            { key: 'rec', label: 'Record', align: 'r', value: r => r.r.pct, render: r => recStr(r.r) },
            { key: 'wins', label: 'Proj. wins', align: 'r', value: r => r.o?.wins ?? 0, render: r => (r.o?.wins ?? 0).toFixed(1) },
            { key: 'po', label: <Term k="odds">Playoffs</Term>, align: 'r', strong: true, value: r => r.o?.po ?? 0, render: r => <Odds p={r.o?.po ?? 0} lock={r.o?.lock.playoffs} /> },
            { key: 'div', label: 'Division', align: 'r', value: r => r.o?.div ?? 0, render: r => <Odds p={r.o?.div ?? 0} lock={r.o?.lock.division} /> },
            { key: 'bye', label: 'No. 1 seed', align: 'r', value: r => r.o?.bye ?? 0, render: r => pct(r.o?.bye) },
            { key: 'rd2', label: 'Divisional rd', align: 'r', value: r => r.o?.rd2 ?? 0, render: r => pct(r.o?.rd2) },
            { key: 'conf', label: 'Win conf', align: 'r', value: r => r.o?.conf ?? 0, render: r => pct(r.o?.conf) },
            { key: 'sb', label: 'Win SB', align: 'r', strong: true, value: r => r.o?.sb ?? 0,
              render: r => <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><span style={{ width: 60 }}><Meter value={r.o?.sb ?? 0} max={0.4} color={r.t.bright} height={6} /></span>{pct(r.o?.sb)}</span> },
            { key: 'fut', label: 'Futures', align: 'r', value: r => r.o?.sb ?? 0, render: r => <span className="muted">{american(r.o?.sb ?? 0)}</span> },
          ]} />
        </Card>
      ) : <div className="empty">The regular season is over; see the bracket on the Schedule page.</div>}

      {live && (
        <div className="grid g-main section">
          <Card title="Where they’ll be seeded" sub="Chance of each seed · hover a cell">
            <Heatmap rows={byPo.map(r => r.t.name)} cols={['1', '2', '3', '4', '5', '6', '7', 'Out']}
              rowHead={i => <TeamTag team={byPo[i].t} abbr size={20} />}
              value={(ri, ci) => { const o = byPo[ri].o; return o ? (ci < 7 ? o.seeds[ci] : 1 - o.po) : 0 }}
              cellText={(ri, ci) => { const o = byPo[ri].o; const v = o ? (ci < 7 ? o.seeds[ci] : 1 - o.po) : 0; return v >= 0.005 ? `${Math.round(v * 100)}` : '' }}
              tip={(ri, ci) => { const o = byPo[ri].o!; const v = ci < 7 ? o.seeds[ci] : 1 - o.po; return <><div className="tip-title">{byPo[ri].t.name}</div><TipRow label={ci < 7 ? `${ci + 1} seed` : 'Miss the playoffs'} value={pct(v)} bold /></> }} />
            <div className="legend"><span className="muted">Numbers are percentages. Darker = more likely.</span></div>
          </Card>
          <Card title={`${focus} final record`} sub="How many wins the simulations land on"
            right={<select className="select" value={focus} onChange={e => setTeam(e.target.value)}>{byPo.map(r => <option key={r.t.name}>{r.t.name}</option>)}</select>}>
            {fo && (() => {
              const entries = Object.entries(fo.winDist).map(([k, v]) => [Number(k), v] as const).sort((a, b) => a[0] - b[0])
              const max = Math.max(...entries.map(e => e[1]))
              const t = teams.get(focus!)!
              return (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                    <Logo team={focus!} size={46} />
                    <div><div className="display" style={{ fontSize: 30 }}>{fo.wins.toFixed(1)} wins</div><div className="muted">projected · {fo.lock.playoffs === 1 ? 'clinched a playoff spot' : fo.lock.playoffs === -1 ? 'eliminated' : `${pct(fo.po)} to make it`}</div></div>
                  </div>
                  {entries.map(([w, p]) => (
                    <div key={w} style={{ display: 'grid', gridTemplateColumns: '34px 1fr 48px', gap: 10, alignItems: 'center', padding: '3px 0' }}>
                      <span className="label" style={{ textAlign: 'right' }}>{w}</span>
                      <Meter value={p} max={max} color={t.bright} height={12} />
                      <span className="num" style={{ textAlign: 'right' }}>{pct(p)}</span>
                    </div>
                  ))}
                </div>
              )
            })()}
          </Card>
        </div>
      )}

      {hist.length > 1 && (
        <div className="section">
          <div className="card-head">
            <h2 className="display" style={{ fontSize: 26 }}>The race, week by week</h2>
            <Tabs value={metric} onChange={setMetric} options={[{ v: 'po', label: 'Playoffs' }, { v: 'div', label: 'Division' }, { v: 'bye', label: 'No. 1 seed' }]} />
          </div>
          <div className="grid g2">
            {divs.filter(([d]) => d.startsWith(conf)).map(([d, ts]) => (
              <Card key={d} title={d} sub={metricLabel}>
                <LineChart height={240} x={xLabels} yDomain={[0, 1]} yTicks={[0, 0.25, 0.5, 0.75, 1]} yFmt={v => `${Math.round(v * 100)}%`} tipFmt={v => pct(v)}
                  endLogos curve="monotone"
                  series={ts.map((t, i) => ({ id: t.name, label: t.name, color: SLOTS[i], logo: logoOf(t.name), values: hist.map(h => h.teams[t.name]?.[metric] ?? null) }))} />
                <div className="legend">{ts.map((t, i) => <span key={t.name} className="item"><span className="sw" style={{ background: SLOTS[i] }} />{t.name}</span>)}</div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** After the regular season: the bracket, and every playoff team's chance to reach each round. */
function PlayoffRun({ odds }: { odds: OddsNow }) {
  const { league, recs } = useLeague()
  const seeded = league.teams.filter(t => t.seed && t.seed <= 7)
  const bteams: Record<string, BTeam> = Object.fromEntries(league.teams.map(t => [t.name, { seed: t.seed && t.seed <= 7 ? t.seed : null, conf: t.conf, owner: t.owner || null }]))
  const bgames: BGame[] = league.games.filter(g => g.playoff).map(g => ({ week: g.week, home: g.home, away: g.away, id: g.id,
    hs: isPlayed(g) ? g.hs : null, as: isPlayed(g) ? g.as : null, how: g.status }))
  const rows = seeded.map(t => ({ t, o: odds.teams[t.name], r: recs.get(t.name)! })).filter(r => r.o)
  const alive = (r: typeof rows[number]) => r.o.sb > 0
  return (
    <>
      <Card title="The bracket" sub={`${odds.played ? `${odds.played} playoff game${odds.played === 1 ? '' : 's'} in the books` : 'The field is set'} · odds from ${(odds.sims ?? 0).toLocaleString()} simulated playoffs`}>
        <Bracket teams={bteams} games={bgames} />
      </Card>
      <Card title="The road to the title" sub="Each team’s chance to reach every round, finished games locked in" flush className="section">
        <SortTable rows={rows} rowKey={r => r.t.name} initial="sb" cols={[
          { key: 'seed', label: 'Seed', value: r => (r.t.conf === 'AFC' ? 0 : 10) + (r.t.seed ?? 9), desc: false, render: r => <span className="label">{r.t.conf} {r.t.seed}</span> },
          { key: 'team', label: 'Team', value: r => r.t.name, desc: false, render: r => <span style={{ opacity: alive(r) ? 1 : 0.45 }}><TeamTag team={r.t} sub={r.t.owner || undefined} /></span> },
          { key: 'rec', label: 'Record', align: 'r', value: r => r.r.pct, render: r => recStr(r.r) },
          { key: 'rd2', label: 'Divisional', align: 'r', value: r => r.o.rd2, render: r => pct(r.o.rd2) },
          { key: 'rd3', label: 'Conf. title game', align: 'r', value: r => r.o.rd3 ?? 0, render: r => pct(r.o.rd3) },
          { key: 'conf', label: 'Super Bowl', align: 'r', value: r => r.o.conf, render: r => pct(r.o.conf) },
          { key: 'sb', label: 'Champion', align: 'r', strong: true, value: r => r.o.sb,
            render: r => <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}><span style={{ width: 70 }}><Meter value={r.o.sb} max={Math.max(...rows.map(x => x.o.sb), 0.01)} color={r.t.bright} height={6} /></span>{r.o.sb ? pct(r.o.sb) : 'OUT'}</span> },
          { key: 'fut', label: 'Futures', align: 'r', value: r => r.o.sb, render: r => <span className="muted">{american(r.o.sb)}</span> },
        ]} />
      </Card>
    </>
  )
}
