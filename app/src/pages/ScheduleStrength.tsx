import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type ScheduleFile, type ScheduleTeam } from '../lib/data'
import { useLeague } from '../lib/league'
import { Card, Loading, Logo, PageHead, SortTable, Tabs, TeamTag, slug } from '../components/ui'
import { Scatter, TipRow } from '../components/charts'
import { Term } from '../components/Term'
import { ordinal, pct, signed } from '../lib/format'

type Tab = 'sos' | 'road' | 'sov' | 'luck'
const TABS: { v: Tab; label: string }[] = [
  { v: 'sos', label: 'Strength of schedule' }, { v: 'road', label: 'Road ahead' }, { v: 'sov', label: 'Strength of victory' }, { v: 'luck', label: 'Schedule luck' },
]

/** Hard opponents red, easy ones blue, average neutral (a diverging scale around 0). */
function tint(rating: number, max: number) {
  const k = Math.min(1, Math.abs(rating) / (max || 1))
  const pctMix = Math.round(12 + k * 58)
  return rating >= 0 ? `color-mix(in srgb, var(--loss) ${pctMix}%, var(--surface-2))` : `color-mix(in srgb, var(--win) ${pctMix}%, var(--surface-2))`
}

function Diverge({ v, max, w = 120 }: { v: number | null; max: number; w?: number }) {
  if (v === null) return <span className="muted">—</span>
  const k = Math.min(1, Math.abs(v) / (max || 1)) * 50
  return (
    <span style={{ position: 'relative', display: 'inline-block', width: w, height: 10, borderRadius: 5, background: 'var(--surface-3)', verticalAlign: 'middle' }}>
      <span style={{ position: 'absolute', top: 0, bottom: 0, left: v >= 0 ? '50%' : `${50 - k}%`, width: `${k}%`, borderRadius: 5, background: v >= 0 ? 'var(--loss)' : 'var(--win)' }} />
      <span style={{ position: 'absolute', left: '50%', top: -2, bottom: -2, width: 1, background: 'var(--axis)' }} />
    </span>
  )
}

// Strength of schedule, the road ahead, strength of victory and schedule luck (the schedule_strength.py,
// road_ahead.py and schedule_luck.py graphics, interactive).
export default function ScheduleStrength() {
  const { season } = useSeason()
  const { league } = useLeague()
  const tab = (useParams().tab ?? 'sos') as Tab
  const nav = useNavigate()
  const f = useFiles<{ s: ScheduleFile | null }>({ s: sf(season, 'schedule') })
  if (!f) return <Loading />
  if (!f.s) return <div><PageHead title="Schedule strength" /><div className="empty">Not built for this season.</div></div>
  const S = f.s
  const rows = Object.entries(S.teams).map(([team, t]) => ({ team, ...t }))
  const over = rows.every(r => r.nAhead === 0)
  return (
    <div>
      <PageHead eyebrow={`${league.year} season · ${S.label.toLowerCase()}`} title="Schedule strength"
        right={<Tabs value={tab} onChange={t => nav(`/schedule-strength/${t}`)} options={TABS.filter(t => !(over && t.v === 'road'))} />}>
        A schedule’s strength is the average <Term k="power">power rating</Term> of the opponents on it: points per game better (+) or worse (−) than an
        average team. Red is a hard opponent, blue an easy one.
      </PageHead>
      {tab === 'sos' && <SOS rows={rows} over={over} />}
      {tab === 'road' && (over ? <div className="empty">The regular season is over: no road left.</div> : <Road rows={rows} />)}
      {tab === 'sov' && <SOV rows={rows} />}
      {tab === 'luck' && <Luck rows={rows} />}
    </div>
  )
}

type Row = ScheduleTeam & { team: string }

