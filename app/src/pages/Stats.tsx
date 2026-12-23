import { useMemo, useState } from 'react'
import { sf, useFiles, useSeason, type Kind, type Player, type Stats as StatsFile } from '../lib/data'
import { playerMap, POS_GROUPS } from '../lib/derive'
import { useLeague } from '../lib/league'
import { fmtValue } from '../lib/format'
import { pickEquiv } from '../lib/pickequiv'
import { CATS, COL_DIGITS, COL_LABEL, COL_TITLE, KIND_LABEL, LOWER_BETTER, byPlayer, fmtCat, leaders, seasonLines, v, type Row } from '../lib/stats'
import { DERIVED, advCtx, qualifier, MIN_SHARE } from '../lib/advanced'
import { Term } from '../components/Term'
import { Link } from 'react-router-dom'
import { Card, Loading, PageHead, PlayerTag, SortTable, Tabs, TeamTag, type ColDef } from '../components/ui'

const GROUPS = ['Passing', 'Rushing', 'Receiving', 'Total', 'Defense', 'Blocking', 'Kicking', 'Punting']

const DEFAULT_SORT: Record<Kind, string> = { passing: 'yds', rushing: 'yds', receiving: 'yds', defense: 'tkl', kicking: 'fgm', punting: 'pnt', blocking: 'dp' }

