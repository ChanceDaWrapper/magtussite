import { useState } from 'react'
import { OUTCOMES, rates } from '../lib/drives'
import { pct } from '../lib/format'
import { TipRow } from './charts'

/** One team's drives as a segmented bar: how every possession ended. */
export function OutcomeBar({ r, height = 22, labels = true }: { r: ReturnType<typeof rates>; height?: number; labels?: boolean }) {
  const [hover, setHover] = useState<string | null>(null)
  return (
    <div style={{ position: 'relative' }}>
      <div style={{ display: 'flex', gap: 2, height }}>
        {OUTCOMES.map(o => {
          const v = r[o.key]
          if (v <= 0) return null
          return (
            <div key={o.key} onPointerEnter={() => setHover(o.key)} onPointerLeave={() => setHover(null)}
              style={{ width: `${v * 100}%`, background: o.color, borderRadius: 4, display: 'flex', alignItems: 'center', paddingLeft: 5, overflow: 'hidden',
                color: o.key === 'punt' || o.key === 'miss' ? 'var(--ink)' : '#fff', fontSize: 11.5, fontWeight: 700, opacity: hover && hover !== o.key ? 0.55 : 1 }}>
              {labels && v >= 0.09 ? `${Math.round(v * 100)}%` : ''}
            </div>
          )
        })}
      </div>
      {hover && (() => { const o = OUTCOMES.find(x => x.key === hover)!; return <div className="tip" style={{ left: 0, top: height + 4 }}><TipRow color={o.color} label={o.label} value={pct(r[o.key])} bold /></div> })()}
    </div>
  )
}