function SOS({ rows, over }: { rows: Row[]; over: boolean }) {
  const { teams } = useLeague()
  const max = Math.max(...rows.flatMap(r => [Math.abs(r.full ?? 0), Math.abs(r.played ?? 0), Math.abs(r.ahead ?? 0)]))
  const ranked = [...rows].sort((a, b) => (b.full ?? 0) - (a.full ?? 0))
  const pts = rows.filter(r => r.played !== null && r.ahead !== null)
  return (
    <>
      <div className="grid g-main">
        <Card title="Toughest to easiest" sub="The full regular-season schedule (games played and still to play)">
          {ranked.map((r, i) => (
            <div key={r.team} style={{ display: 'grid', gridTemplateColumns: '22px minmax(0, 1fr) minmax(90px, 160px) 52px', gap: 10, alignItems: 'center', padding: '4px 0', borderBottom: '1px solid var(--border)' }}>
              <span className="label">{i + 1}</span>
              <TeamTag team={r.team} size={22} sub={r.record} />
              <Diverge v={r.full} max={max} w={160} />
              <b className="num" style={{ textAlign: 'right' }}>{r.full === null ? '—' : signed(r.full)}</b>
            </div>
          ))}
        </Card>
        <div className="grid" style={{ gap: 16, alignContent: 'start' }}>
          {!over && pts.length > 2 && (
            <Card title="So far vs still ahead" sub="Up = a harder road left; right = a harder schedule so far">
              <Scatter height={360} xLabel="Schedule so far" yLabel="Schedule still ahead" xFmt={v => signed(v, 0)} yFmt={v => signed(v, 0)}
                quadrants={['Hard all year', 'Easy start, hard finish', 'Easy all year', 'Hard start, easy finish']}
                points={pts.map(r => ({ id: r.team, x: r.played!, y: r.ahead!, color: teams.get(r.team)?.bright ?? 'var(--s1)', logo: `/logos/${slug(r.team)}.png`, label: r.team }))}
                tip={p => { const r = rows.find(x => x.team === p.id)!; return <><div className="tip-title">{r.team} · {r.record}</div><TipRow label="So far" value={`${signed(r.played!)} (${ordinal(r.rankPlayed ?? 0)})`} /><TipRow label="Still ahead" value={`${signed(r.ahead!)} (${ordinal(r.rankAhead ?? 0)})`} /><TipRow label="Games left" value={r.nAhead} /></> }} />
            </Card>
          )}
          <Card title="Hardest and easiest" sub={over ? 'Over the whole season' : 'Still to play'}>
            {(over ? [...rows].sort((a, b) => (b.full ?? 0) - (a.full ?? 0)) : [...rows].filter(r => r.ahead !== null).sort((a, b) => (b.ahead ?? 0) - (a.ahead ?? 0)))
              .filter((_, i, a) => i < 3 || i >= a.length - 3).map((r, i) => (
                <div key={r.team} className="leader-row">
                  <TeamTag team={r.team} size={24} sub={i < 3 ? 'Hardest' : 'Easiest'} />
                  <span className="v" style={{ color: (over ? r.full! : r.ahead!) >= 0 ? 'var(--loss)' : 'var(--win)' }}>{signed(over ? r.full! : r.ahead!)}</span>
                </div>
              ))}
          </Card>
        </div>
      </div>
      <Card title="Every schedule" className="section" flush>
        <SortTable rows={rows} rowKey={r => r.team} initial="full" cols={[
          { key: 'team', label: 'Team', value: r => r.team, render: r => <TeamTag team={r.team} />, desc: false },
          { key: 'record', label: 'Record', value: r => r.record, align: 'r' },
          { key: 'rating', label: <Term k="power">Rating</Term>, value: r => r.rating, align: 'r', render: r => signed(r.rating) },
          { key: 'full', label: <Term k="sos">Full SOS</Term>, value: r => r.full, align: 'r', strong: true, render: r => r.full === null ? '—' : <span>{signed(r.full)} <small className="muted">{ordinal(r.rankFull ?? 0)}</small></span> },
          { key: 'played', label: 'So far', value: r => r.played, align: 'r', render: r => r.played === null ? '—' : <span>{signed(r.played)} <small className="muted">{ordinal(r.rankPlayed ?? 0)}</small></span> },
          { key: 'ahead', label: <Term k="sosLeft">Still ahead</Term>, value: r => r.ahead, align: 'r', render: r => r.ahead === null ? '—' : <span>{signed(r.ahead)} <small className="muted">{ordinal(r.rankAhead ?? 0)}</small></span> },
          { key: 'nAhead', label: 'Left', value: r => r.nAhead, align: 'r' },
          { key: 'expLeft', label: <Term k="projWins">Exp. wins left</Term>, value: r => r.expLeft, align: 'r', render: r => r.nAhead ? r.expLeft.toFixed(1) : '—' },
        ]} />
      </Card>
    </>
  )
}

