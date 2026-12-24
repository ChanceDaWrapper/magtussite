import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { sf, useFiles, useSeason, type Player } from '../lib/data'
import { playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { useAuth } from '../lib/live/auth'
import type { DevOverride } from '../lib/live/types'
import { maxTierFor, overrideText } from '../lib/devOverrides'
import DevOverrideEditor, { Dev } from '../components/DevOverrideEditor'
import { Card, Loading, PageHead, PlayerTag, SortTable, Tabs, TeamTag, type ColDef } from '../components/ui'

/** build_data.py -> devtrait/site.py: the league's dev trait regression engine run on this season's stats. */
type DevFile = {
  built: string; mode: string; weights: Record<string, number>; tiers: string[]; games: number | null; minGames: number | null
  tfl: boolean; counts: Record<string, number>; targets: Record<string, number>
  rising: number; falling: number; unchanged: number; held: number
  cols: string[]; groups: { key: string; label: string; stats: string[]; up: number; down: number; rows: (string | number | null)[][] }[]
}
type Row = {
  id: number | null; name: string; team: string; pos: string; age: number | null; ovr: number | null; prev: number; proj: number
  score: number | null; statPct: number | null; ovrPct: number | null; teamPct: number | null; g: number | null; held: string | null
  stats: (number | null)[]
  /** Position group (QB, RB, ...). */
  group: string
  /** Projected tier as of the last build; `proj` is this with the owner's pending call applied. */
  built: number
  /** The owner's saved call that the next sync hasn't picked up yet (only loaded for members who can manage dev traits). */
  ov?: DevOverride
}

const TIER_KEYS = ['normal', 'star', 'superstar', 'xfactor']
const MODE: Record<string, string> = { light: 'one tier a season at most', hard: 'straight to target', down: 'drops only' }
const ALL = 'ALL'
type Show = 'changes' | 'up' | 'down' | 'all'

/** The tier a saved call makes a player end up at, before the next sync rebuilds everyone else. */
function pendingTier(r: { prev: number; built: number; group: string }, o: DevOverride): number {
  if (o.mode === 'pin') return Math.min(o.tier ?? r.prev, maxTierFor(r.group))
  if (o.mode === 'hold') return r.prev
  return r.built
}

export default function DevWatch() {
  const { season, current, index } = useSeason()
  const { league } = useLeague()
  const auth = useAuth()
  const f = useFiles<{ dev: DevFile; players: Player[] }>({ dev: sf(season, 'dev_projections'), players: sf(season, 'players') })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const [group, setGroup] = useState(ALL)
  const [show, setShow] = useState<Show>('changes')
  const [q, setQ] = useState('')

  // Owner tools: only for a signed-in member who can manage dev traits (RLS would refuse everyone else, so they never ask).
  const backend = auth.backend
  const manage = !!backend && auth.can('devtrait.manage') && season === current
  // Overrides are stored under EA's season index (league.json "idx"), not the site's season number.
  const idx = index?.seasons.find(s => s.season === season)?.idx ?? season
  const hasDev = !!f?.dev
  const [saved, setSaved] = useState<DevOverride[] | null>(null)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [editing, setEditing] = useState<Row | null>(null)
  const [note, setNote] = useState<{ msg: string; bad: boolean } | null>(null)
  const load = useCallback(() => {
    if (!manage || !backend) return
    setLoadErr(null)
    backend.devOverrides(idx).then(setSaved).catch(e => setLoadErr(e instanceof Error ? e.message : String(e)))
  }, [manage, backend, idx])
  useEffect(() => { if (hasDev) load() }, [hasDev, load])
  const say = useCallback((msg: string, bad = false) => { setNote({ msg, bad }); window.setTimeout(() => setNote(n => (n?.msg === msg ? null : n)), bad ? 9000 : 4000) }, [])
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => { if (editing) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [editing])

  const byOverride = useMemo(() => new Map((manage ? saved ?? [] : []).map(o => [o.playerId, o])), [manage, saved])

  // Every group's rows with the owner's pending calls applied (a pin shows as the projected trait at once).
  const everyone = useMemo<Row[]>(() => {
    if (!f?.dev) return []
    const n = f.dev.cols.length
    return f.dev.groups.flatMap(gr => gr.rows.map(r => {
      const row = { ...Object.fromEntries(f.dev.cols.map((c, i) => [c, r[i]])), stats: r.slice(n) as (number | null)[], group: gr.key } as Row
      row.built = row.proj
      const o = row.id != null ? byOverride.get(row.id) : undefined
      if (o) { row.ov = o; row.proj = pendingTier(row, o) }
      return row
    }))
  }, [f, byOverride])

  const g = f?.dev?.groups.find(x => x.key === group)             // undefined = the All tab
  const rows = useMemo<Row[]>(() => {
    const t = q.trim().toLowerCase()
    return everyone.filter(r => (group === ALL || r.group === group)
      && (show === 'all' || (show === 'up' ? r.proj > r.prev : show === 'down' ? r.proj < r.prev : r.proj !== r.prev || !!r.ov))
      && (!t || r.name.toLowerCase().includes(t)))
  }, [everyone, group, show, q])

  if (!f) return <Loading />
  const d = f.dev
  if (!d) {
    return (
      <div>
        <PageHead eyebrow={`${league.year} season`} title="Dev Watch" seasons />
        <Card><div className="empty">{season === current ? 'No dev trait projections yet: they start once games are played.' : 'Dev trait projections are only kept for the current season.'}</div></Card>
      </div>
    )
  }

  const names = d.tiers
  const up = g ? g.up : d.rising, down = g ? g.down : d.falling
  const cols: ColDef<Row>[] = [
    { key: 'name', label: 'Player', desc: false, value: r => r.name,
      render: r => { const p = r.id != null ? players.get(r.id) : undefined
        return p ? <PlayerTag player={p} size={30} sub={`${r.pos} · ${r.ovr ?? '—'} OVR · age ${r.age ?? '—'}`} /> : <span><b>{r.name}</b> <small className="muted">{r.pos}</small></span> } },
    // Sorts by where he's headed (projected tier), then the direction (rising, same, falling), then the engine's score.
    { key: 'move', label: 'Dev trait', title: 'Sorted by the projected trait, then drops, rises and unchanged, then score',
      // Within a destination tier: drops into it, then rises into it, then players staying there.
      value: r => r.proj * 1000 + (r.proj < r.prev ? 2 : r.proj > r.prev ? 1 : 0) * 200 + (r.score ?? 0),
      render: r => (
        <div>
          <span className="dw-trait">
            {r.prev === r.proj
              ? <><Dev tier={r.prev} names={names} />{r.held && !r.ov && <small className="muted"> held: {r.held}</small>}</>
              : <><Dev tier={r.prev} names={names} />{' '}<span style={{ whiteSpace: 'nowrap' }}><span className={r.proj > r.prev ? 'good' : 'bad'}>{r.proj > r.prev ? '▲' : '▼'}</span> <Dev tier={r.proj} names={names} /></span></>}
            {manage && saved && r.id != null && (
              <button type="button" className="btn ghost" aria-label={`Edit the dev trait call for ${r.name}`} title="Pin, hold or release this player’s trait"
                style={{ marginLeft: 8, padding: '1px 8px', fontSize: 12 }} onClick={() => setEditing(r)}>{r.ov ? 'Edit' : '✎'}</button>)}
          </span>
          {r.ov && <div><span className="pill gold" title="Saved, but the projections for everyone else only rebuild at the next sync">{overrideText(r.ov, names)}</span> <small className="muted">pending</small></div>}
        </div>) },
    { key: 'score', label: 'Score', title: 'The engine’s grade, 0–100: stats, OVR and team record, weighted', align: 'r', strong: true, value: r => r.score },
    ...(g ? [] : [{ key: 'group', label: 'Group', desc: false, value: (r: Row) => r.group } satisfies ColDef<Row>]),
    { key: 'team', label: 'Team', desc: false, value: r => r.team, render: r => <TeamTag team={r.team} abbr size={20} /> },
    { key: 'ovr', label: 'OVR', align: 'r', value: r => r.ovr },
    { key: 'statPct', label: 'Stats', title: 'Stat percentile within the position group', align: 'r', value: r => r.statPct },
    { key: 'ovrPct', label: 'OVR %', title: 'OVR percentile within the position group', align: 'r', value: r => r.ovrPct },
    { key: 'teamPct', label: 'Team', title: 'Team record score', align: 'r', value: r => r.teamPct },
    { key: 'g', label: 'G', align: 'r', value: r => r.g },
    ...(g ? g.stats.map((s, i) => ({ key: `s${i}`, label: s, align: 'r' as const, value: (r: Row) => r.stats[i],
      render: (r: Row) => { const x = r.stats[i]; return x == null ? '—' : Number.isInteger(x) ? x.toLocaleString() : x.toFixed(1) } })) : []),
  ]
  const w = d.weights
  const nothing = { changes: 'No changes suggested', up: 'Nobody would rise', down: 'Nobody would fall', all: 'No players match' }[show]
  const pending = saved?.length ?? 0

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · suggestions, not decisions`} title="Dev Watch" seasons>
        Where the league’s dev trait regression system would move each player’s trait if the season ended today. It grades
        regular-season stats ({Math.round(100 * (w.stat ?? 0))}%), OVR ({Math.round(100 * (w.ovr ?? 0))}%) and team record
        ({Math.round(100 * (w.team ?? 0))}%) within each position group, then fills each tier toward the league’s targets
        ({MODE[d.mode] ?? d.mode}). These are suggestions for the commissioner: nothing changes in the game until it’s entered by hand.
      </PageHead>

      <div className="stat-tiles">
        <div className="tile"><span className="label">Would rise</span><div className="v num good">{d.rising}</div><div className="d">players up a tier</div></div>
        <div className="tile"><span className="label">Would fall</span><div className="v num bad">{d.falling}</div><div className="d">players down a tier</div></div>
        <div className="tile"><span className="label">Held</span><div className="v num">{d.held}</div><div className="d">rookies, CPU teams, too few games</div></div>
        {['xfactor', 'superstar', 'star'].map(t => (
          <div className="tile" key={t}><span className="label">{names[TIER_KEYS.indexOf(t)]}</span>
            <div className="v num">{d.counts[t] ?? 0}<small className="muted"> / {d.targets[t] ?? '—'}</small></div><div className="d">projected vs target</div></div>
        ))}
      </div>

      <div className="section">
        <div className="controls">
          <Tabs value={g?.key ?? ALL} onChange={setGroup} options={[
            { v: ALL, label: <>All <small className="muted">{d.rising ? `▲${d.rising}` : ''}{d.falling ? ` ▼${d.falling}` : ''}</small></> },
            ...d.groups.map(x => ({ v: x.key, label: <>{x.key} <small className="muted">{x.up ? `▲${x.up}` : ''}{x.down ? ` ▼${x.down}` : ''}</small></> })),
          ]} />
          <input className="input" placeholder="Search players" aria-label="Search players" value={q} onChange={e => setQ(e.target.value)} />
          <Tabs<Show> value={show} onChange={setShow} options={[{ v: 'changes', label: 'Changes' }, { v: 'up', label: 'Rising' }, { v: 'down', label: 'Falling' }, { v: 'all', label: 'Everyone' }]} />
        </div>
        {manage && (
          <p className="muted" style={{ fontSize: 13, margin: '0 0 10px' }}>
            Commissioner tools: tap ✎ on a player to pin, hold or release his trait. Saved calls show here at once and are applied for real at the next sync{pending ? ` (${pending} pending)` : ''}.
            {loadErr && <> Couldn’t load your saved calls: {loadErr} <button type="button" className="chip" onClick={load}>Try again</button></>}
          </p>)}
        {editing && editing.id != null && backend && (
          <div ref={panel} style={{ marginBottom: 14 }}>
            <DevOverrideEditor key={editing.id} backend={backend} season={idx} names={names} say={say}
              player={{ id: editing.id, name: editing.name, pos: editing.pos, team: editing.team, group: editing.group, prev: editing.prev, proj: editing.built, held: editing.held }}
              current={editing.ov}
              onDone={msg => { say(msg); setEditing(null); load() }} onClose={() => setEditing(null)} />
          </div>)}
        <Card flush title={g?.label ?? 'All positions'} sub={`${up} rising · ${down} falling · ${d.games ?? '—'}-game season graded${d.tfl ? '' : ' · no TFL typed in yet (scored as the position’s lowest)'}`}>
          <SortTable key={group} rows={rows} rowKey={r => `${r.id ?? r.name}-${r.team}`} cols={cols} initial="move" limit={60} />
          {!rows.length && <div className="empty">{nothing}{q.trim() ? ' for that search' : group === ALL ? '' : ' in this group'}.</div>}
        </Card>
        <p className="muted" style={{ fontSize: 13 }}>Updated {new Date(d.built).toLocaleString()} with each sync.</p>
      </div>
      {note && <div className={`dr-toast${note.bad ? ' bad' : ''}`} role="status">{note.msg}</div>}
    </div>
  )
}
