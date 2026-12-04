import { useMemo, useState } from 'react'
import { TRAIT_WORDS, projShort, type DraftClass, type Prospect, type Reports } from '../../lib/live/draft'
import type { LiveDraft, Slot } from '../../lib/live/types'
import { Logo } from '../ui'
import { COMBINE, Flags, NeedTag, Tag } from './Report'

// The Draft room's lists: the prospect list beside the report, the big board, by position, team needs, a mock
// draft and compare. Words only: board grades, trait words and projections, never a number from the ratings.

export const ALL_POS = ['QB', 'RB', 'FB', 'WR', 'TE', 'OT', 'IOL', 'EDGE', 'DT', 'LB', 'CB', 'S', 'K', 'P', 'LS']
const SIDE: Record<string, string> = { QB: 'off', RB: 'off', FB: 'off', WR: 'off', TE: 'off', OT: 'off', IOL: 'off', EDGE: 'def', DT: 'def', LB: 'def', CB: 'def', S: 'def' }
export const PosBadge = ({ pos }: { pos: string }) => <span className={`sr-pb ${SIDE[pos] ?? 'st'}`}>{pos}</span>
const takenBy = (draft: LiveDraft | null, id: string) => draft?.picks.find(x => x.prospect === id)

export type ListState = { q: string; pos: string; sort: 'rank' | 'forty' | 'age' | 'school'; show: 'all' | 'riser' | 'sleeper' | 'red' | 'watch' | 'avail' }
export const LIST0: ListState = { q: '', pos: 'ALL', sort: 'rank', show: 'all' }

function matches(cls: DraftClass, p: Prospect, q: string) {
  const s = q.toLowerCase().trim()
  return !s || p.name.toLowerCase().includes(s) || p.school.toLowerCase().includes(s) || p.posLabel.toLowerCase() === s || p.arch.toLowerCase().includes(s)
    || p.tags.some(id => cls.meta.tags[id]?.[0].toLowerCase().includes(s))
}

export function ProspectList({ cls, rep, draft, st, set, sel, onOpen, watched, live }: {
  cls: DraftClass; rep: Reports | null; draft: LiveDraft | null; st: ListState; set: (s: ListState) => void; sel: string; onOpen: (id: string) => void
  watched: (id: string) => boolean; live: boolean
}) {
  const R = rep?.reports
  const list = useMemo(() => {
    const out = cls.prospects.filter(p => (st.pos === 'ALL' || p.posLabel === st.pos) && matches(cls, p, st.q)
      && (st.show === 'all' || (st.show === 'watch' ? watched(p.id) : st.show === 'avail' ? !takenBy(draft, p.id) : !!R?.[p.id]?.flags[st.show])))
    if (st.sort === 'forty') out.sort((a, b) => a.combine.forty - b.combine.forty)
    if (st.sort === 'age') out.sort((a, b) => a.age - b.age || a.rank - b.rank)
    if (st.sort === 'school') out.sort((a, b) => a.school.localeCompare(b.school) || a.rank - b.rank)
    return out
  }, [cls, R, draft, st, watched])
  const group = (p: Prospect) => (st.sort === 'rank' ? R?.[p.id]?.board ?? p.proj : st.sort === 'school' ? p.school : '')
  const counts = new Map<string, number>()
  for (const p of list) counts.set(group(p), (counts.get(group(p)) ?? 0) + 1)
  const shown = list.slice(0, 250)
  const filters: [ListState['show'], string][] = [['all', 'All'], ['riser', '▲ Risers'], ['sleeper', '◆ Sleepers'], ['red', '⚑ Flags'], ['watch', '★ Mine'], ...(live ? [['avail', 'Available'] as [ListState['show'], string]] : [])]
  return (
    <aside className="sr-list">
      <div className="sr-tools">
        <div className="sr-lt"><b className="display">Prospects</b><span className="muted">{cls.meta.count} in the class</span></div>
        <input className="input" type="search" value={st.q} onChange={e => set({ ...st, q: e.target.value })} placeholder="Search a name, school or trait" aria-label="Search prospects" />
        <div className="sr-pair">
          <select className="select" value={st.pos} onChange={e => set({ ...st, pos: e.target.value })} aria-label="Position"><option value="ALL">All positions</option>{ALL_POS.map(x => <option key={x} value={x}>{x}</option>)}</select>
          <select className="select" value={st.sort} onChange={e => set({ ...st, sort: e.target.value as ListState['sort'] })} aria-label="Sort">
            <option value="rank">Board order</option><option value="forty">Fastest 40</option><option value="age">Youngest</option><option value="school">By school</option>
          </select>
        </div>
        <div className="sr-seg2" style={{ gridTemplateColumns: `repeat(${filters.length}, 1fr)` }}>{filters.map(([v, l]) => <button key={v} type="button" className={st.show === v ? 'on' : ''} onClick={() => set({ ...st, show: v })}>{l}</button>)}</div>
      </div>
      <div className="sr-rows">
        {shown.map((p, i) => {
          const g = group(p), head = g && (i === 0 || group(shown[i - 1]) !== g), pick = takenBy(draft, p.id)
          return (
            <div key={p.id}>
              {head && <div className="sr-grp"><span>{g}</span><span>{counts.get(g)}</span></div>}
              <button type="button" className={`sr-row${p.id === sel ? ' on' : ''}${pick ? ' gone' : ''}`} onClick={() => onOpen(p.id)}>
                <span className="sr-rk display">{p.rank}</span><PosBadge pos={p.posLabel} />
                <span className="sr-who"><b>{watched(p.id) && <span className="sr-starmark">★ </span>}{p.name}<Flags r={R?.[p.id]} /></b>
                  <small>{pick ? <>{pick.team} · No. {pick.slot}</> : <>{p.school} · {p.htText}, {p.wt}{st.sort === 'forty' ? ` · ${p.combine.forty.toFixed(2)}s` : ''}</>}</small></span>
                <span className="sr-pj">{pick ? <Logo team={pick.team} size={20} /> : R?.[p.id]?.projShort ?? projShort(p.proj)}</span>
              </button>
            </div>
          )
        })}
        {!list.length && <div className="empty">{st.show === 'watch' ? 'Your watchlist is empty. Press ☆ Watch on a report to add someone.' : 'Nobody matches.'}</div>}
      </div>
      <div className="sr-count">{list.length} prospect{list.length === 1 ? '' : 's'}{list.length > 250 ? ' · showing the first 250' : ''}</div>
    </aside>
  )
}

