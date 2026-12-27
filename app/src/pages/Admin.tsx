import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useLeague } from '../lib/league'
import { useAuth } from '../lib/live/auth'
import { projShort, useClassIndex, useDraftClass, useLiveDraft, useNow, type DraftClass, type Prospect } from '../lib/live/draft'
import { clockLeft, onTheClock, PERMS, type Activity, type Backend, type LeagueAction, type LeagueView, type LiveDraft, type Member, type PickAction, type PickRow, type Slot, type TeamLink } from '../lib/live/types'
import { sendRequest } from '../lib/offers'
import { pickLedger, rememberPicks, usePickLedger, useTradeFiles } from '../lib/tradeview'
import { MAX_TRANSFER, MAX_TRANSFER_REASON, pickDiff, pickSummary, readPickFile } from '../../server/league.js'
import type { TradeFile } from '../lib/trades'
import { ago } from '../lib/format'
import { Card, Loading, Logo, PageHead, Tabs } from '../components/ui'
import { PicksNotice } from '../components/PicksNotice'
import Economy from './AdminEconomy'
import DevTraits from './AdminDevTraits'
import Dashboard from './AdminDashboard'
import { useHoncho } from '../lib/block'

// The Admin page (/admin): everything that changes the site by hand, in one place. Each tab is its own component
// and is listed in TABS below with the permission it needs, so adding an admin tool is: write the component, add
// one line to TABS. What a member may do here is decided by the database (supabase/schema.sql), not by this page:
// hiding a tab is only tidiness.
type TabKey = 'dashboard' | 'draft' | 'members' | 'picks' | 'mc' | 'devtrait' | 'data' | 'activity'
type Ctx = { backend: Backend; me: Member; say: (msg: string, bad?: boolean) => void }
const TABS: { key: TabKey; label: string; show: (can: ReturnType<typeof useAuth>['can'], honcho: boolean) => boolean; render: (c: Ctx) => ReactNode }[] = [
  { key: 'dashboard', label: 'Dashboard', show: (_, honcho) => honcho, render: c => <Dashboard backend={c.backend} /> },
  { key: 'draft', label: 'Draft', show: can => can('draft.run') || can('draft.manage'), render: c => <DraftDesk {...c} /> },
  { key: 'members', label: 'Members', show: can => can('members.manage'), render: c => <Members {...c} /> },
  { key: 'picks', label: 'Draft picks', show: can => can('picks.manage'), render: c => <DraftPicks {...c} /> },
  { key: 'mc', label: 'MC', show: can => can('mc.view'), render: c => <Economy backend={c.backend} /> },
  { key: 'devtrait', label: 'Dev traits', show: can => can('devtrait.manage'), render: c => <DevTraits backend={c.backend} say={c.say} /> },
  { key: 'data', label: 'League data', show: can => can('ea.import'), render: c => <LeagueData {...c} /> },
  { key: 'activity', label: 'Activity', show: () => true, render: c => <ActivityLog {...c} /> },
]

export default function Admin() {
  const { tab } = useParams()
  const go = useNavigate()
  const auth = useAuth()
  const honcho = useHoncho()
  const [note, setNote] = useState<{ msg: string; bad: boolean } | null>(null)
  const say = useCallback((msg: string, bad = false) => { setNote({ msg, bad }); window.setTimeout(() => setNote(n => (n?.msg === msg ? null : n)), bad ? 9000 : 4000) }, [])

  const head = <PageHead eyebrow="Head honchos only" title="Admin">Run the draft, manage who can do what, see the MC in circulation, and pull fresh data from EA.</PageHead>
  if (!auth.configured) return <div>{head}<div className="empty">Head honchos only. Sign-in isn’t set up on this site yet. The steps are in <code>docs/LIVE-SETUP.md</code>.</div></div>
  if (auth.loading) return <Loading />
  if (!auth.me || !auth.backend) return <div>{head}<div className="crash"><h2 className="display">Head honchos only</h2><p className="muted">The Admin page is for the head honchos (and the people they’ve given a job to). Sign in with Discord if you are one.</p><div className="crash-actions"><button className="btn" onClick={auth.signIn}>Sign in with Discord</button></div></div></div>
  if (!auth.admin && honcho === null) return <Loading />
  if (!auth.admin && !honcho) return <div>{head}<div className="empty">Head honchos only. You’re signed in as {auth.me.username}, but nothing here has been opened to you. Ask a head honcho if you should have access.</div></div>

  const tabs = TABS.filter(t => t.show(auth.can, !!honcho))
  if (tabs.length === 0) return <div>{head}<div className="empty">Head honchos only. Nothing here has been opened to you.</div></div>
  const current = tabs.find(t => t.key === tab) ?? tabs[0]
  return (
    <div>
      <PageHead eyebrow="Commissioner tools" title="Admin" right={<Tabs value={current.key} options={tabs.map(t => ({ v: t.key, label: t.label }))} onChange={v => go(`/admin/${v}`)} />}>
        Signed in as <b>{auth.me.username}</b> ({auth.me.role === 'admin' ? 'admin: can do everything' : auth.me.perms.map(p => PERMS.find(x => x.key === p)?.label ?? p).join(', ')}).
      </PageHead>
      {auth.backend.kind === 'demo' && <div className="dr-banner">Demo mode: this is a stand-in that lives in this browser only. Nothing here touches the real site.</div>}
      {current.render({ backend: auth.backend, me: auth.me, say })}
      {note && <div className={`dr-toast${note.bad ? ' bad' : ''}`} role="status">{note.msg}</div>}
    </div>
  )
}

/** Run one change: disable the buttons while it's going, say what happened, show the database's reason if it refused. */
function useAction(say: Ctx['say']) {
  const [busy, setBusy] = useState(false)
  const run = useCallback(async (work: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try { await work(); if (done) say(done) }
    catch (e) { say(e instanceof Error ? e.message : String(e), true) }
    finally { setBusy(false) }
  }, [say])
  return { busy, run }
}

