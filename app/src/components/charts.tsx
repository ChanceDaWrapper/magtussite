import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { scaleLinear, scalePoint, scaleBand } from 'd3-scale'
import { line as d3line, area as d3area, curveMonotoneX, curveBumpX, curveLinear } from 'd3-shape'

// ---------- SIZE ----------
export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [w, setW] = useState(0)
  useLayoutEffect(() => {
    if (!ref.current) return
    const el = ref.current
    setW(el.clientWidth)
    const ro = new ResizeObserver(() => setW(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

// ---------- TOOLTIP ----------
export function Tip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const right = x > width * 0.6
  const style: React.CSSProperties = { top: Math.max(0, y - 10), opacity: 1 }
  if (right) style.right = width - x + 14
  else style.left = x + 14
  return <div className="tip" style={style}>{children}</div>
}
export function TipRow({ color, label, value, bold }: { color?: string; label: ReactNode; value?: ReactNode; bold?: boolean }) {
  return (
    <div className="tip-row" style={bold ? { fontWeight: 700 } : undefined}>
      {color && <span className="k" style={{ background: color }} />}
      <span>{label}</span>
      {value !== undefined && <span className="v">{value}</span>}
    </div>
  )
}

// ---------- LINE CHART ----------
export type LSeries = { id: string; label: string; color: string; values: (number | null)[]; logo?: string }

type LineProps = {
  series: LSeries[]
  x: string[]
  height?: number
  yDomain?: [number, number]
  invert?: boolean
  yTicks?: number[]
  yFmt?: (v: number) => string
  tipFmt?: (v: number) => string
  highlight?: string[]
  curve?: 'bump' | 'monotone' | 'linear'
  endLogos?: boolean | 'highlight'
  area?: boolean
  tipLimit?: number
  onPick?: (id: string) => void
  refLine?: number
}

export function LineChart(props: LineProps) {
  const { series, x, height = 320, invert, yFmt = v => String(v), tipFmt = yFmt, highlight = [], curve = 'monotone',
    endLogos, area, tipLimit = 8, onPick, refLine } = props
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<{ i: number; id: string | null; px: number; py: number } | null>(null)
  const logoRoom = endLogos ? 30 : 12
  const m = { l: 40, r: logoRoom, t: 12, b: 26 }
  const iw = Math.max(10, width - m.l - m.r), ih = height - m.t - m.b

  const all = series.flatMap(s => s.values.filter((v): v is number => v !== null))
  const dom: [number, number] = props.yDomain ?? [Math.min(0, ...all), Math.max(1, ...all)]
  const xs = scalePoint<number>().domain(x.map((_, i) => i)).range([0, iw]).padding(0.02)
  const ys = scaleLinear().domain(dom).range(invert ? [0, ih] : [ih, 0])
  const ticks = props.yTicks ?? ys.ticks(5)
  const cv = curve === 'bump' ? curveBumpX : curve === 'linear' ? curveLinear : curveMonotoneX
  const gen = d3line<number | null>().defined(v => v !== null).x((_, i) => xs(i)!).y(v => ys(v as number)).curve(cv)
  const areaGen = d3area<number | null>().defined(v => v !== null).x((_, i) => xs(i)!).y0(ys(Math.max(dom[0], 0))).y1(v => ys(v as number)).curve(cv)

  const active = new Set(highlight)
  if (hover?.id) active.add(hover.id)
  const dimOthers = active.size > 0
  const ordered = [...series].sort((a, b) => Number(active.has(a.id)) - Number(active.has(b.id)))
  const step = x.length > 1 ? iw / (x.length - 1) : iw
  const labelEvery = Math.max(1, Math.ceil(28 / step))

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const box = (e.currentTarget as SVGRectElement).getBoundingClientRect()
    const px = e.clientX - box.left, py = e.clientY - box.top
    const i = Math.max(0, Math.min(x.length - 1, Math.round(px / (step || 1))))
    let best: string | null = null, bestD = 16
    for (const s of series) {
      const v = s.values[i]
      if (v === null || v === undefined) continue
      const d = Math.abs(ys(v) - py)
      if (d < bestD) { bestD = d; best = s.id }
    }
    setHover({ i, id: best, px: px + m.l, py: py + m.t })
  }

  const tipRows = useMemo(() => {
    if (!hover) return []
    const rows = series.map(s => ({ s, v: s.values[hover.i] })).filter(r => r.v !== null && r.v !== undefined) as { s: LSeries; v: number }[]
    rows.sort((a, b) => (invert ? a.v - b.v : b.v - a.v))
    const focus = hover.id ? rows.filter(r => r.s.id === hover.id) : []
    const hl = rows.filter(r => active.has(r.s.id) && r.s.id !== hover.id)
    const rest = rows.filter(r => !active.has(r.s.id))
    return [...focus, ...hl, ...(dimOthers && series.length > tipLimit ? [] : rest)].slice(0, tipLimit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hover, series])

  return (
    <div className="chart" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height}>
          <g transform={`translate(${m.l},${m.t})`}>
            {ticks.map(t => (
              <g key={t}>
                <line className="gridline" x1={0} x2={iw} y1={ys(t)} y2={ys(t)} />
                <text x={-8} y={ys(t)} dy="0.32em" textAnchor="end">{yFmt(t)}</text>
              </g>
            ))}
            {refLine !== undefined && <line className="baseline" x1={0} x2={iw} y1={ys(refLine)} y2={ys(refLine)} strokeDasharray="0" />}
            {x.map((lab, i) => (i % labelEvery === 0 || i === x.length - 1) && (
              <text key={i} x={xs(i)} y={ih + 18} textAnchor="middle">{lab}</text>
            ))}
            {area && ordered.map(s => (
              <path key={`a${s.id}`} d={areaGen(s.values) ?? ''} fill={s.color} opacity={dimOthers && !active.has(s.id) ? 0 : 0.1} />
            ))}
            {ordered.map(s => {
              const on = !dimOthers || active.has(s.id)
              return (
                <path key={s.id} d={gen(s.values) ?? ''} fill="none" stroke={on ? s.color : 'var(--axis)'}
                  strokeOpacity={on ? 1 : 0.55} strokeWidth={on && dimOthers ? 3 : 2} strokeLinejoin="round" strokeLinecap="round" />
              )
            })}
            {hover && <line x1={xs(hover.i)} x2={xs(hover.i)} y1={0} y2={ih} stroke="var(--axis)" />}
            {hover && tipRows.map(({ s, v }) => (
              <circle key={s.id} cx={xs(hover.i)} cy={ys(v)} r={4.5} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
            ))}
            {endLogos && series.map(s => {
              if (endLogos === 'highlight' && dimOthers && !active.has(s.id)) return null
              let li = s.values.length - 1
              while (li >= 0 && (s.values[li] === null || s.values[li] === undefined)) li--
              if (li < 0) return null
              const v = s.values[li] as number
              const on = !dimOthers || active.has(s.id)
              return s.logo ? (
                <image key={`l${s.id}`} href={s.logo} x={xs(li)! + 5} y={ys(v) - 10} width={20} height={20} opacity={on ? 1 : 0.35} />
              ) : (
                <circle key={`l${s.id}`} cx={xs(li)} cy={ys(v)} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />
              )
            })}
            <rect x={0} y={0} width={iw} height={ih} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setHover(null)}
              onClick={() => hover?.id && onPick?.(hover.id)} style={{ cursor: onPick && hover?.id ? 'pointer' : 'crosshair' }} />
          </g>
        </svg>
      )}
      {hover && tipRows.length > 0 && (
        <Tip x={hover.px} y={hover.py} width={width}>
          <div className="tip-title">{x[hover.i]}</div>
          {tipRows.map(({ s, v }) => <TipRow key={s.id} color={s.color} label={s.label} value={tipFmt(v)} bold={s.id === hover.id} />)}
        </Tip>
      )}
    </div>
  )
}

