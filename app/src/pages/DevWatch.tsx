import { useMemo, useState } from 'react'
import { sf, useFiles, useSeason, type Player } from '../lib/data'
import { playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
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
}

const TIER_KEYS = ['normal', 'star', 'superstar', 'xfactor']
const MODE: Record<string, string> = { light: 'one tier a season at most', hard: 'straight to target', down: 'drops only' }

const PILL = ['', 'st', 'ss', 'xf']             // the dev badges the rosters use (layout.css .pill.dev)

function Dev({ tier, names }: { tier: number; names: string[] }) {
  return <span className={`pill${PILL[tier] ? ` dev ${PILL[tier]}` : ''}`}>{names[tier] ?? '—'}</span>
}

export default function DevWatch() {
  const { season, current } = useSeason()
  const { league } = useLeague()
  const f = useFiles<{ dev: DevFile; players: Player[] }>({ dev: sf(season, 'dev_projections'), players: sf(season, 'players') })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const [group, setGroup] = useState('QB')
  const [changes, setChanges] = useState(true)
  const [q, setQ] = useState('')

  const g = f?.dev?.groups.find(x => x.key === group) ?? f?.dev?.groups[0]
  const rows = useMemo<Row[]>(() => {
    if (!f?.dev || !g) return []
    const n = f.dev.cols.length
    const all = g.rows.map(r => ({ ...Object.fromEntries(f.dev.cols.map((c, i) => [c, r[i]])), stats: r.slice(n) as (number | null)[] }) as Row)
    return all.filter(r => (!changes || r.prev !== r.proj) && (!q || r.name.toLowerCase().includes(q.toLowerCase())))
  }, [f, g, changes, q])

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
  const cols: ColDef<Row>[] = [
    { key: 'name', label: 'Player', desc: false, value: r => r.name,
      render: r => { const p = r.id != null ? players.get(r.id) : undefined
        return p ? <PlayerTag player={p} size={30} sub={`${r.pos} · ${r.ovr ?? '—'} OVR · age ${r.age ?? '—'}`} /> : <span><b>{r.name}</b> <small className="muted">{r.pos}</small></span> } },
    { key: 'move', label: 'Dev trait', value: r => (r.proj - r.prev) * 10 + r.proj,
      render: r => r.prev === r.proj
        ? <span style={{ whiteSpace: 'nowrap' }}><Dev tier={r.prev} names={names} />{r.held && <small className="muted"> held: {r.held}</small>}</span>
        : <span style={{ whiteSpace: 'nowrap' }}><Dev tier={r.prev} names={names} /><span className={r.proj > r.prev ? 'good' : 'bad'}>{r.proj > r.prev ? ' ▲ ' : ' ▼ '}</span><Dev tier={r.proj} names={names} /></span> },
    { key: 'score', label: 'Score', title: 'The engine’s grade, 0–100: stats, OVR and team record, weighted', align: 'r', strong: true, value: r => r.score },
    { key: 'team', label: 'Team', desc: false, value: r => r.team, render: r => <TeamTag team={r.team} abbr size={20} /> },
    { key: 'ovr', label: 'OVR', align: 'r', value: r => r.ovr },
    { key: 'statPct', label: 'Stats', title: 'Stat percentile within the position group', align: 'r', value: r => r.statPct },
    { key: 'ovrPct', label: 'OVR %', title: 'OVR percentile within the position group', align: 'r', value: r => r.ovrPct },
    { key: 'teamPct', label: 'Team', title: 'Team record score', align: 'r', value: r => r.teamPct },
    { key: 'g', label: 'G', align: 'r', value: r => r.g },
    ...g!.stats.map((s, i) => ({ key: `s${i}`, label: s, align: 'r' as const, value: (r: Row) => r.stats[i],
      render: (r: Row) => { const x = r.stats[i]; return x == null ? '—' : Number.isInteger(x) ? x.toLocaleString() : x.toFixed(1) } })),
  ]
  const w = d.weights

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
          <Tabs value={g?.key ?? group} onChange={setGroup} options={d.groups.map(x => ({ v: x.key, label: <>{x.key} <small className="muted">{x.up ? `▲${x.up}` : ''}{x.down ? ` ▼${x.down}` : ''}</small></> }))} />
          <input className="input" placeholder="Search players" value={q} onChange={e => setQ(e.target.value)} />
          <label className="chip" style={{ cursor: 'pointer', paddingLeft: 9 }}><input type="checkbox" checked={changes} onChange={e => setChanges(e.target.checked)} />Changes only</label>
        </div>
        <Card flush title={g?.label} sub={`${g?.up ?? 0} rising · ${g?.down ?? 0} falling · ${d.games ?? '—'}-game season graded${d.tfl ? '' : ' · no TFL typed in yet (scored as the position’s lowest)'}`}>
          <SortTable key={group + String(changes)} rows={rows} rowKey={r => `${r.id ?? r.name}-${r.team}`} cols={cols} initial="move" limit={60} />
          {!rows.length && <div className="empty">{changes ? 'No changes suggested in this group.' : 'No players match.'}</div>}
        </Card>
        <p className="muted" style={{ fontSize: 13 }}>Updated {new Date(d.built).toLocaleString()} with each sync.</p>
      </div>
    </div>
  )
}