/** A button that asks "are you sure?" in place before doing something that can't be taken back. */
function Confirm({ label, ask, yes, onYes, disabled }: { label: string; ask: string; yes: string; onYes: () => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  if (!open) return <button type="button" className="btn ghost dr-danger" disabled={disabled} onClick={() => setOpen(true)}>{label}</button>
  return <span className="dr-confirm">{ask} <button type="button" className="btn dr-danger-solid" onClick={() => { setOpen(false); onYes() }}>{yes}</button> <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button></span>
}

// ============================================================ DRAFT ============================================================
function DraftDesk({ backend, say }: Ctx) {
  const auth = useAuth()
  const { teams } = useLeague()
  const { cls, error } = useDraftClass()
  const { byId } = useClassIndex(cls)
  const { draft, ready, offset, reload } = useLiveDraft(cls?.meta.key ?? null)
  const { busy, run } = useAction(say)
  const act = (work: () => Promise<unknown>, done?: string) => run(async () => { await work(); reload() }, done)
  if (error) return <div className="empty">{error} Build one with <code>python draft_class.py</code>, commit and push, then come back.</div>
  if (!cls || !ready) return <Loading what="Loading the draft" />
  const key = cls.meta.key
  const manage = auth.can('draft.manage'), runIt = auth.can('draft.run')
  const projected: Slot[] = cls.meta.order.map(([slot, round, team]) => ({ slot, round, team }))

  if (!draft) return (
    <Card title={`${cls.meta.year} draft: not set up yet`} sub={`${cls.meta.count} prospects are published for scouting.`}>
      <p className="muted" style={{ maxWidth: '70ch' }}>Setting it up saves the pick order ({projected.length} picks over {new Set(projected.map(s => s.round)).size} rounds, worst record first as of {cls.meta.built}) so it can be adjusted for trades. Nothing changes for members: the Draft page stays scouting-only until you activate the draft.</p>
      <button type="button" className="btn" disabled={busy || !manage} onClick={() => act(() => backend.draftSetup(key, projected, [60, 60, 45, 45, 45, 30, 30]), 'Draft set up. The order is saved.')}>Set up the draft</button>
      {!manage && <p className="muted">You can run a draft but not set one up. Ask an admin.</p>}
    </Card>
  )
  return (
    <div className="grid" style={{ gap: 16 }}>
      <StatusCard backend={backend} draft={draft} projected={projected} manage={manage} busy={busy} act={act} />
      {runIt && draft.status !== 'scouting' && <ClockCard backend={backend} draft={draft} offset={offset} busy={busy} act={act} teams={teams} />}
      {runIt && draft.status === 'live' && <EnterPick backend={backend} draft={draft} cls={cls} busy={busy} act={act} />}
      {runIt && <FixAndTrade backend={backend} draft={draft} cls={cls} byId={byId} busy={busy} act={act} teamNames={[...teams.keys()].sort()} />}
    </div>
  )
}

type Act = (work: () => Promise<unknown>, done?: string) => Promise<void>

function StatusCard({ backend, draft, projected, manage, busy, act }: { backend: Backend; draft: LiveDraft; projected: Slot[]; manage: boolean; busy: boolean; act: Act }) {
  const label = { scouting: 'Scouting only', live: 'Live', complete: 'Complete' }[draft.status]
  const about = {
    scouting: 'Members see the scouting board. The live board is hidden from them (you can preview it on the Draft page).',
    live: 'The live board is open to everyone and picks appear as you enter them.',
    complete: 'Every pick is in. The board stays up as the draft’s results.',
  }[draft.status]
  return (
    <Card title="Draft status" sub={<><span className={`pill ${draft.status === 'live' ? 'in' : draft.status === 'complete' ? 'gold' : ''}`}>{label}</span> {draft.picks.length} of {draft.slots.length} picks in</>} right={<Link className="card-more" to="/draft-room">Open the Draft page →</Link>}>
      <p className="muted" style={{ maxWidth: '70ch' }}>{about}</p>
      {manage ? (
        <div className="dr-row">
          {draft.status !== 'live' && draft.picks.length < draft.slots.length && <button type="button" className="btn" disabled={busy} onClick={() => act(() => backend.draftStatus(draft.key, 'live'), 'The draft is live.')}>{draft.status === 'scouting' ? 'Activate the draft' : 'Reopen the draft'}</button>}
          {draft.status === 'live' && <button type="button" className="btn ghost" disabled={busy} onClick={() => act(() => backend.draftStatus(draft.key, 'scouting'), 'Back to scouting only. The picks are kept.')}>Hide the live board (back to scouting)</button>}
          {draft.status === 'live' && <button type="button" className="btn ghost" disabled={busy} onClick={() => act(() => backend.draftStatus(draft.key, 'complete'), 'Draft marked complete.')}>Mark complete</button>}
          {draft.picks.length === 0 && draft.status === 'scouting' && <button type="button" className="btn ghost" disabled={busy} onClick={() => act(() => backend.draftSetup(draft.key, projected, draft.clockByRound), 'Order reloaded from the published class.')}>Reload the order from the class file</button>}
          <Confirm label="Reset the draft" ask={`Remove all ${draft.picks.length} picks and go back to scouting?`} yes="Yes, wipe the picks" disabled={busy} onYes={() => act(() => backend.draftReset(draft.key), 'Draft reset.')} />
        </div>
      ) : <p className="muted">Only people who manage the draft can change its status.</p>}
    </Card>
  )
}

function ClockCard({ backend, draft, offset, busy, act, teams }: { backend: Backend; draft: LiveDraft; offset: number; busy: boolean; act: Act; teams: ReturnType<typeof useLeague>['teams'] }) {
  const live = draft.status === 'live', paused = draft.clockLeft !== null
  const left = clockLeft(draft, useNow(live && !paused, offset)), slot = onTheClock(draft), s = Math.ceil(left)
  const [rounds, setRounds] = useState(draft.clockByRound.join(' '))
  useEffect(() => setRounds(draft.clockByRound.join(' ')), [draft.clockByRound])
  const parsed = rounds.split(/[\s,/]+/).map(Number).filter(n => Number.isFinite(n) && n >= 5)
  return (
    <Card title="Clock" sub="Start it when Madden’s starts. At zero the site waits for Madden; nothing is auto-picked here.">
      <div className="dr-row" style={{ marginBottom: 12 }}>
        {slot ? <><Logo team={slot.team} size={30} /><b>{teams.get(slot.team)?.city} {slot.team}</b><span className="muted">Round {slot.round}, pick {slot.slot}</span></> : <b>All picks are in</b>}
        {live && slot && <span className="dr-desk-clock num">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}{paused ? ' (paused)' : left <= 0 ? ' (waiting)' : ''}</span>}
      </div>
      {live && slot && (
        <div className="dr-row">
          <button type="button" className="btn ghost" disabled={busy} onClick={() => act(() => backend.draftClock(draft.key, 'start'))}>⟲ Restart the clock</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => act(() => backend.draftClock(draft.key, paused ? 'resume' : 'pause'))}>{paused ? '▶ Resume' : '❚❚ Pause'}</button>
          <button type="button" className="btn ghost" disabled={busy} onClick={() => act(() => backend.draftClock(draft.key, 'add', 15))}>+15 seconds</button>
        </div>
      )}
      <label className="dr-field" style={{ marginTop: 14 }}>Seconds per pick, by round (round 1 first)
        <span className="dr-row"><input className="input" value={rounds} onChange={e => setRounds(e.target.value)} style={{ width: 240 }} />
          <button type="button" className="btn ghost" disabled={busy || !parsed.length || parsed.join() === draft.clockByRound.join()} onClick={() => act(() => backend.draftClockRounds(draft.key, parsed), 'Clock lengths saved. They apply from the next pick.')}>Save</button></span>
      </label>
    </Card>
  )
}