// ---------- SCATTER (logos as marks) ----------
export type SPoint = { id: string; x: number; y: number; color: string; logo?: string; label: string; size?: number; tag?: string }

export function Scatter({ points, height = 380, xLabel, yLabel, xFmt = String, yFmt = String, tip, onPick, quadrants, highlight, round, avgLines = true, diagonal }: {
  points: SPoint[]; height?: number; xLabel: string; yLabel: string; xFmt?: (v: number) => string; yFmt?: (v: number) => string
  /** Corner labels, in this order: top right, top left, bottom left, bottom right (up and right = high x, high y). */
  tip: (p: SPoint) => ReactNode; onPick?: (id: string) => void; quadrants?: [string, string, string, string]; highlight?: string | null
  round?: boolean; avgLines?: boolean; diagonal?: boolean   // diagonal: the y = x line (e.g. actual = expected)
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<SPoint | null>(null)
  const m = { l: 44, r: 18, t: 16, b: 38 }
  const iw = Math.max(10, width - m.l - m.r), ih = height - m.t - m.b
  const xv = points.map(p => p.x), yv = points.map(p => p.y)
  const pad = (a: number[]) => { const lo = Math.min(...a), hi = Math.max(...a), d = (hi - lo) * 0.08 || 1; return [lo - d, hi + d] as [number, number] }
  const xs = scaleLinear().domain(pad(xv)).range([0, iw]).nice()
  const ys = scaleLinear().domain(pad(yv)).range([ih, 0]).nice()
  const xm = xv.reduce((a, b) => a + b, 0) / (xv.length || 1), ym = yv.reduce((a, b) => a + b, 0) / (yv.length || 1)
  return (
    <div className="chart" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height}>
          <g transform={`translate(${m.l},${m.t})`}>
            {ys.ticks(5).map(t => <g key={`y${t}`}><line className="gridline" x1={0} x2={iw} y1={ys(t)} y2={ys(t)} /><text x={-8} y={ys(t)} dy="0.32em" textAnchor="end">{yFmt(t)}</text></g>)}
            {xs.ticks(6).map(t => <g key={`x${t}`}><line className="gridline" y1={0} y2={ih} x1={xs(t)} x2={xs(t)} /><text y={ih + 16} x={xs(t)} textAnchor="middle">{xFmt(t)}</text></g>)}
            <defs><clipPath id="round-mark" clipPathUnits="objectBoundingBox"><circle cx={0.5} cy={0.5} r={0.5} /></clipPath></defs>
            {avgLines && <line className="baseline" x1={xs(xm)} x2={xs(xm)} y1={0} y2={ih} />}
            {avgLines && <line className="baseline" x1={0} x2={iw} y1={ys(ym)} y2={ys(ym)} />}
            {diagonal && (() => {
              const lo = Math.max(xs.domain()[0], ys.domain()[0]), hi = Math.min(xs.domain()[1], ys.domain()[1])
              return lo < hi ? <line className="baseline" strokeDasharray="4 4" x1={xs(lo)} y1={ys(lo)} x2={xs(hi)} y2={ys(hi)} /> : null
            })()}
            {quadrants && (
              <g className="ink2-text" style={{ opacity: 0.7 }}>
                <text x={iw - 4} y={12} textAnchor="end" className="ink2-text">{quadrants[0]}</text>
                <text x={4} y={12} className="ink2-text">{quadrants[1]}</text>
                <text x={4} y={ih - 6} className="ink2-text">{quadrants[2]}</text>
                <text x={iw - 4} y={ih - 6} textAnchor="end" className="ink2-text">{quadrants[3]}</text>
              </g>
            )}
            <text x={iw / 2} y={ih + 32} textAnchor="middle" className="ink2-text">{xLabel}</text>
            <text transform={`translate(${-34},${ih / 2}) rotate(-90)`} textAnchor="middle" className="ink2-text">{yLabel}</text>
            {points.map(p => {
              const s = p.size ?? 26
              const dim = highlight && highlight !== p.id
              return (
                <g key={p.id} transform={`translate(${xs(p.x)},${ys(p.y)})`} style={{ cursor: onPick ? 'pointer' : 'default', opacity: dim ? 0.3 : 1 }}
                  onPointerEnter={() => setHover(p)} onPointerLeave={() => setHover(null)} onClick={() => onPick?.(p.id)}>
                  <circle r={s / 2 + 3} fill="var(--surface)" stroke={p.color} strokeWidth={hover?.id === p.id ? 3 : round ? 2.5 : 1.5} />
                  {p.logo ? <image href={p.logo} x={-s / 2} y={-s / 2} width={s} height={s} clipPath={round ? 'url(#round-mark)' : undefined} preserveAspectRatio="xMidYMin slice" /> : <circle r={5} fill={p.color} />}
                  {p.tag && <text y={s / 2 + 15} textAnchor="middle" className="ink-text" style={{ fontWeight: 700 }}>{p.tag}</text>}
                </g>
              )
            })}
          </g>
        </svg>
      )}
      {hover && <Tip x={xs(hover.x) + m.l} y={ys(hover.y) + m.t} width={width}>{tip(hover)}</Tip>}
    </div>
  )
}

