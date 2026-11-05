import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { sf, useFiles, useSeason, type Kind, type Player, type Stats } from '../lib/data'
import { playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { seasonLines, v, type Line } from '../lib/stats'
import { A, MIN_SHARE, advCtx, qualifier, type AdvCtx } from '../lib/advanced'
import { Avatar, Card, Loading, Logo, PageHead, PlayerTag, Tabs, slug } from '../components/ui'
import { Scatter, TipRow, type SPoint } from '../components/charts'
import { Term } from '../components/Term'

type Tab = 'qb' | 'rb' | 'wr' | 'def'
type P = { id: number; l: Line; p: Player | undefined }

// The weekly boards as interactive charts (graphics/qb_boards.py, rb_boards.py, receiver_boards.py,
// defense_boards.py): same numbers, same qualifying rule (20% of the leader's volume).
export default function Advanced() {
  const { season } = useSeason()
  const { league } = useLeague()
  const f = useFiles<{ players: Player[]; stats: Stats }>({ players: sf(season, 'players'), stats: sf(season, 'stats') })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  const ctx = useMemo(() => advCtx(f?.stats ?? null, lines), [f, lines])
  const [tab, setTab] = useState<Tab>('qb')
  if (!f) return <Loading />
  const pool = (kind: Kind, pos?: string[]): P[] => {
    const ok = qualifier(lines, kind)
    return [...lines.entries()].filter(([id, l]) => ok(l) && (!pos || pos.includes(players.get(id)?.pos ?? '')))
      .map(([id, l]) => ({ id, l, p: players.get(id) }))
  }
  return (
    <div>
      <PageHead eyebrow={`${league.year} season · through week ${league.week}`} title="Advanced stats"
        right={<Tabs value={tab} onChange={setTab} options={[{ v: 'qb', label: 'Quarterbacks' }, { v: 'rb', label: 'Running backs' }, { v: 'wr', label: 'Receivers' }, { v: 'def', label: 'Defense & kicking' }]} />}>
        The weekly boards, interactive. Rate stats only count players with {MIN_SHARE * 100}% of the leader’s volume. Click a player to open his page.
      </PageHead>
      {tab === 'qb' && <QB pool={pool('passing', ['QB'])} ctx={ctx} />}
      {tab === 'rb' && <RB pool={pool('rushing', ['HB', 'FB'])} />}
      {tab === 'wr' && <WR pool={pool('receiving')} all={[...lines.entries()].map(([id, l]) => ({ id, l, p: players.get(id) }))} ctx={ctx} />}
      {tab === 'def' && <Def lines={lines} players={players} pool={pool} />}
    </div>
  )
}

// ---------- PIECES ----------
function PScatter({ pool, x, y, xLabel, yLabel, xFmt, yFmt, quadrants, tip }: {
  pool: P[]; x: (l: Line, q: P) => number; y: (l: Line, q: P) => number; xLabel: string; yLabel: string
  xFmt?: (v: number) => string; yFmt?: (v: number) => string; quadrants?: [string, string, string, string]; tip?: (p: P) => ReactNode
}) {
  const { teams } = useLeague()
  const nav = useNavigate()
  if (pool.length < 3) return <div className="empty">Not enough qualified players yet.</div>
  const pts: SPoint[] = pool.map(q => ({ id: String(q.id), x: x(q.l, q), y: y(q.l, q), color: teams.get(q.p?.team ?? '')?.bright ?? 'var(--s1)',
    logo: q.p?.img ?? `/logos/${slug(q.p?.team ?? '')}.png`, label: q.p?.name ?? '', size: 24 }))
  return (
    <Scatter round points={pts} xLabel={xLabel} yLabel={yLabel} xFmt={xFmt} yFmt={yFmt} quadrants={quadrants} height={400}
      onPick={id => nav(`/players/${id}`)}
      tip={sp => {
        const q = pool.find(z => String(z.id) === sp.id)!
        return <><div className="tip-title">{q.p?.name} · {q.p?.team}</div><TipRow label={xLabel} value={xFmt ? xFmt(sp.x) : sp.x.toFixed(1)} /><TipRow label={yLabel} value={yFmt ? yFmt(sp.y) : sp.y.toFixed(1)} />{tip?.(q)}</>
      }} />
  )
}

function Ranked({ title, sub, pool, value, fmt, n = 10, asc, extra, color = 'var(--s1)', diverge }: {
  title: ReactNode; sub?: ReactNode; pool: P[]; value: (l: Line) => number; fmt: (x: number) => string; n?: number; asc?: boolean
  extra?: (q: P) => string; color?: string; diverge?: boolean
}) {
  const rows = pool.map(q => ({ q, x: value(q.l) })).filter(r => Number.isFinite(r.x) && (diverge || r.x !== 0 || asc))
    .sort((a, b) => (asc ? a.x - b.x : b.x - a.x)).slice(0, n)
  const max = Math.max(...rows.map(r => Math.abs(r.x)), 1e-6)
  return (
    <Card title={title} sub={sub}>
      {rows.map((r, i) => (
        <div key={r.q.id} style={{ display: 'grid', gridTemplateColumns: '18px minmax(0, 1.2fr) minmax(60px, 1fr) 62px', gap: 10, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border)' }}>
          <span className="label">{i + 1}</span>
          <PlayerTag player={r.q.p} size={28} sub={extra ? extra(r.q) : undefined} />
          <span style={{ height: 8, borderRadius: 4, background: 'var(--surface-3)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${(Math.abs(r.x) / max) * 100}%`, borderRadius: 4, background: diverge ? (r.x >= 0 ? 'var(--win)' : 'var(--loss)') : color }} />
          </span>
          <b className="num" style={{ textAlign: 'right' }}>{fmt(r.x)}</b>
        </div>
      ))}
      {!rows.length && <div className="empty">Nobody qualifies yet.</div>}
    </Card>
  )
}

const f1 = (x: number) => x.toFixed(1)
const pc = (x: number) => `${x.toFixed(1)}%`
const n0 = (x: number) => Math.round(x).toLocaleString()

// ---------- TABS ----------
function QB({ pool, ctx }: { pool: P[]; ctx: AdvCtx }) {
  return (
    <>
      <div className="grid g2">
        <Card title="Efficiency" sub="Yards per attempt vs touchdown rate · up and right is best">
          <PScatter pool={pool} x={A.ypa} y={A.tdPct} xLabel="Yards per attempt" yLabel="TD %" xFmt={f1} yFmt={pc}
            quadrants={['Elite', 'Red-zone finishers', 'Struggling', 'Between the 20s']} />
        </Card>
        <Card title="Gunslingers vs game managers" sub="Interception rate vs touchdown rate">
          <PScatter pool={pool} x={A.intPct} y={A.tdPct} xLabel="INT %" yLabel="TD %" xFmt={pc} yFmt={pc}
            quadrants={['Gunslingers', 'Surgeons', 'Game managers', 'Turnover machines']} />
        </Card>
        <Card title="Accuracy vs aggression" sub="Completion % vs yards per attempt">
          <PScatter pool={pool} x={A.cmpPct} y={A.ypa} xLabel="Completion %" yLabel="Yards per attempt" xFmt={pc} yFmt={f1}
            quadrants={['Accurate and aggressive', 'Boom or bust', 'Struggling', 'Dink and dunk']} />
        </Card>
        <Card title="Dual threats" sub="Passing vs rushing yards per game">
          <PScatter pool={pool} x={l => v(l.passing, 'yds') / Math.max(1, v(l.passing, 'g'))} y={l => v(l.rushing, 'yds') / Math.max(1, v(l.passing, 'g'))}
            xLabel="Pass yds / game" yLabel="Rush yds / game" xFmt={n0} yFmt={n0} quadrants={['Dual threats', 'Scramblers', 'Game managers', 'Pocket passers']} />
        </Card>
      </div>
      <div className="grid g3 section">
        <Ranked title={<Term k="airYds">Air yards</Term>} sub="Pass yards minus his team’s YAC rate" pool={pool} value={l => A.airYds(l, ctx)} fmt={n0}
          extra={q => `${A.airPerAtt(q.l, ctx).toFixed(1)} per attempt`} />
        <Ranked title="Deepest passers" sub="Air yards per attempt" pool={pool} value={l => A.airPerAtt(l, ctx)} fmt={f1} color="var(--s2)" />
        <Ranked title="Leaned on YAC" sub="Share of his yards made after the catch" pool={pool} value={l => 100 - (100 * A.airYds(l, ctx)) / Math.max(1, v(l.passing, 'yds'))} fmt={pc} color="var(--s3)" />
        <Ranked title={<Term k="sackPct">Sack magnets</Term>} sub="Highest sack rate" pool={pool} value={A.sackPct} fmt={pc} color="var(--loss)" extra={q => `${v(q.l.passing, 'sk')} sacks`} />
        <Ranked title="Hardest to sack" sub="Lowest sack rate" pool={pool} value={A.sackPct} fmt={pc} asc color="var(--win)" extra={q => `${v(q.l.passing, 'sk')} sacks`} />
        <Ranked title={<Term k="aya">Adjusted yards per attempt</Term>} pool={pool} value={A.aya} fmt={f1} />
      </div>
    </>
  )
}

function RB({ pool }: { pool: P[] }) {
  return (
    <>
      <div className="grid g2">
        <Card title="Efficiency" sub="Yards per carry vs yards after contact per carry">
          <PScatter pool={pool} x={A.ypc} y={A.yacPerAtt} xLabel="Yards per carry" yLabel="YAC / carry" xFmt={f1} yFmt={f1}
            quadrants={['Complete backs', 'Grinders', 'Stuck', 'Running behind a great line']}
            tip={q => <TipRow label="Broken tackles" value={v(q.l.rushing, 'btk')} />} />
        </Card>
        <Card title="Workhorse vs efficiency" sub="Carries per game vs yards per carry">
          <PScatter pool={pool} x={A.carPerG} y={A.ypc} xLabel="Carries / game" yLabel="Yards per carry" xFmt={f1} yFmt={f1}
            quadrants={['Workhorse stars', 'Change of pace', 'Spot duty', 'Volume grinders']} />
        </Card>
        <Card title="Backs as receivers" sub="Rushing vs receiving yards per game">
          <PScatter pool={pool} x={l => v(l.rushing, 'yds') / Math.max(1, v(l.rushing, 'g'))} y={l => v(l.receiving, 'yds') / Math.max(1, v(l.rushing, 'g'))}
            xLabel="Rush yds / game" yLabel="Rec yds / game" xFmt={n0} yFmt={n0} quadrants={['Do-it-all', 'Third-down backs', 'Rotational', 'Pure runners']} />
        </Card>
        <Ranked title="Broken-tackle kings" pool={pool} value={l => v(l.rushing, 'btk')} fmt={n0} extra={q => `${A.btkPer100(q.l).toFixed(1)} per 100 carries`} />
      </div>
      <div className="grid g3 section">
        <Ranked title="Big plays" sub="20+ yard runs per 100 carries" pool={pool} value={A.bigPer100} fmt={f1} color="var(--s4)" extra={q => `${v(q.l.rushing, 'x20')} runs of 20+`} />
        <Ranked title="Fumble trouble" sub="Fumbles per 100 touches" pool={pool} value={A.fumPer100} fmt={x => x.toFixed(2)} color="var(--loss)" extra={q => `${v(q.l.rushing, 'fum')} fumbles`} />
        <Ranked title="Sure hands" sub="Fewest fumbles per 100 touches" pool={pool} value={A.fumPer100} fmt={x => x.toFixed(2)} asc color="var(--win)" extra={q => `${A.touches(q.l)} touches`} />
        <Ranked title={<Term k="yacRush">After contact</Term>} sub="Yards after contact per carry" pool={pool} value={A.yacPerAtt} fmt={f1} />
        <Ranked title={<Term k="ybc">Before contact</Term>} sub="The blocking: yards before contact per carry" pool={pool} value={A.ybcPerAtt} fmt={f1} color="var(--s3)" />
        <Ranked title="Touchdowns" sub="Rushing + receiving" pool={pool} value={A.tds} fmt={n0} color="var(--s2)" />
      </div>
    </>
  )
}

function WR({ pool, all, ctx }: { pool: P[]; all: P[]; ctx: AdvCtx }) {
  const { league } = useLeague()
  const scorers = all.filter(q => A.tds(q.l) >= 3 || A.expTds(q.l, ctx) >= 3)
  const fantasy = all.filter(q => A.ppr(q.l) >= 60)
  // one-man offense: each team's biggest share
  const best = new Map<string, P>()
  for (const q of all) {
    const t = q.p?.team; if (!t) continue
    const cur = best.get(t)
    if (!cur || A.teamShare(q.l, ctx) > A.teamShare(cur.l, ctx)) best.set(t, q)
  }
  const oneMan = league.teams.map(t => best.get(t.name)).filter((q): q is P => !!q)
  return (
    <>
      <div className="grid g2">
        <Card title="Receiver efficiency" sub="Catches vs yards per catch">
          <PScatter pool={pool} x={l => v(l.receiving, 'rec')} y={A.ypr} xLabel="Catches" yLabel="Yards per catch" xFmt={n0} yFmt={f1}
            quadrants={['Alphas', 'Deep threats', 'Depth', 'Chain movers']} tip={q => <TipRow label="YAC / catch" value={A.yacPerRec(q.l).toFixed(1)} />} />
        </Card>
        <Card title={<Term k="tdLuck">Touchdown luck</Term>} sub="Expected TDs from his yards vs actual · above the diagonal = more than expected">
          <PScatter pool={scorers} x={l => A.expTds(l, ctx)} y={A.tds} xLabel="Expected TDs" yLabel="Actual TDs" xFmt={f1} yFmt={n0}
            tip={q => <TipRow label="TDs vs expected" value={(A.tdLuck(q.l, ctx) > 0 ? '+' : '') + A.tdLuck(q.l, ctx).toFixed(1)} />} />
        </Card>
      </div>
      <div className="grid g3 section">
        <Ranked title="YAC monsters" sub="Yards after the catch" pool={pool} value={l => v(l.receiving, 'yac')} fmt={n0} extra={q => `${A.yacShare(q.l).toFixed(0)}% of his yards`} />
        <Ranked title="Made it himself" sub="Share of his yards after the catch" pool={pool} value={A.yacShare} fmt={pc} color="var(--s3)" />
        <Ranked title="Stone hands" sub="Highest drop rate" pool={pool} value={A.dropPct} fmt={pc} color="var(--loss)" extra={q => `${v(q.l.receiving, 'drp')} drops`} />
        <Ranked title="Glue" sub="Lowest drop rate" pool={pool} value={A.dropPct} fmt={pc} asc color="var(--win)" extra={q => `${v(q.l.receiving, 'rec')} catches`} />
        <Ranked title={<Term k="targets">Catch rate</Term>} pool={pool} value={A.catchPct} fmt={pc} extra={q => `${v(q.l.receiving, 'rec')} of ${v(q.l.receiving, 'tgt')}`} />
        <Ranked title="Yards per target" pool={pool} value={A.ypt} fmt={f1} color="var(--s2)" />
        <Ranked title={<Term k="tdLuck">Due to cool off</Term>} sub="Most TDs over expected" pool={scorers} value={l => A.tdLuck(l, ctx)} fmt={x => `+${x.toFixed(1)}`} diverge n={8} />
        <Ranked title={<Term k="tdLuck">Due for more</Term>} sub="Most TDs under expected" pool={scorers.filter(q => A.tdLuck(q.l, ctx) < 0)} value={l => A.tdLuck(l, ctx)} fmt={f1} asc diverge n={8} />
        <Ranked title={<Term k="tdDependency">TD dependency</Term>} sub="Share of fantasy points from touchdowns" pool={fantasy} value={A.tdDependency} fmt={pc} color="var(--s4)" n={8} />
      </div>
      <Card title={<Term k="teamShare">One-man offense</Term>} sub="Every team’s biggest share of its rushing + receiving yards" className="section">
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '2px 18px' }}>
          {[...oneMan].sort((a, b) => A.teamShare(b.l, ctx) - A.teamShare(a.l, ctx)).map(q => (
            <div key={q.id} style={{ display: 'grid', gridTemplateColumns: '24px minmax(0, 1fr) 70px 48px', gap: 8, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border)' }}>
              <Logo team={q.p?.team ?? ''} size={22} />
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}><Avatar player={q.p} size={22} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{q.p?.name}</span></span>
              <span style={{ height: 8, borderRadius: 4, background: 'var(--surface-3)', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${A.teamShare(q.l, ctx)}%`, background: 'var(--s1)', borderRadius: 4 }} /></span>
              <b className="num" style={{ textAlign: 'right' }}>{A.teamShare(q.l, ctx).toFixed(0)}%</b>
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}

function Def({ lines, players, pool }: { lines: Map<number, Line>; players: Map<number, Player>; pool: (k: Kind, pos?: string[]) => P[] }) {
  const all = [...lines.entries()].filter(([, l]) => l.defense).map(([id, l]) => ({ id, l, p: players.get(id) }))
  const kickers = pool('kicking')
  const punters = pool('punting')
  // overachievers: PPR per game vs OVR, offense only
  const off = [...lines.entries()].map(([id, l]) => ({ id, l, p: players.get(id) })).filter(q => ['QB', 'HB', 'WR', 'TE'].includes(q.p?.pos ?? '') && A.games(q.l) >= 3)
    .sort((a, b) => A.ppr(b.l) - A.ppr(a.l)).slice(0, 72)
  return (
    <>
      <div className="grid g3">
        <Ranked title="Sacks" pool={all} value={l => v(l.defense, 'sk')} fmt={x => (Number.isInteger(x) ? String(x) : x.toFixed(1))} color="var(--s2)" />
        <Ranked title="Interceptions" pool={all} value={l => v(l.defense, 'int')} fmt={n0} extra={q => `${v(q.l.defense, 'pd')} PD`} />
        <Ranked title="Tackles" pool={all} value={l => v(l.defense, 'tkl')} fmt={n0} color="var(--s3)" />
        <Ranked title="Forced fumbles" pool={all} value={l => v(l.defense, 'ff')} fmt={n0} color="var(--s4)" />
        <Ranked title={<Term k="splash">Splash plays</Term>} pool={all} value={A.splash} fmt={f1} color="var(--s5)" />
        <Ranked title="Ball skills" sub="Interceptions + passes defended" pool={all} value={A.ballSkills} fmt={n0} color="var(--s7)" />
      </div>
      <div className="grid g2 section">
        <Card title="Kickers" sub="Field goal % vs attempts">
          <PScatter pool={kickers} x={l => v(l.kicking, 'fga')} y={A.fgPct} xLabel="FG attempts" yLabel="FG %" xFmt={n0} yFmt={pc}
            tip={q => <><TipRow label="50+" value={`${v(q.l.kicking, 'f50m')}/${v(q.l.kicking, 'f50a')}`} /><TipRow label="Long" value={v(q.l.kicking, 'lng')} /><TipRow label="Touchback %" value={pc(A.tbPct(q.l))} /></>} />
        </Card>
        <Card title="Punters" sub="Gross vs net average">
          <PScatter pool={punters} x={A.puntAvg} y={A.puntNet} xLabel="Gross average" yLabel="Net average" xFmt={f1} yFmt={f1}
            tip={q => <TipRow label="Inside the 20" value={pc(A.in20Pct(q.l))} />} />
        </Card>
        <Card title="Overachievers" sub="The top 72 fantasy scorers: PPR per game vs OVR. Above the pack = playing above his rating">
          <PScatter pool={off} x={(_l, q) => q.p?.ovr ?? 0} y={A.pprPerG} xLabel="OVR" yLabel="PPR / game" xFmt={n0} yFmt={f1} />
        </Card>
      </div>
    </>
  )
}