/** Type-to-find a prospect. `skip` are ids to leave out (players already picked). */
function ProspectSearch({ cls, skip, value, onPick }: { cls: DraftClass; skip: Set<string>; value: Prospect | null; onPick: (p: Prospect | null) => void }) {
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const s = q.toLowerCase().trim()
    return cls.prospects.filter(p => !skip.has(p.id) && (!s || p.name.toLowerCase().includes(s) || p.school.toLowerCase().includes(s) || p.posLabel.toLowerCase() === s)).slice(0, 30)
  }, [cls, q, skip])
  return (
    <div>
      <input className="input" type="search" style={{ width: '100%' }} value={q} onChange={e => setQ(e.target.value)} placeholder="Name, school or position (e.g. EDGE, Alabama, Castro)" aria-label="Find a player" />
      <div className="dr-pick-list" role="listbox" aria-label="Players">
        {list.map(p => (
          <button key={p.id} type="button" role="option" aria-selected={value?.id === p.id} className={`dr-li${value?.id === p.id ? ' on' : ''}`} onClick={() => onPick(value?.id === p.id ? null : p)}>
            <span className="dr-pk num">#{p.rank}</span><span className="dr-who"><b>{p.name}</b><small>{p.school} · {p.htText}, {p.wt}</small></span><span className="dr-pos">{p.posLabel}</span><span className="dr-g num">{projShort(p.proj)}</span>
          </button>
        ))}
        {!list.length && <p className="dr-quiet">Nobody matches.</p>}
      </div>
    </div>
  )
}

function EnterPick({ backend, draft, cls, busy, act }: { backend: Backend; draft: LiveDraft; cls: DraftClass; busy: boolean; act: Act }) {
  const [sel, setSel] = useState<Prospect | null>(null)
  const slot = onTheClock(draft)
  const taken = useMemo(() => new Set(draft.picks.map(p => p.prospect)), [draft.picks])
  if (!slot) return null
  const last = draft.picks[draft.picks.length - 1]
  return (
    <Card title="Enter the pick Madden just made" sub={`Pick ${slot.slot} · Round ${slot.round} · ${slot.team}`}
      right={last && <Confirm label={`Undo pick ${last.slot}`} ask={`Take back pick ${last.slot}?`} yes="Undo it" disabled={busy} onYes={() => act(() => backend.draftUndo(draft.key), `Pick ${last.slot} undone.`)} />}>
      <ProspectSearch cls={cls} skip={taken} value={sel} onPick={setSel} />
      <div style={{ marginTop: 12 }}>
        {sel ? <button type="button" className="btn" disabled={busy} onClick={() => act(async () => { await backend.draftPick(draft.key, sel.id, `${sel.name} (${sel.posLabel}, ${sel.school})`); setSel(null) }, `${sel.name} to the ${slot.team} is on the board.`)}>
          Confirm: {slot.team} take {sel.name} ({sel.posLabel}) at No. {slot.slot}</button>
          : <span className="muted">Pick the player Madden showed, then confirm.</span>}
      </div>
    </Card>
  )
}

function FixAndTrade({ backend, draft, cls, byId, busy, act, teamNames }: { backend: Backend; draft: LiveDraft; cls: DraftClass; byId: Map<string, Prospect>; busy: boolean; act: Act; teamNames: string[] }) {
  const [slot, setSlot] = useState(draft.slots[draft.picks.length]?.slot ?? draft.slots[0]?.slot ?? 1)
  const [team, setTeam] = useState(teamNames[0] ?? '')
  const [fixSlot, setFixSlot] = useState<number | ''>('')
  const [fixTo, setFixTo] = useState<Prospect | null>(null)
  const taken = useMemo(() => new Set(draft.picks.map(p => p.prospect)), [draft.picks])
  const owner = draft.slots.find(s => s.slot === slot)?.team
  return (
    <div className="dr-two">
      <Card title="A pick was traded" sub="Give a pick to another team, as it is in Madden.">
        <div className="dr-row">
          <select className="select" value={slot} onChange={e => setSlot(Number(e.target.value))} aria-label="Pick">{draft.slots.map(s => <option key={s.slot} value={s.slot}>No. {s.slot} · Rd {s.round} · {s.team}</option>)}</select>
          <span className="muted">to</span>
          <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="New team">{teamNames.map(t => <option key={t}>{t}</option>)}</select>
          <button type="button" className="btn ghost" disabled={busy || team === owner} onClick={() => act(() => backend.draftTrade(draft.key, slot, team), `Pick ${slot} now belongs to the ${team}.`)}>Move the pick</button>
        </div>
      </Card>
      <Card title="Correct an earlier pick" sub="The wrong player was entered.">
        {draft.picks.length ? (
          <>
            <select className="select" value={fixSlot} onChange={e => { setFixSlot(e.target.value ? Number(e.target.value) : ''); setFixTo(null) }} aria-label="Pick to correct" style={{ marginBottom: 8, maxWidth: '100%' }}>
              <option value="">Choose a pick…</option>
              {[...draft.picks].reverse().map(p => <option key={p.slot} value={p.slot}>No. {p.slot} · {p.team} · {byId.get(p.prospect)?.name ?? p.prospect}</option>)}
            </select>
            {fixSlot !== '' && <><ProspectSearch cls={cls} skip={taken} value={fixTo} onPick={setFixTo} />
              {fixTo && <button type="button" className="btn" style={{ marginTop: 10 }} disabled={busy} onClick={() => act(async () => { await backend.draftFix(draft.key, fixSlot, fixTo.id, fixTo.name); setFixSlot(''); setFixTo(null) }, `Pick ${fixSlot} corrected.`)}>Change pick {fixSlot} to {fixTo.name}</button>}</>}
          </>
        ) : <p className="muted">No picks yet.</p>}
      </Card>
    </div>
  )
}