// ---------- COLUMNS (one value per category, diverging around 0) ----------
export type Col = { key: string; label: string; value: number; color: string; sub?: string }

export function Columns({ cols, height = 220, tip, yFmt = String, onPick }: {
  cols: Col[]; height?: number; tip: (c: Col) => ReactNode; yFmt?: (v: number) => string; onPick?: (c: Col) => void
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<Col | null>(null)
  const m = { l: 36, r: 6, t: 10, b: 24 }
  const iw = Math.max(10, width - m.l - m.r), ih = height - m.t - m.b
  const vals = cols.map(c => c.value)
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals)
  const ys = scaleLinear().domain([lo, hi || 1]).range([ih, 0]).nice()
  const xs = scaleBand().domain(cols.map(c => c.key)).range([0, iw]).paddingInner(0.25).paddingOuter(0.1)
  const bw = Math.min(24, xs.bandwidth())
  const r = Math.min(4, bw / 2)
  const labelEvery = Math.max(1, Math.ceil(26 / xs.step()))
  return (
    <div className="chart" ref={ref} style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height}>
          <g transform={`translate(${m.l},${m.t})`}>
            {ys.ticks(4).map(t => <g key={t}><line className="gridline" x1={0} x2={iw} y1={ys(t)} y2={ys(t)} /><text x={-8} y={ys(t)} dy="0.32em" textAnchor="end">{yFmt(t)}</text></g>)}
            {cols.map((c, i) => {
              const x0 = xs(c.key)! + (xs.bandwidth() - bw) / 2
              const y0 = ys(0), y1 = ys(c.value)
              const h = Math.abs(y1 - y0)
              const up = c.value >= 0
              const rr = Math.min(r, h)
              const d = up
                ? `M${x0},${y0} V${y1 + rr} Q${x0},${y1} ${x0 + rr},${y1} H${x0 + bw - rr} Q${x0 + bw},${y1} ${x0 + bw},${y1 + rr} V${y0} Z`
                : `M${x0},${y0} V${y1 - rr} Q${x0},${y1} ${x0 + rr},${y1} H${x0 + bw - rr} Q${x0 + bw},${y1} ${x0 + bw},${y1 - rr} V${y0} Z`
              return (
                <g key={c.key} onPointerEnter={() => setHover(c)} onPointerLeave={() => setHover(null)} onClick={() => onPick?.(c)} style={{ cursor: onPick ? 'pointer' : 'default' }}>
                  <rect x={xs(c.key)} y={0} width={xs.step()} height={ih} fill="transparent" />
                  <path d={h < 0.5 ? '' : d} fill={c.color} opacity={hover && hover.key !== c.key ? 0.55 : 1} />
                  {(i % labelEvery === 0) && <text x={x0 + bw / 2} y={ih + 16} textAnchor="middle">{c.label}</text>}
                </g>
              )
            })}
            <line className="baseline" x1={0} x2={iw} y1={ys(0)} y2={ys(0)} />
          </g>
        </svg>
      )}
      {hover && <Tip x={(xs(hover.key) ?? 0) + m.l + bw} y={Math.min(ys(hover.value), ys(0)) + m.t} width={width}>{tip(hover)}</Tip>}
    </div>
  )
}

