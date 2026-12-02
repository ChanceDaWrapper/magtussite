import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLeague } from '../lib/league'
import { useAuth } from '../lib/live/auth'
import { grade2, POSITIONS, useClassIndex, useDraftClass, useLiveDraft, useWatchlist, type DraftClass, type Prospect } from '../lib/live/draft'
import { onTheClock, type LiveDraft, type Slot } from '../lib/live/types'
import { Card, Loading, Logo, PageHead, Tabs } from '../components/ui'
import { LiveBoard } from '../components/draft/LiveBoard'
import { Profile, Tag } from '../components/draft/Profile'

// The Draft page (/draft-room): scouting for the coming draft class, and the live board once an admin activates
// the draft (Admin page). The address carries the view and the open profile, so any of it can be linked:
//   /draft-room/board?p=P012      the big board with a profile open
//   /draft-room/compare?a=P001&b=P004
type View = 'live' | 'board' | 'positions' | 'needs' | 'compare'
const SHOWN = 120          // cards drawn at once on the big board (search or filter to narrow down)

export default function DraftRoom() {
  const { tab } = useParams()
  const go = useNavigate()
  const [params, setParams] = useSearchParams()
  const { teams } = useLeague()
  const { cls, error } = useDraftClass()
  const { byId } = useClassIndex(cls)
  const live = useLiveDraft(cls?.meta.key ?? null)
  const { ready, offset } = live
  const watch = useWatchlist(cls?.meta.key ?? null)
  const auth = useAuth()
  const [problem, setProblem] = useState<string | null>(null)

  if (error) return <div><PageHead eyebrow="Draft" title="Draft room" /><div className="empty">{error} The commissioner publishes it with <code>draft_class.py</code>.</div></div>
  if (!cls || !ready) return <Loading what="Loading the draft class" />

  // The live board exists for everyone once the draft is live or done. Before that only the people who run it see
  // it (as a preview), so the room looks like a scouting page until the commissioner flips the switch.
  const started = !!live.draft && live.draft.status !== 'scouting'
  const preview = !!live.draft && !started && (auth.can('draft.run') || auth.can('draft.manage'))
  // While it's scouting-only, picks that have been entered (a rehearsal, or a board an admin hid again) stay out of
  // everyone else's view. The database enforces the same thing; this keeps the page consistent with it.
  const draft = live.draft && !started && !preview ? { ...live.draft, picks: [] } : live.draft
  const views: { v: View; label: string }[] = [
    ...(started || preview ? [{ v: 'live' as View, label: started ? (draft!.status === 'live' ? 'Live board' : 'Draft results') : 'Live board (preview)' }] : []),
    { v: 'board', label: 'Big board' }, { v: 'positions', label: 'By position' }, { v: 'needs', label: 'Team needs' }, { v: 'compare', label: 'Compare' },
  ]
  const view: View = views.some(x => x.v === tab) ? (tab as View) : started ? 'live' : 'board'
  const open = (id: string | null) => { const next = new URLSearchParams(params); if (id) next.set('p', id); else next.delete('p'); setParams(next, { replace: !id }) }
  const openP = params.get('p') ? byId.get(params.get('p')!) : undefined
  const compare = (id: string) => go(`/draft-room/compare?a=${id}`)
  const slots: Slot[] = draft?.slots ?? cls.meta.order.map(([slot, round, team]) => ({ slot, round, team }))
  // People who run the draft can enter the pick straight from a profile while it's live (the Admin page has the full desk).
  const clock = draft && draft.status === 'live' ? onTheClock(draft) : null
  const enter = (p: Prospect) => (clock && auth.backend && auth.can('draft.run') ? {
    label: `Enter as pick No. ${clock.slot} (${clock.team})`,
    go: () => { auth.backend!.draftPick(cls.meta.key, p.id, `${p.name} (${p.posLabel}, ${p.school})`).then(() => { setProblem(null); open(null) }).catch(e => setProblem(e instanceof Error ? e.message : String(e))) },
  } : undefined)

  return (
    <div>
      <PageHead eyebrow={`${cls.meta.madden} · ${cls.meta.year} draft class · ${cls.meta.count} prospects`} title="Draft room"
        right={<Tabs value={view} options={views} onChange={v => go(`/draft-room/${v}`)} />}>
        {started ? (draft!.status === 'live' ? 'The draft is live. Picks land here as the commissioner enters them from Madden.' : 'The draft is done: every pick, with the scouting report on each player.')
          : 'Scouting for the coming draft: grades, trait report cards, combine numbers, college careers, team needs and best fits. Madden overalls and ratings are not shown anywhere.'}
      </PageHead>
      {preview && view === 'live' && <div className="dr-banner">Only you and the others who run the draft can see this board. It opens to everyone when the draft is activated on the <Link to="/admin/draft">Admin page</Link>.</div>}

      {view === 'live' && draft && <LiveBoard cls={cls} byId={byId} teams={teams} draft={draft} offset={offset} onOpen={open} watched={watch.has} />}
      {view === 'board' && <BigBoard cls={cls} draft={draft} watch={watch} onOpen={open} signedIn={!!auth.me} canSignIn={auth.configured} />}
      {view === 'positions' && <ByPosition cls={cls} draft={draft} onOpen={open} />}
      {view === 'needs' && <Needs cls={cls} draft={draft} slots={slots} onOpen={open} />}
      {view === 'compare' && <Compare cls={cls} byId={byId} a={params.get('a')} b={params.get('b')} set={(a, b) => setParams({ a, b }, { replace: true })} onOpen={open} />}

      {openP && <Profile key={openP.id} p={openP} cls={cls} byId={byId} teams={teams} draft={draft} watched={watch.has(openP.id)} onWatch={() => watch.toggle(openP.id)}
        onOpen={open} onClose={() => open(null)} onCompare={compare} enter={enter(openP)} />}
      {problem && <div className="dr-toast bad" role="alert" onClick={() => setProblem(null)}>{problem}</div>}
    </div>
  )
}

