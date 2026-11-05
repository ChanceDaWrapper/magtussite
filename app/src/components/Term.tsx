import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GLOSSARY } from '../lib/glossary'

/** A word with a dotted underline that explains itself on hover, focus or tap (GLOSSARY[k]). */
export function Term({ k, children }: { k: string; children?: ReactNode }) {
  const g = GLOSSARY[k]
  const ref = useRef<HTMLSpanElement>(null)
  const [at, setAt] = useState<{ x: number; y: number; up: boolean } | null>(null)
  if (!g) return <>{children}</>
  function show() {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const x = Math.min(Math.max(r.left + r.width / 2, 150), window.innerWidth - 150)
    const up = r.bottom + 140 > window.innerHeight
    setAt({ x, y: up ? r.top - 8 : r.bottom + 8, up })
  }
  return (
    <span ref={ref} className="term" tabIndex={0} onPointerEnter={e => e.pointerType === 'mouse' && show()} onPointerLeave={() => setAt(null)}
      onFocus={show} onBlur={() => setAt(null)} onClick={e => { e.stopPropagation(); if (at) setAt(null); else show() }}>
      {children ?? g.term}
      {at && createPortal(
        <div className="term-pop" role="tooltip" style={{ left: at.x, top: at.y, transform: `translate(-50%, ${at.up ? '-100%' : '0'})` }}>
          <b>{g.term}</b>{g.text}
        </div>, document.body)}
    </span>
  )
}
