import { useMemo, useState } from 'react'
import { useFiles, type CareersFile, type Champion, type RecordsFile, type Table } from '../lib/data'
import { editionTag, rowsOf } from '../lib/data'
import { useLeague } from '../lib/league'
import { Card, Loading, Logo, PageHead, SortTable, Tabs, TeamTag } from '../components/ui'
import { Tip, TipRow, seqColor, useWidth } from '../components/charts'

type G = RecordsFile['games'][number]
type Career = Record<string, number | string | null>

const CAREER_CATS: [string, string][] = [
  ['pass_yds', 'Passing yards'], ['pass_td', 'Passing TDs'], ['rush_yds', 'Rushing yards'], ['rush_td', 'Rushing TDs'],
  ['rec_yds', 'Receiving yards'], ['rec_td', 'Receiving TDs'], ['rec', 'Receptions'], ['sacks', 'Sacks'], ['def_int', 'Interceptions'],
  ['tackles', 'Tackles'], ['ff', 'Forced fumbles'], ['fgm', 'Field goals'],
]

function Scorigami({ games }: { games: G[] }) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<{ w: number; l: number; x: number; y: number } | null>(null)
  const map = new Map<string, G[]>()
  let maxW = 0, maxL = 0
  for (const g of games) {
    const w = Math.max(g.hs, g.as), l = Math.min(g.hs, g.as)
    maxW = Math.max(maxW, w); maxL = Math.max(maxL, l)
    const k = `${w}-${l}`
    if (!map.has(k)) map.set(k, [])
    map.get(k)!.push(g)
  }
  const maxCount = Math.max(1, ...[...map.values()].map(v => v.length))
  const cols = maxW + 1, rows = maxL + 1
  const cell = Math.max(5, Math.min(14, Math.floor((width - 40) / cols)))
  const m = { l: 32, t: 18 }
  const h = rows * cell + m.t + 10
  const once = [...map.values()].filter(v => v.length === 1).length
  return (
    <div>
      <div className="grid g3" style={{ marginBottom: 14 }}>
        <div><div className="label">Unique final scores</div><div className="display" style={{ fontSize: 30 }}>{map.size}</div></div>
        <div><div className="label">Happened exactly once</div><div className="display" style={{ fontSize: 30 }}>{once}</div></div>
        <div><div className="label">Most common</div><div className="display" style={{ fontSize: 30 }}>{[...map.entries()].sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? '—'}</div></div>
      </div>
      <div className="chart" ref={ref} style={{ height: h }}>
        {width > 0 && (
          <svg width={width} height={h}>
            <g transform={`translate(${m.l},${m.t})`}>
              {Array.from({ length: Math.ceil(cols / 10) }, (_, i) => i * 10).map(x => <text key={x} x={x * cell + cell / 2} y={-6} textAnchor="middle">{x}</text>)}
              {Array.from({ length: Math.ceil(rows / 10) }, (_, i) => i * 10).map(y => <text key={y} x={-6} y={y * cell + cell / 2} dy="0.32em" textAnchor="end">{y}</text>)}
              {Array.from({ length: rows }, (_, l) => Array.from({ length: cols }, (_, w) => {
                if (l > w) return null
                const n = map.get(`${w}-${l}`)?.length ?? 0
                return (
                  <rect key={`${w}-${l}`} x={w * cell} y={l * cell} width={cell - 1} height={cell - 1} rx={1.5}
                    fill={n ? seqColor(0.15 + 0.85 * (n / maxCount)) : 'var(--surface-2)'}
                    stroke={hover && hover.w === w && hover.l === l ? 'var(--ink)' : 'none'}
                    onPointerEnter={() => setHover({ w, l, x: m.l + (w + 1) * cell, y: m.t + l * cell })} onPointerLeave={() => setHover(null)} />
                )
              }))}
            </g>
          </svg>
        )}
        {hover && (() => {
          const list = map.get(`${hover.w}-${hover.l}`) ?? []
          const last = list[list.length - 1]
          return (
            <Tip x={hover.x} y={hover.y} width={width}>
              <div className="tip-title">{hover.w}–{hover.l}</div>
              <TipRow label={list.length ? `Happened ${list.length}×` : 'Scorigami! Never happened'} bold />
              {last && <TipRow label={`Last: ${editionTag(last.madden)} ${last.year} wk ${last.week}`} value={`${last.as > last.hs ? last.away : last.home}`} />}
            </Tip>
          )
        })()}
      </div>
      <div className="legend"><span className="muted">Winner’s score across, loser’s score down. Darker = more common. Empty squares are scores that have never happened.</span></div>
    </div>
  )
}

