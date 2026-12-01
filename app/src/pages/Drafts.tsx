import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { playerHref, sf, useFiles, useSeason, type DraftsFile, type HistClass, type HistLite, type HistPick, type Player } from '../lib/data'
import { useLeague } from '../lib/league'
import { gradeColor, gradeRank } from '../lib/look'
import { Avatar, Card, DevPill, Loading, Logo, PageHead, SortTable, Tabs, TeamTag, slug } from '../components/ui'
import { Columns, LineChart, Scatter, Spark, TipRow } from '../components/charts'
import { Term } from '../components/Term'
import { ordinal, signed } from '../lib/format'

// Every league draft, kept forever (draft_history.py): pick a class by Madden and year, see how it graded the day it
// happened and how it's turning out now, every player's ratings from draft day to today, the redraft, and the
// all-time leaderboards across every class.
const ROUND_COLORS = ['#f2a516', '#2a78d6', '#1baf7a', '#e87ba4', '#9085e9', '#5bb8c9', '#9aa0a6']
const SHORT: Record<string, string> = {
  throwPower: 'THP', throwAccShort: 'SAC', throwAccMid: 'MAC', throwAccDeep: 'DAC', throwOnRun: 'RUN', throwUnderPressure: 'TUP',
  aware: 'AWR', speed: 'SPD', accel: 'ACC', agility: 'AGI', carry: 'CAR', breakTackle: 'BTK', jukeMove: 'JKM', truck: 'TRK',
  catch: 'CTH', cIT: 'CIT', specCatch: 'SPC', routeRunShort: 'SRR', routeRunMed: 'MRR', routeRunDeep: 'DRR', release: 'RLS',
  runBlock: 'RBK', passBlock: 'PBK', strength: 'STR', passBlockPower: 'PBP', passBlockFinesse: 'PBF', runBlockPower: 'RBP',
  runBlockFinesse: 'RBF', powerMoves: 'PMV', finesseMoves: 'FMV', blockShed: 'BSH', pursuit: 'PUR', tackle: 'TAK', hitPower: 'POW',
  playRec: 'PRC', zoneCover: 'ZCV', manCover: 'MCV', press: 'PRS', kickPower: 'KPW', kickAcc: 'KAC',
}

function GradeChip({ g, dim }: { g: string; dim?: boolean }) {
  return <span className="grade sm" style={{ background: gradeColor(g), opacity: dim ? 0.75 : 1 }}>{g}</span>
}

function stageLabel(s: string) {
  const m = s.match(/^(\d{4}) (start|end)$/)
  return m ? `${m[2] === 'end' ? 'End' : 'Start'} ${m[1]}` : s
}

export default function Drafts() {
  const { current } = useSeason()
  const { key } = useParams()
  const nav = useNavigate()
  const f = useFiles<{ drafts: DraftsFile | null; players: Player[] }>({ drafts: 'drafts.json', players: sf(current, 'players') })
  // by permanent id: a pick's rosterId may belong to someone else by now, and this works in any picked season
  const players = useMemo(() => new Map((f?.players ?? []).filter(p => p.uid).map(p => [p.uid!, p])), [f])
  if (!f) return <Loading what="Loading every draft" />
  const d = f.drafts
  if (!d?.classes.length) return <div className="empty">No draft classes logged yet.</div>
  const view = key === 'all-time' ? 'all' : 'class'
  const cls = d.classes.find(c => c.key === key) ?? d.classes[d.classes.length - 1]
  const editions = [...new Set(d.classes.map(c => c.madden))].reverse()
  return (
    <div>
      <PageHead eyebrow="Draft history" title={view === 'all' ? 'Every draft, all time' : `The ${cls.year} draft`}
        right={<div className="controls" style={{ margin: 0 }}>
          <select className="select" aria-label="Draft class" value={view === 'all' ? 'all-time' : cls.key} onChange={e => nav(`/draft/${e.target.value}`)}>
            {editions.map(m => (
              <optgroup key={m} label={m}>
                {d.classes.filter(c => c.madden === m).reverse().map(c => <option key={c.key} value={c.key}>{c.year} class</option>)}
              </optgroup>
            ))}
            <option value="all-time">All time</option>
          </select>
          <Tabs value={view} onChange={v => nav(v === 'all' ? '/draft/all-time' : `/draft/${cls.key}`)} options={[{ v: 'class', label: 'Class' }, { v: 'all', label: 'All time' }]} />
        </div>}>
        {view === 'class'
          ? <>{cls.madden} · every pick with a <Term k="draftDay">draft-day grade</Term> (ratings and dev the day he was picked) and a <Term k="liveGrade">grade now</Term> that leans on his stats as he plays, both against the picks around his slot.</>
          : <>Every class logged so far, from {d.classes[0].madden} {d.classes[0].year} on: the steals, the busts, who drafts best and what each round turns into.</>}
      </PageHead>
      {view === 'class' ? <ClassView key={cls.key} c={cls} keys={d.keys} players={players} /> : d.allTime && <AllTime a={d.allTime} players={players} />}
    </div>
  )
}

