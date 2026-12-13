import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchJson, sf, useSeason, type Player } from '../lib/data'
import { useLeague } from '../lib/league'
import { fmtValue } from '../lib/format'
import { pickEquiv } from '../lib/pickequiv'
import { Avatar, Logo, slug } from './ui'

type Hit = { kind: 'team'; name: string; sub: string } | { kind: 'player'; p: Player }

function norm(s: string) {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '')
}

/** A search box over teams and players. onPick defaults to opening the page. */
export function PlayerSearch({ placeholder = 'Search players & teams', onPick, playersOnly, width = 240 }: {
  placeholder?: string; onPick?: (p: Player) => void; playersOnly?: boolean; width?: number
}) {
  const { season } = useSeason()
  const { league } = useLeague()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [players, setPlayers] = useState<Player[] | null>(null)
  const [sel, setSel] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const load = () => { if (!players) fetchJson<Player[]>(sf(season, 'players')).then(setPlayers).catch(() => setPlayers([])) }
  useEffect(() => { setPlayers(null) }, [season])
  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const hits = useMemo<Hit[]>(() => {
    const k = norm(q.trim())
    if (k.length < 2) return []
    const out: Hit[] = []
    if (!playersOnly) {
      for (const t of league.teams) {
        if (norm(`${t.city} ${t.name} ${t.abbr} ${t.owner} ${t.ownerTag ?? ''}`).includes(k)) out.push({ kind: 'team', name: t.name, sub: `${t.city} · ${t.owner || 'CPU'}` })
      }
    }
    const ps = (players ?? []).filter(p => norm(p.name).includes(k))
      .sort((a, b) => Number(norm(b.name).startsWith(k) || norm(b.last ?? '').startsWith(k)) - Number(norm(a.name).startsWith(k) || norm(a.last ?? '').startsWith(k)) || b.ovr - a.ovr)
    for (const p of ps.slice(0, 8)) out.push({ kind: 'player', p })
    return out.slice(0, 10)
  }, [q, players, league, playersOnly])

  function choose(h: Hit) {
    setOpen(false); setQ('')
    if (h.kind === 'team') nav(`/teams/${slug(h.name)}`)
    else if (onPick) onPick(h.p)
    else nav(`/players/${h.p.id}`)
  }

  return (
    <div ref={box} style={{ position: 'relative', width }}>
      <input className="input" style={{ width: '100%' }} placeholder={placeholder} value={q} onFocus={() => { load(); setOpen(true) }}
        onChange={e => { setQ(e.target.value); setOpen(true); setSel(0) }}
        onKeyDown={e => {
          if (e.key === 'ArrowDown') { setSel(s => Math.min(s + 1, hits.length - 1)); e.preventDefault() }
          if (e.key === 'ArrowUp') { setSel(s => Math.max(s - 1, 0)); e.preventDefault() }
          if (e.key === 'Enter' && hits[sel]) choose(hits[sel])
          if (e.key === 'Escape') setOpen(false)
        }} aria-label={placeholder} />
      {open && hits.length > 0 && (
        <div className="tip" style={{ position: 'absolute', top: 40, left: 0, right: 0, pointerEvents: 'auto', padding: 4, maxWidth: 'none' }}>
          {hits.map((h, i) => (
            <button key={h.kind === 'team' ? h.name : h.p.id} onMouseEnter={() => setSel(i)} onClick={() => choose(h)}
              style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%', border: 0, background: i === sel ? 'var(--surface-2)' : 'transparent', padding: '6px 8px', borderRadius: 8, cursor: 'pointer', textAlign: 'left' }}>
              {h.kind === 'team' ? <Logo team={h.name} size={26} /> : <Avatar player={h.p} size={26} />}
              <span style={{ minWidth: 0 }}>
                <b style={{ display: 'block' }}>{h.kind === 'team' ? h.name : h.p.name}</b>
                <small className="muted">{h.kind === 'team' ? h.sub : `${h.p.pos} · ${h.p.team ?? 'Free agent'} · ${h.p.ovr} OVR${h.p.tv != null ? ` · ${fmtValue(h.p.tv)} value ${pickEquiv(h.p.tv)}` : ''}`}</small>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
