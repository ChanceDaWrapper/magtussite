import { useMemo } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type OddsNow, type PowerRow, type Team } from '../lib/data'
import { divisions, recStr, standingsOrder } from '../lib/derive'
import { useLeague } from '../lib/league'
import { money, ordinal, pct, signed } from '../lib/format'
import { Card, Loading, Logo, PageHead, SortTable, Tabs, slug } from '../components/ui'
import { Scatter, type SPoint } from '../components/charts'

// Every franchise at a glance: division boards of rich team cards (power rank and its move, offense / defense /
// roster ranks, playoff odds, the power trend), a sortable ranked table, and the league map.

type View = 'divisions' | 'ranked' | 'map'
type Row = {
  team: Team; rank: number | null; move: number | null; power: number | null; off: number | null; def: number | null
  offRank: number | null; defRank: number | null; ovrRank: number; trend: number[]; po: number | null; poLock?: number; sb: number | null; div: number | null; wins: number | null
}

function Trend({ ranks, color }: { ranks: number[]; color: string }) {
  if (ranks.length < 2) return null
  const w = 84, h = 26, n = ranks.length - 1
  const x = (i: number) => 1 + (i / n) * (w - 2), y = (r: number) => 2 + ((r - 1) / 31) * (h - 4)
  const d = ranks.map((r, i) => `${i ? 'L' : 'M'}${x(i)},${y(r)}`).join(' ')
  return (
    <svg width={w} height={h} className="tc-trend" aria-label="Power rank by week">
      <line x1={0} x2={w} y1={y(16.5)} y2={y(16.5)} stroke="var(--border)" strokeDasharray="2 3" />
      <path d={d} fill="none" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
      <circle cx={x(n)} cy={y(ranks[n])} r={2.6} fill={color} />
    </svg>
  )
}

const tone = (r: number | null) => (!r ? '' : r <= 8 ? 'good' : r >= 25 ? 'bad' : '')

function TeamCard({ r, recStrOf, live }: { r: Row; recStrOf: string; live: boolean }) {
  const t = r.team
  return (
    <Link to={`/teams/${slug(t.name)}`} className="tc" style={{ ['--tc' as string]: t.color, ['--tc2' as string]: t.bright }}>
      <div className="tc-top">
        <Logo team={t.name} size={40} />
        <div className="tc-id">
          <b>{t.city} {t.name}</b>
          <small>{recStrOf} · {t.owner || 'CPU'}</small>
        </div>
        <div className="tc-rank">
          <span className="display">#{r.rank ?? '—'}</span>
          {r.move !== null && r.move !== 0 && <small className={r.move > 0 ? 'good' : 'bad'}>{r.move > 0 ? '▲' : '▼'}{Math.abs(r.move)}</small>}
        </div>
      </div>
      <div className="tc-mid">
        <span title="Offense rating rank"><em>OFF</em><b className={tone(r.offRank)}>{r.offRank ? ordinal(r.offRank) : '—'}</b></span>
        <span title="Defense rating rank"><em>DEF</em><b className={tone(r.defRank)}>{r.defRank ? ordinal(r.defRank) : '—'}</b></span>
        <span title="Team OVR and its rank"><em>OVR</em><b className={tone(r.ovrRank)}>{t.ovr}</b></span>
        <Trend ranks={r.trend} color={t.bright} />
      </div>
      {live && r.po !== null && (
        <div className="tc-odds" title={`Playoffs ${pct(r.po, r.poLock)} · division ${pct(r.div)} · title ${pct(r.sb)}`}>
          <div className="tc-bar"><i style={{ width: `${Math.max(2, r.po * 100)}%` }} /><b style={{ width: `${Math.max(0, (r.div ?? 0) * 100)}%` }} /></div>
          <small><span>Playoffs <b>{pct(r.po, r.poLock)}</b></span><span>Div <b>{pct(r.div)}</b></span><span>Title <b>{pct(r.sb)}</b></span></small>
        </div>
      )}
    </Link>
  )
}