export function BigBoard({ cls, rep, draft, onOpen }: { cls: DraftClass; rep: Reports | null; draft: LiveDraft | null; onOpen: (id: string) => void }) {
  const [pos, setPos] = useState('ALL')
  const [q, setQ] = useState('')
  const R = rep?.reports
  const list = cls.prospects.filter(p => (pos === 'ALL' || p.posLabel === pos) && matches(cls, p, q))
  const groups = [...new Set(list.map(p => R?.[p.id]?.board ?? p.proj))]
  return (
    <div>
      <div className="sr-head"><p className="muted">All {cls.meta.count} prospects in board order, grouped by the scouts’ grade. Pick anyone for the full report.</p>
        <input className="input" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search the board" style={{ maxWidth: 260 }} /></div>
      <div className="sr-chips">{['ALL', ...ALL_POS].map(x => <button key={x} type="button" className={`sr-chip${pos === x ? ' on' : ''}`} onClick={() => setPos(x)}>{x}</button>)}</div>
      {groups.map(g => { const ps = list.filter(p => (R?.[p.id]?.board ?? p.proj) === g); return (
        <section key={g}>
          <div className="sr-tierhead"><b className="display">{g}</b><span className="muted">{ps.length} prospect{ps.length === 1 ? '' : 's'}</span></div>
          <div className="sr-bgrid">
            {ps.slice(0, 120).map(p => { const r = R?.[p.id], pick = takenBy(draft, p.id); return (
              <button key={p.id} type="button" className={`sr-bcard${pick ? ' gone' : ''}`} onClick={() => onOpen(p.id)}>
                <span className="sr-rk display">{p.rank}</span>
                <span><b>{p.name}</b><Flags r={r} /><small>{p.posLabel}{p.posRank} · {p.school} · {p.htText}, {p.wt} · {p.combine.forty.toFixed(2)}</small>
                  {pick ? <div className="sr-hl"><Logo team={pick.team} size={16} /> {pick.team} · No. {pick.slot}</div>
                    : r && <div className="sr-hl"><span className="good">+</span> {r.positives[0]}<br /><span className="bad">–</span> {r.negatives[0]}</div>}
                  <span className="sr-tags">{p.tags.filter(id => cls.meta.tags[id]?.[1] !== 'meta').slice(0, 3).map(id => <Tag key={id} id={id} cls={cls} />)}</span></span>
              </button>) })}
          </div>
        </section>) })}
      {!list.length && <div className="empty">Nobody matches.</div>}
    </div>
  )
}