// ---------- ONE CLASS ----------
function ClassView({ c, keys, players }: { c: HistClass; keys: Record<string, string[]>; players: Map<string, Player> }) {
  const { teams } = useLeague()
  const [team, setTeam] = useState('')
  const [rnd, setRnd] = useState(0)
  const [grp, setGrp] = useState('')
  const [when, setWhen] = useState<'now' | 'day'>(c.games ? 'now' : 'day')
  const [sel, setSel] = useState<number | null>(null)
  const pt = (p: { uid?: string | null }) => (p.uid ? players.get(p.uid) : undefined)
  const mix = c.picks.reduce((s, p) => s + p.w, 0) / c.picks.length
  const byGain = [...c.picks].filter(p => p.ovr !== null && p.ovr0 !== null && p.grp).sort((a, b) => (b.ovr! - b.ovr0!) - (a.ovr! - a.ovr0!))
  const redraft = [...c.picks].sort((a, b) => a.redraft - b.redraft)
  const best = [...c.teams].sort((a, b) => (when === 'now' ? a.rank - b.rank : a.rank0 - b.rank0))
  const shown = c.picks.filter(p => (!team || p.team === team) && (!rnd || p.rnd === rnd) && (!grp || p.grp === grp))
  const picked = sel !== null ? c.picks.find(p => p.overall === sel) ?? null : null
  const stages = c.stages.map(stageLabel)
  const roundPath = [1, 2, 3, 4, 5, 6, 7].map(r => {
    const mine = c.picks.filter(p => p.rnd === r)
    return { id: String(r), label: `Round ${r}`, color: ROUND_COLORS[r - 1],
      values: stages.map((_, i) => { const v = mine.map(p => p.path[i]).filter((x): x is number => x !== null); return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length * 10) / 10 : null }) }
  })
  const zOf = (p: HistPick) => (when === 'now' ? p.z : p.z0) ?? 0
  return (
    <>
      <div className="summary">
        <div className="tile"><div className="label">{c.year} class</div><div className="v">{c.picks.length} picks</div>
          <div className="d">{c.games ? `${c.games.toLocaleString()} games played · grades ${Math.round(mix * 100)}% production` : 'No games yet: graded on ratings'}</div></div>
        <div className="tile"><div className="label">Best class {when === 'now' ? 'now' : 'on draft day'}</div>
          <div className="v" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={best[0].team} size={28} />{when === 'now' ? best[0].grade : best[0].grade0}</div>
          <div className="d">{best[0].team} · best pick {best[0].best}</div></div>
        <div className="tile"><div className="label">The No. 1 pick in a redraft</div><div className="v">{redraft[0].name}</div>
          <div className="d">went No. {redraft[0].overall} to the {redraft[0].team}</div></div>
        {byGain[0] && <div className="tile"><div className="label">Biggest riser</div><div className="v">{signed(byGain[0].ovr! - byGain[0].ovr0!, 0)} OVR</div>
          <div className="d">{byGain[0].name} · {byGain[0].ovr0} → {byGain[0].ovr}</div></div>}
      </div>

      <Card title="Class grades" sub={<>Each team’s picks added up, early rounds counting more, <Term k="classGrade">on a curve</Term>. Draft day → now.</>} className="section"
        right={<Tabs value={when} onChange={setWhen} options={[{ v: 'day', label: 'Draft day' }, { v: 'now', label: 'Now' }]} />}>
        <div className="draft-teams">
          {best.map(t => (
            <button key={t.team} className={`draft-team${team === t.team ? ' on' : ''}`} onClick={() => setTeam(team === t.team ? '' : t.team)} title={`Best pick ${t.best}${t.worst ? ` · worst early pick ${t.worst}` : ''}`}>
              <Logo team={t.team} size={22} /><span className="abbr">{teams.get(t.team)?.abbr ?? t.team}</span>
              <GradeChip g={t.grade0} dim={when === 'now'} /><span className="muted">→</span><GradeChip g={t.grade} dim={when === 'day'} />
            </button>
          ))}
        </div>
      </Card>

      <div className="grid g2 section">
        <Card title="Grade vs the slot" sub={when === 'now' ? 'How each pick is turning out against the picks around him. Above zero = beating the slot.' : 'How each pick looked on draft day against the picks around him.'}>
          <Scatter height={340} round xLabel="Overall pick" yLabel="Std devs vs the slot" yFmt={v => signed(v, 1)}
            points={c.picks.map(p => ({ id: String(p.overall), x: p.overall, y: zOf(p), color: teams.get(p.team)?.bright ?? 'var(--s1)', logo: pt(p)?.img ?? `/logos/${slug(p.team)}.png`, label: p.name, size: 14 }))}
            onPick={id => setSel(Number(id))}
            tip={pp => { const p = c.picks.find(x => String(x.overall) === pp.id)!; return <><div className="tip-title">Pick {p.overall} · {p.team}</div><TipRow label={`${p.name} (${p.pos})`} bold />
              <TipRow label="OVR" value={`${p.ovr0 ?? '—'} → ${p.ovr ?? 'gone'}`} /><TipRow label="Draft day" value={p.grade0} color={gradeColor(p.grade0)} /><TipRow label="Now" value={p.grade} color={gradeColor(p.grade)} />
              {p.line && <TipRow label={`${p.g} games`} value={p.line} />}</> }} />
        </Card>
        <Card title="How the rounds have grown" sub={`Average OVR by round, from draft day${stages.length > 2 ? ' through each season' : ''} to now`}>
          <LineChart height={340} x={stages} series={roundPath} yFmt={v => v.toFixed(0)} tipFmt={v => v.toFixed(1)} endLogos={false} />
        </Card>
      </div>

      {picked && <PickDetail p={picked} c={c} keys={keys} pl={pt(picked)} onClose={() => setSel(null)} />}

      <div className="grid g2 section">
        <Card title={<Term k="redraft">The redraft</Term>} sub="The first round if the class were picked again today">
          {redraft.slice(0, 12).map((p, i) => (
            <div key={p.overall} className="leader-row" style={{ cursor: 'pointer' }} onClick={() => setSel(p.overall)}>
              <span className="num" style={{ width: 22, textAlign: 'right', fontWeight: 700 }}>{i + 1}</span>
              <Avatar player={pt(p)} size={30} />
              <div className="who"><b>{p.name}</b><small>{p.pos} · went No. {p.overall} to the {p.team}{p.line ? ` · ${p.line}` : ''}</small></div>
              <span className={`v ${p.overall - (i + 1) > 0 ? 'good' : p.overall - (i + 1) < 0 ? 'bad' : ''}`}>{p.overall === i + 1 ? '=' : signed(p.overall - (i + 1), 0)}</span>
            </div>
          ))}
        </Card>
        <Card title="Biggest risers and fallers" sub="OVR now against draft day">
          {[...byGain.slice(0, 6), ...byGain.slice(-6).reverse()].map(p => (
            <div key={p.overall} className="leader-row" style={{ cursor: 'pointer' }} onClick={() => setSel(p.overall)}>
              <Avatar player={pt(p)} size={30} />
              <div className="who"><b>{p.name}</b><small>{p.pos} · {p.team} · pick {p.overall}</small></div>
              <Spark values={p.path.filter((x): x is number => x !== null)} color={p.ovr! >= p.ovr0! ? 'var(--good)' : 'var(--bad)'} />
              <span className={`v ${p.ovr! >= p.ovr0! ? 'good' : 'bad'}`}>{p.ovr0} → {p.ovr}</span>
            </div>
          ))}
        </Card>
      </div>

      <Card title="Every pick" className="section" flush sub="Tap a player’s progress line for his ratings from draft day to now"
        right={<div className="controls" style={{ margin: 0 }}>
          <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team"><option value="">Every team</option>{c.teams.map(t => t.team).sort().map(t => <option key={t}>{t}</option>)}</select>
          <select className="select" value={rnd} onChange={e => setRnd(Number(e.target.value))} aria-label="Round"><option value={0}>Every round</option>{[1, 2, 3, 4, 5, 6, 7].map(r => <option key={r} value={r}>Round {r}</option>)}</select>
          <select className="select" value={grp} onChange={e => setGrp(e.target.value)} aria-label="Position"><option value="">Every position</option>{Object.keys(keys).map(g => <option key={g}>{g}</option>)}</select>
        </div>}>
        <SortTable rows={shown} rowKey={p => p.overall} initial="overall" initialDesc={false} limit={40} rowClass={p => (p.overall === sel ? 'hl' : '')} cols={[
          { key: 'overall', label: 'Pick', value: p => p.overall, render: p => <span className="num">{p.rnd}.{String(p.pick).padStart(2, '0')} <small className="muted">#{p.overall}</small></span>, desc: false },
          { key: 'team', label: 'Team', value: p => p.team, render: p => <TeamTag team={p.team} abbr size={20} /> },
          { key: 'name', label: 'Player', value: p => p.name, render: p => p.uid ? <Link to={playerHref(p)} className="team-tag"><Avatar player={pt(p)} size={24} /><span>{p.name}</span></Link> : p.name },
          { key: 'pos', label: 'Pos', value: p => p.pos },
          { key: 'ovr', label: 'OVR', value: p => p.ovr ?? -1, align: 'r', render: p => p.ovr === null ? <span className="muted">{p.ovr0} · gone</span>
            : <span>{p.ovr} {p.ovr0 !== null && p.ovr !== p.ovr0 && <small className={p.ovr > p.ovr0 ? 'good' : 'bad'}>{signed(p.ovr - p.ovr0, 0)}</small>}</span> },
          { key: 'path', label: 'Progress', sort: false, render: p => (
            <button className="spark-btn" onClick={() => setSel(sel === p.overall ? null : p.overall)} aria-label={`${p.name}: ratings from draft day to now`}>
              <Spark values={p.path.filter((x): x is number => x !== null)} width={70} height={22} color={(p.ovr ?? 0) >= (p.ovr0 ?? 0) ? 'var(--good)' : 'var(--bad)'} />
            </button>) },
          { key: 'dev', label: 'Dev', value: p => ['Normal', 'Star', 'Superstar', 'X-Factor'].indexOf(p.dev ?? p.dev0), render: p => <DevPill dev={p.dev ?? p.dev0} /> },
          { key: 'g', label: 'Games', value: p => p.g, align: 'r' },
          { key: 'line', label: 'Production', sort: false, render: p => <small className="muted">{p.line ?? '—'}</small> },
          { key: 'grade0', label: <Term k="draftDay">Day</Term>, value: p => -gradeRank(p.grade0), render: p => <GradeChip g={p.grade0} />, align: 'c' },
          { key: 'grade', label: <Term k="liveGrade">Now</Term>, value: p => -gradeRank(p.grade), render: p => <GradeChip g={p.grade} />, align: 'c' },
          { key: 'tier', label: <Term k="draftTier">Tier</Term>, value: p => p.live ?? -1, render: p => p.tier ? <span className={`tier-pill t-${p.tier.split(' ')[0].toLowerCase()}`}>{p.tier}</span> : <span className="muted">—</span> },
          { key: 'redraft', label: 'Redraft', value: p => p.redraft, align: 'r', desc: false, render: p => <span>{p.redraft} <small className={p.overall > p.redraft ? 'good' : p.overall < p.redraft ? 'bad' : 'muted'}>{p.overall === p.redraft ? '=' : signed(p.overall - p.redraft, 0)}</small></span> },
          { key: 'now', label: 'Now with', value: p => p.now ?? p.status, render: p => p.status === 'Gone' ? <span className="muted">Out of the league</span> : p.status === 'FA' ? <span className="muted">Free agent</span>
            : p.now && p.now !== p.team ? <TeamTag team={p.now} abbr size={18} /> : <span className="muted">—</span> },
        ]} />
      </Card>
    </>
  )
}