// ============================================================ MEMBERS ============================================================
type Who = 'all' | 'owners' | 'noteam' | 'staff'
const WHO: { v: Who; label: string }[] = [{ v: 'all', label: 'Everyone' }, { v: 'owners', label: 'Owners' }, { v: 'noteam', label: 'No team' }, { v: 'staff', label: 'Commissioners' }]

/** Ask the Discord bot to change who runs a team, and say its answer. The bot is the one record of that and does it only for a Discord admin; the site's copy follows. */
function useBotAsk(say: Ctx['say'], after: () => void) {
  const [busy, setBusy] = useState(false)
  const ask = useCallback(async (action: LeagueAction, payload: Record<string, unknown>) => {
    setBusy(true)
    say('Sent to the bot…')
    try {
      const r = await sendRequest(action, payload)
      say(r.message, !r.ok || !!r.pending)
      return r
    } finally { setBusy(false); after() }
  }, [say, after])
  return { busy, ask }
}

function Members({ backend, me, say }: Ctx) {
  const { teams } = useLeague()
  const [list, setList] = useState<Member[] | null>(null)
  const [links, setLinks] = useState<TeamLink[] | null>(null)
  const [league, setLeague] = useState<LeagueView | null | 'off'>(null)
  const [q, setQ] = useState('')
  const [who, setWho] = useState<Who>('all')
  const { busy: saving, run } = useAction(say)
  const load = useCallback(() => {
    backend.members().then(setList).catch(e => say(String(e?.message ?? e), true))
    backend.teamLinks().then(setLinks).catch(e => say(String(e?.message ?? e), true))
    backend.league(true).then(setLeague).catch(() => setLeague('off'))
  }, [backend, say])
  useEffect(load, [load])
  const { busy: asking, ask } = useBotAsk(say, load)
  if (!list) return <Loading what="Loading members" />
  const busy = saving || asking
  const isAdmin = me.role === 'admin'
  const save = (m: Member, patch: Partial<Pick<Member, 'role' | 'perms'>>) =>
    run(async () => { await backend.updateMember(m.id, { team: m.team, role: m.role, perms: m.perms, ...patch }); load() }, `${m.username} updated.`)
  const names = [...teams.keys()].sort()
  const owners = league && league !== 'off' ? league.owners : null
  /** Who runs each team: the bot's record. The site's own copy (members.team) only while the bot isn't reachable. */
  const teamOf = (m: Member) => (owners ? Object.keys(owners).find(t => owners[t].discord_id && owners[t].discord_id === m.discordId) ?? null : m.team)
  const setOwner = (team: string, discordId: string) => (discordId ? ask('team.assign', { team, discord_id: discordId }) : ask('team.unassign', { team }))
  const staff = (m: Member) => m.role === 'admin' || m.perms.length > 0
  const count: Record<Who, number> = { all: list.length, owners: list.filter(m => teamOf(m)).length, noteam: list.filter(m => !teamOf(m)).length, staff: list.filter(staff).length }
  const s = q.trim().toLowerCase()
  const shown = list.filter(m => (who === 'all' || (who === 'owners' ? !!teamOf(m) : who === 'noteam' ? !teamOf(m) : staff(m)))
    && (!s || `${m.username} ${teamOf(m) ?? ''} ${m.discordId ?? ''}`.toLowerCase().includes(s)))
  const unowned = owners ? names.filter(t => !owners[t]) : []
  return (
    <div className="grid" style={{ gap: 16 }}>
      <TeamBoard names={names} list={list} owners={owners} off={league === 'off'} busy={busy} setOwner={setOwner} />
      <Card title="Members" sub={`${list.length} signed in so far · ${list.filter(m => m.role === 'admin').length} admin(s) · ${count.noteam} without a team`}
        right={<span className="dr-row"><Tabs value={who} options={WHO.map(w => ({ v: w.v, label: `${w.label} ${count[w.v]}` }))} onChange={setWho} />
          <input className="input" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Name, team or Discord ID" aria-label="Find a member" /></span>}>
        <p className="muted" style={{ maxWidth: '75ch' }}>Someone appears here the first time they sign in with Discord. Give them their team (the Discord bot does it, and it’s the same as <code>/team assign</code>), and tick anything they should be able to do. Admins can do everything, including this page.{!isAdmin && ' Team changes are applied by the Discord bot and need a Discord admin (the bot checks your Discord roles); only a site admin can change roles and permissions.'}</p>
        <div className="table-wrap">
          <table className="t dr-members">
            <thead><tr><th>Member</th><th>Team</th><th>Role</th><th>May also…</th><th>Last seen</th></tr></thead>
            <tbody>
              {shown.map(m => {
                const team = teamOf(m)
                return (
                  <tr key={m.id}>
                    <td><span className="dr-row">{m.avatar ? <img className="dr-avatar" src={m.avatar} alt="" /> : <span className="dr-avatar">{m.username[0]?.toUpperCase()}</span>}
                      <span><b>{m.username}</b>{m.id === me.id && <> <span className="pill">you</span></>}<small className="dr-sub num" title="Discord ID">{m.discordId ?? 'no Discord ID on this sign-in'}</small></span></span></td>
                    <td><span className="dr-row">{team && <Logo team={team} size={22} />}
                      <select className="select" value={team ?? ''} disabled={busy || !m.discordId || !owners} title={!m.discordId ? 'No Discord account on this sign-in, so the bot can’t give them a team' : undefined}
                        onChange={e => void (e.target.value ? setOwner(e.target.value, m.discordId ?? '') : team && setOwner(team, ''))} aria-label={`Team for ${m.username}`}>
                        <option value="">No team</option>{names.map(t => <option key={t} value={t}>{t}{owners?.[t] && team !== t ? ` (${owners[t].name || 'has an owner'})` : ''}</option>)}
                      </select></span></td>
                    <td><select className="select" value={m.role} disabled={busy || !isAdmin} onChange={e => save(m, { role: e.target.value as Member['role'] })} aria-label={`Role for ${m.username}`}><option value="member">Member</option><option value="admin">Admin</option></select></td>
                    <td>{m.role === 'admin' ? <span className="muted">Everything</span> : (
                      <span className="dr-perms">{PERMS.map(p => <label key={p.key} title={p.about}><input type="checkbox" checked={m.perms.includes(p.key)} disabled={busy || !isAdmin}
                        onChange={e => save(m, { perms: e.target.checked ? [...m.perms, p.key] : m.perms.filter(x => x !== p.key) })} /> {p.label}</label>)}
                        {isAdmin && <span className="dr-permset">
                          <button type="button" className="dr-link" disabled={busy || PERMS.every(p => m.perms.includes(p.key))} onClick={() => save(m, { perms: PERMS.map(p => p.key) })} aria-label={`Tick everything for ${m.username}`}>All</button>
                          <button type="button" className="dr-link" disabled={busy || !m.perms.length} onClick={() => save(m, { perms: [] })} aria-label={`Untick everything for ${m.username}`}>None</button></span>}</span>)}</td>
                    <td className="muted">{m.lastSeen ? ago(Date.parse(m.lastSeen)) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!shown.length && <div className="empty">Nobody matches.</div>}
      </Card>
      <TeamLinks links={links} />
      <Card title="What each permission allows">
        <ul className="dr-permlist">{PERMS.map(p => <li key={p.key}><b>{p.label}</b> <span className="muted">{p.about}</span></li>)}<li><b>Admin</b> <span className="muted">All of the above, plus changing roles and permissions. The last admin can’t be demoted.</span></li></ul>
        {unowned.length > 0 && <p className="muted">Nobody runs: {unowned.join(', ')}.</p>}
      </Card>
    </div>
  )
}

/** Every team on one screen: who runs it (the Discord bot's record, the one the bot and the site both go by), and
 *  whether that member has signed in to the site yet. Pick a member, or type a Discord ID for someone who hasn't
 *  signed in, and the bot hands the team over (taking it from whoever had it, and freeing the team they leave). */
function TeamBoard({ names, list, owners, off, busy, setOwner }: { names: string[]; list: Member[]; owners: LeagueView['owners'] | null; off: boolean; busy: boolean; setOwner: (team: string, discordId: string) => void }) {
  const [team, setTeam] = useState(names[0] ?? '')
  const [id, setId] = useState('')
  if (!owners) {
    return <Card title="Every team"><div className="empty">{off ? 'The Discord bot’s records can’t be read on this site right now, so teams can’t be changed here. /team assign in Discord still works.' : <Loading what="Asking the bot who runs each team" />}</div></Card>
  }
  const byDiscord = new Map(list.filter(m => m.discordId).map(m => [m.discordId as string, m]))
  const taken = new Set(Object.values(owners).map(o => o.discord_id))
  const free = list.filter(m => m.discordId && !taken.has(m.discordId))
  const rows = names.map(t => {
    const o = owners[t] ?? null, member = o?.discord_id ? byDiscord.get(o.discord_id) ?? null : null
    return { t, o, member, state: o ? (member ? 'in' as const : 'wait' as const) : 'none' as const }
  })
  const n = (state: string) => rows.filter(r => r.state === state).length
  return (
    <Card flush title="Every team" sub={`${n('in')} run by a member who has signed in · ${n('wait')} waiting for their first sign-in · ${n('none')} with no one`}>
      <div className="dr-row" style={{ margin: '10px 16px 14px', flexWrap: 'wrap' }}>
        <span className="muted">Someone who hasn’t signed in yet:</span>
        <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team">{names.map(x => <option key={x}>{x}</option>)}</select>
        <input className="input" value={id} onChange={e => setId(e.target.value.replace(/\D/g, ''))} placeholder="Discord ID (right-click a user → Copy User ID)" aria-label="Discord ID" style={{ width: 300, maxWidth: '100%' }} />
        <button type="button" className="btn" disabled={busy || id.length < 15} onClick={() => { setOwner(team, id); setId('') }}>Give them the {team}</button>
      </div>
      <div className="table-wrap">
        <table className="t dr-members">
          <thead><tr><th>Team</th><th>Runs it (the bot’s record)</th><th>Discord ID</th><th>Status</th><th>Last seen</th></tr></thead>
          <tbody>
            {rows.map(({ t, o, member, state }) => (
              <tr key={t}>
                <td><span className="dr-row"><Logo team={t} size={22} /><b>{t}</b></span></td>
                <td><select className="select" value={o?.discord_id ?? ''} disabled={busy} onChange={e => setOwner(t, e.target.value)} aria-label={`Who runs the ${t}`}>
                  <option value="">No one</option>
                  {o && <option value={o.discord_id}>{member?.username ?? o.name ?? o.discord_id}</option>}
                  {free.map(m => <option key={m.id} value={m.discordId as string}>{m.username}</option>)}
                </select>{member && o?.name && o.name !== member.username && <small className="dr-sub">{o.name} in Discord</small>}</td>
                <td className="num muted">{o?.discord_id ?? '—'}</td>
                <td><span className={`pill ${state === 'in' ? 'in' : state === 'wait' ? 'gold' : 'out'}`}>{state === 'in' ? 'Signed in' : state === 'wait' ? 'Waiting for first sign-in' : 'No owner'}</span></td>
                <td className="muted">{member?.lastSeen ? ago(Date.parse(member.lastSeen)) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/** The website's own copy of who runs each team, which signing in reads: the bot writes it after every change (and
 *  puts it right every 5 minutes), so it's shown here, not edited. */
function TeamLinks({ links }: { links: TeamLink[] | null }) {
  const from = (s: TeamLink['source']) => (s === 'bot' ? 'Discord bot' : s === 'admin' ? 'Admin page (old)' : 'League file (old)')
  return (
    <Card title="Discord links on the website" sub={links ? `${links.length} linked · ${links.filter(l => l.member).length} of them have signed in` : undefined}>
      <p className="muted" style={{ maxWidth: '78ch' }}>The website’s copy of the bot’s record, so an owner lands on their team the moment they first sign in. The bot keeps it in step after every change; change a team on the board above (or with <code>/team assign</code>), not here. A link marked “old” was made before the bot kept this copy, and the bot replaces it once it has someone on that team.</p>
      {!links ? <Loading /> : (
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Team</th><th>Owner</th><th>Discord ID</th><th>Signed in as</th><th>From</th></tr></thead>
            <tbody>{links.map(l => (
              <tr key={l.discordId}>
                <td><span className="dr-row"><Logo team={l.team} size={20} />{l.team}</span></td><td>{l.ownerName ?? '—'}</td><td className="num muted">{l.discordId}</td>
                <td>{l.member ?? <span className="muted">not yet</span>}</td><td><span className="pill">{from(l.source)}</span></td>
              </tr>))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}

// ============================================================ DRAFT PICKS ============================================================
/** Change who holds picks. The answer has the list as it is afterwards, which every page then shows at once. */
function usePickChange(backend: Backend, say: Ctx['say']) {
  const [busy, setBusy] = useState(false)
  const ask = useCallback(async (action: PickAction, payload: Record<string, unknown>) => {
    setBusy(true)
    say('Saving…')
    try {
      const r = await backend.changePicks(action, payload)
      rememberPicks(r.picks)
      say(r.message, !r.ok)
      return r.ok
    } catch (e) {
      say(e instanceof Error ? e.message : String(e), true)
      void pickLedger(true)                           // it may have been saved all the same: show what's there
      return false
    } finally { setBusy(false) }
  }, [backend, say])
  return { busy, ask }
}

/** Who holds every draft pick: the pick ledger, the one record the bot trades from and every trade page shows.
 *  Import it from Madden's draft pick screens (a file), then fix one pick, or record a trade made in another bot, by
 *  hand when needed. Approved trades move picks in it by themselves. */
function DraftPicks({ backend, say }: Ctx) {
  const { teams } = useLeague()
  const files = useTradeFiles()
  const news = usePickLedger()
  useEffect(() => { void pickLedger(true) }, [])      // the list as it is now, not up to a minute ago
  const { busy, ask } = usePickChange(backend, say)
  const [file, setFile] = useState<{ name: string; rows: PickRow[]; problems: string[] } | null>(null)
  const names = [...teams.keys()].sort()
  const abbr = useMemo(() => Object.fromEntries([...teams.values()].map(t => [t.abbr, t.name])), [teams])
  const ledger = news?.picks ?? null
  /** trade.json's picks with who holds each now, as every page shows it (useTradeFiles). */
  const current = useMemo(() => files?.trade?.picks ?? [], [files])
  const held = useMemo(() => new Map(current.map(p => [`${p.year}-${p.rnd}-${p.orig}`, p.owner])), [current])
  const years = useMemo(() => [...new Set((files?.trade?.picks ?? []).map(p => p.year))].sort(), [files])
  const [one, setOne] = useState({ year: 0, rnd: 1, orig: names[0] ?? '', owner: names[0] ?? '', reason: '' })
  const year = one.year || years[0] || 0
  const key = `${year}-${one.rnd}-${one.orig}`
  if (!news || !files) return <Loading what="Loading the draft picks" />
  if (news.problem === 'none') return <Card title="Draft picks"><div className="empty">The draft pick list couldn’t be loaded just now. <button type="button" className="btn ghost" onClick={() => void pickLedger(true)}>Try again</button></div></Card>

  const read = async (f: File) => {
    const text = await f.text()
    const got = readPickFile(text, abbr)
    const sum = pickSummary(got.rows)
    setFile({ name: f.name, rows: got.rows, problems: [...got.problems, ...sum.problems] })
  }
  const summary = file ? pickSummary(file.rows) : null
  const diff = file ? pickDiff(file.rows, k => held.get(k)) : []
  const first = file && file.rows.length ? Math.min(...file.rows.map(r => r.year)) : null
  return (
    <div className="grid" style={{ gap: 16 }}>
      <PicksNotice note={files.notice} />
      <Card title="Who holds each pick" sub={ledger ? `Imported ${ledger.importedAt ? ago(ledger.importedAt * 1000) : ''}${ledger.importedBy ? ` by ${ledger.importedBy}` : ''} · the ${ledger.years.join(', ')} drafts · ${Object.keys(ledger.owners).length} picks listed (any other is its original team’s)` : 'Not imported yet'}>
        <p className="muted" style={{ maxWidth: '78ch' }}>
          {ledger
            ? <>Every trade page on the site shows this list, and the Discord bot trades from it. A change here counts at once, whether or not the bot is running. An approved trade moves its picks here by itself, the moment it’s approved. A pick an import doesn’t cover keeps the owner it had here (its original team, unless a trade or a fix moved it).</>
            : <>Until the first import the bot and the site both go by the trade log in <code>trade.json</code>, which can miss trades made in Madden. Import Madden’s draft pick screens below to make this the one list.</>}
        </p>
      </Card>

      <Card title="Import from Madden" sub="A file with one row per pick: owner_team, year, round, pick (overall), from_abbr (blank for a team’s own pick).">
        <p className="muted" style={{ maxWidth: '78ch' }}>Only the picks in the file change, in one step. The first year must have every pick; later years can be partial (what’s left out is left as it is). If the file gives a pick a trade had moved to another team, the file wins and the answer names that trade. Approved trades still waiting to be made in Madden get their picks back within about 5 minutes (the Discord bot does that part). The file is checked again before anything is saved.</p>
        <input type="file" accept=".csv,text/csv" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) void read(f) }} aria-label="Pick file" />
        {file && summary && (
          <div style={{ marginTop: 12 }}>
            <p><b>{file.name}</b>: {file.rows.length} picks ({Object.entries(summary.perYear).map(([y, n]) => `${y}: ${n}`).join(' · ')}).{first !== null && (summary.perYear[first] ?? 0) < names.length * 7 && <span className="dr-danger"> The {first} draft needs all {names.length * 7} picks.</span>}</p>
            {file.problems.length > 0 && <ul className="dr-danger">{file.problems.slice(0, 20).map(p => <li key={p}>{p}</li>)}{file.problems.length > 20 && <li>…and {file.problems.length - 20} more</li>}</ul>}
            <p className="muted">{diff.length} pick(s) change hands against what the site shows now:</p>
            {diff.length > 0 && (
              <div className="table-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
                <table className="t"><thead><tr><th>Pick</th><th>Now</th><th>After</th></tr></thead>
                  <tbody>{diff.map(d => <tr key={d.key}><td className="num">{d.key}</td><td>{d.from}</td><td><b>{d.to}</b></td></tr>)}</tbody></table>
              </div>
            )}
            <div className="dr-row" style={{ marginTop: 10 }}>
              <Confirm label={`Import ${file.rows.length} picks`} ask="Set these picks’ owners from this file?" yes="Import" disabled={busy || file.problems.length > 0 || !file.rows.length}
                onYes={() => void ask('picks.import', { rows: file.rows }).then(ok => { if (ok) setFile(null) })} />
              <button type="button" className="btn ghost" disabled={busy} onClick={() => setFile(null)}>Clear</button>
            </div>
          </div>
        )}
      </Card>

      <Card title="Move one pick" sub={ledger ? `Now: ${key} is the ${held.get(key) ?? one.orig}’` : 'Import the picks first'}>
        <div className="dr-row" style={{ flexWrap: 'wrap' }}>
          <select className="select" value={year} onChange={e => setOne({ ...one, year: Number(e.target.value) })} aria-label="Draft year">{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
          <select className="select" value={one.rnd} onChange={e => setOne({ ...one, rnd: Number(e.target.value) })} aria-label="Round">{[1, 2, 3, 4, 5, 6, 7].map(r => <option key={r} value={r}>Round {r}</option>)}</select>
          <select className="select" value={one.orig} onChange={e => setOne({ ...one, orig: e.target.value })} aria-label="Original team">{names.map(t => <option key={t} value={t}>{t}’ own</option>)}</select>
          <span className="muted">now held by</span>
          <select className="select" value={one.owner} onChange={e => setOne({ ...one, owner: e.target.value })} aria-label="New owner">{names.map(t => <option key={t}>{t}</option>)}</select>
          <input className="input" value={one.reason} onChange={e => setOne({ ...one, reason: e.target.value })} placeholder="Why (kept with the pick)" aria-label="Reason" style={{ width: 260, maxWidth: '100%' }} />
          <button type="button" className="btn" disabled={busy || !ledger || !one.reason.trim()} onClick={() => void ask('picks.set', { key, owner: one.owner, reason: one.reason.trim() }).then(ok => { if (ok) setOne(o => ({ ...o, reason: '' })) })}>Move it</button>
        </div>
      </Card>

      <TradeElsewhere picks={current} draftYear={files.trade.draftYear} names={names} ready={!!ledger} busy={busy} ask={ask} />
    </div>
  )
}

/** A pick trade made in another bot, recorded here (picks.transfer; /magpicks transfer does the same): tick what each
 *  team sends, check the moves, and they're all made in one step or none of them. */
function TradeElsewhere({ picks, draftYear, names, ready, busy, ask }: { picks: TradeFile['picks']; draftYear: number; names: string[]; ready: boolean; busy: boolean; ask: ReturnType<typeof usePickChange>['ask'] }) {
  const [[a, b], setTeams] = useState<[string, string]>(['', ''])
  const [ticked, setTicked] = useState<Set<string>>(() => new Set())
  const [reason, setReason] = useState('')
  const keyOf = (p: TradeFile['picks'][number]) => `${p.year}-${p.rnd}-${p.orig}`
  // a tick means "this team sends this pick": if the pick changes hands, it doesn't come ticked on the other side
  const tickOf = (team: string, p: TradeFile['picks'][number]) => `${team}:${keyOf(p)}`
  // "2029 1.23", as other bots write it: the first draft's slots are its order; later drafts' aren't known yet
  const label = (p: TradeFile['picks'][number]) => `${p.year} ${p.year === draftYear ? `${p.rnd}.${String(p.slot).padStart(2, '0')}` : `round ${p.rnd}`}${p.orig === p.owner ? '' : ` (from the ${p.orig})`}`
  const sides = [a, b].map(team => ({ team, list: picks.filter(p => p.owner === team).sort((x, y) => x.year - y.year || x.rnd - y.rnd || x.slot - y.slot) }))
  const moves = a && b && a !== b
    ? sides.flatMap(({ team, list }) => list.filter(p => ticked.has(tickOf(team, p))).map(p => ({ key: keyOf(p), label: label(p), from: team, to: team === a ? b : a })))
    : []
  const toggle = (k: string) => setTicked(s => { const next = new Set(s); if (!next.delete(k)) next.add(k); return next })
  const send = () => void ask('picks.transfer', { team_a: a, team_b: b, a_sends: moves.filter(m => m.from === a).map(m => m.key), b_sends: moves.filter(m => m.from === b).map(m => m.key), reason: reason.trim() })
    .then(ok => { if (ok) { setTicked(new Set()); setReason('') } })
  return (
    <Card title="Record a trade made elsewhere" sub={ready ? 'A pick trade approved in another bot: every pick moves at once' : 'Import the picks first'}>
      <p className="muted" style={{ maxWidth: '78ch' }}>Tick what each team sends. Every pick moves in one step, or none of them if one isn’t with the team sending it. Don’t record a trade the bot itself approved: it moves those picks on its own. In Discord, <code>/magpicks transfer</code> does the same.</p>
      <div className="dr-two">
        {sides.map(({ team, list }, i) => (
          <div key={i}>
            <select className="select" value={team} onChange={e => setTeams(i === 0 ? [e.target.value, b] : [a, e.target.value])} aria-label={i === 0 ? 'Team A' : 'Team B'}>
              <option value="">{i === 0 ? 'Team A' : 'Team B'}…</option>
              {names.map(t => <option key={t}>{t}</option>)}
            </select>
            {team && (
              <div role="group" aria-label={`Picks the ${team} send`} style={{ display: 'grid', gap: 4, marginTop: 8, maxHeight: 260, overflow: 'auto', alignContent: 'start' }}>
                <b>The {team} send:</b>
                {list.map(p => <label key={keyOf(p)}><input type="checkbox" checked={ticked.has(tickOf(team, p))} onChange={() => toggle(tickOf(team, p))} /> {label(p)}</label>)}
              </div>
            )}
          </div>
        ))}
      </div>
      {a !== '' && a === b && <p className="dr-danger">Pick two different teams.</p>}
      {moves.length > 0 && (
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="t"><thead><tr><th>Pick</th><th>From</th><th>To</th></tr></thead>
            <tbody>{moves.map(m => <tr key={m.key}><td className="num">{m.label}</td><td>{m.from}</td><td><b>{m.to}</b></td></tr>)}</tbody></table>
        </div>
      )}
      {moves.length > MAX_TRANSFER && <p className="dr-danger">At most {MAX_TRANSFER} picks in one go.</p>}
      <div className="dr-row" style={{ flexWrap: 'wrap', marginTop: 10 }}>
        <input className="input" value={reason} maxLength={MAX_TRANSFER_REASON} onChange={e => setReason(e.target.value)} placeholder="Why, e.g. approved in Neon" aria-label="Why the picks moved" style={{ width: 300, maxWidth: '100%' }} />
        <button type="button" className="btn" disabled={busy || !ready || !moves.length || moves.length > MAX_TRANSFER || !reason.trim()} onClick={send}>
          {moves.length ? `Record ${moves.length} move${moves.length === 1 ? '' : 's'}` : 'Record the trade'}
        </button>
      </div>
    </Card>
  )
}

// ============================================================ LEAGUE DATA ============================================================
function LeagueData({ backend, say }: Ctx) {
  const { busy, run } = useAction(say)
  const [force, setForce] = useState(false)
  return (
    <Card title="Import from EA" sub="Pulls the franchise from EA, rebuilds the site’s data and publishes it.">
      <p className="muted" style={{ maxWidth: '72ch' }}>This starts the same job that runs by itself every two hours. It takes a few minutes; the footer’s “Updated” time changes when it’s done. If EA shows nothing new since the last run it stops early, unless you force a rebuild.</p>
      <label className="dr-row" style={{ marginBottom: 12 }}><input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} /> Rebuild even if EA shows nothing new</label>
      <button type="button" className="btn" disabled={busy} onClick={() => run(async () => say(await backend.eaImport(force)))}>{busy ? 'Starting…' : 'Start the EA import'}</button>
    </Card>
  )
}

// ============================================================ ACTIVITY ============================================================
const AREA_LABEL: Record<string, string> = { all: 'All', ea: 'EA sync', draft: 'Draft', picks: 'Draft picks', members: 'Members', trades: 'Trades', mc: 'MC', devtrait: 'Dev traits', shop: 'Shop', rules: 'Rules', awards: 'Awards', bot: 'Bot' }
const SOURCE_LABEL: Record<string, string> = { site: 'Admin page', sync: 'EA sync', database: 'Automatic', bot: 'Discord bot' }

/** Details as readable lines: a sentence stays a sentence, nested values become "key: value" rows. */
function Details({ value }: { value: unknown }) {
  if (value === null || value === undefined) return null
  const show = (v: unknown): string => (v === null || v === undefined ? '—' : Array.isArray(v) ? (v.length ? v.join(', ') : 'none') : typeof v === 'object' ? Object.entries(v as object).map(([k, x]) => `${k} ${show(x)}`).join(' · ') : String(v))
  if (typeof value !== 'object' || Array.isArray(value)) return <pre className="dr-act-pre">{show(value)}</pre>
  return <dl className="dr-act-dl">{Object.entries(value as object).map(([k, v]) => (
    <div key={k}><dt>{k}</dt>{typeof v === 'string' && v.length > 120 ? <dd><pre className="dr-act-pre">{v}</pre></dd> : <dd>{show(v)}</dd>}</div>))}</dl>
}

function ActivityLog({ backend, say }: Ctx) {
  const [rows, setRows] = useState<Activity[] | null>(null)
  const [area, setArea] = useState('all')
  const [person, setPerson] = useState('')
  const [q, setQ] = useState('')
  const [problems, setProblems] = useState(false)
  const [limit, setLimit] = useState(300)
  const [open, setOpen] = useState<Set<number>>(new Set())
  const load = useCallback(() => { backend.activity(limit).then(setRows).catch(e => say(String(e?.message ?? e), true)) }, [backend, say, limit])
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load() }, 30_000); return () => clearInterval(t) }, [load])
  if (!rows) return <Loading what="Loading activity" />
  const name = (r: Activity) => r.who ?? SOURCE_LABEL[r.source] ?? 'Someone'
  const areas = ['all', ...new Set(rows.map(r => r.area))]
  const people = [...new Set(rows.map(name))].sort((a, b) => a.localeCompare(b))
  const s = q.trim().toLowerCase()
  const shown = rows.filter(r => (area === 'all' || r.area === area) && (!problems || r.level !== 'info') && (!person || name(r) === person)
    && (!s || `${name(r)} ${r.what} ${r.details === null || r.details === undefined ? '' : JSON.stringify(r.details)}`.toLowerCase().includes(s)))
  const lastSync = rows.find(r => r.source === 'sync')
  const toggle = (id: number) => setOpen(o => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const day = (at: string) => {
    const d = new Date(at), today = new Date(), yesterday = new Date(); yesterday.setDate(today.getDate() - 1)
    return d.toDateString() === today.toDateString() ? 'Today' : d.toDateString() === yesterday.toDateString() ? 'Yesterday' : d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' })
  }
  /** What's on screen now, as a spreadsheet file. A cell that starts like a formula gets a leading ' so a spreadsheet shows it as text. */
  const download = () => {
    const cell = (v: unknown) => { const t = String(v ?? ''); return `"${(/^[=+\-@\t\r]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"` }
    const lines = [['When', 'Who', 'Area', 'Level', 'From', 'What', 'Details'], ...shown.map(r => [new Date(r.at).toISOString(), name(r), AREA_LABEL[r.area] ?? r.area, r.level,
      SOURCE_LABEL[r.source] ?? r.source, r.what, r.details === null || r.details === undefined ? '' : JSON.stringify(r.details)])].map(l => l.map(cell).join(','))
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/csv' }))
    a.download = `magtus-activity-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  return (
    <Card title="Activity" sub={<>Every change made here, every sign-up, and every step of the EA sync, newest first. {lastSync ? <>Last word from the EA sync: {ago(Date.parse(lastSync.at))}.</> : 'Nothing from the EA sync yet.'}</>}
      right={<span className="dr-row"><button type="button" className="btn ghost" onClick={load}>Refresh</button><button type="button" className="btn ghost" onClick={download} disabled={!shown.length}>Download</button></span>}>
      <div className="dr-act-tools">
        <Tabs value={area} options={areas.map(a => ({ v: a, label: AREA_LABEL[a] ?? a }))} onChange={setArea} />
        <select className="select" value={person} onChange={e => setPerson(e.target.value)} aria-label="Who did it"><option value="">Anyone</option>{people.map(p => <option key={p}>{p}</option>)}</select>
        <input className="input" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search the log" aria-label="Search the log" />
        <label className="dr-row muted"><input type="checkbox" checked={problems} onChange={e => setProblems(e.target.checked)} /> Problems only</label>
      </div>
      {shown.map((r, i) => {
        const has = r.details !== null && r.details !== undefined, on = open.has(r.id), d = day(r.at)
        return (
          <Fragment key={r.id}>
            {(i === 0 || day(shown[i - 1].at) !== d) && <h4 className="dr-act-day">{d}</h4>}
            <div className={`dr-act lv-${r.level}`}>
              <time className="muted num" title={new Date(r.at).toLocaleString()}>{new Date(r.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
              <span className="pill">{AREA_LABEL[r.area] ?? r.area}</span>
              <div className="dr-act-body">
                <div>{r.level !== 'info' && <b className="dr-act-lv">{r.level === 'error' ? 'Error' : 'Warning'}: </b>}<b>{name(r)}</b> {r.what}
                  {has && <button type="button" className="dr-link dr-act-more" onClick={() => toggle(r.id)} aria-expanded={on}>{on ? 'Hide details' : 'Details'}</button>}</div>
                {has && on && <Details value={r.details} />}
              </div>
            </div>
          </Fragment>
        )
      })}
      {!shown.length && <div className="empty">{problems ? 'No problems logged.' : rows.length ? 'Nothing matches.' : 'Nothing yet.'}</div>}
      <p className="muted dr-act-foot">Showing {shown.length} of the latest {rows.length} lines.
        {rows.length >= limit && <> <button type="button" className="dr-link" onClick={() => setLimit(l => l + 700)}>Load older ones</button></>}</p>
    </Card>
  )
}