/** "Taken by ATL · No. 12" for a prospect who's been picked. */
function Taken({ id, draft }: { id: string; draft: LiveDraft | null }) {
  const pick = draft?.picks.find(x => x.prospect === id)
  return pick ? <span className="dr-took"><Logo team={pick.team} size={16} />{pick.team} · No. {pick.slot}</span> : null
}

function BigBoard({ cls, draft, watch, onOpen, signedIn, canSignIn }: { cls: DraftClass; draft: LiveDraft | null; watch: ReturnType<typeof useWatchlist>; onOpen: (id: string) => void; signedIn: boolean; canSignIn: boolean }) {
  const [q, setQ] = useState('')
  const [pos, setPos] = useState('ALL')
  const [show, setShow] = useState<'all' | 'avail' | 'watch'>('all')
  const [sort, setSort] = useState<'rank' | 'forty' | 'school' | 'age'>('rank')
  const taken = useMemo(() => new Set(draft?.picks.map(p => p.prospect)), [draft])
  const list = useMemo(() => {
    const s = q.toLowerCase().trim()
    const hit = (p: Prospect) => !s || p.name.toLowerCase().includes(s) || p.school.toLowerCase().includes(s) || p.posLabel.toLowerCase() === s
      || p.arch.toLowerCase().includes(s) || p.tags.some(id => cls.meta.tags[id]?.[0].toLowerCase().includes(s))
    const out = cls.prospects.filter(p => (pos === 'ALL' || p.posLabel === pos) && (show !== 'avail' || !taken.has(p.id)) && (show !== 'watch' || watch.has(p.id)) && hit(p))
    if (sort === 'forty') out.sort((a, b) => a.combine.forty - b.combine.forty)
    if (sort === 'school') out.sort((a, b) => a.school.localeCompare(b.school) || a.rank - b.rank)
    if (sort === 'age') out.sort((a, b) => a.age - b.age || a.rank - b.rank)
    return out
  }, [cls, q, pos, show, sort, taken, watch])
  return (
    <div>
      <div className="dr-tools">
        <input className="input" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search a name, school, position or trait (try “Burner”)" aria-label="Search prospects" />
        <label className="dr-row muted">Sort
          <select className="select" value={sort} onChange={e => setSort(e.target.value as typeof sort)}>
            <option value="rank">Big board rank</option><option value="forty">Fastest 40</option><option value="school">School</option><option value="age">Youngest</option>
          </select>
        </label>
      </div>
      <div className="dr-chips">
        {([['all', 'Everyone'], ['avail', 'Still available'], ['watch', '★ My watchlist']] as const).map(([v, label]) => <button key={v} type="button" className={`chip${show === v ? ' on' : ''}`} onClick={() => setShow(v)}>{label}</button>)}
        <span className="muted num">{list.length} player{list.length === 1 ? '' : 's'}</span>
        {show === 'watch' && !signedIn && <span className="muted">{canSignIn ? 'Saved in this browser. Sign in to keep it on every device.' : 'Saved in this browser.'}</span>}
      </div>
      <div className="dr-chips" style={{ marginBottom: 14 }}>{['ALL', ...POSITIONS].map(x => <button key={x} type="button" className={`chip${pos === x ? ' on' : ''}`} onClick={() => setPos(x)}>{x}</button>)}</div>
      <div className="dr-grid">
        {list.slice(0, SHOWN).map(p => (
          <button key={p.id} type="button" className={`dr-pcard${taken.has(p.id) ? ' gone' : ''}`} onClick={() => onOpen(p.id)}>
            <span className="dr-rank display num">{p.rank}</span>
            <span className="dr-who"><b>{watch.has(p.id) && <span className="dr-star">★ </span>}{p.name}</b><Taken id={p.id} draft={draft} />
              <small><span className="dr-pos">{p.posLabel}</span> {p.posLabel}{p.posRank} · {p.school} · {p.htText}, {p.wt} · {p.combine.forty.toFixed(2)}s</small>
              <span className="dr-tags">{p.tags.filter(id => cls.meta.tags[id]?.[1] !== 'meta').slice(0, 3).map(id => <Tag key={id} id={id} cls={cls} />)}</span></span>
            <span className="dr-pgrade">Grade<b className="display num">{grade2(p.grade)}</b><small>{p.proj}</small></span>
          </button>
        ))}
      </div>
      {list.length > SHOWN && <p className="muted" style={{ marginTop: 10 }}>Showing the first {SHOWN}. Search or pick a position to narrow it down.</p>}
      {!list.length && <div className="empty">{show === 'watch' ? 'Your watchlist is empty. Star players in their profiles to add them.' : 'Nobody matches.'}</div>}
    </div>
  )
}