function Road({ rows }: { rows: Row[] }) {
  const { teams } = useLeague()
  const [conf, setConf] = useState('')
  const weeks = [...new Set(rows.flatMap(r => r.games.filter(g => !g.res).map(g => g.week)))].sort((a, b) => a - b)
  const max = Math.max(...rows.flatMap(r => r.games.map(g => Math.abs(g.oppRating ?? 0))))
  const list = rows.filter(r => r.nAhead > 0 && (!conf || teams.get(r.team)?.conf === conf)).sort((a, b) => (b.ahead ?? 0) - (a.ahead ?? 0))
  return (
    <Card title="The road ahead" sub="Every game left, tinted by how good the opponent is (@ = on the road). Hover a game for the win chance."
      right={<Tabs value={conf} onChange={setConf} options={[{ v: '', label: 'League' }, { v: 'AFC', label: 'AFC' }, { v: 'NFC', label: 'NFC' }]} />}>
      <div className="table-wrap">
        <table className="t road">
          <thead><tr><th className="rank">#</th><th>Team</th>{weeks.map(w => <th key={w} className="c">Wk {w}</th>)}<th className="r"><Term k="sosLeft">Ahead</Term></th><th className="r"><Term k="projWins">Exp. W</Term></th></tr></thead>
          <tbody>
            {list.map((r, i) => (
              <tr key={r.team}>
                <td className="rank">{i + 1}</td>
                <td><TeamTag team={r.team} size={22} abbr sub={r.record} /></td>
                {weeks.map(w => {
                  const g = r.games.find(x => x.week === w && !x.res)
                  if (!g) return <td key={w} className="c"><span className="road-chip bye">BYE</span></td>
                  return (
                    <td key={w} className="c">
                      <span className="road-chip" style={{ background: tint(g.oppRating ?? 0, max) }}
                        title={`${g.home ? 'vs' : 'at'} ${g.opp} (rating ${signed(g.oppRating ?? 0)}): ${pct(g.winP ?? 0)} to win`}>
                        {!g.home && <i>@</i>}<Logo team={g.opp} size={22} />
                        <small>{pct(g.winP ?? 0)}</small>
                      </span>
                    </td>
                  )
                })}
                <td className="r strong" style={{ color: (r.ahead ?? 0) >= 0 ? 'var(--loss)' : 'var(--win)' }}>{signed(r.ahead ?? 0)} <small className="muted">{ordinal(r.rankAhead ?? 0)}</small></td>
                <td className="r">{r.expLeft.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function SOV({ rows }: { rows: Row[] }) {
  const max = Math.max(...rows.map(r => Math.abs(r.quality ?? 0)))
  const list = [...rows].filter(r => r.beaten.length).sort((a, b) => (b.quality ?? -99) - (a.quality ?? -99) || b.beaten.length - a.beaten.length)
  return (
    <Card title="Strength of victory" sub={<>Who each team has <b>beaten</b>: the average rating of its victims, best first. The NFL version (the victims’ combined win %) is alongside.</>}>
      {list.map((r, i) => (
        <div key={r.team} className="sov-row">
          <span className="label">{i + 1}</span>
          <TeamTag team={r.team} size={24} sub={r.record} />
          <span className="sov-q"><Diverge v={r.quality} max={max} w={110} /><b className="num">{r.quality === null ? '—' : signed(r.quality)}</b></span>
          <span className="num muted sov-nfl" title="Beaten opponents' combined record and win %">{r.sov === null ? '—' : `${(r.sov * 100).toFixed(1)}%`} <small>({r.victims})</small></span>
          <span className="sov-logos">{r.beaten.map((o, j) => <Logo key={j} team={o} size={20} />)}</span>
        </div>
      ))}
      {!list.length && <div className="empty">No wins yet.</div>}
    </Card>
  )
}

function Luck({ rows }: { rows: Row[] }) {
  const list = rows.filter(r => r.luck).sort((a, b) => (b.luck!.luck ?? 0) - (a.luck!.luck ?? 0))
  if (!list.length) return <div className="empty">Schedule luck isn’t available for this season.</div>
  const max = Math.max(...list.map(r => Math.abs(r.luck!.luck)))
  return (
    <>
      <div className="callout" style={{ marginBottom: 14 }}>
        How many wins each team would expect with its own schedule, against the average of everyone else’s (on a neutral field, from the game model).
        Plus = an easier draw than average; minus = a harder one.
      </div>
      <Card title="Wins gained or lost from the draw">
        {list.map(r => {
          const L = r.luck!
          return (
            <div key={r.team} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(100px, 200px) 56px minmax(0, 1.2fr)', gap: 12, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--border)' }}>
              <TeamTag team={r.team} size={22} sub={r.record} />
              <Diverge v={-L.luck} max={max} w={200} />
              <b className="num" style={{ textAlign: 'right', color: L.luck >= 0 ? 'var(--win)' : 'var(--loss)' }}>{signed(L.luck)}</b>
              <span className="muted luck-note" style={{ fontSize: 12.5 }}>{L.own.toFixed(1)} wins with their own schedule · {L.avg.toFixed(1)} with an average one · most with the {L.best} schedule ({L.bestWins.toFixed(1)})</span>
            </div>
          )
        })}
      </Card>
    </>
  )
}
