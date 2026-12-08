import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AbilitiesFile } from '../lib/data'
import { ABILITY_COLOR } from '../lib/card'
import { Card } from './ui'

const TIER_COLOR = { ...ABILITY_COLOR }
const TIER_ORDER = ['X-Factor', 'Gold', 'Silver', 'Bronze']

/** Filled check badge for an ability he has equipped. */
const HasIt = () => <span className="ab-badge has">✓ Has it</span>

/** What a player qualifies for (abilities.json, worked out by abilities.py): eligible now, close, and the rest folded away. */
export function AbilityEligibility({ ab, id, pos, dev }: { ab: AbilitiesFile | null; id: number; pos: string; dev: string }) {
  const [showRest, setShowRest] = useState(false)
  const row = ab?.players[String(id)]
  if (!ab || !row) return null
  const csvPos = ab.positions[pos]
  const have = new Set(row.equipped)
  const listed = new Set([...row.eligible.map(e => e.ability), ...row.close.map(c => c.ability), ...(row.missing ?? []).map(m => m.ability)])
  const unknown = new Set(ab.unknown[csvPos] ?? [])
  const gone = row.equipped.filter(n => !row.eligible.some(e => e.ability === n))
  const rest = (ab.catalog[csvPos] ?? []).filter(([name]) => !listed.has(name))
  const estimated = row.ovr_match === 'off'
  return (
    <Card title="Ability eligibility" sub={estimated
      ? `Estimated: the calculated rating (${row.calc}) is off from his stored Overall, so check these in game`
      : `${dev} · best archetype ${row.best ?? '—'}`}>
      <section className="ab-sec now">
        <h3>Eligible now <span className="muted">({row.eligible.length})</span></h3>
        <hr />
        {row.eligible.length === 0 ? <p className="muted">Nothing yet.</p> : TIER_ORDER.map(tier => {
          const list = row.eligible.filter(e => e.tier === tier)
          if (!list.length) return null
          return (
            <div key={tier}>
              <h4 className="label ab-sub" style={{ color: TIER_COLOR[tier] }}>{tier} ({list.length})</h4>
              <div className="ability-grid">
                {list.map(e => (
                  <div key={e.ability} className="ability" style={{ borderTopColor: TIER_COLOR[e.tier] ?? 'var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                      <b><Link to={`/abilities?q=${encodeURIComponent(e.ability)}`}>{e.ability}</Link></b>
                      {have.has(e.ability) ? <HasIt /> : <span className="muted" style={{ fontSize: 12 }}>Can get</span>}
                    </div>
                    <small className="muted">{e.type} · slots {e.slots || '—'}{e.estimated ? ' · estimated' : ''}</small>
                  </div>
                ))}
              </div>
            </div>
          )
        })}
        {gone.length > 0 && (
          <div>
            <h4 className="label ab-sub">Equipped, but no longer meets the requirements ({gone.length})</h4>
            <p style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: 0 }}>{gone.map(n => <span key={n}><b>{n}</b> <HasIt /></span>)}</p>
          </div>
        )}
      </section>
      <section className="ab-sec close">
        <h3>Close <span className="muted">({row.close.length})</span></h3>
        <hr />
        {row.close.length === 0 ? <p className="muted">Nothing within 3 points.</p> : (
          <div className="ability-grid">
            {row.close.map(c => (
              <div key={c.ability} className="ability" style={{ borderTopColor: TIER_COLOR[c.tier] ?? 'var(--border)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                  <b>{c.ability}</b>
                  {have.has(c.ability) ? <HasIt /> : <span className="label" style={{ color: TIER_COLOR[c.tier] }}>to {c.tier}</span>}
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
            <span key={name} className="muted">{name}{type === 'X-Factor' ? ' (X-Factor)' : ''}{have.has(name) && <> <HasIt /></>}</span>))}</p>}
        </section>
      )}
    </Card>
  )
}
