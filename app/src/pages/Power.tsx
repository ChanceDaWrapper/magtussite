import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { sf, useFiles, useSeason, type PowerRow } from '../lib/data'
import { pythagWins, recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { signed } from '../lib/format'
import { Card, Loading, Logo, PageHead, SortTable, Tabs, TeamTag, logoOf, slug } from '../components/ui'
import { Columns, LineChart, Scatter, Spark, TipRow } from '../components/charts'
import { Term } from '../components/Term'

export default function Power() {
  const { season } = useSeason()
  const { league, teams, recs } = useLeague()
  const nav = useNavigate()
  const f = useFiles<{ power: PowerRow[] }>({ power: sf(season, 'power') })
  const [picked, setPicked] = useState<string[]>([])
  const [metric, setMetric] = useState<'rank' | 'power'>('rank')

  const data = useMemo(() => {
    const rows = f?.power ?? []
    const weeks = [...new Set(rows.map(r => r.week))].sort((a, b) => a - b)
    const at = new Map(rows.map(r => [`${r.week}|${r.team}`, r]))
    const now = weeks[weeks.length - 1] ?? 0
    const current = rows.filter(r => r.week === now).sort((a, b) => a.rank - b.rank)
    return { rows, weeks, at, now, current }
  }, [f])
  if (!f) return <Loading />
  const { weeks, at, now, current } = data
  if (!current.length) return <div className="empty">No power rankings saved for this season.</div>

  const series = league.teams.map(t => ({
    id: t.name, label: t.name, color: t.bright, logo: logoOf(t.name),
    values: weeks.map(w => { const r = at.get(`${w}|${t.name}`); return r ? (metric === 'rank' ? r.rank : r.power) : null }),
  }))
  const xLabels = weeks.map(w => (w === 0 ? 'PRE' : `W${w}`))
  const shown = picked.length ? picked : current.slice(0, 5).map(r => r.team)     // the top five until you pick
  const toggle = (team: string) => setPicked(p => (p.includes(team) ? p.filter(x => x !== team) : [...p, team].slice(-6)))

  // Strength of schedule: average power of opponents played and still to play.
  const powerOf = new Map(current.map(r => [r.team, r.power]))
  const sos = (team: string) => {
    const r = recs.get(team)!
    const played = r.games.filter(g => !g.playoff).map(g => powerOf.get(g.opp) ?? 0)
    const left = r.upcoming.filter(g => !g.playoff).map(g => powerOf.get(g.home === team ? g.away : g.home) ?? 0)
    const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
    return { played: avg(played), left: avg(left), nLeft: left.length }
  }
  const table = current.map(r => {
    const prev = at.get(`${now - 1}|${r.team}`)
    const rec = recs.get(r.team)!
    const s = sos(r.team)
    return { ...r, move: prev ? prev.rank - r.rank : 0, wins: rec.w + rec.t / 2, pyth: pythagWins(rec), sosPlayed: s.played, sosLeft: s.left,
      hist: weeks.map(w => at.get(`${w}|${r.team}`)?.rank ?? null) }
  })
  const luck = [...table].map(r => ({ ...r, luck: r.wins - r.pyth })).sort((a, b) => b.luck - a.luck)

  return (
    <div>
      <PageHead eyebrow={`After week ${now}`} title="Power rankings" seasons>
        Every team gets an offense and defense rating in points per game against an average team, solved together from every score so beating good teams counts more.
        Power = offense + defense, plus a small bump for record. Simmed and force-win games count for less.
      </PageHead>

      <Card title={metric === 'rank' ? 'The ranking race' : 'Power rating by week'} sub={picked.length ? 'Your picks · hover any line to follow it' : 'Today’s top five · hover any line, or pick teams below'}
        right={<Tabs value={metric} onChange={setMetric} options={[{ v: 'rank', label: 'Rank' }, { v: 'power', label: 'Rating' }]} />}>
        <LineChart series={series} x={xLabels} height={metric === 'rank' ? 560 : 420} invert={metric === 'rank'}
          yDomain={metric === 'rank' ? [1, 32] : undefined} yTicks={metric === 'rank' ? [1, 4, 8, 12, 16, 20, 24, 28, 32] : undefined}
          yFmt={metric === 'rank' ? v => `#${v}` : v => signed(v, 0)} tipFmt={metric === 'rank' ? v => `#${v}` : v => signed(v, 1)}
          curve={metric === 'rank' ? 'bump' : 'monotone'} highlight={shown} endLogos tipLimit={10} onPick={toggle} refLine={metric === 'power' ? 0 : undefined} />
        <div className="controls" style={{ marginTop: 14, marginBottom: 0 }}>
          {league.teams.map(t => (
            <button key={t.name} className={`chip ${picked.includes(t.name) ? 'on' : ''}`} onClick={() => toggle(t.name)} title={t.name}>
              <Logo team={t.name} size={18} />{t.abbr}
            </button>
          ))}
          {picked.length > 0 && <button className="chip" onClick={() => setPicked([])}>Clear</button>}
        </div>
      </Card>

      <div className="section">
        <Card title="All 32" sub="Click a column to sort" flush>
          <SortTable rows={table} rowKey={r => r.team} initial="rank" initialDesc={false} cols={[
            { key: 'rank', label: '#', value: r => r.rank, render: r => <span className="rank">{r.rank}</span>, desc: false },
            { key: 'team', label: 'Team', value: r => r.team, render: r => <TeamTag team={r.team} sub={teams.get(r.team)?.owner || 'CPU'} />, desc: false },
            { key: 'move', label: 'Move', align: 'r', value: r => r.move,
              render: r => <span className={r.move > 0 ? 'move-up' : r.move < 0 ? 'move-down' : 'muted'}>{r.move > 0 ? `▲${r.move}` : r.move < 0 ? `▼${-r.move}` : '–'}</span> },
            { key: 'rec', label: 'Record', align: 'r', value: r => r.wins, render: r => recStr(recs.get(r.team)) },
            { key: 'power', label: <Term k="power">Power</Term>, align: 'r', strong: true, value: r => r.power, render: r => signed(r.power) },
            { key: 'off', label: <Term k="off">Offense</Term>, align: 'r', value: r => r.off, render: r => signed(r.off) },
            { key: 'def', label: <Term k="def">Defense</Term>, align: 'r', value: r => r.def, render: r => signed(r.def) },
            { key: 'sosP', label: <Term k="sos">SOS played</Term>, align: 'r', value: r => r.sosPlayed, render: r => (r.sosPlayed === null ? '—' : signed(r.sosPlayed)) },
            { key: 'sosL', label: <Term k="sosLeft">SOS left</Term>, align: 'r', value: r => r.sosLeft, render: r => (r.sosLeft === null ? '—' : signed(r.sosLeft)) },
            { key: 'trend', label: 'Trend', align: 'c', render: r => <Spark values={r.hist} invert domain={[1, 32]} color={teams.get(r.team)?.bright} /> },
          ]} />
        </Card>
      </div>

      <div className="grid g2 section">
        <Card title="Offense vs defense" sub="Points per game better than an average team · up and right is best">
          <Scatter height={440} xLabel="Offense rating (pts/g)" yLabel="Defense rating (pts/g)" xFmt={v => signed(v, 0)} yFmt={v => signed(v, 0)}
            quadrants={['Complete', 'Defense first', 'Rebuilding', 'Shootout']}
            points={current.map(r => ({ id: r.team, x: r.off, y: r.def, color: teams.get(r.team)?.bright ?? 'gray', logo: logoOf(r.team), label: r.team }))}
            onPick={id => nav(`/teams/${slug(id)}`)}
            tip={p => {
              const r = current.find(x => x.team === p.id)!
              return <><div className="tip-title">{p.label} · #{r.rank}</div><TipRow label="Offense" value={signed(r.off)} /><TipRow label="Defense" value={signed(r.def)} /><TipRow label="Power" value={signed(r.power)} bold /></>
            }} />
        </Card>
        <Card title={<Term k="luck">Luck meter</Term>} sub="Wins above what the points scored and allowed predict (Pythagorean)">
          <Columns height={440} yFmt={v => signed(v, 0)}
            cols={luck.map(r => ({ key: r.team, label: teams.get(r.team)?.abbr ?? r.team, value: r.luck, color: r.luck >= 0 ? 'var(--win)' : 'var(--loss)' }))}
            onPick={c => nav(`/teams/${slug(c.key)}`)}
            tip={c => {
              const r = luck.find(x => x.team === c.key)!
              return <><div className="tip-title">{r.team}</div><TipRow label="Actual wins" value={r.wins} /><TipRow label="Expected" value={r.pyth.toFixed(1)} /><TipRow label="Luck" value={signed(r.luck)} bold /></>
            }} />
          <div className="legend"><span className="item"><span className="sw" style={{ background: 'var(--win)' }} />Winning more than the scores say</span><span className="item"><span className="sw" style={{ background: 'var(--loss)' }} />Winning less</span></div>
        </Card>
      </div>
    </div>
  )
}
