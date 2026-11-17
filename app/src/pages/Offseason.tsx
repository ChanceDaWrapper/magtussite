import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type DraftPick, type OddsNow, type OddsWeek, type OffseasonFile, type Player, type PowerRow, type TradeItem, type TradeSide } from '../lib/data'
import { playerMap, recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { phaseOf } from '../lib/phase'
import { gradeColor, gradeRank } from '../lib/look'
import { Avatar, Card, DevPill, Loading, Logo, PageHead, SortTable, Tabs, TeamTag, slug } from '../components/ui'
import { Columns, Scatter, TipRow } from '../components/charts'
import { Term } from '../components/Term'
import { american, pct, signed } from '../lib/format'

type Tab = 'draft' | 'trades' | 'futures'

// The offseason: the newest draft class graded, every trade since last season and who's winning it, and the
// preseason futures (with how they've held up once games are played).
export default function Offseason() {
  const { season } = useSeason()
  const { league } = useLeague()
  const ph = phaseOf(league)
  const tab = (useParams().tab ?? 'draft') as Tab
  const nav = useNavigate()
  const f = useFiles<{ off: OffseasonFile | null; players: Player[]; hist: OddsWeek[] | null; odds: OddsNow | null; power: PowerRow[] }>({
    off: sf(season, 'offseason'), players: sf(season, 'players'), hist: sf(season, 'odds_history'), odds: sf(season, 'odds'), power: sf(season, 'power'),
  })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  if (!f) return <Loading />
  return (
    <div>
      <PageHead eyebrow={ph.offseason ? `The ${league.year} offseason` : `Before the ${league.year} season`} title={tab === 'draft' ? 'The draft' : tab === 'trades' ? 'Trades' : 'Futures'}
        right={<Tabs value={tab} onChange={t => nav(`/offseason/${t}`)} options={[{ v: 'draft', label: 'Draft' }, { v: 'trades', label: 'Trades' }, { v: 'futures', label: 'Futures' }]} />}>
        {tab === 'draft' && <>Every pick given a <Term k="pickGrade">full grade</Term> (overall, dev, raw athleticism and team need) against what its slot usually gets, and every class <Term k="classGrade">on a curve</Term>.</>}
        {tab === 'trades' && <>Every deal since last season ended, and who’s winning it so far by <Term k="impact">impact</Term>: what the players have done for their new team.</>}
        {tab === 'futures' && <>The preseason odds from simulating the whole schedule{ph.name !== 'preseason' ? ', and how they’ve held up' : ''}.</>}
      </PageHead>
      {!f.off && tab !== 'futures' && <div className="empty">Not built for this season.</div>}
      {tab === 'draft' && f.off?.draft && <Draft d={f.off.draft} players={players} />}
      {tab === 'draft' && f.off && !f.off.draft && <div className="empty">No draft export yet.</div>}
      {tab === 'trades' && f.off?.trades && <Trades t={f.off.trades} />}
      {tab === 'trades' && f.off && !f.off.trades && <div className="empty">No trades since last season ended.</div>}
      {tab === 'futures' && <Futures hist={f.hist} odds={f.odds} power={f.power} preseason={ph.name === 'preseason'} />}
    </div>
  )
}

function GradeChip({ g }: { g: string }) {
  return <span className="grade sm" style={{ background: gradeColor(g) }}>{g}</span>
}

const PARTS = [
  { key: 'ovr', label: 'Overall', short: 'OVR' },
  { key: 'dev', label: 'Dev trait', short: 'Dev' },
  { key: 'ath', label: 'Athleticism', short: 'Ath' },
  { key: 'sit', label: 'Situation', short: 'Fit' },
] as const

/** The four letters behind a pick's full grade, small. */
function PartChips({ p }: { p: DraftPick }) {
  if (!p.parts) return null
  return (
    <span style={{ display: 'inline-flex', gap: 4 }}>
      {PARTS.map(k => <span key={k.key} title={`${k.label}: ${p.parts![k.key][1]} (${signed(p.parts![k.key][0], 1)} vs the slot)`}
        className="grade sm" style={{ background: gradeColor(p.parts![k.key][1]), opacity: 0.85, fontSize: 10.5, minWidth: 24 }}>{p.parts![k.key][1]}</span>)}
    </span>
  )
}

function situationText(p: DraftPick) {
  if (p.need === undefined || p.fit === undefined) return ''
  const need = p.need > 0.75 ? 'a big need' : p.need > 0.2 ? 'a need' : p.need < -0.75 ? 'already loaded' : 'a so-so room'
  return `${need}${p.fit > 0 ? `, starts now (+${p.fit} over the weakest starter)` : `, ${-p.fit} OVR off a starting job`}`
}

// ---------- DRAFT ----------
function Draft({ d, players }: { d: NonNullable<OffseasonFile['draft']>; players: Map<number, Player> }) {
  const { teams } = useLeague()
  const [team, setTeam] = useState('')
  const [rnd, setRnd] = useState(0)
  const r1 = d.picks.filter(p => p.rnd === 1)
  const steals = [...d.picks].sort((a, b) => b.value - a.value).slice(0, 5)
  const reaches = [...d.picks].filter(p => p.rnd <= 3).sort((a, b) => a.value - b.value).slice(0, 5)
  const shown = d.picks.filter(p => (!team || p.team === team) && (!rnd || p.rnd === rnd))
  const pt = (p: DraftPick) => (p.id ? players.get(p.id) : undefined)
  return (
    <>
      <div className="summary">
        <div className="tile"><div className="label">{d.year} class</div><div className="v">{d.picks.length} picks</div><div className="d">{d.picks.filter(p => p.dev !== 'Normal').length} with a dev trait</div></div>
        <div className="tile"><div className="label">Best class</div><div className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={d.teams[0].team} size={28} />{d.teams[0].grade}</div><div className="d">{d.teams[0].team} · best pick {d.teams[0].best}</div></div>
        <div className="tile"><div className="label">Biggest steal</div><div className="v">{signed(steals[0].value)}</div><div className="d">{steals[0].name} · pick {steals[0].overall}</div></div>
        <div className="tile"><div className="label">No. 1 pick</div><div className="v">{r1[0]?.ovr ?? '—'} OVR</div><div className="d">{r1[0]?.name} · {r1[0]?.team}</div></div>
      </div>

      <Card title="Class grades" sub="Each team’s picks added up, early rounds counting more" className="section">
        <Columns height={240} yFmt={v => v.toFixed(0)}
          cols={d.teams.map(t => ({ key: t.team, label: teams.get(t.team)?.abbr ?? t.team, value: t.score, color: teams.get(t.team)?.bright ?? 'var(--s1)' }))}
          tip={c => { const t = d.teams.find(x => x.team === c.key)!; return <><div className="tip-title">{t.team} · {t.grade}</div><TipRow label="Score" value={t.score.toFixed(1)} /><TipRow label="Picks" value={t.picks} /><TipRow label="Avg OVR" value={t.avg.toFixed(1)} /><TipRow label="Best value" value={t.best ?? '—'} /></> }} />
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8, marginTop: 14 }}>
          {d.teams.map(t => (
            <button key={t.team} className="chip" style={{ justifyContent: 'space-between', padding: '4px 8px', borderRadius: 10 }} onClick={() => setTeam(team === t.team ? '' : t.team)}>
              <span className="team-tag" style={{ gap: 6 }}><Logo team={t.team} size={20} />{teams.get(t.team)?.abbr}</span><GradeChip g={t.grade} />
            </button>
          ))}
        </div>
      </Card>

      <Card title="Grade vs the slot" sub="Every pick’s full grade (overall, dev, athleticism and team need, each against what that slot usually gets). Above the line = a steal, below = a reach." className="section">
        <Scatter height={380} round xLabel="Overall pick" yLabel="Points over the slot" yFmt={v => signed(v, 0)}
          points={d.picks.map(p => ({ id: String(p.overall), x: p.overall, y: p.value, color: teams.get(p.team)?.bright ?? 'var(--s1)', logo: pt(p)?.img ?? `/logos/${slug(p.team)}.png`, label: p.name, size: 16 }))}
          tip={pp => { const p = d.picks.find(x => String(x.overall) === pp.id)!; return <><div className="tip-title">Pick {p.overall} · {p.team}</div><TipRow label={`${p.name} (${p.pos})`} bold /><TipRow label="OVR now" value={`${p.ovr} (drafted ${p.ovr0})`} /><TipRow label="Grade" value={`${p.grade} (${signed(p.value)})`} bold />
            {p.parts && PARTS.map(k => <TipRow key={k.key} color={gradeColor(p.parts![k.key][1])} label={k.label} value={`${p.parts![k.key][1]} · ${signed(p.parts![k.key][0], 1)}`} />)}
            {situationText(p) && <TipRow label="Team" value={situationText(p)} />}</> }} />
      </Card>

      <div className="grid g2 section">
        <Card title="Steals" sub="Best full grades for the slot · OVR · Dev · Ath · Fit">{steals.map(p => <PickLine key={p.overall} p={p} pl={pt(p)} />)}</Card>
        <Card title="Reaches" sub="Rounds 1-3, worst full grades for the slot">{reaches.map(p => <PickLine key={p.overall} p={p} pl={pt(p)} />)}</Card>
      </div>

      <Card title="Every pick" className="section" flush
        right={<div className="controls" style={{ margin: 0 }}>
          <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team"><option value="">Every team</option>{d.teams.map(t => t.team).sort().map(t => <option key={t}>{t}</option>)}</select>
          <select className="select" value={rnd} onChange={e => setRnd(Number(e.target.value))} aria-label="Round"><option value={0}>Every round</option>{[1, 2, 3, 4, 5, 6, 7].map(r => <option key={r} value={r}>Round {r}</option>)}</select>
        </div>}>
        <SortTable rows={shown} rowKey={p => p.overall} initial="overall" initialDesc={false} limit={40} cols={[
          { key: 'overall', label: 'Pick', value: p => p.overall, render: p => <span className="num">{p.rnd}.{String(p.pick).padStart(2, '0')} <small className="muted">#{p.overall}</small></span>, desc: false },
          { key: 'team', label: 'Team', value: p => p.team, render: p => <TeamTag team={p.team} abbr size={20} /> },
          { key: 'name', label: 'Player', value: p => p.name, render: p => p.id ? <Link to={`/players/${p.id}`} className="team-tag"><Avatar player={pt(p)} size={24} /><span>{p.name}</span></Link> : p.name },
          { key: 'pos', label: 'Pos', value: p => p.pos },
          { key: 'ovr', label: 'OVR', value: p => p.ovr, align: 'r', render: p => <span>{p.ovr} {p.ovr !== p.ovr0 && <small className={p.ovr > p.ovr0 ? 'good' : 'bad'}>{signed(p.ovr - p.ovr0, 0)}</small>}</span> },
          { key: 'dev', label: 'Dev', value: p => ['Normal', 'Star', 'Superstar', 'X-Factor'].indexOf(p.dev), render: p => <DevPill dev={p.dev} /> },
          { key: 'value', label: <Term k="pickGrade">Value</Term>, value: p => p.value, align: 'r', render: p => signed(p.value) },
          ...PARTS.map(k => ({ key: `part_${k.key}`, label: k.short, value: (p: DraftPick) => p.parts?.[k.key][0] ?? 0, align: 'c' as const,
            render: (p: DraftPick) => p.parts ? <span title={`${k.label}: ${signed(p.parts[k.key][0], 1)} vs the slot`} style={{ color: gradeColor(p.parts[k.key][1]), fontWeight: 700 }}>{p.parts[k.key][1]}</span> : '—' })),
          { key: 'grade', label: 'Grade', value: p => -gradeRank(p.grade), render: p => <GradeChip g={p.grade} />, align: 'c' },
          { key: 'now', label: 'Now with', value: p => p.now ?? '', render: p => p.now && p.now !== p.team ? <TeamTag team={p.now} abbr size={18} /> : <span className="muted">—</span> },
        ]} />
      </Card>
    </>
  )
}