export default function Stats() {
  const { season } = useSeason()
  const { league } = useLeague()
  const f = useFiles<{ players: Player[]; stats: StatsFile }>({ players: sf(season, 'players'), stats: sf(season, 'stats') })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  const ctx = useMemo(() => advCtx(f?.stats ?? null, lines), [f, lines])
  const [group, setGroup] = useState('Passing')
  const [kind, setKind] = useState<Kind>('passing')
  const [team, setTeam] = useState('')
  const [pos, setPos] = useState('')
  const [q, setQ] = useState('')
  const [perGame, setPerGame] = useState(false)
  const [rookies, setRookies] = useState(false)
  const [minG, setMinG] = useState(0)
  const [qual, setQual] = useState(false)

  const table = useMemo(() => {
    if (!f?.stats) return []
    const rows = [...byPlayer(f.stats[kind]).values()]
    const ok = qualifier(lines, kind)
    return rows.filter(r => {
      const p = players.get(Number(r.id))
      if (team && r.team !== team) return false
      if (pos && !(POS_GROUPS[pos] ?? [pos]).includes(p?.pos ?? '')) return false
      if (rookies && p?.yrs !== 0) return false
      if (v(r, 'g') < minG) return false
      if (qual && !ok(lines.get(Number(r.id)) ?? {})) return false
      if (q && !(p?.name ?? '').toLowerCase().includes(q.toLowerCase())) return false
      return true
    })
  }, [f, kind, team, pos, q, players, rookies, minG, qual, lines])
  if (!f) return <Loading />

  const cols = (f.stats[kind]?.cols ?? []).filter(c => !['id', 'team', 'g'].includes(c))
  const per = (r: Row, c: string) => (perGame && c !== 'lng' && c !== 'ybc' && v(r, 'g') ? v(r, c) / v(r, 'g') : v(r, c))
  const defs: ColDef<Row>[] = [
    { key: 'name', label: 'Player', value: r => players.get(Number(r.id))?.name ?? '', desc: false,
      render: r => <PlayerTag player={players.get(Number(r.id))} size={30} sub={`${players.get(Number(r.id))?.pos ?? ''} · ${players.get(Number(r.id))?.ovr ?? ''} OVR`} /> },
    { key: 'team', label: 'Team', value: r => String(r.team), render: r => <TeamTag team={String(r.team)} abbr size={20} />, desc: false },
    { key: 'g', label: 'G', align: 'r', value: r => v(r, 'g') },
    ...cols.map(c => ({ key: c, label: COL_LABEL[c] ?? c, title: COL_TITLE[c], align: 'r' as const, desc: LOWER_BETTER.has(c) ? false : undefined,
      value: (r: Row) => (r[c] == null ? null : per(r, c)),                       // a hand-collected stat with no value (TFL) sorts last
      render: (r: Row) => {
        if (r[c] == null) return '—'
        const x = per(r, c)
        return COL_DIGITS[c] ? x.toFixed(COL_DIGITS[c]) : perGame && c !== 'lng' ? x.toFixed(1) : Number.isInteger(x) ? x.toLocaleString() : x.toFixed(1)
      } })),
    { key: 'tv', label: 'Value', title: 'Trade value (No. 1 pick = 3,000)', align: 'r', value: r => players.get(Number(r.id))?.tv ?? -1,
      render: r => { const t = players.get(Number(r.id))?.tv; return t != null ? <>{fmtValue(t)} <small className="muted">{pickEquiv(t)}</small></> : '—' } },
    ...(DERIVED[kind] ?? []).map(d => {
      const get = (r: Row) => d.get(r, lines.get(Number(r.id)) ?? {}, ctx)
      return { key: d.key, label: d.term ? <Term k={d.term}>{d.label}</Term> : d.label, title: d.title, align: 'r' as const, desc: d.asc ? false : undefined, value: get,
        render: (r: Row) => get(r).toFixed(d.digits) }
    }),
  ]

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · weeks ${league.statWeeks[0] ?? 1}–${league.statWeeks.at(-1) ?? league.week}`} title="Stats" seasons>
        Season leaders, the advanced numbers from the weekly boards, and every stat line in the league. Rate leaders need {MIN_SHARE * 100}% of the
        leader’s volume (attempts, carries, targets, kicks). <Link to="/stats/advanced" style={{ fontWeight: 700 }}>Advanced charts →</Link>
      </PageHead>

      <div className="controls"><Tabs value={group} onChange={setGroup} options={GROUPS.map(g => ({ v: g, label: g }))} /></div>
      <div className="grid g3">
        {CATS.filter(c => c.group === group).map(cat => (
          <Card key={cat.key} title={cat.term ? <Term k={cat.term}>{cat.label}</Term> : cat.label} sub={cat.rate ? `Qualified: ${MIN_SHARE * 100}% of the leader’s volume` : undefined}>
            {leaders(lines, players, cat, 5, undefined, ctx).map((l, i) => (
              <div className="leader-row" key={l.id}>
                <span className="label" style={{ width: 14 }}>{i + 1}</span>
                <PlayerTag player={l.player} size={i === 0 ? 42 : 32} />
                <span className="v">{fmtCat(cat, l.value)}</span>
              </div>
            ))}
          </Card>
        ))}
      </div>

      <div className="section">
        <h2>Stat explorer</h2>
        <div className="controls">
          <Tabs value={kind} onChange={setKind} options={(Object.keys(KIND_LABEL) as Kind[]).map(k => ({ v: k, label: KIND_LABEL[k] }))} />
          <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team">
            <option value="">All teams</option>{league.teams.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
          </select>
          <select className="select" value={pos} onChange={e => setPos(e.target.value)} aria-label="Position">
            <option value="">All positions</option>{Object.keys(POS_GROUPS).map(p => <option key={p}>{p}</option>)}
          </select>
          <input className="input" placeholder="Search players" value={q} onChange={e => setQ(e.target.value)} />
          <label className="chip" style={{ paddingLeft: 9 }} title="Only players with at least this many games">Min games
            <input className="input" type="number" min={0} max={Math.max(1, ...league.statWeeks)} value={minG} style={{ width: 56, padding: '2px 6px' }}
              onChange={e => setMinG(Math.max(0, Number(e.target.value) || 0))} />
          </label>
          <label className="chip" style={{ cursor: 'pointer', paddingLeft: 9 }}><input type="checkbox" checked={perGame} onChange={e => setPerGame(e.target.checked)} />Per game</label>
          <label className="chip" style={{ cursor: 'pointer', paddingLeft: 9 }}><input type="checkbox" checked={rookies} onChange={e => setRookies(e.target.checked)} />Rookies</label>
          <label className="chip" style={{ cursor: 'pointer', paddingLeft: 9 }} title={`Only players with ${MIN_SHARE * 100}% of the leader's volume (for sorting by a rate)`}><input type="checkbox" checked={qual} onChange={e => setQual(e.target.checked)} />Qualified</label>
        </div>
        <Card flush>
          <SortTable key={kind} rows={table} rowKey={r => String(r.id)} cols={defs} initial={DEFAULT_SORT[kind]} limit={50} rank />
          {!table.length && <div className="empty">No players match.</div>}
        </Card>
      </div>
    </div>
  )
}
