import { useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { playerHref, seasonLabel, useSeason, type Game, type Player, type Team } from '../lib/data'
import { pct } from '../lib/format'
import { useLeague } from '../lib/league'
import { ownerSlug } from '../../server/owners.js'

export function slug(team: string) {
  return team.toLowerCase().replace(/ /g, '-')
}
export function logoOf(team: string) {
  return `/logos/${slug(team)}.png`
}

export function Logo({ team, size = 24 }: { team: string; size?: number }) {
  return <img className="logo" src={logoOf(team)} width={size} height={size} alt="" loading="lazy" />
}

/** An owner's name, linked to their profile (/owners/:slug). Nothing when there is no owner. */
export function OwnerLink({ name }: { name?: string | null }) {
  return name ? <Link to={`/owners/${ownerSlug(name)}`}>{name}</Link> : null
}

/** A team's logo and name, linked to the team. `owner` adds the owner's name after it, linked to their profile. */
export function TeamTag({ team, size = 22, abbr, link = true, sub, owner }: { team: Team | string; size?: number; abbr?: boolean; link?: boolean; sub?: ReactNode; owner?: string | null }) {
  const name = typeof team === 'string' ? team : team.name
  const text = abbr && typeof team !== 'string' ? team.abbr : name
  if (owner && link) {
    return (
      <span className="team-tag">
        <Link to={`/teams/${slug(name)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minWidth: 0 }}><Logo team={name} size={size} /><span>{text}</span></Link>
        <small className="muted" style={{ fontWeight: 500 }}><OwnerLink name={owner} /></small>
      </span>
    )
  }
  const body = (
    <span className="team-tag">
      <Logo team={name} size={size} />
      <span>{text}{sub && <small className="muted" style={{ marginLeft: 6, fontWeight: 500 }}>{sub}</small>}</span>
    </span>
  )
  return link ? <Link to={`/teams/${slug(name)}`}>{body}</Link> : body
}

export function Avatar({ player, size = 36 }: { player?: Player | null; size?: number }) {
  const [bad, setBad] = useState(false)
  if (!player?.img || bad) {
    const init = player ? `${player.first?.[0] ?? ''}${player.last?.[0] ?? ''}` : '?'
    return <div className="avatar avatar-fallback" style={{ width: size, height: size, fontSize: size * 0.38 }}>{init}</div>
  }
  return <img className="avatar" src={player.img} width={size} height={size} alt="" loading="lazy" onError={() => setBad(true)}
    referrerPolicy="no-referrer" />
}

export function DevPill({ dev }: { dev: string }) {
  if (dev === 'Normal' || !dev) return null
  const cls = dev === 'X-Factor' ? 'xf' : dev === 'Superstar' ? 'ss' : 'st'
  // never "SS": that reads as strong safety next to a position
  const short = dev === 'X-Factor' ? 'XF' : dev === 'Superstar' ? 'Super' : 'Star'
  return <span className={`pill dev ${cls}`} title={dev}>{short}</span>
}

export function PlayerTag({ player, size = 34, sub }: { player: Player | undefined; size?: number; sub?: ReactNode }) {
  if (!player) return <span className="muted">Unknown player</span>
  return (
    <Link to={playerHref(player)} className="team-tag" style={{ gap: 10 }}>
      <Avatar player={player} size={size} />
      <span style={{ minWidth: 0 }}>
        <b style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis' }}>{player.name}</b>
        <small className="muted" style={{ fontWeight: 500 }}>{sub ?? `${player.pos} · ${player.team ?? 'Free agent'}`}</small>
      </span>
    </Link>
  )
}

/** A bad or stale address: say what's missing and give a way out. */
export function NotFound({ children }: { children: ReactNode }) {
  return <div className="empty">{children}<div style={{ marginTop: 8 }}><Link to="/">Back to home</Link></div></div>
}

export function Loading({ what = 'Loading' }: { what?: string }) {
  return <div className="loading"><div className="spinner" />{what}…</div>
}

/** Year tabs that switch the whole site's season (the same as the picker in the top bar), for pages that follow it.
 *  `only` limits it to those seasons (a player's, say: by season number, since two Maddens can share a year); with
 *  fewer than `min` to pick from it shows nothing. */
export function SeasonSwitch({ only, min = 2, onPick }: { only?: number[]; min?: number; onPick?: (season: number) => void }) {
  const { season, index, setSeason } = useSeason()
  const opts = [...(index?.seasons ?? [])].filter(s => !only || only.includes(s.season)).reverse()
  if (opts.length < min) return null
  return <Tabs value={String(season)} onChange={v => (onPick ?? setSeason)(Number(v))} options={opts.map(s => ({ v: String(s.season), label: seasonLabel(s, index) }))} />
}

export function PageHead({ eyebrow, title, children, right, seasons }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode; right?: ReactNode; seasons?: boolean }) {
  return (
    <div className="page-head fade-in" style={{ display: 'flex', gap: 16, alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap' }}>
      <div>
        {eyebrow && <div className="label eyebrow">{eyebrow}</div>}
        <h1 className="display">{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {(right || seasons) && <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>{seasons && <SeasonSwitch />}{right}</div>}
    </div>
  )
}

export function Tabs<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: ReactNode }[]; onChange: (v: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {options.map(o => (
        <button key={o.v} className={o.v === value ? 'on' : ''} onClick={() => onChange(o.v)} role="tab" aria-selected={o.v === value}>{o.label}</button>
      ))}
    </div>
  )
}

export function Card({ title, sub, children, right, flush, className = '' }: { title?: ReactNode; sub?: ReactNode; children: ReactNode; right?: ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`card ${flush ? 'flush' : ''} ${className} fade-in`}>
      {(title || right) && (
        <div className="card-head">
          <div>
            {title && <h2>{title}</h2>}
            {sub && <div className="sub">{sub}</div>}
          </div>
          {right}
        </div>
      )}
      {children}
    </section>
  )
}

export function Odds({ p, lock }: { p: number; lock?: number }) {
  if (lock === 1) return <span className="pill in">IN</span>
  if (lock === -1) return <span className="pill out">OUT</span>
  return <span className="num">{pct(p)}</span>
}

// ---------- SORTABLE TABLE ----------
export type ColDef<R> = {
  key: string; label: ReactNode; value?: (r: R) => number | string | null; render?: (r: R, i: number) => ReactNode
  align?: 'r' | 'c'; sort?: boolean; title?: string; strong?: boolean; desc?: boolean
}

export function SortTable<R>({ rows, cols, initial, initialDesc = true, limit, rowKey, rank, rowClass }: {
  rows: R[]; cols: ColDef<R>[]; initial?: string; initialDesc?: boolean; limit?: number; rowKey: (r: R) => string | number
  rank?: boolean; rowClass?: (r: R, i: number) => string
}) {
  const [sortKey, setSortKey] = useState(initial)
  const [desc, setDesc] = useState(initialDesc)
  const [shown, setShown] = useState(limit ?? Infinity)
  const sorted = useMemo(() => {
    const c = cols.find(c => c.key === sortKey)
    if (!c?.value) return rows
    const v = c.value
    return [...rows].sort((a, b) => {
      const x = v(a), y = v(b)
      if (x === y) return 0
      if (x === null || x === undefined) return 1
      if (y === null || y === undefined) return -1
      const s = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
      return desc ? -s : s
    })
  }, [rows, cols, sortKey, desc])
  const visible = sorted.slice(0, shown)
  return (
    <>
      <div className="table-wrap">
        <table className="t">
          <thead>
            <tr>
              {rank && <th className="rank">#</th>}
              {cols.map(c => {
                const can = c.sort !== false && !!c.value
                return (
                  <th key={c.key} title={c.title} className={`${c.align ?? ''} ${can ? 'sortable' : ''} ${sortKey === c.key ? 'sorted' : ''}`}
                    onClick={() => {
                      if (!can) return
                      if (sortKey === c.key) setDesc(!desc)
                      else { setSortKey(c.key); setDesc(c.desc ?? (typeof c.value!(rows[0]) === 'number')) }
                    }}>
                    {c.label}{sortKey === c.key ? (desc ? ' ↓' : ' ↑') : ''}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => (
              <tr key={rowKey(r)} className={rowClass?.(r, i)}>
                {rank && <td className="rank">{i + 1}</td>}
                {cols.map(c => (
                  <td key={c.key} className={`${c.align ?? ''} ${c.strong ? 'strong' : ''}`}>
                    {c.render ? c.render(r, i) : c.value ? fmtCell(c.value(r)) : null}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length > shown && (
        <div style={{ textAlign: 'center', padding: 12 }}>
          <button className="select" style={{ cursor: 'pointer' }} onClick={() => setShown(shown + (limit ?? 25) * 2)}>
            Show more ({sorted.length - shown} left)
          </button>
        </div>
      )}
    </>
  )
}

function fmtCell(v: number | string | null) {
  if (v === null || v === undefined) return '—'
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-US') : v.toFixed(1)
  return v
}

// ---------- GAME CARD ----------
export function GameCard({ g }: { g: Game }) {
  const { teams } = useLeague()
  const ab = (t: string) => teams.get(t)?.abbr ?? t
  const played = g.status !== 'upcoming'
  const homeWon = played && (g.hs ?? 0) > (g.as ?? 0)
  const awayWon = played && (g.as ?? 0) > (g.hs ?? 0)
  const fav = g.line ? (g.line.spread > 0 ? g.home : g.away) : null
  const upset = g.status === 'final' && g.line && Math.abs(g.line.spread) >= 3 && ((homeWon && fav === g.away) || (awayWon && fav === g.home))
  return (
    <Link to={`/games/${g.id}`} className="game-card">
      <div className={`row ${played && !awayWon ? 'lost' : ''}`}>
        <Logo team={g.away} size={24} /><b>{g.away}</b>
        <span className="score">{played ? g.as : ''}</span>
      </div>
      <div className={`row ${played && !homeWon ? 'lost' : ''}`}>
        <Logo team={g.home} size={24} /><b>{g.home}</b>
        <span className="score">{played ? g.hs : ''}</span>
      </div>
      <div className="meta">
        <span>
          {played ? (g.status === 'final' ? 'Final' : g.status === 'simmed' ? 'Simmed' : 'Force win') : g.line ? `${pct(g.line.hwp)} ${g.home}` : 'Scheduled'}
          {g.gotw && <span className="pill gold" style={{ marginLeft: 6 }}>GOTW</span>}
          {upset && <span className="pill out" style={{ marginLeft: 6 }}>Upset</span>}
        </span>
        {g.line && <span>{Math.abs(g.line.spread) < 0.25 ? 'PK' : `${g.line.spread > 0 ? ab(g.home) : ab(g.away)} −${Math.round(Math.abs(g.line.spread) * 2) / 2}`}</span>}
      </div>
    </Link>
  )
}