function ByPosition({ cls, draft, onOpen }: { cls: DraftClass; draft: LiveDraft | null; onOpen: (id: string) => void }) {
  return (
    <div className="dr-cols">
      {POSITIONS.map(pos => {
        const all = cls.prospects.filter(p => p.posLabel === pos)
        if (!all.length) return null
        return (
          <Card key={pos} title={pos} sub={`${all.length} in the class`}>
            {all.slice(0, 10).map((p, i) => { const gone = !!draft?.picks.some(x => x.prospect === p.id); return (
              <button key={p.id} type="button" className={`dr-li${gone ? ' gone' : ''}`} onClick={() => onOpen(p.id)}>
                <span className="dr-pk num">{i + 1}</span><span className="dr-who"><b>{p.name}</b><small>{p.school} · #{p.rank} <Taken id={p.id} draft={draft} /></small></span><span className="dr-g num">{grade2(p.grade)}</span>
              </button>) })}
          </Card>
        )
      })}
    </div>
  )
}

const needClass = (label: string) => ({ 'Big need': 'big', Need: 'need', 'Some need': 'some', Set: 'set' }[label] ?? 'some')

function Needs({ cls, draft, slots, onOpen }: { cls: DraftClass; draft: LiveDraft | null; slots: Slot[]; onOpen: (id: string) => void }) {
  const { teams } = useLeague()
  const [sort, setSort] = useState<'order' | 'name'>('order')
  const taken = new Set(draft?.picks.map(p => p.prospect))
  const made = draft?.picks.length ?? 0
  const firstPick = (team: string) => slots.find(s => s.team === team)?.slot ?? 999
  const list = [...cls.teams].sort((a, b) => (sort === 'name' ? a.team.localeCompare(b.team) : firstPick(a.team) - firstPick(b.team)))
  return (
    <div>
      <p className="muted" style={{ maxWidth: '75ch', marginBottom: 10 }}>Worked out from each team’s roster as of {cls.meta.built}: how its starters stack up against the other 31 teams, who’s getting old, whose contract is ending and where there’s no depth.</p>
      <div className="dr-chips" style={{ marginBottom: 12 }}>
        <button type="button" className={`chip${sort === 'order' ? ' on' : ''}`} onClick={() => setSort('order')}>Draft order</button>
        <button type="button" className={`chip${sort === 'name' ? ' on' : ''}`} onClick={() => setSort('name')}>A to Z</button>
      </div>
      <div className="dr-needs">
        {list.map(T => {
          const t = teams.get(T.team), mine = slots.filter(s => s.team === T.team), next = mine.find(s => s.slot > made)
          const best = T.needs.slice(0, 2).flatMap(n => cls.prospects.filter(p => p.group === n.group && !taken.has(p.id)).slice(0, 2))
          return (
            <div key={T.team} className="dr-team">
              <div className="dr-team-head" style={{ background: `linear-gradient(100deg, ${t?.color ?? '#223'}, color-mix(in srgb, ${t?.color ?? '#223'} 45%, #05070d) 85%)` }}>
                <Logo team={T.team} size={52} /><div><b className="display">{T.team}</b><small>{T.rec[0]}-{T.rec[1]} · {t?.owner || 'CPU'}</small></div>
                <div className="dr-team-picks">{next ? <>Next pick<b className="display num">No. {next.slot}</b></> : 'No picks left'}<small>{mine.length} pick{mine.length === 1 ? '' : 's'} in all</small></div>
              </div>
              <div className="dr-team-body">
                {T.needs.slice(0, 4).map(n => <div key={n.group} className="dr-need-row"><span className={`dr-need ${needClass(n.label)}`}>{n.group}</span><div><b className={`dr-need-l ${needClass(n.label)}`}>{n.label}</b><div className="muted">{n.why.join(' · ')}</div></div></div>)}
                <div className="dr-best"><div className="label">Best available at those spots</div>
                  <div className="dr-chips">{best.length ? best.map(p => <button key={p.id} type="button" className="chip" onClick={() => onOpen(p.id)}>{p.name} · {p.posLabel} · {grade2(p.grade)}</button>) : <span className="muted">Nobody left at these spots.</span>}</div></div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const DRILLS: [string, keyof Prospect['combine'], string, boolean][] = [['40-yard dash', 'forty', 's', true], ['10-yard split', 'split', 's', true], ['Vertical', 'vert', '"', false], ['Broad jump', 'broad', '"', false], ['Bench reps', 'bench', '', false], ['3-cone', 'cone', 's', true], ['Shuttle', 'shuttle', 's', true]]

function Compare({ cls, byId, a, b, set, onOpen }: { cls: DraftClass; byId: Map<string, Prospect>; a: string | null; b: string | null; set: (a: string, b: string) => void; onOpen: (id: string) => void }) {
  const A = byId.get(a ?? '') ?? cls.prospects[0]
  const B = byId.get(b ?? '') ?? cls.prospects.find(p => p.fam === A.fam && p.id !== A.id) ?? cls.prospects[1]
  const pickList = (value: string, other: Prospect, first: boolean) => (
    <select className="select" value={value} onChange={e => (first ? set(e.target.value, other.id) : set(other.id, e.target.value))} aria-label={first ? 'Player A' : 'Player B'}>
      {cls.prospects.map(p => <option key={p.id} value={p.id}>#{p.rank} {p.name} ({p.posLabel}, {p.school})</option>)}
    </select>
  )
  const card = (P: Prospect, O: Prospect) => {
    const names = cls.meta.gradeNames[P.fam] ?? [], same = P.fam === O.fam
    return (
      <Card key={P.id} title={P.name} sub={`#${P.rank} · ${P.posLabel}${P.posRank} · ${P.school} · ${P.htText}, ${P.wt} lb · age ${P.age}`}>
        <div className={`dr-cmp${P.grade > O.grade ? ' win' : ''}`}><span>Prospect grade</span><b className="num">{grade2(P.grade)}</b></div>
        {DRILLS.filter(d => P.combine[d[1]] !== null).map(([label, k, unit, low]) => { const x = P.combine[k] as number, y = O.combine[k]; return (
          <div key={k} className={`dr-cmp${y !== null && (low ? x < y : x > y) ? ' win' : ''}`}><span>{label}</span><b className="num">{Number.isInteger(x) ? x : x.toFixed(k === 'vert' ? 1 : 2)}{unit}</b></div>) })}
        {same ? names.map((n, i) => <div key={n} className={`dr-cmp${P.gv[i] > O.gv[i] ? ' win' : ''}`}><span>{n}</span><b>{P.gl[i]}</b></div>) : <p className="muted">Trait grades compare within a position.</p>}
        <div className="dr-tags" style={{ margin: '10px 0' }}>{P.tags.map(id => <Tag key={id} id={id} cls={cls} />)}</div>
        <button type="button" className="btn ghost" onClick={() => onOpen(P.id)}>Open full profile</button>
      </Card>
    )
  }
  return (
    <div>
      <div className="dr-two" style={{ marginBottom: 14 }}>{pickList(A.id, B, true)}{pickList(B.id, A, false)}</div>
      <div className="dr-two">{card(A, B)}{card(B, A)}</div>
    </div>
  )
}