export default function Teams() {
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const view = (sp.get('view') as View) ?? 'divisions'
  const { season } = useSeason()
  const { league, recs } = useLeague()
  const f = useFiles<{ power: PowerRow[]; odds: OddsNow | null }>({ power: sf(season, 'power'), odds: sf(season, 'odds') })
  const rows = useMemo(() => {
    const power = f?.power ?? []
    const weeks = [...new Set(power.map(r => r.week))].sort((a, b) => a - b)
    const last = weeks.at(-1) ?? 0, prevW = weeks.at(-2)
    const now = new Map(power.filter(r => r.week === last).map(r => [r.team, r]))
    const prev = new Map(power.filter(r => r.week === prevW).map(r => [r.team, r]))
    const live = f?.odds && !f.odds.done ? f.odds.teams : null
    const rankOf = (get: (r: PowerRow) => number, t: string) => { const me = now.get(t); return me ? 1 + [...now.values()].filter(r => get(r) > get(me)).length : null }
    return new Map(league.teams.map(t => {
      const p = now.get(t.name), q = prev.get(t.name), o = live?.[t.name]
      const row: Row = {
        team: t, rank: p?.rank ?? null, move: p && q ? q.rank - p.rank : null, power: p?.power ?? null, off: p?.off ?? null, def: p?.def ?? null,
        offRank: rankOf(r => r.off, t.name), defRank: rankOf(r => r.def, t.name), ovrRank: 1 + league.teams.filter(x => x.ovr > t.ovr).length,
        trend: weeks.map(w => power.find(r => r.week === w && r.team === t.name)?.rank).filter((x): x is number => x !== undefined),
        po: o?.po ?? null, poLock: o?.lock.playoffs, sb: o?.sb ?? null, div: o?.div ?? null, wins: o?.wins ?? null,
      }
      return [t.name, row]
    }))
  }, [f, league.teams])
  if (!f) return <Loading />
  const live = !!(f.odds && !f.odds.done)
  const list = [...rows.values()]
  const best = (get: (r: Row) => number | null, lowWins = false) => list.filter(r => get(r) !== null).sort((a, b) => (lowWins ? get(a)! - get(b)! : get(b)! - get(a)!))[0]
  const tiles = [
    { label: 'Power No. 1', r: best(r => (r.rank === null ? null : -r.rank)), v: (r: Row) => `${signed(r.power ?? 0)} pts`, d: 'points a game vs average' },
    { label: 'Best offense', r: best(r => r.off), v: (r: Row) => signed(r.off ?? 0), d: 'opponent-adjusted' },
    { label: 'Best defense', r: best(r => r.def), v: (r: Row) => signed(r.def ?? 0), d: 'opponent-adjusted' },
    { label: 'Best roster', r: best(r => r.team.ovr), v: (r: Row) => String(r.team.ovr), d: 'team OVR' },
    live ? { label: 'Title favorite', r: best(r => r.sb), v: (r: Row) => pct(r.sb), d: 'to win it all' }
      : { label: 'Most cap room', r: best(r => r.team.capAvail), v: (r: Row) => money(r.team.capAvail), d: 'left to spend' },
    { label: 'Biggest riser', r: best(r => r.move), v: (r: Row) => (r.move ? `▲${r.move}` : '—'), d: 'power spots this week' },
  ].filter(x => x.r)
  const setView = (v: View) => setSp(v === 'divisions' ? {} : { view: v }, { replace: true })

  const points: SPoint[] = list.filter(r => r.off !== null && r.def !== null).map(r => ({ id: r.team.name, x: r.off!, y: r.def!, color: r.team.bright, logo: `/${r.team.logo}`, label: r.team.name, size: 30 }))

  return (
    <div>
      <PageHead eyebrow={`${league.year} season`} title="Teams" seasons right={<Tabs value={view} onChange={setView} options={[{ v: 'divisions', label: 'Divisions' }, { v: 'ranked', label: 'Ranked' }, { v: 'map', label: 'League map' }]} />}>
        All 32 franchises: where they rank, which way they’re moving, and their odds. Pick one for its full page.
      </PageHead>

      <div className="tc-tiles">
        {tiles.map(x => (
          <Link key={x.label} to={`/teams/${slug(x.r!.team.name)}`} className="tc-tile" style={{ ['--tc' as string]: x.r!.team.color }}>
            <div className="label">{x.label}</div>
            <div className="tc-tile-v"><Logo team={x.r!.team.name} size={26} /><span className="display">{x.v(x.r!)}</span></div>
            <div className="muted">{x.r!.team.name} · {x.d}</div>
          </Link>
        ))}
      </div>

      {view === 'divisions' && ['AFC', 'NFC'].map(conf => (
        <div key={conf} className="section">
          <h2 className="tc-conf">{conf}</h2>
          <div className="grid g4 tc-grid">
            {divisions(league.teams).filter(([d]) => d.startsWith(conf)).map(([d, ts]) => {
              const order = standingsOrder(ts, recs)
              return (
                <div key={d} className="tc-div">
                  <div className="tc-div-h">
                    <span className="label">{d}</span>
                    {live && <span className="tc-divodds" title="Chance to win the division">{order.map(t => <i key={t.name} style={{ width: `${(rows.get(t.name)?.div ?? 0) * 100}%`, background: t.bright }} title={`${t.name} ${pct(rows.get(t.name)?.div)}`} />)}</span>}
                  </div>
                  {order.map(t => <TeamCard key={t.name} r={rows.get(t.name)!} recStrOf={recStr(recs.get(t.name))} live={live} />)}
                </div>
              )
            })}
          </div>
        </div>
      ))}

      {view === 'ranked' && (
        <Card title="Every team, ranked" sub="Power rating = points a game better than an average team, split into offense and defense · click a column to sort" flush className="section">
          <SortTable rows={list} rowKey={r => r.team.name} initial="rank" rank={false} cols={[
            { key: 'rank', label: '#', value: r => -(r.rank ?? 99), render: r => <b>{r.rank ?? '—'}</b> },
            { key: 'move', label: '±', align: 'r', value: r => r.move ?? 0, render: r => (r.move ? <span className={r.move > 0 ? 'good' : 'bad'}>{r.move > 0 ? '▲' : '▼'}{Math.abs(r.move)}</span> : <span className="muted">—</span>) },
            { key: 'team', label: 'Team', value: r => r.team.name, desc: false, render: r => <Link to={`/teams/${slug(r.team.name)}`} className="tr-team"><Logo team={r.team.name} size={22} />{r.team.name}<small className="muted">{r.team.owner || 'CPU'}</small></Link> },
            { key: 'rec', label: 'Record', align: 'r', value: r => recs.get(r.team.name)?.pct ?? 0, render: r => recStr(recs.get(r.team.name)) },
            { key: 'power', label: 'Power', align: 'r', strong: true, value: r => r.power ?? -99, render: r => (r.power === null ? '—' : signed(r.power)) },
            { key: 'off', label: 'Offense', align: 'r', value: r => r.off ?? -99, render: r => (r.off === null ? '—' : <span className={tone(r.offRank)}>{signed(r.off)}</span>) },
            { key: 'def', label: 'Defense', align: 'r', value: r => r.def ?? -99, render: r => (r.def === null ? '—' : <span className={tone(r.defRank)}>{signed(r.def)}</span>) },
            { key: 'ovr', label: 'OVR', align: 'r', value: r => r.team.ovr },
            ...(live ? [
              { key: 'po', label: 'Playoffs', align: 'r' as const, value: (r: Row) => r.po ?? 0, render: (r: Row) => pct(r.po, r.poLock) },
              { key: 'sb', label: 'Title', align: 'r' as const, value: (r: Row) => r.sb ?? 0, render: (r: Row) => pct(r.sb) },
              { key: 'wins', label: 'Proj W', align: 'r' as const, value: (r: Row) => r.wins ?? 0, render: (r: Row) => (r.wins === null ? '—' : r.wins.toFixed(1)) },
            ] : []),
            { key: 'cap', label: 'Cap room', align: 'r', value: r => r.team.capAvail, render: r => (r.team.capAvail < 0 ? <span className="bad">−{money(-r.team.capAvail)}</span> : money(r.team.capAvail)) },
            { key: 'trend', label: 'Power trend', value: r => r.trend.length, render: r => <Trend ranks={r.trend} color={r.team.bright} /> },
          ]} />
        </Card>
      )}

      {view === 'map' && (
        <Card title="The league map" sub="Offense rating across, defense rating up, both in points a game vs an average team · click a logo for the team" className="section">
          <Scatter points={points} height={560} xLabel="Offense rating →" yLabel="Defense rating →" xFmt={v => signed(v, 0)} yFmt={v => signed(v, 0)} round
            quadrants={['Good at both', 'Defense carries them', 'Struggling on both', 'Offense carries them']} highlight={null}
            tip={p => { const r = rows.get(p.id)!; return <><div className="tip-title">{p.label}</div><div>Power #{r.rank} · {signed(r.power ?? 0)}</div><div className="muted">Offense {signed(r.off ?? 0)} · defense {signed(r.def ?? 0)}</div></> }}
            onPick={id => nav(`/teams/${slug(id)}`)} />
        </Card>
      )}
    </div>
  )
}
