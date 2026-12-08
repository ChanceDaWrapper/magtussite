import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { sf, useFiles, useSeason, playerHref, type AbilitiesFile, type Player } from '../lib/data'
import { ABILITY_COLOR } from '../lib/card'
import { Card, Loading, PageHead, Tabs } from '../components/ui'

type Show = 'can_get' | 'has' | 'both'
const SHOWS: { v: Show; label: string }[] = [{ v: 'can_get', label: 'Can get it' }, { v: 'has', label: 'Has it' }, { v: 'both', label: 'Both' }]

/** Pick an ability, see who qualifies for it (abilities.json), best tier and rating first. */
export default function Abilities() {
  const { season } = useSeason()
  const [params, setParams] = useSearchParams()
  const q = params.get('q') ?? ''
  const showRaw = params.get('show')
  const show: Show = showRaw === 'has' || showRaw === 'both' ? showRaw : 'can_get'
  const f = useFiles<{ ab: AbilitiesFile | null; players: Player[] }>({ ab: sf(season, 'abilities'), players: sf(season, 'players') })
  const byId = useMemo(() => new Map((f?.players ?? []).map(p => [p.id, p])), [f])
  if (!f) return <Loading />
  if (!f.ab) return <div><PageHead title="Abilities" /><p className="muted">No ability data for this season yet.</p></div>
  const names = Object.keys(f.ab.index)
  const exact = names.find(n => n.toLowerCase() === q.toLowerCase())
  const matches = q ? names.filter(n => n.toLowerCase().includes(q.toLowerCase())) : []
  const pick = exact ?? (matches.length === 1 ? matches[0] : null)
  const all = pick ? f.ab.index[pick] : []
  const who = all.filter(w => show === 'both' ? true : show === 'has' ? w.has : (w.can ?? true))
  const setShow = (v: Show) => { const n = new URLSearchParams(params); if (v === 'can_get') n.delete('show'); else n.set('show', v); setParams(n, { replace: true }) }
  return (
    <div>
      <PageHead eyebrow="Abilities" title="Who qualifies">Search an ability to see every player who meets its requirements right now.</PageHead>
      <Card>
        <input className="input" list="ability-names" value={q} placeholder="Ability name…" autoFocus
          onChange={e => setParams(e.target.value ? (show === 'can_get' ? { q: e.target.value } : { q: e.target.value, show }) : {}, { replace: true })} />
        <div style={{ marginTop: 10 }}><Tabs value={show} onChange={setShow} options={SHOWS.map(s => ({ v: s.v, label: s.label }))} /></div>
        <datalist id="ability-names">{names.map(n => <option key={n} value={n} />)}</datalist>
        {q && !pick && (matches.length ? <p className="muted">{matches.slice(0, 12).map(n => (
          <button key={n} className="btn" style={{ marginRight: 6 }} onClick={() => setParams(show === 'can_get' ? { q: n } : { q: n, show }, { replace: true })}>{n}</button>))}</p>
          : <p className="muted">No ability matches “{q}”.</p>)}
      </Card>
      {pick && (
        <Card title={pick} sub={`${who.length} ${show === 'has' ? 'have it' : show === 'both' ? 'have it or can get it' : 'qualify'}`} flush>
          <table className="table">
            <thead><tr><th>Player</th><th>Pos</th><th>Team</th><th>Tier</th><th>Rating</th>{show === 'both' && <th>Status</th>}</tr></thead>
            <tbody>
              {who.slice(0, 300).map(w => {
                const p = byId.get(w.id)
                return (
                  <tr key={w.id}>
                    <td>{p ? <Link to={playerHref(p)}>{p.name}</Link> : w.id}</td>
                    <td>{w.pos}</td><td>{p?.team ?? 'FA'}</td>
                    <td style={{ color: ABILITY_COLOR[w.tier] }}>{w.tier}{w.estimated ? ' (est.)' : ''}</td>
                    <td className="num">{w.rating ?? '—'}</td>
                    {show === 'both' && <td>{w.has ? <span className="ab-badge has">✓ Has it</span> : <span className="ab-badge can">Can get</span>}</td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  )
}
