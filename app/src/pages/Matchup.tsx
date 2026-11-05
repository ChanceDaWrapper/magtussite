import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type DrivesFile, type Matchups, type OddsNow, type Player, type PowerRow, type RecordsFile, type ValueRow } from '../lib/data'
import { nextWeek, playerMap, recStr } from '../lib/derive'
import { aggregate, driveRows, rates } from '../lib/drives'
import { useLeague } from '../lib/league'
import { american, pct, signed } from '../lib/format'
import { Card, Loading, Logo, PageHead, PlayerTag, TeamTag, slug } from '../components/ui'

function erf(x: number) {
  // Abramowitz-Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(x))
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x)
  return x >= 0 ? y : -y
}
const winProb = (spread: number, sd: number) => 0.5 * (1 + erf(spread / (sd * Math.SQRT2)))

export default function Matchup() {
  const { season, current } = useSeason()
  const { league, teams, recs } = useLeague()
  const [params, setParams] = useSearchParams()
  const f = useFiles<{ m: Matchups | null; power: PowerRow[]; odds: OddsNow | null; drives: DrivesFile | null; players: Player[]; value: ValueRow[] | null; records: RecordsFile }>({
    m: season === current ? sf(season, 'matchups') : null, power: sf(season, 'power'), odds: sf(season, 'odds'), drives: sf(season, 'drives'),
    players: sf(season, 'players'), value: sf(season, 'value'), records: 'records.json',
  })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const [neutral, setNeutral] = useState(false)

  // Default: next week's Game of the Week (or its first game).
  const nw = nextWeek(league)
  const dflt = league.games.find(g => g.week === nw && g.gotw) ?? league.games.find(g => g.week === nw) ?? league.games[0]
  const home = params.get('home') ?? dflt?.home ?? league.teams[0].name
  const away = params.get('away') ?? dflt?.away ?? league.teams[1].name
  const set = (h: string, a: string) => setParams({ home: h, away: a }, { replace: true })
  if (!f) return <Loading />

  const H = teams.get(home)!, A = teams.get(away)!
  const idx = (t: string) => f.m?.teams.indexOf(t) ?? -1
  const proj = (h: string, a: string) => f.m?.pts[idx(h)]?.[idx(a)] ?? null
  let hp: number | null = null, ap: number | null = null
  const p1 = proj(home, away), p2 = proj(away, home)
  if (p1 && p2 && neutral) { hp = (p1[0] + p2[1]) / 2; ap = (p1[1] + p2[0]) / 2 } else if (p1) { hp = p1[0]; ap = p1[1] }
  const spread = hp !== null && ap !== null ? hp - ap : null
  const hwp = spread !== null ? winProb(spread, f.m!.sd) : null

  const lastWeek = Math.max(0, ...(f.power ?? []).map(r => r.week))
  const pw = (t: string) => f.power?.find(r => r.week === lastWeek && r.team === t)
  const rows = driveRows(f.drives)
  const off = aggregate(rows, 'off'), def = aggregate(rows, 'def')
  const live = f.odds && !f.odds.done ? f.odds.teams : null
  const rH = recs.get(home)!, rA = recs.get(away)!

  // Each row: the stat for any team; bars show where both teams sit between the league's worst and best.
  const metrics: { label: string; get: (t: string) => number | null; fmt: (v: number) => string; lowGood?: boolean }[] = [
    { label: 'Win %', get: t => recs.get(t)!.pct, fmt: v => v.toFixed(3).replace(/^0/, '') },
    { label: 'Power rating', get: t => pw(t)?.power ?? null, fmt: v => signed(v) },
    { label: 'Offense rating', get: t => pw(t)?.off ?? null, fmt: v => signed(v) },
    { label: 'Defense rating', get: t => pw(t)?.def ?? null, fmt: v => signed(v) },
    { label: 'Points / game', get: t => recs.get(t)!.pf / Math.max(1, recs.get(t)!.gp), fmt: v => v.toFixed(1) },
    { label: 'Allowed / game', get: t => recs.get(t)!.pa / Math.max(1, recs.get(t)!.gp), fmt: v => v.toFixed(1), lowGood: true },
    { label: 'Points / drive', get: t => (off.size ? rates(off.get(t)).ppd : null), fmt: v => v.toFixed(2) },
    { label: 'Allowed / drive', get: t => (def.size ? rates(def.get(t)).ppd : null), fmt: v => v.toFixed(2), lowGood: true },
    { label: 'Turnover diff', get: t => teams.get(t)?.toDiff ?? null, fmt: v => signed(v, 0) },
    { label: 'Team OVR', get: t => teams.get(t)?.ovr ?? null, fmt: v => String(v) },
    ...(live ? [{ label: 'Playoff odds', get: (t: string) => live[t]?.po ?? 0, fmt: (v: number) => pct(v) }] : []),
  ]
  const tape = metrics.map(m => {
    const all = league.teams.map(t => m.get(t.name)).filter((x): x is number => x !== null)
    const lo = Math.min(...all), hi = Math.max(...all)
    const at = (v: number | null) => (v === null || hi === lo ? 0 : m.lowGood ? (hi - v) / (hi - lo) : (v - lo) / (hi - lo))
    const a = m.get(away), h = m.get(home)
    return { ...m, a, h, wa: 8 + 92 * at(a), wh: 8 + 92 * at(h) }
  })
  const stars = (t: string) => (f.value ?? []).filter(v => v.team === t).sort((a, b) => b.value - a.value).slice(0, 3)
  const met = league.games.filter(g => (g.home === home && g.away === away) || (g.home === away && g.away === home))
  const h2h = (f.records?.games ?? []).filter(x => (x.home === home && x.away === away) || (x.home === away && x.away === home))
    .sort((x, y) => x.madden.localeCompare(y.madden) || x.year - y.year || x.week - y.week)      // oldest first
  const hw = h2h.filter(x => (x.home === home ? x.hs > x.as : x.as > x.hs)).length
  const aw = h2h.filter(x => (x.home === away ? x.hs > x.as : x.as > x.hs)).length

  const Pick = ({ value, onChange }: { value: string; onChange: (t: string) => void }) => (
    <select className="select" value={value} onChange={e => onChange(e.target.value)} style={{ fontSize: 15 }}>
      {league.teams.map(t => <option key={t.name} value={t.name}>{t.city} {t.name}</option>)}
    </select>
  )

  return (
    <div>
      <PageHead eyebrow="Head to head" title="Matchup machine">
        Pick any two teams for the game model’s line, a side-by-side tale of the tape and their history. The line uses the same model as the weekly board, as of now.
      </PageHead>

      <section className="hero fade-in" style={{ background: `linear-gradient(100deg, ${A.color}55, transparent 45%, transparent 55%, ${H.color}55), var(--surface)` }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 16, alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <Logo team={away} size={96} /><Pick value={away} onChange={t => set(home, t)} /><small className="muted">{recStr(rA)} · {neutral ? 'neutral' : 'away'}</small>
            <div className="display" style={{ fontSize: 56 }}>{ap !== null ? Math.round(ap) : '–'}</div>
          </div>
          <div style={{ textAlign: 'center', display: 'grid', gap: 8 }}>
            <button className="icon-btn" style={{ margin: '0 auto' }} title="Swap home and away" onClick={() => set(away, home)}>⇄</button>
            <label className="chip" style={{ paddingLeft: 9 }}><input type="checkbox" checked={neutral} onChange={e => setNeutral(e.target.checked)} />Neutral</label>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <Logo team={home} size={96} /><Pick value={home} onChange={t => set(t, away)} /><small className="muted">{recStr(rH)} · {neutral ? 'neutral' : 'home'}</small>
            <div className="display" style={{ fontSize: 56 }}>{hp !== null ? Math.round(hp) : '–'}</div>
          </div>
        </div>
        {home === away ? <div className="empty">Pick two different teams.</div> : hwp !== null && spread !== null ? (
          <div style={{ maxWidth: 600, margin: '18px auto 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }} className="label"><span>{away} {pct(1 - hwp)} · {american(1 - hwp)}</span><span>{home} {pct(hwp)} · {american(hwp)}</span></div>
            <div style={{ display: 'flex', height: 12, gap: 2, marginTop: 6 }}>
              <div style={{ width: `${(1 - hwp) * 100}%`, background: A.bright, borderRadius: '999px 0 0 999px' }} />
              <div style={{ flex: 1, background: H.bright, borderRadius: '0 999px 999px 0' }} />
            </div>
            <div className="ink2" style={{ textAlign: 'center', marginTop: 10, fontWeight: 600 }}>
              {Math.abs(spread) < 0.25 ? 'Pick’em' : `${spread > 0 ? home : away} by ${Math.round(Math.abs(spread) * 2) / 2}`} · total {Math.round(((hp ?? 0) + (ap ?? 0)) * 2) / 2}
            </div>
          </div>
        ) : <div className="empty">Lines are only available for the current season.</div>}
      </section>

      <div className="grid g-main">
        <Card title="Tale of the tape" sub="Bars: where each team ranks between the league’s worst and best">
          {tape.map(r => {
            const better = r.a === null || r.h === null || r.a === r.h ? 0 : (r.h > r.a) !== !!r.lowGood ? 1 : -1
            return (
              <div key={r.label} style={{ display: 'grid', gridTemplateColumns: '64px 1fr 120px 1fr 64px', gap: 8, alignItems: 'center', padding: '6px 0' }}>
                <b className="num" style={{ textAlign: 'right', color: better === -1 ? 'var(--ink)' : 'var(--muted)' }}>{r.a === null ? '—' : r.fmt(r.a)}</b>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}><div style={{ height: 8, width: `${r.a === null ? 0 : r.wa}%`, background: A.bright, opacity: better === -1 ? 1 : 0.4, borderRadius: '999px 2px 2px 999px' }} /></div>
                <span className="label" style={{ textAlign: 'center' }}>{r.label}</span>
                <div><div style={{ height: 8, width: `${r.h === null ? 0 : r.wh}%`, background: H.bright, opacity: better === 1 ? 1 : 0.4, borderRadius: '2px 999px 999px 2px' }} /></div>
                <b className="num" style={{ color: better === 1 ? 'var(--ink)' : 'var(--muted)' }}>{r.h === null ? '—' : r.fmt(r.h)}</b>
              </div>
            )
          })}
        </Card>
        <div className="grid" style={{ alignContent: 'start' }}>
          {[away, home].map(t => (
            <Card key={t} title={<span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Logo team={t} size={24} />Who to watch</span>}>
              {stars(t).map(v => (
                <div className="leader-row" key={v.id}><PlayerTag player={players.get(v.id)} size={32} /><span className="v" title="Value over replacement">{v.value.toFixed(0)}</span></div>
              ))}
              {!stars(t).length && <div className="muted">—</div>}
            </Card>
          ))}
        </div>
      </div>

      <div className="grid g2 section">
        <Card title="This season" flush>
          <table className="t"><tbody>
            {met.length ? met.map(g => (
              <tr key={g.id}><td>{g.label}</td><td><TeamTag team={g.away} size={18} /></td><td>at</td><td><TeamTag team={g.home} size={18} /></td>
                <td className="r strong">{g.status === 'upcoming' ? <Link to={`/games/${g.id}`}>Upcoming</Link> : <Link to={`/games/${g.id}`}>{g.as}–{g.hs}</Link>}</td></tr>
            )) : <tr><td className="muted">They don’t meet this season.</td></tr>}
          </tbody></table>
        </Card>
        <Card title="All-time series" sub={h2h.length ? `${home} ${hw} – ${aw} ${away}` : undefined} flush>
          <table className="t"><tbody>
            {[...h2h].reverse().slice(0, 10).map((x, i) => (
              <tr key={i}><td>{x.year} <small className="muted">{x.madden}</small></td><td>{x.week > 18 ? 'Playoffs' : `Wk ${x.week}`}</td>
                <td><TeamTag team={x.away} size={18} /></td><td className="strong">{x.as}–{x.hs}</td><td><TeamTag team={x.home} size={18} /></td></tr>
            ))}
            {!h2h.length && <tr><td className="muted">No saved meetings.</td></tr>}
          </tbody></table>
        </Card>
      </div>
      <div style={{ marginTop: 14 }} className="muted">
        <Link to={`/teams/${slug(away)}`}>{away} page</Link> · <Link to={`/teams/${slug(home)}`}>{home} page</Link>
      </div>
    </div>
  )
}
