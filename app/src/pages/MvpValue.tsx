import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { sf, useFiles, useSeason, type AwardsFile, type Player, type Table, type ValueRow } from '../lib/data'
import { playerMap, recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { pct, signed } from '../lib/format'
import { weeklyProduction, weeksPlayed } from '../lib/value'
import { Avatar, Card, Loading, Logo, PageHead, PlayerTag, SortTable, Tabs, TeamTag } from '../components/ui'
import { LineChart, Scatter, TipRow } from '../components/charts'
import { Term } from '../components/Term'

const FACTORS = [
  { key: 'standout', label: 'Stats that stand out', color: 'var(--s1)' },
  { key: 'value', label: 'Value to his team', color: 'var(--s3)' },
  { key: 'record', label: 'Team record', color: 'var(--s2)' },
  { key: 'qb', label: 'QB bonus', color: 'var(--s7)' },
  { key: 'rookie', label: 'Rookie bump', color: 'var(--s4)' },
] as const
const PALETTE = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s7)']
const GROUP_COLOR: Record<string, string> = { QB: 'var(--s1)', RB: 'var(--s2)', WR: 'var(--s3)', TE: 'var(--s7)' }

type Logs = Record<string, Table>

/** Diverging stacked bar of one candidate's MVP case (logit points). */
function CaseBar({ parts, min, max }: { parts: { key: string; label: string; color: string; v: number }[]; min: number; max: number }) {
  const [hover, setHover] = useState<string | null>(null)
  const span = max - min || 1
  const zero = (-min / span) * 100
  let pos = zero, neg = zero
  return (
    <div style={{ position: 'relative', height: 22 }}>
      <div style={{ position: 'absolute', left: `${zero}%`, top: -3, bottom: -3, width: 1, background: 'var(--axis)' }} />
      {parts.map(p => {
        const w = (Math.abs(p.v) / span) * 100
        if (w < 0.05) return null
        const left = p.v >= 0 ? pos : neg - w
        if (p.v >= 0) pos += w; else neg -= w
        return (
          <div key={p.key} onPointerEnter={() => setHover(p.key)} onPointerLeave={() => setHover(null)}
            style={{ position: 'absolute', left: `${left}%`, width: `calc(${w}% - 2px)`, top: 0, bottom: 0, background: p.color, borderRadius: 4,
              opacity: hover && hover !== p.key ? 0.5 : 1, cursor: 'default' }} title={`${p.label}: ${signed(p.v, 2)}`} />
        )
      })}
      {hover && (() => {
        const p = parts.find(x => x.key === hover)!
        return <div className="tip" style={{ left: `${Math.min(70, zero)}%`, top: 26 }}><TipRow color={p.color} label={p.label} value={signed(p.v, 2)} bold /></div>
      })()}
    </div>
  )
}