function PickLine({ p, pl }: { p: DraftPick; pl?: Player }) {
  return (
    <div className="leader-row">
      <Avatar player={pl} size={34} />
      <div className="who">
        {p.id ? <Link to={`/players/${p.id}`}><b>{p.name}</b></Link> : <b>{p.name}</b>}
        <small>{p.pos} · {p.team} · pick {p.overall} · {p.ovr} OVR <DevPill dev={p.dev} /></small>
        <small className="muted">{situationText(p)}</small>
      </div>
      <PartChips p={p} />
      <span className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><GradeChip g={p.grade} />{signed(p.value)}</span>
    </div>
  )
}

// ---------- TRADES ----------
function itemText(x: TradeItem) {
  if (x.kind === 'player') return `${x.name} (${x.pos}, ${x.ovr})`
  if (x.kind === 'pick') return `${x.year} round ${x.rnd}${x.slot ? ` (#${x.slot})` : ''}${x.player ? ` → ${x.player}` : ''}`
  if (x.kind === 'mc') return `${x.mc} MC`
  return 'Players unknown'
}

function Side({ s, won, b }: { s: TradeSide; won: boolean; b?: boolean }) {
  return (
    <div className={`side ${b ? 'b' : ''}`}>
      <TeamTag team={s.team} size={30} />
      <div className="label" style={{ margin: '6px 0 4px', color: won ? 'var(--good)' : undefined }}>Got · impact {s.impact.toFixed(1)}</div>
      {s.items.map((x, i) => (
        <div key={i} className="it">
          {x.kind === 'player' && x.id ? <Link to={`/players/${x.id}`}>{itemText(x)}</Link> : <span className={x.kind === 'unknown' ? 'muted' : ''}>{itemText(x)}</span>}
          {x.impact > 0.5 && <small className="muted"> · {x.impact.toFixed(1)}</small>}
        </div>
      ))}
    </div>
  )
}

function Trades({ t }: { t: NonNullable<OffseasonFile['trades']> }) {
  const { teams } = useLeague()
  const [team, setTeam] = useState('')
  const [all, setAll] = useState(false)
  const rows = t.rows.filter(r => !team || r.a.team === team || r.b.team === team)
  const shown = all || team ? rows : rows.slice(0, 10)
  const heist = t.rows.find(r => r.heist)
  return (
    <>
      <div className="summary">
        <div className="tile"><div className="label">Trades</div><div className="v">{t.rows.length}</div><div className="d">Since {t.since}</div></div>
        <div className="tile"><div className="label">Most active</div><div className="v">{[...t.ledger].sort((a, b) => b.trades - a.trades)[0]?.trades}</div><div className="d">{[...t.ledger].sort((a, b) => b.trades - a.trades)[0]?.team}</div></div>
        <div className="tile"><div className="label">Winning the market</div><div className="v" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Logo team={t.ledger[0].team} size={28} />{signed(t.ledger[0].net)}</div><div className="d">{t.ledger[0].team} · net impact</div></div>
        {heist && <div className="tile"><div className="label">Heist of the year</div><div className="v">{heist.winner}</div><div className="d">over the {heist.winner === heist.a.team ? heist.b.team : heist.a.team} by {heist.margin.toFixed(1)}</div></div>}
      </div>

      <Card title="The ledger" sub={<><Term k="impact">Impact</Term> gained minus impact given, every team that traded</>} className="section">
        <Columns height={240} yFmt={v => v.toFixed(0)}
          cols={t.ledger.map(l => ({ key: l.team, label: teams.get(l.team)?.abbr ?? l.team, value: l.net, color: l.net >= 0 ? 'var(--win)' : 'var(--loss)' }))}
          onPick={c => setTeam(team === c.key ? '' : c.key)}
          tip={c => { const l = t.ledger.find(x => x.team === c.key)!; return <><div className="tip-title">{l.team}</div><TipRow label="Trades" value={l.trades} /><TipRow label="Impact gained" value={l.gained.toFixed(1)} /><TipRow label="Impact given" value={l.given.toFixed(1)} /><TipRow label={<Term k="chart">Trade chart net</Term>} value={signed(l.chart, 0)} /></> }} />
      </Card>

      <div className="card-head section">
        <h2 className="display" style={{ fontSize: 26 }}>{team ? `${team} trades` : 'The biggest deals'}</h2>
        <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team"><option value="">Every team</option>{t.ledger.map(l => l.team).sort().map(x => <option key={x}>{x}</option>)}</select>
      </div>
      <div className="grid" style={{ gap: 12 }}>
        {shown.map(r => (
          <div key={r.n} className={`trade fade-in ${r.heist ? 'heist' : ''}`}>
            <Side s={r.a} won={r.winner === r.a.team} />
            <div className="mid">
              {r.heist && <span className="pill gold">Heist</span>}
              {r.winner ? <><Logo team={r.winner} size={34} /><b className="display" style={{ fontSize: 22 }}>+{r.margin.toFixed(1)}</b><span className="label">{r.winner} winning</span></> : <span className="label">Too close to call</span>}
              <span className="muted" style={{ fontSize: 12 }}>{r.date} · chart {r.total.toLocaleString()}</span>
            </div>
            <Side s={r.b} won={r.winner === r.b.team} b />
          </div>
        ))}
      </div>
      {!team && rows.length > 10 && <div style={{ textAlign: 'center', marginTop: 12 }}><button className="select" style={{ cursor: 'pointer' }} onClick={() => setAll(!all)}>{all ? 'The biggest 10' : `All ${rows.length} trades`}</button></div>}
    </>
  )
}

// ---------- FUTURES ----------
function Futures({ hist, odds, power, preseason }: { hist: OddsWeek[] | null; odds: OddsNow | null; power: PowerRow[]; preseason: boolean }) {
  const { teams, recs, league } = useLeague()
  const pre = hist?.find(h => h.week === 0)?.teams
  const now = odds && !odds.done ? odds.teams : null
  const preRank = new Map(power.filter(p => p.week === 0).map(p => [p.team, p.rank]))
  if (preseason && now) {
    const rows = Object.entries(now).map(([team, o]) => ({ team, ...o })).sort((a, b) => b.sb - a.sb)
    return (
      <Card title="The futures board" sub={`${(odds?.sims ?? 0).toLocaleString()} simulated seasons on the ${league.year} schedule`} flush>
        <SortTable rows={rows} rowKey={r => r.team} initial="sb" rank cols={[
          { key: 'team', label: 'Team', value: r => r.team, render: r => <TeamTag team={r.team} /> },
          { key: 'wins', label: <Term k="projWins">Win total</Term>, value: r => r.wins, align: 'r', render: r => (Math.round(r.wins * 2) / 2).toFixed(1) },
          { key: 'po', label: 'Playoffs', value: r => r.po, align: 'r', render: r => pct(r.po) },
          { key: 'div', label: 'Division', value: r => r.div, align: 'r', render: r => pct(r.div) },
          { key: 'conf', label: 'Conference', value: r => r.conf, align: 'r', render: r => pct(r.conf) },
          { key: 'sb', label: 'Super Bowl', value: r => r.sb, align: 'r', render: r => <span><b>{pct(r.sb)}</b> <small className="muted">{american(r.sb)}</small></span> },
          { key: 'p1', label: 'No. 1 pick', value: r => r.draft?.p1 ?? 0, align: 'r', render: r => pct(r.draft?.p1) },
        ]} />
      </Card>
    )
  }
  if (!pre) return <div className="empty">No preseason odds saved for this season.</div>
  const rows = Object.entries(pre).map(([team, p]) => {
    const r = recs.get(team)
    const projNow = now?.[team]?.wins ?? (r ? r.w + r.t / 2 : 0)
    return { team, preWins: p.wins, prePo: p.po, preDiv: p.div, rank: preRank.get(team) ?? null, projNow, poNow: now?.[team]?.po ?? null, rec: recStr(r), diff: projNow - p.wins }
  })
  const best = [...rows].sort((a, b) => b.diff - a.diff)
  return (
    <>
      <div className="summary">
        <div className="tile"><div className="label">Beat the preseason most</div><div className="v">{signed(best[0].diff)}</div><div className="d">{best[0].team} · picked for {best[0].preWins.toFixed(1)} wins</div></div>
        <div className="tile"><div className="label">Missed it most</div><div className="v">{signed(best[best.length - 1].diff)}</div><div className="d">{best[best.length - 1].team} · picked for {best[best.length - 1].preWins.toFixed(1)}</div></div>
      </div>
      <Card title="Preseason vs now" sub={`Projected wins before week 1 (across) against ${now ? 'projected wins now' : 'final wins'} (up). Above the line = better than picked.`}>
        <Scatter height={420} xLabel="Preseason projected wins" yLabel={now ? 'Projected wins now' : 'Wins'} avgLines={false} xFmt={v => v.toFixed(0)} yFmt={v => v.toFixed(0)}
          points={rows.map(r => ({ id: r.team, x: r.preWins, y: r.projNow, color: teams.get(r.team)?.bright ?? 'var(--s1)', logo: `/logos/${slug(r.team)}.png`, label: r.team }))}
          quadrants={['Picked high, delivered', 'Surprise', 'Picked low, stayed low', 'Letdown']}
          tip={p => { const r = rows.find(x => x.team === p.id)!; return <><div className="tip-title">{r.team} · {r.rec}</div><TipRow label="Preseason power rank" value={r.rank ?? '—'} /><TipRow label="Preseason wins" value={r.preWins.toFixed(1)} /><TipRow label="Now" value={r.projNow.toFixed(1)} /><TipRow label="Playoffs then → now" value={`${pct(r.prePo)} → ${r.poNow === null ? '—' : pct(r.poNow)}`} /></> }} />
      </Card>
      <Card title="Every team" className="section" flush>
        <SortTable rows={rows} rowKey={r => r.team} initial="diff" cols={[
          { key: 'team', label: 'Team', value: r => r.team, render: r => <TeamTag team={r.team} /> },
          { key: 'rank', label: 'Pre rank', value: r => r.rank ?? 99, align: 'r', desc: false },
          { key: 'preWins', label: 'Pre wins', value: r => r.preWins, align: 'r', render: r => r.preWins.toFixed(1) },
          { key: 'rec', label: 'Record', value: r => r.rec, align: 'r' },
          { key: 'projNow', label: now ? <Term k="projWins">Proj. now</Term> : 'Wins', value: r => r.projNow, align: 'r', render: r => r.projNow.toFixed(1) },
          { key: 'diff', label: '+/−', value: r => r.diff, align: 'r', render: r => <b className={r.diff > 0 ? 'good' : r.diff < 0 ? 'bad' : ''}>{signed(r.diff)}</b> },
          { key: 'prePo', label: 'Playoffs then', value: r => r.prePo, align: 'r', render: r => pct(r.prePo) },
          { key: 'poNow', label: 'Now', value: r => r.poNow ?? -1, align: 'r', render: r => r.poNow === null ? '—' : pct(r.poNow) },
        ]} />
      </Card>
    </>
  )
}
