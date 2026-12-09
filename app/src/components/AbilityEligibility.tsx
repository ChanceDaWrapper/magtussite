import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchJson, sf, type AbilitiesFile } from '../lib/data'
import { ABILITY_COLOR } from '../lib/card'
import { Card } from './ui'

const TIER_COLOR = { ...ABILITY_COLOR }
const TIER_ORDER = ['X-Factor', 'Gold', 'Silver', 'Bronze']

/** Filled check badge for an ability he has equipped. */
const HasIt = () => <span className="ab-badge has">✓ Has it</span>

/** What a player has, qualifies for and is close to (abilities.json, worked out by abilities.py), then the rest folded away.
 *  An ability he has is only under Has, never repeated under Eligible, Close or Not eligible. */
function AbilityEligibilityCard({ ab, id, pos, dev }: { ab: AbilitiesFile | null; id: number; pos: string; dev: string }) {
  const [showRest, setShowRest] = useState(false)
  const row = ab?.players[String(id)]
  if (!ab || !row) return null
  const csvPos = ab.positions[pos]
  const have = new Set(row.equipped)
  const listed = new Set([...row.eligible.map(e => e.ability), ...row.close.map(c => c.ability), ...(row.missing ?? []).map(m => m.ability), ...row.equipped])
  const unknown = new Set(ab.unknown[csvPos] ?? [])
  const eligible = row.eligible.filter(e => !have.has(e.ability))
  const close = row.close.filter(c => !have.has(c.ability))
  // His tier in what he holds: from his eligible list, else the ability's index (which also lists holders who no longer qualify).
  const held = row.equipped.map(name => {
    const now = row.eligible.find(e => e.ability === name)
    return { name, tier: now?.tier ?? ab.index[name]?.find(w => w.id === id)?.tier ?? '', gone: !now }
  })
  const rest = (ab.catalog[csvPos] ?? []).filter(([name]) => !listed.has(name))
  const estimated = row.ovr_match === 'off'
  return (
    <Card title="Ability eligibility" sub={estimated
      ? `Estimated: the calculated rating (${row.calc}) is off from his stored Overall, so check these in game`
      : `${dev} · best archetype ${row.best ?? '—'}`}>
      <section className="ab-sec has">
        <h3>Has <span className="muted">({held.length})</span></h3>
        <hr />
        {held.length === 0 ? <p className="muted">None.</p> : (
          <div className="ability-grid">
            {held.map(h => (
              <div key={h.name} className="ability" style={{ borderTopColor: TIER_COLOR[h.tier] ?? 'var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                  <b><Link to={`/abilities?q=${encodeURIComponent(h.name)}`}>{h.name}</Link></b>
                  <HasIt />
                </div>
                <small className="muted">{h.tier || '—'}{h.gone ? ' · no longer meets requirements' : ''}</small>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="ab-sec now">
        <h3>Eligible for <span className="muted">({eligible.length})</span></h3>
        <hr />
        {eligible.length === 0 ? <p className="muted">None.</p> : TIER_ORDER.map(tier => {
          const list = eligible.filter(e => e.tier === tier)
          if (!list.length) return null
          return (
            <div key={tier}>
              <h4 className="label ab-sub" style={{ color: TIER_COLOR[tier] }}>{tier} ({list.length})</h4>
              <div className="ability-grid">
                {list.map(e => (
                  <div key={e.ability} className="ability" style={{ borderTopColor: TIER_COLOR[e.tier] ?? 'var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                      <b><Link to={`/abilities?q=${encodeURIComponent(e.ability)}`}>{e.ability}</Link></b>
                      <span className="muted" style={{ fontSize: 12 }}>Can get</span>
                    </div>
                    <small className="muted">{e.type} · slots {e.slots || '—'}{e.estimated ? ' · estimated' : ''}</small>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </section>
      <section className="ab-sec close">
        <h3>Close <span className="muted">({close.length})</span></h3>
        <hr />
        {close.length === 0 ? <p className="muted">None within 3 points.</p> : (
          <div className="ability-grid">
            {close.map(c => (
              <div key={c.ability} className="ability" style={{ borderTopColor: TIER_COLOR[c.tier] ?? 'var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                  <b>{c.ability}</b>
                  <span className="label" style={{ color: TIER_COLOR[c.tier] }}>to {c.tier}</span>
                </div>
                <small className="muted">{c.missing.map(m => `${m.attr} −${m.short}`).join(' · ')}{c.estimated ? ' · estimated' : ''}</small>
              </div>
            ))}
          </div>
        )}
      </section>
      {(row.missing?.length ?? 0) > 0 && (
        <p className="muted" style={{ marginTop: 12 }}>{row.missing!.map(m => `${m.ability}: ${m.reason}`).join(' · ')}</p>
      )}
      {unknown.size > 0 && <p className="muted" style={{ marginTop: 12 }}>Requirements unknown, ask an admin: {[...unknown].join(', ')}.</p>}
      {rest.length > 0 && (
        <section className="ab-sec rest">
          <h3>Not eligible <span className="muted">({rest.length})</span></h3>
          <button className="btn" onClick={() => setShowRest(v => !v)}>{showRest ? 'Hide' : 'Show'} not eligible</button>
          {showRest && <p style={{ marginTop: 10, display: 'flex', gap: '4px 12px', flexWrap: 'wrap' }}>{rest.map(([name, type]) => (
            <span key={name} className="muted">{name}{type === 'X-Factor' ? ' (X-Factor)' : ''}</span>))}</p>}
        </section>
      )}
    </Card>
  )
}

/** The card on a player page. abilities.json is big, so it's fetched only once this spot scrolls near view (never on page load). */
export function AbilityEligibility({ season, id, pos, dev }: { season: number; id: number; pos: string; dev: string }) {
  const path = sf(season, 'abilities')
  const spot = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<{ path: string; ab: AbilitiesFile | null } | null>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = spot.current
    if (near || !el) return
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setNear(true) }, { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [near])
  useEffect(() => {
    if (!near) return
    let alive = true
    fetchJson<AbilitiesFile>(path).catch(() => null).then(ab => { if (alive) setState({ path, ab }) })
    return () => { alive = false }
  }, [near, path])
  return <div ref={spot}>{state?.path === path && <AbilityEligibilityCard ab={state.ab} id={id} pos={pos} dev={dev} />}</div>
}