/** One pick, draft day to now: OVR at every stage, his key ratings then and now, production and the grade mix. */
function PickDetail({ p, c, keys, pl, onClose }: { p: HistPick; c: HistClass; keys: Record<string, string[]>; pl?: Player; onClose: () => void }) {
  const names = p.grp ? keys[p.grp] ?? [] : []
  const stages = c.stages.map(stageLabel)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [p.overall])
  return (
    <div ref={ref} style={{ scrollMarginTop: 90 }}>
    <Card className="section fade-in" title={<span className="team-tag" style={{ gap: 10 }}><Avatar player={pl} size={40} />
      <span>{p.uid ? <Link to={playerHref(p)}>{p.name}</Link> : p.name}<small className="muted" style={{ display: 'block', fontSize: 13, fontWeight: 500 }}>
        {p.pos} · round {p.rnd}, pick {p.pick} (No. {p.overall}) by the {p.team}{p.status === 'Gone' ? ' · out of the league' : p.status === 'FA' ? ' · free agent' : p.now && p.now !== p.team ? ` · now with the ${p.now}` : ''}</small></span></span>}
      right={<button className="select" style={{ cursor: 'pointer' }} onClick={onClose}>Close</button>}>
      <div className="pick-detail">
        <div>
          <div className="label">OVR, draft day to now</div>
          <div className="ovr-path">
            {stages.map((s, i) => (
              <div key={s} className="step"><small className="muted">{s}</small><b>{p.path[i] ?? '—'}</b></div>
            ))}
          </div>
          <div className="label" style={{ marginTop: 14 }}>Grades</div>
          <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
            <span>Draft day <GradeChip g={p.grade0} /></span>
            <span>Now <GradeChip g={p.grade} /></span>
            {p.tier && <span className={`tier-pill t-${p.tier.split(' ')[0].toLowerCase()}`}>{p.tier}</span>}
            <span className="muted">Redraft No. {p.redraft}</span>
          </div>
          <div className="muted" style={{ fontSize: 13, marginTop: 8 }}>
            {p.g ? <>{p.g} games · {p.line}. Production in the {p.prod !== null ? ordinal(p.prod) : '—'} percentile at his position, rating in the {ordinal(p.rate ?? 0)}: the grade is {Math.round(p.w * 100)}% production.</>
              : p.status === 'Gone' ? 'No longer on a roster.' : <>No games yet: graded on his rating ({ordinal(p.rate ?? 0)} percentile at his position).</>}
          </div>
          <div className="muted" style={{ fontSize: 13, marginTop: 4 }}>Drafted at {p.age0 ?? '—'} · dev {p.dev0}{p.dev && p.dev !== p.dev0 ? ` → ${p.dev}` : ''}</div>
        </div>
        <div>
          <div className="label">{p.r0 ? `Key ratings: ${c.ratings ? 'draft day' : stageLabel(c.base ?? '').toLowerCase()} → now` : 'Key ratings now'}</div>
          {!c.ratings && <div className="muted" style={{ fontSize: 12.5, margin: '4px 0 6px' }}>Only overall, dev and age were logged for the {c.year} class on draft day{p.r0 ? `, so this starts from ${stageLabel(c.base ?? '').toLowerCase()}` : ''}. Every class from here on keeps every rating from the day he’s drafted.</div>}
          {p.r ? (
            <div className="rating-deltas">
              {names.map((n, i) => {
                const now = p.r![i], then = p.r0?.[i] ?? null
                const delta = now !== null && then !== null ? now - then : null
                return (
                  <div key={n} className="rd">
                    <span className="k" title={n}>{SHORT[n] ?? n}</span>
                    <span className="bar"><span style={{ width: `${now ?? 0}%` }} />{then !== null && <i style={{ left: `${then}%` }} />}</span>
                    <b>{now ?? '—'}</b>
                    <small className={delta ? (delta > 0 ? 'good' : 'bad') : 'muted'}>{delta === null ? '' : delta === 0 ? '=' : signed(delta, 0)}</small>
                  </div>
                )
              })}
            </div>
          ) : <div className="muted">No current ratings (not on a roster).</div>}
        </div>
      </div>
    </Card>
    </div>
  )
}