// ---------- HEATMAP ----------
export function seqColor(v: number) {
  if (!v || v <= 0) return 'var(--surface-2)'
  const k = Math.min(7, Math.max(1, Math.ceil(v * 7)))
  return `var(--seq-${k})`
}
export function seqInk(v: number) {
  return v > 0.55 ? 'var(--seq-hi-ink)' : 'var(--ink)'
}

export function Heatmap({ rows, cols, value, cellText, tip, rowHead, cell = 34 }: {
  rows: string[]; cols: string[]; value: (r: number, c: number) => number; cellText?: (r: number, c: number) => string
  tip?: (r: number, c: number) => ReactNode; rowHead?: (r: number) => ReactNode; cell?: number
}) {
  const [hover, setHover] = useState<{ r: number; c: number; x: number; y: number } | null>(null)
  const [ref, width] = useWidth<HTMLDivElement>()
  // narrow screens: a slimmer name column and cells shrunk to fit, instead of running off the card
  const tight = width > 0 && width < 120 + cols.length * (cell + 2)
  const headMin = tight ? 64 : 120
  const cellMin = tight ? Math.max(22, Math.floor((width - headMin - 2 * cols.length) / cols.length)) : cell
  return (
    <div className="chart" ref={ref}>
      <div style={{ display: 'grid', gridTemplateColumns: `minmax(${headMin}px, max-content) repeat(${cols.length}, minmax(${cellMin}px, 1fr))`, gap: 2 }}>
        <div />
        {cols.map(c => <div key={c} className="label" style={{ textAlign: 'center', padding: '2px 0' }}>{c}</div>)}
        {rows.map((r, ri) => (
          <RowCells key={r} ri={ri} head={rowHead ? rowHead(ri) : r} cols={cols} value={value} cellText={cellText}
            onHover={(c, x, y) => setHover(c === null ? null : { r: ri, c, x, y })} hover={hover} />
        ))}
      </div>
      {hover && tip && <Tip x={hover.x} y={hover.y} width={width}>{tip(hover.r, hover.c)}</Tip>}
    </div>
  )
}

