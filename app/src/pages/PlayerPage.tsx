import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type Kind, type Player, type RecordsFile, type Stats, type Table, type ValueRow } from '../lib/data'
import { playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { CAT, COL_LABEL, KIND_LABEL, leaders, passerRating, seasonLines, v, type Cat } from '../lib/stats'
import { height, money, ordinal } from '../lib/format'
import { Avatar, Card, DevPill, Loading, Logo, Tabs, TeamTag, slug } from '../components/ui'
import { Columns, Meter, TipRow } from '../components/charts'

type Logs = Record<Kind, Table>

const TILES: Record<string, string[]> = {
  QB: ['passYds', 'passTD', 'rating', 'rushYds'],
  HB: ['rushYds', 'rushTD', 'ypc', 'recYds'],
  WR: ['recYds', 'rec', 'recTD', 'scrim'],
  TE: ['recYds', 'rec', 'recTD', 'scrim'],
  DL: ['sacks', 'tkl', 'ff', 'takeaways'],
  LB: ['tkl', 'sacks', 'ints', 'pd'],
  DB: ['ints', 'pd', 'tkl', 'takeaways'],
  K: ['fgm', 'fgLong'],
}
const LOG_KINDS: Record<string, Kind[]> = {
  QB: ['passing', 'rushing'], HB: ['rushing', 'receiving'], WR: ['receiving', 'rushing'], TE: ['receiving'],
  DL: ['defense'], LB: ['defense'], DB: ['defense'], K: ['kicking'], OL: [],
}
const CHART_COL: Record<Kind, string> = { passing: 'yds', rushing: 'yds', receiving: 'yds', defense: 'tkl', kicking: 'fgm', punting: 'yds' }
const CAREER_COLS: Record<string, [string, string][]> = {
  QB: [['pass_comp', 'Cmp'], ['pass_att', 'Att'], ['pass_yds', 'Yds'], ['pass_td', 'TD'], ['pass_int', 'Int'], ['rush_yds', 'Rush'], ['rush_td', 'Rush TD']],
  HB: [['rush_att', 'Att'], ['rush_yds', 'Yds'], ['rush_td', 'TD'], ['rec', 'Rec'], ['rec_yds', 'Rec Yds'], ['rec_td', 'Rec TD'], ['fumbles', 'Fum']],
  WR: [['rec', 'Rec'], ['rec_yds', 'Yds'], ['rec_td', 'TD'], ['rush_yds', 'Rush']],
  TE: [['rec', 'Rec'], ['rec_yds', 'Yds'], ['rec_td', 'TD']],
  DEF: [['tackles', 'Tkl'], ['sacks', 'Sk'], ['def_int', 'Int'], ['pd', 'PD'], ['ff', 'FF'], ['fr', 'FR'], ['def_td', 'TD'], ['tfl', 'TFL']],
  K: [['fgm', 'FGM'], ['fga', 'FGA'], ['fg50', '50+'], ['xpm', 'XPM']],
}

function rankOf(lines: ReturnType<typeof seasonLines>, players: Map<number, Player>, cat: Cat, id: number) {
  const all = leaders(lines, players, cat, 2000)
  const i = all.findIndex(l => l.id === id)
  return i < 0 ? null : i + 1
}

export default function PlayerPage() {
  const { id } = useParams()
  const pid = Number(id)
  const { season } = useSeason()
  const { teams } = useLeague()
  const f = useFiles<{ players: Player[]; stats: Stats; logs: Logs; records: RecordsFile; value: ValueRow[] | null }>({
    players: sf(season, 'players'), stats: sf(season, 'stats'), logs: sf(season, 'gamelogs'), records: 'records.json', value: sf(season, 'value'),
  })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  const [kindPick, setKindPick] = useState<Kind | null>(null)
  if (!f) return <Loading />
  const p = players.get(pid)
  if (!p) return <div className="empty">That player isn’t on a roster this season. <Link to="/stats">Back to stats</Link></div>

  const team = p.team ? teams.get(p.team) : undefined
  const line = lines.get(pid) ?? {}
  const tiles = (TILES[p.group] ?? []).map(k => CAT[k])
  const kinds = (LOG_KINDS[p.group] ?? (['passing', 'rushing', 'receiving', 'defense'] as Kind[])).filter(k => line[k])
  const allKinds = (Object.keys(KIND_LABEL) as Kind[]).filter(k => line[k])
  const kind = kindPick && allKinds.includes(kindPick) ? kindPick : kinds[0] ?? allKinds[0]
  const logT = kind ? f.logs?.[kind] : undefined
  const logCols = logT?.cols ?? []
  const myLogs = logT ? logT.rows.filter(r => r[0] === pid).map(r => Object.fromEntries(logCols.map((c, i) => [c, r[i]]))) : []
  const statCols = logCols.filter(c => !['id', 'week', 'team', 'opp'].includes(c))
  const chartCol = kind ? CHART_COL[kind] : 'yds'
  const color = team?.bright ?? 'var(--s1)'
  const careerRows = f.records ? f.records.careers.rows.filter(r => r[1] === pid).map(r => Object.fromEntries(f.records.careers.cols.map((c, i) => [c, r[i]]))) : []
  const careerKey = ['QB', 'HB', 'WR', 'TE', 'K'].includes(p.group) ? p.group : 'DEF'
  const ratings = Object.entries(p.ratings ?? {}).filter(([, x]) => x !== null)

  return (
    <div>
      <section className="hero team-hero fade-in" style={{ background: `linear-gradient(125deg, ${team?.color ?? '#333'} 0%, ${team?.color2 ?? '#111'} 100%)` }}>
        {p.team && <img className="big-logo" src={`/${team?.logo}`} alt="" />}
        <div style={{ display: 'flex', gap: 22, alignItems: 'center', position: 'relative', flexWrap: 'wrap' }}>
          <Avatar player={p} size={132} />
          <div style={{ minWidth: 0 }}>
            <div className="label">{p.pos} · #{p.num ?? '—'} · {p.team ?? 'Free agent'}</div>
            <h1 className="display" style={{ fontSize: 'clamp(34px, 6vw, 60px)' }}>{p.name}</h1>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
              <span className="pill" style={{ background: 'rgba(255,255,255,.18)', color: '#fff', fontSize: 14 }}>{p.ovr} OVR</span>
              <DevPill dev={p.dev} />
              {p.yrs === 0 && <span className="pill gold">Rookie</span>}
              {p.injury && <span className="pill out">{p.injury} · {p.injuryWeeks} wk</span>}
              {p.team && <Link to={`/teams/${slug(p.team)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#fff' }}><Logo team={p.team} size={22} />{team?.city} {p.team}</Link>}
            </div>
          </div>
        </div>
        {tiles.length > 0 && (
          <div className="stat-tiles" style={{ position: 'relative' }}>
            {tiles.map(cat => {
              const val = cat.get(line)
              const rk = val ? rankOf(lines, players, cat, pid) : null
              return (
                <div className="tile" key={cat.key}>
                  <div className="label">{cat.label}</div>
                  <div className="v">{cat.fmt ? cat.fmt(val) : Math.round(val).toLocaleString()}</div>
                  <div className="d">{rk ? `${ordinal(rk)} in the league` : 'Not ranked'}</div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <div className="grid g-main">
        <Card title="Game log" sub={kind ? `${KIND_LABEL[kind]} · ${COL_LABEL[chartCol] ?? chartCol} by week` : ''}
          right={allKinds.length > 1 ? <Tabs value={kind} onChange={k => setKindPick(k)} options={allKinds.map(k => ({ v: k, label: KIND_LABEL[k] }))} /> : undefined}>
          {myLogs.length ? (
            <>
              <Columns height={200} cols={myLogs.map(r => ({ key: String(r.week), label: `W${r.week}`, value: Number(r[chartCol] ?? 0), color }))}
                tip={c => {
                  const r = myLogs.find(x => String(x.week) === c.key)!
                  return <><div className="tip-title">Week {r.week} · vs {String(r.opp ?? '')}</div>{statCols.slice(0, 6).map(sc => <TipRow key={sc} label={COL_LABEL[sc] ?? sc} value={String(r[sc])} bold={sc === chartCol} />)}</>
                }} />
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table className="t">
                  <thead><tr><th>Week</th><th>Opp</th>{statCols.map(c => <th key={c} className="r">{COL_LABEL[c] ?? c}</th>)}{kind === 'passing' && <th className="r">Rating</th>}</tr></thead>
                  <tbody>
                    {myLogs.map(r => (
                      <tr key={String(r.week)}>
                        <td>W{String(r.week)}</td><td>{r.opp ? <TeamTag team={String(r.opp)} abbr size={18} /> : '—'}</td>
                        {statCols.map(c => <td key={c} className="r">{String(r[c] ?? 0)}</td>)}
                        {kind === 'passing' && <td className="r">{passerRating(r).toFixed(1)}</td>}
                      </tr>
                    ))}
                    {kind && line[kind] && (
                      <tr style={{ fontWeight: 700 }}>
                        <td>Total</td><td>{v(line[kind], 'g')} G</td>
                        {statCols.map(c => <td key={c} className="r">{String(line[kind]?.[c] ?? 0)}</td>)}
                        {kind === 'passing' && <td className="r">{passerRating(line.passing).toFixed(1)}</td>}
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : <div className="empty">No game-by-game stats for this player this season.</div>}
        </Card>
        <div className="grid" style={{ alignContent: 'start' }}>
          {(() => {
            const val = f.value?.find(x => x.id === pid)
            const peers = (f.value ?? []).filter(x => x.group === val?.group && x.g >= 3).sort((a, b) => b.value - a.value)
            const rk = val ? peers.findIndex(x => x.id === pid) + 1 : 0
            return (
              <Card title="Value to his team" right={<Link to={`/compare?ids=${pid}`} className="label">Compare →</Link>}>
                {val ? (
                  <dl className="kv">
                    <dt>Value over replacement</dt><dd>{val.value.toFixed(0)} <small className="muted">({rk ? `${ordinal(rk)} among ${val.group}s` : '—'})</small></dd>
                    <dt>Share of team offense</dt><dd>{(val.share * 100).toFixed(1)}%</dd>
                    <dt>Production</dt><dd>{val.prod.toFixed(0)} <small className="muted">vs {val.repl.toFixed(0)} replacement</small></dd>
                  </dl>
                ) : <div className="muted" style={{ fontSize: 13.5 }}>Value is measured for QBs, backs, receivers and tight ends with stats this season.</div>}
              </Card>
            )
          })()}
          <Card title="Bio">
            <dl className="kv">
              <dt>Age</dt><dd>{p.age}</dd>
              <dt>Height / weight</dt><dd>{height(p.ht)} · {p.wt} lb</dd>
              <dt>College</dt><dd>{p.college ?? '—'}</dd>
              <dt>Experience</dt><dd>{p.yrs === 0 ? 'Rookie' : `${p.yrs} years`}</dd>
              <dt>Drafted</dt><dd>{p.draft[0] && p.draft[0] < 8 ? `Round ${p.draft[0]}, pick ${p.draft[1]}${p.rookieYear ? ` (${p.rookieYear})` : ''}` : 'Undrafted'}</dd>
              <dt>Contract</dt><dd>{p.salary ? `${money(p.salary)} / yr · ${p.left ?? '—'} of ${p.years ?? '—'} yrs left` : '—'}</dd>
              <dt>Cap hit</dt><dd>{money(p.capHit)}</dd>
            </dl>
          </Card>
          {ratings.length > 0 && (
            <Card title="Key ratings">
              {ratings.map(([k, x]) => (
                <div className="rating-row" key={k}>
                  <span className="ink2">{k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()).replace('C I T', 'Catch in traffic').replace('B C V', 'Ball carrier vision').replace('Aware', 'Awareness')}</span>
                  <Meter value={x} max={99} color={x >= 90 ? 'var(--s3)' : x >= 80 ? 'var(--s1)' : x >= 70 ? 'var(--s4)' : 'var(--s8)'} />
                  <span className="v">{x}</span>
                </div>
              ))}
            </Card>
          )}
        </div>
      </div>

      {careerRows.length > 0 && (
        <div className="section">
          <Card title="Career in the league" sub="Every season with this franchise league, regular season" flush>
            <div className="table-wrap">
              <table className="t">
                <thead><tr><th>Year</th><th>Team</th><th className="r">G</th>{CAREER_COLS[careerKey].map(([, l]) => <th key={l} className="r">{l}</th>)}</tr></thead>
                <tbody>
                  {careerRows.map(r => (
                    <tr key={String(r.year)}><td>{String(r.year)}</td><td>{r.team ? <TeamTag team={String(r.team)} size={18} /> : '—'}</td><td className="r">{String(r.games ?? '')}</td>
                      {CAREER_COLS[careerKey].map(([c]) => <td key={c} className="r">{Number(r[c] ?? 0).toLocaleString()}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