// ---------- ALL TIME ----------
function LiteRow({ p, pl, right }: { p: HistLite; pl?: Player; right: ReactNode }) {
  return (
    <div className="leader-row">
      <Avatar player={pl} size={32} />
      <div className="who">
        {p.uid ? <Link to={playerHref(p)}><b>{p.name}</b></Link> : <b>{p.name}</b>}
        <small style={{ display: 'block' }}>{p.pos} · {p.year} round {p.rnd}, No. {p.overall} · {p.team}</small>
        {p.line && <small className="muted" style={{ display: 'block' }}>{p.line}</small>}
      </div>
      {right}
    </div>
  )
}

function AllTime({ a, players }: { a: NonNullable<DraftsFile['allTime']>; players: Map<string, Player> }) {
  const { teams } = useLeague()
  const pt = (p: { uid?: string | null }) => (p.uid ? players.get(p.uid) : undefined)
  return (
    <>
      <div className="grid g2 section">
        <Card title="The biggest steals" sub="Day-2 and later picks beating their slot by the most (half a season of games or more)">
          {a.steals.map(p => <LiteRow key={`${p.year}-${p.overall}`} p={p} pl={pt(p)} right={<span className="v" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><GradeChip g={p.grade} />{p.tier}</span>} />)}
        </Card>
        <Card title="The biggest busts" sub="First- and second-rounders furthest below their slot">
          {a.busts.map(p => <LiteRow key={`${p.year}-${p.overall}`} p={p} pl={pt(p)} right={<span className="v" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><GradeChip g={p.grade} />{p.ovr ?? 'gone'}</span>} />)}
        </Card>
      </div>

      <div className="grid g2 section">
        <Card title="What each round turns into" sub="Share of picks who became starters or better, and stars">
          <Columns height={230} yFmt={v => `${v.toFixed(0)}%`}
            cols={a.rounds.map(r => ({ key: String(r.rnd), label: `Rd ${r.rnd}`, value: r.hit, color: ROUND_COLORS[r.rnd - 1] }))}
            tip={col => { const r = a.rounds.find(x => String(x.rnd) === col.key)!; return <><div className="tip-title">Round {r.rnd}</div><TipRow label="Picks" value={r.picks} />
              <TipRow label="Starter or better" value={`${r.hit}%`} bold /><TipRow label="Stars" value={`${r.star}%`} /><TipRow label="OVR" value={`${r.ovr0} → ${r.ovr}`} /><TipRow label="Out of the league" value={`${r.gone}%`} /></> }} />
        </Card>
        <Card title="Biggest OVR gains" sub="Draft day to now, every class">
          {a.risers.map(p => <LiteRow key={`${p.year}-${p.overall}`} p={p} pl={pt(p)} right={<span className="v good">{p.ovr0} → {p.ovr} ({signed(p.gain ?? 0, 0)})</span>} />)}
        </Card>
      </div>

      <Card title="Who drafts best" sub="Every pick a team has made, on how it’s turning out against its slot" className="section" flush>
        <SortTable rows={a.teams} rowKey={t => t.team} initial="z" rank cols={[
          { key: 'team', label: 'Team', value: t => t.team, render: t => <TeamTag team={teams.get(t.team) ?? t.team} size={22} /> },
          { key: 'z', label: 'Value vs slot', value: t => t.z, align: 'r', render: t => <b className={t.z >= 0 ? 'good' : 'bad'}>{signed(t.z, 2)}</b> },
          { key: 'picks', label: 'Picks', value: t => t.picks, align: 'r' },
          { key: 'hits', label: 'Starters+', value: t => t.hits, align: 'r' },
          { key: 'hit', label: 'Hit rate', value: t => t.hit, align: 'r', render: t => `${t.hit}%` },
          { key: 'stars', label: 'Stars', value: t => t.stars, align: 'r' },
          { key: 'gain', label: 'Avg OVR gain', value: t => t.gain, align: 'r', render: t => t.gain === null ? '—' : signed(t.gain) },
        ]} />
      </Card>
    </>
  )
}