export default function MvpValue() {
  const { season } = useSeason()
  const { league, recs } = useLeague()
  const nav = useNavigate()
  const f = useFiles<{ value: ValueRow[] | null; players: Player[]; awards: AwardsFile | null; logs: Logs }>({
    value: sf(season, 'value'), players: sf(season, 'players'), awards: sf(season, 'awards'), logs: sf(season, 'gamelogs'),
  })
  const [groups, setGroups] = useState<string[]>(['QB', 'RB', 'WR', 'TE'])
  const [raceMetric, setRaceMetric] = useState<'value' | 'prod'>('value')
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const weekly = useMemo(() => weeklyProduction(f?.logs ?? null), [f])
  if (!f) return <Loading />
  const vals = f.value ?? []
  if (!vals.length) return <div><PageHead title="MVP value" /><div className="empty">No stats for this season yet.</div></div>

  const byId = new Map(vals.map(v => [v.id, v]))
  const odds = f.awards?.now?.races.find(r => r.key === 'MVP')?.odds ?? []
  const cases = f.awards?.now?.mvpCase ?? {}
  const caseRows = odds.slice(0, 12).filter(o => cases[o.id]).map(o => ({ o, c: cases[o.id], p: players.get(Number(o.id)) }))
  const sums = caseRows.map(r => FACTORS.map(k => r.c[k.key] ?? 0))
  const cMin = Math.min(0, ...sums.map(s => s.filter(x => x < 0).reduce((a, b) => a + b, 0)))
  const cMax = Math.max(1, ...sums.map(s => s.filter(x => x > 0).reduce((a, b) => a + b, 0)))

  const winPct = (team: string) => recs.get(team)?.pct ?? 0
  const top = [...vals].filter(v => v.g >= 3).sort((a, b) => b.value - a.value)
  const scatterPts = top.filter(v => groups.includes(v.group)).slice(0, 40)
  const labelled = new Set(scatterPts.slice(0, 6).map(v => v.id))

  // The value race: cumulative value over replacement, week by week, for today's top six.
  const weeks = league.statWeeks
  const race = top.slice(0, 6).map((v, i) => {
    const rate = v.repl / Math.max(1, v.g)
    let acc = 0
    const m = weekly.get(v.id)
    return {
      id: String(v.id), label: players.get(v.id)?.name ?? String(v.id), color: PALETTE[i],
      values: weeks.map(w => { const pr = m?.get(w); if (pr !== undefined) acc += raceMetric === 'value' ? pr - rate : pr; return acc }),
    }
  })

  // On / off: his team's record in weeks he had a stat line vs weeks he didn't.
  const onOff = top.slice(0, 15).map(v => {
    const played = weeksPlayed(f.logs, v.id)
    const games = (recs.get(v.team)?.games ?? []).filter(g => !g.playoff)
    const on = games.filter(g => played.has(g.week)), off = games.filter(g => !played.has(g.week))
    const rec = (gs: typeof games) => ({ w: gs.filter(g => g.res === 'W').length, l: gs.filter(g => g.res === 'L').length, m: gs.length ? gs.reduce((a, g) => a + g.pf - g.pa, 0) / gs.length : 0 })
    return { v, on: rec(on), off: rec(off), offN: off.length }
  }).filter(x => x.offN > 0)

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · through week ${league.week}`} title="MVP value">
        Not just big numbers: how much of his own team’s offense a player carries, and whether his team wins. Value = what he produced
        minus what a replacement starter at his position would have in his games, shown as a share of everything his offense produced.
      </PageHead>

      {caseRows.length > 0 && (
        <Card title="The MVP case" sub="What the odds weigh for each contender (voting points; longer = stronger case)">
          <div className="legend" style={{ marginTop: 0, marginBottom: 12 }}>
            {FACTORS.map(k => <span key={k.key} className="item"><span className="sw" style={{ background: k.color, height: 10, width: 10, borderRadius: 3 }} />{k.label}</span>)}
          </div>
          {caseRows.map(({ o, c, p }) => (
            <div key={o.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(150px, 230px) 1fr 64px', gap: 14, alignItems: 'center', padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <PlayerTag player={p} size={34} sub={`${p?.pos} · ${p?.team} ${p?.team ? recStr(recs.get(p.team)) : ''}`} />
              <CaseBar min={cMin} max={cMax} parts={FACTORS.map(k => ({ ...k, v: c[k.key] ?? 0 }))} />
              <div style={{ textAlign: 'right' }}><div className="display" style={{ fontSize: 20 }}>{pct(o.p)}</div><small className="muted">to win</small></div>
            </div>
          ))}
          <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>
            Stand-out stats are judged against the best at each position; value to his team is measured the same way; team record uses projected final wins.
            Odds also account for what can still change in the games left.
          </div>
        </Card>
      )}

      <div className="grid g-main section">
        <Card title="Value vs winning" sub="Share of his team’s offense (above a replacement starter) against his team’s win %"
          right={<div className="controls" style={{ margin: 0 }}>{['QB', 'RB', 'WR', 'TE'].map(g => (
            <button key={g} className={`chip ${groups.includes(g) ? 'on' : ''}`} style={{ paddingLeft: 9 }}
              onClick={() => setGroups(gs => (gs.includes(g) ? gs.filter(x => x !== g) : [...gs, g]))}>
              <span className="key" style={{ background: GROUP_COLOR[g], height: 10, width: 10, borderRadius: 5 }} />{g}</button>
          ))}</div>}>
          <Scatter height={460} round xLabel="Share of team offense he’s responsible for" yLabel="Team win %"
            xFmt={v => `${Math.round(v * 100)}%`} yFmt={v => `${Math.round(v * 100)}%`} quadrants={['MVP territory', 'Along for the ride', '', 'Carrying a loser']}
            points={scatterPts.map(v => ({ id: String(v.id), x: v.share, y: winPct(v.team), color: GROUP_COLOR[v.group], logo: players.get(v.id)?.img ?? undefined,
              label: players.get(v.id)?.name ?? '', size: labelled.has(v.id) ? 30 : 22, tag: labelled.has(v.id) ? players.get(v.id)?.last : undefined }))}
            onPick={id => nav(`/players/${id}`)}
            tip={pt => {
              const v = byId.get(Number(pt.id))!
              return <><div className="tip-title">{pt.label} · {v.group} · {v.team}</div>
                <TipRow label="Share of team offense" value={`${(v.share * 100).toFixed(1)}%`} bold />
                <TipRow label="Value over replacement" value={v.value.toFixed(0)} />
                <TipRow label="Team record" value={recStr(recs.get(v.team))} /></>
            }} />
        </Card>
        <Card title="Most valuable" sub={<><Term k="value">Value over a replacement starter</Term>, in <Term k="production">production</Term> points</>}>
          {top.slice(0, 10).map((v, i) => {
            const p = players.get(v.id)
            return (
              <Link to={`/players/${v.id}`} key={v.id} className="leader-row">
                <span className="label" style={{ width: 16 }}>{i + 1}</span>
                <Avatar player={p} size={i < 3 ? 40 : 32} />
                <div className="who"><b>{p?.name}</b><small style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>{v.group} · <Logo team={v.team} size={13} />{recStr(recs.get(v.team))} · {(v.share * 100).toFixed(0)}% of offense</small></div>
                <span className="v">{v.value.toFixed(0)}</span>
              </Link>
            )
          })}
        </Card>
      </div>

      {weeks.length > 1 && (
        <div className="section">
          <Card title="The value race" sub={raceMetric === 'value' ? 'Running value over replacement, week by week' : 'Running production, week by week'}
            right={<Tabs value={raceMetric} onChange={setRaceMetric} options={[{ v: 'value', label: 'Value' }, { v: 'prod', label: 'Production' }]} />}>
            <LineChart height={320} x={weeks.map(w => `W${w}`)} series={race} tipFmt={v => v.toFixed(0)} yFmt={v => v.toFixed(0)} curve="monotone" refLine={0} />
            <div className="legend">{race.map(s => <span key={s.id} className="item"><span className="sw" style={{ background: s.color }} />{s.label}</span>)}</div>
          </Card>
        </div>
      )}

      {onOff.length > 0 && (
        <div className="section">
          <Card title="With and without" sub="His team’s record in games he had stats vs games he didn’t (injury, benching or a bye-week quirk)" flush>
            <table className="t">
              <thead><tr><th>Player</th><th className="r">With him</th><th className="r">Margin</th><th className="r">Without</th><th className="r">Margin</th><th className="r">Swing</th></tr></thead>
              <tbody>
                {onOff.map(x => (
                  <tr key={x.v.id}>
                    <td><PlayerTag player={players.get(x.v.id)} size={28} /></td>
                    <td className="r strong">{x.on.w}-{x.on.l}</td><td className="r">{signed(x.on.m)}</td>
                    <td className="r strong">{x.off.w}-{x.off.l}</td><td className="r">{signed(x.off.m)}</td>
                    <td className={`r strong ${x.on.m - x.off.m > 0 ? 'good' : 'bad'}`}>{signed(x.on.m - x.off.m)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      <div className="section">
        <Card title="Every offensive player" sub="Click a column to sort" flush>
          <SortTable rows={top} rowKey={v => v.id} initial="value" limit={40} rank cols={[
            { key: 'name', label: 'Player', value: v => players.get(v.id)?.name ?? '', desc: false, render: v => <PlayerTag player={players.get(v.id)} size={28} /> },
            { key: 'team', label: 'Team', value: v => v.team, desc: false, render: v => <TeamTag team={v.team} abbr size={18} sub={recStr(recs.get(v.team))} /> },
            { key: 'g', label: 'G', align: 'r', value: v => v.g },
            { key: 'prod', label: 'Production', align: 'r', value: v => v.prod, render: v => v.prod.toFixed(0) },
            { key: 'repl', label: 'Replacement', align: 'r', title: 'What a replacement starter would produce in his games', value: v => v.repl, render: v => v.repl.toFixed(0) },
            { key: 'value', label: <Term k="value">Value</Term>, align: 'r', strong: true, value: v => v.value, render: v => v.value.toFixed(0) },
            { key: 'share', label: <Term k="share">Share of offense</Term>, align: 'r', value: v => v.share, render: v => `${(v.share * 100).toFixed(1)}%` },
            { key: 'z', label: 'Vs position', align: 'r', title: 'Share in standard deviations above the top players at his position', value: v => v.z ?? -9, render: v => (v.z === null ? '—' : signed(v.z, 2)) },
            { key: 'win', label: 'Team win %', align: 'r', value: v => winPct(v.team), render: v => winPct(v.team).toFixed(3).replace(/^0/, '') },
          ]} />
        </Card>
      </div>
      <div className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>
        Production: 1 point per 25 passing yards, 4 per passing TD, −2 per INT, 1 per 10 rushing or receiving yards, 6 per TD, 0.5 per catch, −2 per fumble.
        Replacement starter: about the 32nd QB, 40th back, 72nd receiver and 32nd tight end by production per game.
      </div>
    </div>
  )
}