function RowCells({ ri, head, cols, value, cellText, onHover, hover }: {
  ri: number; head: ReactNode; cols: string[]; value: (r: number, c: number) => number; cellText?: (r: number, c: number) => string
  onHover: (c: number | null, x: number, y: number) => void; hover: { r: number; c: number } | null
}) {
  return (
    <>
      <div style={{ display: 'flex', alignItems: 'center', paddingRight: 8, minWidth: 0 }}>{head}</div>
      {cols.map((_, ci) => {
        const v = value(ri, ci)
        const on = hover && hover.r === ri && hover.c === ci
        return (
          <div key={ci}
            onPointerEnter={e => {
              const host = (e.currentTarget.closest('.chart') as HTMLElement).getBoundingClientRect()
              const b = e.currentTarget.getBoundingClientRect()
              onHover(ci, b.right - host.left, b.top - host.top)
            }}
            onPointerLeave={() => onHover(null, 0, 0)}
            style={{ background: seqColor(v), color: seqInk(v), borderRadius: 4, height: 30, display: 'grid', placeItems: 'center',
              fontSize: 12, fontWeight: 600, fontVariantNumeric: 'tabular-nums', outline: on ? '2px solid var(--ink)' : 'none' }}>
            {cellText ? cellText(ri, ci) : ''}
          </div>
        )
      })}
    </>
  )
}

// ---------- SPARKLINE ----------
export function Spark({ values, color = 'var(--s1)', width = 90, height = 26, invert, domain }: {
  values: (number | null)[]; color?: string; width?: number; height?: number; invert?: boolean; domain?: [number, number]
}) {
  const v = values.filter((x): x is number => x !== null)
  if (v.length < 2) return <svg width={width} height={height} />
  const dom = domain ?? [Math.min(...v), Math.max(...v)]
  const xs = scaleLinear().domain([0, values.length - 1]).range([2, width - 4])
  const ys = scaleLinear().domain(dom[0] === dom[1] ? [dom[0] - 1, dom[1] + 1] : dom).range(invert ? [3, height - 3] : [height - 3, 3])
  const d = d3line<number | null>().defined(x => x !== null).x((_, i) => xs(i)).y(x => ys(x as number)).curve(curveMonotoneX)(values) ?? ''
  const last = values.length - 1
  return (
    <svg width={width} height={height} style={{ overflow: 'visible' }}>
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
      {values[last] !== null && <circle cx={xs(last)} cy={ys(values[last] as number)} r={3} fill={color} stroke="var(--surface)" strokeWidth={1.5} />}
    </svg>
  )
}