export default function Records() {
  const { teams } = useLeague()
  const f = useFiles<{ records: RecordsFile; careers: CareersFile | null }>({ records: 'records.json', careers: 'careers.json' })
  const [edition, setEdition] = useState<string>('all')
  const [cat, setCat] = useState('pass_yds')
  const careers = useMemo(() => rowsOf<Career>(f?.careers?.careers ?? f?.records?.careers), [f])
  const editions = useMemo(() => [...new Set((f?.records?.games ?? []).map(g => g.madden))].sort(), [f])
  if (!f?.records) return <Loading />
  const bowls = f.records.champions ?? []
  const games = f.records.games.filter(g => edition === 'all' || g.madden === edition)

  // Franchise records across every saved season.
  const fr = new Map<string, { team: string; w: number; l: number; t: number; pf: number; pa: number; titles: number; po: number }>()
  const seasonsPlayoff = new Set<string>()
  for (const g of games) {
    for (const [team, pf, pa] of [[g.home, g.hs, g.as], [g.away, g.as, g.hs]] as [string, number, number][]) {
      if (!fr.has(team)) fr.set(team, { team, w: 0, l: 0, t: 0, pf: 0, pa: 0, titles: 0, po: 0 })
      const r = fr.get(team)!
      if (g.week <= 18) {
        if (pf > pa) r.w++; else if (pf < pa) r.l++; else r.t++
        r.pf += pf; r.pa += pa
      } else {
        const k = `${g.madden}|${g.year}|${team}`
        if (!seasonsPlayoff.has(k)) { seasonsPlayoff.add(k); r.po++ }
        if (g.week === 23 && pf > pa) r.titles++
      }
    }
  }
  const champs = games.filter(g => g.week === 23).map(g => ({ ...g, winner: g.hs > g.as ? g.home : g.away, loser: g.hs > g.as ? g.away : g.home }))
    .sort((a, b) => b.madden.localeCompare(a.madden) || b.year - a.year)     // newest edition first
  const big = [...games].sort((a, b) => b.hs + b.as - (a.hs + a.as)).slice(0, 10)
  const blow = [...games].sort((a, b) => Math.abs(b.hs - b.as) - Math.abs(a.hs - a.as)).slice(0, 10)

  // Career totals (the records file keeps one row per player per season), one per person: by permanent id, since
  // EA hands a departed player's rosterId to a rookie (rows from before the id registry fall back to edition + id).
  const totals = new Map<string, Career & { seasons: number }>()
  const idOf = (r: Career) => (r as Career & { uid?: string | null }).uid ?? `${r.madden}|${r.rosterId}`
  // the edition picker at the top applies here too (a player is one person within one Madden)
  const mine = careers.filter(r => edition === 'all' || r.madden === edition)
  const manyEditions = edition === 'all' && new Set(careers.map(r => r.madden)).size > 1
  for (const r of mine) {
    const id = idOf(r)
    if (!totals.has(id)) totals.set(id, { ...r, seasons: 0 } as Career & { seasons: number })
    const t = totals.get(id)!
    t.seasons++
    for (const [k] of CAREER_CATS) if (r !== t) t[k] = Number(t[k] ?? 0) + (t.seasons > 1 ? Number(r[k] ?? 0) : 0)
    t.team = r.team
  }
  const careerTop = [...totals.values()].sort((a, b) => Number(b[cat] ?? 0) - Number(a[cat] ?? 0)).slice(0, 15)
  const seasonTop = [...mine].sort((a, b) => Number(b[cat] ?? 0) - Number(a[cat] ?? 0)).slice(0, 15)
  const catLabel = CAREER_CATS.find(c => c[0] === cat)?.[1]

  return (
    <div>
      <PageHead eyebrow="Every saved season" title="Record book"
        right={<select className="select" value={edition} onChange={e => setEdition(e.target.value)}><option value="all">All Maddens</option>{editions.map(e => <option key={e}>{e}</option>)}</select>}>
        The league’s permanent history: every final score, champion and stat line, kept across Madden editions.
      </PageHead>

      {bowls.length > 0 && <BowlHistory bowls={bowls} />}

      <div className="section"><Card title="Scorigami" sub={`${games.length.toLocaleString()} games`}><Scorigami games={games} /></Card></div>

      <div className="grid g-main section">
        <Card title="Franchise records" sub="Regular season, plus playoff trips and titles" flush>
          <SortTable rows={[...fr.values()]} rowKey={r => r.team} initial="w" rank cols={[
            { key: 'team', label: 'Team', value: r => r.team, desc: false, render: r => <TeamTag team={r.team} sub={teams.get(r.team)?.owner} /> },
            { key: 'w', label: 'W', align: 'r', strong: true, value: r => r.w },
            { key: 'l', label: 'L', align: 'r', value: r => r.l },
            { key: 'pct', label: 'Pct', align: 'r', value: r => (r.w + r.t / 2) / Math.max(1, r.w + r.l + r.t), render: r => ((r.w + r.t / 2) / Math.max(1, r.w + r.l + r.t)).toFixed(3).replace(/^0/, '') },
            { key: 'diff', label: 'Diff', align: 'r', value: r => r.pf - r.pa, render: r => (r.pf - r.pa > 0 ? '+' : '') + (r.pf - r.pa) },
            { key: 'po', label: 'Playoffs', align: 'r', value: r => r.po },
            { key: 'titles', label: 'Titles', align: 'r', value: r => r.titles, render: r => (r.titles ? '🏆'.repeat(Math.min(r.titles, 5)) : '—') },
          ]} />
        </Card>
        {bowls.length ? <Rings bowls={bowls} /> : (
          <Card title="Champions" flush>
            <table className="t">
              <thead><tr><th>Season</th><th>Champion</th><th className="r">Score</th></tr></thead>
              <tbody>
                {champs.map(c => (
                  <tr key={`${c.madden}${c.year}`}><td>{c.year}<br /><small className="muted">{c.madden}</small></td>
                    <td><TeamTag team={c.winner} size={26} sub={`over ${c.loser}`} /></td>
                    <td className="r strong">{Math.max(c.hs, c.as)}–{Math.min(c.hs, c.as)}</td></tr>
                ))}
                {!champs.length && <tr><td colSpan={3} className="muted">No Super Bowls saved yet.</td></tr>}
              </tbody>
            </table>
          </Card>
        )}
      </div>

      <div className="section">
        <div className="card-head">
          <h2 className="display" style={{ fontSize: 26 }}>Stat records · {catLabel}</h2>
          <select className="select" value={cat} onChange={e => setCat(e.target.value)}>{CAREER_CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>
        <div className="grid g2">
          <Card title="Career" sub={edition === 'all' ? 'Every Madden with player stats saved · a player is one person within one Madden' : edition} flush>
            <table className="t"><tbody>
              {!careerTop.length && <tr><td className="muted">No player stats saved for {edition === 'all' ? 'any edition' : edition}.</td></tr>}
              {careerTop.map((r, i) => (
                <tr key={idOf(r)}><td className="rank">{i + 1}</td><td><b>{String(r.name)}</b> <small className="muted">{String(r.position)} · {r.seasons} season{r.seasons > 1 ? 's' : ''}{manyEditions ? ` · ${editionTag(String(r.madden))}` : ''}</small></td>
                  <td>{r.team ? <Logo team={String(r.team)} size={20} /> : null}</td><td className="r strong">{Number(r[cat] ?? 0).toLocaleString()}</td></tr>
              ))}
            </tbody></table>
          </Card>
          <Card title="Single season" sub={edition === 'all' ? undefined : edition} flush>
            <table className="t"><tbody>
              {!seasonTop.length && <tr><td className="muted">No player stats saved for {edition === 'all' ? 'any edition' : edition}.</td></tr>}
              {seasonTop.map((r, i) => (
                <tr key={`${idOf(r)}|${r.year}`}><td className="rank">{i + 1}</td><td><b>{String(r.name)}</b> <small className="muted">{manyEditions ? `${editionTag(String(r.madden))} · ` : ''}{String(r.year)}</small></td>
                  <td>{r.team ? <Logo team={String(r.team)} size={20} /> : null}</td><td className="r strong">{Number(r[cat] ?? 0).toLocaleString()}</td></tr>
              ))}
            </tbody></table>
          </Card>
        </div>
      </div>

      <div className="grid g2 section">
        <Card title="Highest-scoring games" flush>
          <table className="t"><tbody>{big.map((g, i) => <GameLine key={i} g={g} right={`${g.hs + g.as} pts`} />)}</tbody></table>
        </Card>
        <Card title="Biggest blowouts" flush>
          <table className="t"><tbody>{blow.map((g, i) => <GameLine key={i} g={g} right={`+${Math.abs(g.hs - g.as)}`} />)}</tbody></table>
        </Card>
      </div>
      <Drafts drafts={f.careers?.drafts ?? f.records.drafts} />
    </div>
  )
}

const ROUND_TEAM = (team: string | null, owner: string | null, size = 26, won = true) => (
  <span className="team-tag" style={{ opacity: won ? 1 : 0.75 }}>
    {team ? <Logo team={team} size={size} /> : <span className="avatar avatar-fallback" style={{ width: size, height: size, fontSize: size * 0.4 }}>{(owner ?? '?')[0]}</span>}
    <span><b style={{ display: 'block' }}>{owner ?? '—'}</b><small className="muted" style={{ fontWeight: 500 }}>{team ?? 'No team listed'}</small></span>
  </span>
)

/** Every Magtus Bowl, newest first. */
function BowlHistory({ bowls }: { bowls: Champion[] }) {
  const latest = bowls[bowls.length - 1]
  return (
    <Card title="Magtus Bowl history" sub={`${bowls.length} title games · newest first`} flush>
      {latest && (
        <div style={{ padding: '0 18px 16px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 40 }}>🏆</span>
          <div>
            <div className="label eyebrow">Reigning champion · {latest.name}</div>
            <div className="display" style={{ fontSize: 30, display: 'flex', alignItems: 'center', gap: 10 }}>
              {latest.winner_team && <Logo team={latest.winner_team} size={38} />}{latest.winner_owner}{latest.winner_team ? ` · ${latest.winner_team}` : ''}
            </div>
            <div className="muted">{latest.winner_score}–{latest.loser_score} over {latest.loser_owner}{latest.loser_team ? ` (${latest.loser_team})` : ''}{latest.mvp ? ` · MVP ${latest.mvp_position ?? ''} ${latest.mvp}` : ''}</div>
          </div>
        </div>
      )}
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th>Game</th><th>Champion</th><th className="c">Score</th><th>Runner-up</th><th>MVP</th><th className="r">Posted</th></tr></thead>
          <tbody>
            {[...bowls].reverse().map(b => (
              <tr key={b.bowl}>
                <td><b className="display" style={{ fontSize: 17 }}>{b.name.replace('Magtus Bowl ', '')}</b>{b.madden && <div><small className="muted">{b.madden} · {b.year}</small></div>}</td>
                <td>{ROUND_TEAM(b.winner_team, b.winner_owner, 28)}</td>
                <td className="c"><span className="display" style={{ fontSize: 19 }}>{b.winner_score}–{b.loser_score}</span>
                  {b.winner_score - b.loser_score <= 3 && <div><span className="pill gold">Thriller</span></div>}</td>
                <td>{ROUND_TEAM(b.loser_team, b.loser_owner, 22, false)}</td>
                <td>{b.mvp ? <><span className="pill">{b.mvp_position}</span> <b>{b.mvp}</b></> : <span className="muted">—</span>}</td>
                <td className="r muted">{b.posted ? new Date(`${b.posted}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** Rings by owner and by franchise, from the Magtus Bowl list. */
function Rings({ bowls }: { bowls: Champion[] }) {
  const [by, setBy] = useState<'owner' | 'team'>('owner')
  const tally = new Map<string, { name: string; team: string | null; won: string[]; lost: string[] }>()
  for (const b of bowls) {
    for (const [key, team, won] of [[by === 'owner' ? b.winner_owner : b.winner_team, b.winner_team, true], [by === 'owner' ? b.loser_owner : b.loser_team, b.loser_team, false]] as [string | null, string | null, boolean][]) {
      if (!key) continue
      if (!tally.has(key)) tally.set(key, { name: key, team, won: [], lost: [] })
      const t = tally.get(key)!
      ;(won ? t.won : t.lost).push(b.name.replace('Magtus Bowl ', ''))
      if (team) t.team = team
    }
  }
  const rows = [...tally.values()].sort((a, b) => b.won.length - a.won.length || (b.won.length + b.lost.length) - (a.won.length + a.lost.length))
  const mvps = new Map<string, number>()
  for (const b of bowls) if (b.mvp) mvps.set(b.mvp, (mvps.get(b.mvp) ?? 0) + 1)
  const multi = [...mvps.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1])
  return (
    <Card title="Rings" sub="Magtus Bowl titles and appearances" right={<Tabs value={by} onChange={setBy} options={[{ v: 'owner', label: 'Owners' }, { v: 'team', label: 'Teams' }]} />} flush>
      <table className="t">
        <thead><tr><th>{by === 'owner' ? 'Owner' : 'Team'}</th><th className="r">Titles</th><th className="r">Record</th></tr></thead>
        <tbody>
          {rows.map(r => (
            <tr key={r.name}>
              <td>{by === 'owner' ? ROUND_TEAM(r.team, r.name, 22, true) : <TeamTag team={r.name} size={22} />}</td>
              <td className="r">{r.won.length ? <span title={r.won.join(', ')}>{'🏆'.repeat(r.won.length)}</span> : '—'}</td>
              <td className="r strong" title={[...r.won.map(x => `Won ${x}`), ...r.lost.map(x => `Lost ${x}`)].join(' · ')}>{r.won.length}-{r.lost.length}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {multi.length > 0 && (
        <div style={{ padding: 18 }}>
          <div className="label" style={{ marginBottom: 6 }}>Multiple Magtus Bowl MVPs</div>
          {multi.map(([name, n]) => <div key={name} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }}><span>{name}</span><b>{n}×</b></div>)}
        </div>
      )}
    </Card>
  )
}

function GameLine({ g, right }: { g: G; right: string }) {
  const w = g.hs >= g.as ? g.home : g.away, l = g.hs >= g.as ? g.away : g.home
  return (
    <tr><td><small className="muted">{g.year} wk {g.week}</small></td><td><TeamTag team={w} size={20} /></td>
      <td className="strong">{Math.max(g.hs, g.as)}–{Math.min(g.hs, g.as)}</td><td><TeamTag team={l} size={20} /></td><td className="r strong">{right}</td></tr>
  )
}

function Drafts({ drafts }: { drafts: Table | undefined }) {
  const rows = rowsOf<Record<string, string | number | null>>(drafts)
  const years = [...new Set(rows.map(r => String(r.Year)))].sort().reverse()
  const [year, setYear] = useState(years[0])
  if (!rows.length) return null
  const shown = rows.filter(r => String(r.Year) === year)
  return (
    <div className="section">
      <Card title="Draft classes" sub="Drafted OVR → OVR now" right={<Tabs value={year} onChange={setYear} options={years.map(y => ({ v: y, label: y }))} />} flush>
        <SortTable rows={shown} rowKey={r => `${r.Round}-${r.Pick}-${r.Player}`} initial="pick" initialDesc={false} limit={32} cols={[
          { key: 'pick', label: 'Pick', value: r => Number(r.Round) * 100 + Number(r.Pick), render: r => `${r.Round}.${String(r.Pick).padStart(2, '0')}`, desc: false },
          { key: 'player', label: 'Player', value: r => String(r.Player), desc: false, render: r => <b>{String(r.Player)}</b> },
          { key: 'pos', label: 'Pos', value: r => String(r.Position), desc: false },
          { key: 'team', label: 'Team', value: r => String(r['Drafted Team']), desc: false },
          { key: 'dovr', label: 'Drafted', align: 'r', value: r => Number(r['Drafted OVR']) },
          { key: 'covr', label: 'Now', align: 'r', strong: true, value: r => Number(r['Current OVR']) },
          { key: 'gain', label: '+/-', align: 'r', value: r => Number(r['Current OVR']) - Number(r['Drafted OVR']),
            render: r => { const d = Number(r['Current OVR']) - Number(r['Drafted OVR']); return <span className={d > 0 ? 'good' : d < 0 ? 'bad' : 'muted'}>{d > 0 ? '+' : ''}{d}</span> } },
          { key: 'dev', label: 'Dev', value: r => String(r['Current Dev']), desc: false },
        ]} />
      </Card>
    </div>
  )
}
