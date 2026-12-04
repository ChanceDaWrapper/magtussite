import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLeague } from '../lib/league'
import { useAuth } from '../lib/live/auth'
import { useClassIndex, useDraftClass, useDraftReports, useLiveDraft, useWatchlist, type Prospect } from '../lib/live/draft'
import { onTheClock, type Slot } from '../lib/live/types'
import { Loading, PageHead, Tabs } from '../components/ui'
import { LiveBoard } from '../components/draft/LiveBoard'
import { ProspectReport, REPORT_TABS, type ReportTab } from '../components/draft/Report'
import { BigBoard, ByPosition, Compare, LIST0, MockDraft, Needs, ProspectList, type ListState } from '../components/draft/Views'

// The Draft room (/draft-room): the scouting department's reports on the coming class, and the live board once an
// admin activates the draft (Admin page). The address carries the view, the prospect and the report tab, so any of
// it can be linked:
//   /draft-room/prospects?p=P012&t=fit     a prospect's report, on its Fit tab
//   /draft-room/compare?a=P001&b=P004
// No rating, overall or grade number is shown anywhere: scouting is words (board grades and trait words).
type View = 'live' | 'prospects' | 'board' | 'positions' | 'needs' | 'mock' | 'compare'

export default function DraftRoom() {
  const { tab } = useParams()
  const go = useNavigate()
  const [params, setParams] = useSearchParams()
  const { teams } = useLeague()
  const { cls, error } = useDraftClass()
  const rep = useDraftReports(cls?.meta.key ?? null)
  const { byId } = useClassIndex(cls)
  const live = useLiveDraft(cls?.meta.key ?? null)
  const watch = useWatchlist(cls?.meta.key ?? null)
  const auth = useAuth()
  const [problem, setProblem] = useState<string | null>(null)
  const [list, setList] = useState<ListState>(LIST0)
  const watched = useCallback((id: string) => watch.has(id), [watch])

  if (error) return <div><PageHead eyebrow="Draft" title="Draft room" /><div className="empty">{error} The commissioner publishes it with <code>draft_class.py</code>.</div></div>
  if (!cls || !live.ready) return <Loading what="Loading the draft class" />

  // The live board exists for everyone once the draft is live or done. Before that only the people who run it see
  // it (as a preview), so the room is a scouting page until the commissioner flips the switch.
  const started = !!live.draft && live.draft.status !== 'scouting'
  const preview = !!live.draft && !started && (auth.can('draft.run') || auth.can('draft.manage'))
  // While it's scouting-only, picks that have been entered (a rehearsal) stay out of everyone else's view. The
  // database enforces the same thing; this keeps the page consistent with it.
  const draft = live.draft && !started && !preview ? { ...live.draft, picks: [] } : live.draft
  const views: { v: View; label: string }[] = [
    ...(started || preview ? [{ v: 'live' as View, label: started ? (draft!.status === 'live' ? 'Live board' : 'Draft results') : 'Live board (preview)' }] : []),
    { v: 'prospects', label: 'Prospects' }, { v: 'board', label: 'Big board' }, { v: 'positions', label: 'By position' }, { v: 'needs', label: 'Team needs' },
    ...(started ? [] : [{ v: 'mock' as View, label: 'Mock draft' }]), { v: 'compare', label: 'Compare' },
  ]
  const pid = params.get('p')
  const named: View | undefined = views.find(x => x.v === tab)?.v
  // an old link (/draft-room/board?p=…) or a pick from any list opens that prospect's report
  const view: View = named === 'live' || named === 'compare' ? named : pid ? 'prospects' : named ?? (started ? 'live' : 'prospects')
  const rtab = (REPORT_TABS.some(t => t[0] === params.get('t')) ? params.get('t') : 'report') as ReportTab
  const open = (id: string | null) => {
    if (view === 'live') { const next = new URLSearchParams(params); if (id) next.set('p', id); else next.delete('p'); setParams(next, { replace: !id }); return }
    if (id) go(`/draft-room/prospects?p=${id}${rtab !== 'report' && view === 'prospects' ? `&t=${rtab}` : ''}`)
  }
  const setTab = (t: ReportTab) => { const next = new URLSearchParams(params); if (t === 'report') next.delete('t'); else next.set('t', t); setParams(next, { replace: true }) }
  const compare = (a: string, b?: string) => go(`/draft-room/compare?a=${a}${b ? `&b=${b}` : ''}`)
  const slots: Slot[] = draft?.slots ?? cls.meta.order.map(([slot, round, team]) => ({ slot, round, team }))
  const clock = draft && draft.status === 'live' ? onTheClock(draft) : null
  const enter = (p: Prospect) => (clock && auth.backend && auth.can('draft.run') && !draft?.picks.some(x => x.prospect === p.id) ? {
    label: `Enter as pick No. ${clock.slot} (${clock.team})`,
    go: () => { auth.backend!.draftPick(cls.meta.key, p.id, `${p.name} (${p.posLabel}, ${p.school})`).then(() => setProblem(null)).catch(e => setProblem(e instanceof Error ? e.message : String(e))) },
  } : undefined)
  const sel = byId.get(pid ?? '') ?? cls.prospects[0]
  const report = (p: Prospect, onClose?: () => void) => (
    <ProspectReport key={p.id} p={p} r={rep?.reports[p.id]} cls={cls} byId={byId} teams={teams} draft={draft} watched={watch.has(p.id)} onWatch={() => watch.toggle(p.id)}
      onOpen={id => (view === 'live' ? open(id) : go(`/draft-room/prospects?p=${id}`))} onCompare={compare} enter={enter(p)} tab={rtab} setTab={setTab} onClose={onClose} />
  )

  return (
    <div className="sr">
      <PageHead eyebrow={`${cls.meta.madden} · ${cls.meta.year} draft class · ${cls.meta.count} prospects`} title="Draft room"
        right={<Tabs value={view} options={views} onChange={v => go(`/draft-room/${v}`)} />}>
        {started ? (draft!.status === 'live' ? 'The draft is live. Picks land here as the commissioner enters them from Madden.' : 'The draft is done: every pick, with the scouting report on each player.')
          : 'The scouting department’s report on every prospect: a written evaluation of each trait, combine numbers, college careers, team needs and best fits. No Madden rating appears anywhere.'}
      </PageHead>
      {preview && view === 'live' && <div className="dr-banner">Only you and the others who run the draft can see this board. It opens to everyone when the draft is activated on the <Link to="/admin/draft">Admin page</Link>.</div>}

      {view === 'live' && draft && <LiveBoard cls={cls} byId={byId} teams={teams} draft={draft} offset={live.offset} onOpen={open} watched={watched} />}
      {view === 'prospects' && (
        <div className="sr-split">
          <ProspectList cls={cls} rep={rep} draft={draft} st={list} set={setList} sel={sel.id} onOpen={id => open(id)} watched={watched} live={started} />
          <main>{report(sel)}</main>
        </div>
      )}
      {view === 'board' && <BigBoard cls={cls} rep={rep} draft={draft} onOpen={open} />}
      {view === 'positions' && <ByPosition cls={cls} rep={rep} draft={draft} onOpen={open} />}
      {view === 'needs' && <Needs cls={cls} draft={draft} slots={slots} onOpen={open} />}
      {view === 'mock' && <MockDraft cls={cls} rep={rep} slots={slots} onOpen={open} />}
      {view === 'compare' && <Compare cls={cls} rep={rep} byId={byId} a={params.get('a')} b={params.get('b')} set={(a, b) => setParams({ a, b }, { replace: true })} onOpen={open} />}

      {view === 'live' && pid && byId.get(pid) && <ReportDialog onClose={() => open(null)}>{close => report(byId.get(pid)!, close)}</ReportDialog>}
      {problem && <div className="dr-toast bad" role="alert" onClick={() => setProblem(null)}>{problem}</div>}
    </div>
  )
}

/** The report over the live board, so draft night doesn't lose its place. */
function ReportDialog({ onClose, children }: { onClose: () => void; children: (close: () => void) => React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal() }, [])
  const close = () => ref.current?.close()
  return (
    <dialog ref={ref} className="dr-dialog sr-dialog" onClose={onClose} onClick={e => { if (e.target === ref.current) close() }}>
      <div className="sr-dialog-body">{children(close)}</div>
    </dialog>
  )
}