// ---------- HORIZONTAL BAR (HTML) ----------
export function Meter({ value, max = 1, color = 'var(--s1)', height = 8 }: { value: number; max?: number; color?: string; height?: number }) {
  const w = Math.max(0, Math.min(1, value / (max || 1))) * 100
  return <div className="meter" style={{ height }}><i style={{ width: `${w}%`, background: color }} /></div>
}

// ---------- RADAR ----------
export type RSeries = { id: string; label: string; color: string; values: number[]; fill?: boolean; dash?: boolean }

/** A radar of a few axes (0..max), the first series drawn filled, the rest as outlines. */
export function Radar({ axes, series, max = 99, min = 40, size = 300 }: { axes: string[]; series: RSeries[]; max?: number; min?: number; size?: number }) {
  const [hover, setHover] = useState<number | null>(null)
  const pad = 64, r = size / 2 - pad, cx = size / 2, cy = size / 2
  const n = axes.length
  const at = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n
    const k = Math.max(0, Math.min(1, (v - min) / (max - min)))
    return [cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k]
  }
  const ring = (k: number) => axes.map((_, i) => at(i, min + (max - min) * k).join(',')).join(' ')
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${size} ${size}`} width="100%" style={{ maxWidth: size, display: 'block', margin: '0 auto', overflow: 'visible' }} role="img" aria-label="Ratings radar">
        {[0.25, 0.5, 0.75, 1].map(k => <polygon key={k} points={ring(k)} fill="none" stroke="var(--grid, var(--border))" strokeWidth={1} />)}
        {axes.map((a, i) => {
          const [x, y] = at(i, max)
          const [lx, ly] = at(i, max + (max - min) * 0.12)
          return (
            <g key={a} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} style={{ cursor: 'default' }}>
              <line x1={cx} y1={cy} x2={x} y2={y} stroke="var(--grid, var(--border))" />
              <text x={lx} y={ly} textAnchor={Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end'} dominantBaseline="middle"
                fontSize={11.5} fontWeight={hover === i ? 800 : 600} fill={hover === i ? 'var(--ink)' : 'var(--ink2, var(--muted))'}>{a}</text>
            </g>
          )
        })}
        {[...series].reverse().map(s => (
          <polygon key={s.id} points={s.values.map((v, i) => at(i, v).join(',')).join(' ')}
            fill={s.fill ? s.color : 'none'} fillOpacity={s.fill ? 0.28 : 0} stroke={s.color} strokeWidth={s.fill ? 2.5 : 1.5}
            strokeDasharray={s.dash ? '4 3' : undefined} strokeLinejoin="round" />
        ))}
        {series[0]?.values.map((v, i) => { const [x, y] = at(i, v); return <circle key={i} cx={x} cy={y} r={hover === i ? 5 : 3.5} fill={series[0].color} /> })}
      </svg>
      {hover !== null && (
        <div className="tip" style={{ left: '50%', top: 8, transform: 'translateX(-50%)', opacity: 1 }}>
          <div className="tip-title">{axes[hover]}</div>
          {series.map(s => <TipRow key={s.id} color={s.color} label={s.label} value={s.values[hover].toFixed(0)} bold={s.fill} />)}
        </div>
      )}
      <div className="legend" style={{ justifyContent: 'center' }}>
        {series.map(s => <span key={s.id} className="item"><span className="sw" style={{ background: s.color, height: 10, width: 10, borderRadius: 3, opacity: s.fill ? 1 : 0.7 }} />{s.label}</span>)}
      </div>
    </div>
  )
}