export function ByPosition({ cls, rep, draft, onOpen }: { cls: DraftClass; rep: Reports | null; draft: LiveDraft | null; onOpen: (id: string) => void }) {
  return (
    <div className="sr-cols">
      {ALL_POS.map(pos => { const ps = cls.prospects.filter(p => p.posLabel === pos); return ps.length ? (
        <div key={pos} className="sr-card"><h4>{pos} · {ps.length} in the class</h4>
          {ps.slice(0, 10).map((p, i) => { const pick = takenBy(draft, p.id); return (
            <button key={p.id} type="button" className={`sr-li${pick ? ' gone' : ''}`} onClick={() => onOpen(p.id)}><span className="muted num">{i + 1}</span>
              <span><b>{p.name}</b><Flags r={rep?.reports[p.id]} /><small>{p.school} · #{p.rank} overall</small></span><span className="pill">{pick ? `${pick.team} · ${pick.slot}` : rep?.reports[p.id]?.projShort ?? projShort(p.proj)}</span></button>) })}
        </div>) : null })}
    </div>
  )
}

export function Needs({ cls, draft, slots, onOpen }: { cls: DraftClass; draft: LiveDraft | null; slots: Slot[]; onOpen: (id: string) => void }) {
  const [sort, setSort] = useState<'order' | 'name'>('order')
  const made = draft?.picks.length ?? 0
  const first = (t: string) => slots.find(s => s.team === t && s.slot > made)?.slot ?? 999
  const list = [...cls.teams].sort((a, b) => (sort === 'name' ? a.team.localeCompare(b.team) : first(a.team) - first(b.team)))
  return (
    <div>
      <div className="sr-head"><p className="muted">Worked out from each team’s real roster as of {cls.meta.built}: where its starters rank against the league, who’s getting old, whose contract is ending and where there’s no depth.</p>
        <div className="sr-chips"><button type="button" className={`sr-chip${sort === 'order' ? ' on' : ''}`} onClick={() => setSort('order')}>Draft order</button><button type="button" className={`sr-chip${sort === 'name' ? ' on' : ''}`} onClick={() => setSort('name')}>A to Z</button></div></div>
      <div className="sr-teams">
        {list.map(T => { const mine = slots.filter(s => s.team === T.team), next = mine.find(s => s.slot > made)
          const best = T.needs.slice(0, 2).flatMap(n => cls.prospects.filter(p => p.group === n.group && !takenBy(draft, p.id)).slice(0, 2))
          return (
            <div key={T.team} className="sr-team">
              <div className="sr-team-h"><Logo team={T.team} size={46} /><span><b className="display">{T.team}</b><small className="muted">{T.rec[0]}-{T.rec[1]}</small></span>
                <span className="sr-np">{next ? <>Next pick<b className="display">No. {next.slot}</b></> : 'No picks left'}<small>{mine.length} in all</small></span></div>
              <div className="sr-team-b">
                {T.needs.slice(0, 4).map(n => <div key={n.group} className="sr-nrow"><NeedTag label={n.label}>{n.group}</NeedTag><span><b>{n.label}</b> <span className="muted">· {n.why.join(' · ')}</span></span></div>)}
                <div className="label" style={{ marginTop: 10 }}>Best available at those spots</div>
                <div className="sr-chips" style={{ marginTop: 6 }}>{best.length ? best.map(p => <button key={p.id} type="button" className="sr-chip" onClick={() => onOpen(p.id)}>{p.name} · {p.posLabel} · #{p.rank}</button>) : <span className="muted">Nobody left at these spots.</span>}</div>
              </div>
            </div>) })}
      </div>
    </div>
  )
}

/** Rounds 1 and 2: every team takes the best player left on the board, nudged toward its biggest needs. */
export function MockDraft({ cls, rep, slots, onOpen }: { cls: DraftClass; rep: Reports | null; slots: Slot[]; onOpen: (id: string) => void }) {
  const picks = useMemo(() => {
    const BONUS: Record<string, number> = { 'Big need': 14, Need: 7, 'Some need': 2, Set: -6 }
    const taken = new Set<string>(), out: { slot: number; round: number; team: string; p: Prospect }[] = []
    for (const s of slots.filter(x => x.round <= 2)) {
      let best: Prospect | null = null, score = Infinity
      for (const p of cls.prospects) {
        if (taken.has(p.id) || (s.round === 1 && ['K', 'P', 'LS', 'FB'].includes(p.posLabel))) continue
        if (p.rank > s.slot + 40) break
        const nd = cls.teams.find(t => t.team === s.team)?.needs.find(n => n.group === p.group)
        const v = p.rank - (BONUS[nd?.label ?? ''] ?? 0)
        if (v < score) { score = v; best = p }
      }
      if (best) { taken.add(best.id); out.push({ slot: s.slot, round: s.round, team: s.team, p: best }) }
    }
    return out
  }, [cls, slots])
  const needOf = (t: string, g: string | null) => cls.teams.find(x => x.team === t)?.needs.find(n => n.group === g)
  return (
    <div>
      <p className="muted" style={{ maxWidth: '75ch' }}>Rounds 1 and 2. Every team takes the best player on the board, nudged toward its biggest needs. A guide to who fits where, not a prediction.</p>
      {[1, 2].map(rd => (
        <section key={rd}>
          <div className="sr-tierhead"><b className="display">Round {rd}</b></div>
          <div className="sr-mock">
            {picks.filter(x => x.round === rd).map(x => { const nd = needOf(x.team, x.p.group); const T = cls.teams.find(t => t.team === x.team); return (
              <button key={x.slot} type="button" className="sr-mrow" onClick={() => onOpen(x.p.id)}>
                <span className="sr-n display">{x.slot}</span><Logo team={x.team} size={30} /><span><b>{x.team}</b><small>{T?.rec.join('-')}</small></span>
                <span><b>{x.p.name}</b> <span className="muted">{x.p.posLabel} · {x.p.school} · #{x.p.rank} on the board</span>
                  <small className="sr-why">{nd && nd.label !== 'Set' ? `${nd.label} at ${x.p.group}: ${nd.why[0] ?? ''}` : 'Best player available'}</small></span>
                <span className="pill sr-mpj">{rep?.reports[x.p.id]?.board ?? x.p.proj}</span>
              </button>) })}
          </div>
        </section>
      ))}
    </div>
  )
}

export function Compare({ cls, rep, byId, a, b, set, onOpen }: { cls: DraftClass; rep: Reports | null; byId: Map<string, Prospect>; a: string | null; b: string | null; set: (a: string, b: string) => void; onOpen: (id: string) => void }) {
  const A = byId.get(a ?? '') ?? cls.prospects[0]
  const B = byId.get(b ?? '') ?? cls.prospects.find(p => p.fam === A.fam && p.id !== A.id) ?? cls.prospects[1]
  const pickList = (v: Prospect, other: Prospect, first: boolean) => (
    <select className="select" value={v.id} onChange={e => (first ? set(e.target.value, other.id) : set(other.id, e.target.value))} aria-label={first ? 'Player A' : 'Player B'}>
      {cls.prospects.map(p => <option key={p.id} value={p.id}>#{p.rank} {p.name} ({p.posLabel}, {p.school})</option>)}
    </select>)
  const card = (X: Prospect, Y: Prospect) => {
    const rx = rep?.reports[X.id], ry = rep?.reports[Y.id], same = X.fam === Y.fam
    return (
      <div className="sr-card">
        <h4>#{X.rank} · {X.posLabel}{X.posRank} · {X.school}</h4>
        <div className="display" style={{ fontSize: 30, lineHeight: 1 }}>{X.name}</div>
        <div className="muted" style={{ margin: '4px 0 10px' }}>{X.htText}, {X.wt} lb · age {X.age} · {rx?.board ?? X.proj}</div>
        {same && rx ? rx.traits.map((t, i) => <div key={t.n} className={`sr-cline${t.t > (ry?.traits[i]?.t ?? 9) ? ' win' : ''}`}><span>{t.n}</span><b>{TRAIT_WORDS[t.t]}</b></div>)
          : <p className="muted">Trait words compare within a position.</p>}
        {COMBINE.filter(c => X.combine[c[1]] !== null && X.combine[c[1]] !== undefined).map(([l, k, f, low]) => { const x = X.combine[k] as number, y = Y.combine[k]; return (
          <div key={k} className={`sr-cline${y !== null && y !== undefined && (low ? x < y : x > y) ? ' win' : ''}`}><span>{l}</span><b className="num">{f(x)}</b></div>) })}
        {rx && <><h4 style={{ marginTop: 14 }}>Bottom line</h4><p style={{ margin: 0 }}>{rx.bottom}</p></>}
        <button type="button" className="sr-star" style={{ marginTop: 12 }} onClick={() => onOpen(X.id)}>Open the full report →</button>
      </div>
    )
  }
  return (
    <div>
      <p className="muted">Two prospects side by side. Green marks the better of the two.</p>
      <div className="sr-grid2" style={{ marginBottom: 14 }}>{pickList(A, B, true)}{pickList(B, A, false)}</div>
      <div className="sr-grid2">{card(A, B)}{card(B, A)}</div>
    </div>
  )
}
