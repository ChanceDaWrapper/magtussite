import { useMemo, useState, type CSSProperties } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useLeague } from '../lib/league'
import { useAuth } from '../lib/live/auth'
import type { TradeCard, TradeRoles, TradeStatus } from '../lib/live/types'
import { fmtValue } from '../lib/format'
import { day, date, left, num, pieceText, useTradeFiles } from '../lib/tradeview'
import { fillTrade, leanOf, STATUS, useTrade, useTrades, type Filled, type FilledSide } from '../lib/trades'
import { Card, Loading, Logo, PageHead, Tabs } from '../components/ui'
import { HeroTeam, Scale, SideCard } from '../components/TradeParts'
import { PicksNotice } from '../components/PicksNotice'
import { CommitteeBar } from '../components/CommitteeBar'
import { TradeRowActions } from '../components/TradeRowActions'

// Trades made with the bot in Discord (/trade), drawn as cards. /trades is every one you may see; /trades/T12 is one
// trade, the page behind the link the bot posts with it. Voting, forcing and cancelling are asked of the bot from the
// committee's bar (components/CommitteeBar.tsx; the list has the same Approve / Veto / Force buttons on each pending
// row, components/TradeRowActions.tsx), moving the MC stays with the bot, and an owner makes a trade on
// /trades/new (pages/TradeBuilder.tsx, which asks the bot to do it). Where it comes from:
// app/functions/api/trades.js; how a side is added up: lib/trades.ts.

export default function Trades() {
  const { id } = useParams()
  return id ? <One id={id.toUpperCase()} /> : <All />
}

function StatusPill({ status }: { status: TradeStatus }) {
  return <span className={`pill tcard-st ${STATUS[status].tone}`}>{STATUS[status].label}</span>
}
/** How a pending trade got to the committee: both owners agreed to it in an offer, or one side submitted it directly. */
function HowPill({ trade }: { trade: TradeCard }) {
  if (trade.status !== 'pending') return null
  return trade.viaOffer
    ? <span className="pill tcard-st good" title="An offer both owners approved in their trade chat">Both agreed</span>
    : <span className="pill tcard-st" title="One owner sent it to the committee; the other didn’t confirm it through the bot">Submitted directly</span>
}
/** Which way the committee is leaning, on a trade it's voting on. */
function LeanPill({ trade }: { trade: TradeCard }) {
  if (trade.status !== 'pending') return null
  const l = leanOf(trade)
  return <span className={`pill tcard-st tcard-lean ${l.tone}`}>{l.label}</span>
}

// ---------- one trade ----------
function One({ id }: { id: string }) {
  const { data: given, error, loading, reload } = useTrade(id)
  const files = useTradeFiles()
  const { configured, me, signIn } = useAuth()
  const { teams } = useLeague()
  const [copied, setCopied] = useState(false)
  const f = useMemo(() => (given && files ? fillTrade(given, files.players, files.trade) : null), [given, files])
  const trade = f?.trade

  if (error) return (
    <div>
      <PageHead eyebrow="Trade cards" title={`Trade ${id}`} />
      <Card>
        <p className="tcard-msg">{error}</p>
        <div className="tcard-actions">
          {configured && !me && <button type="button" className="btn" onClick={signIn}>Sign in with Discord</button>}
          <button type="button" className="btn ghost" onClick={reload}>Try again</button>
          <Link className="btn ghost" to="/trades">Every trade</Link>
        </div>
      </Card>
    </div>
  )
  if (!f || !trade) return <Loading what={`Loading trade ${id}`} />

  const st = STATUS[trade.status]
  const A = teams.get(f.a.team), B = teams.get(f.b.team)
  const copy = () => { void navigator.clipboard?.writeText(window.location.href).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800) }) }
  const live = trade.status === 'open' || trade.status === 'pending'

  return (
    <div className="tcard">
      <div className="tcard-top">
        <Link to="/trades" className="label">← Every trade</Link>
        <div className="tcard-actions">
          {live && <button type="button" className="btn ghost" onClick={reload} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>}
          <button type="button" className="btn ghost" onClick={copy}>{copied ? 'Link copied' : 'Copy link'}</button>
          {trade.post && <a className="btn ghost" href={trade.post} target="_blank" rel="noreferrer">Open in Discord</a>}
        </div>
      </div>
      <PicksNotice note={files?.notice} />

      <section className="tcard-hero fade-in" style={{ '--a': A?.color ?? '#333', '--b': B?.color ?? '#333' } as CSSProperties}>
        <HeroTeam side={f.a} city={A?.city} owner={A?.owner} won={f.winner === f.a.team} />
        <div className="tcard-mid">
          <span className="label">Trade {trade.id}</span>
          <svg viewBox="0 0 48 30" width="54" height="34" aria-hidden="true"><path d="M3 9h36m-7-6 7 6-7 6M45 21H9m7-6-7 6 7 6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <StatusPill status={trade.status} />
          <LeanPill trade={trade} /> <HowPill trade={trade} />
        </div>
        <HeroTeam side={f.b} city={B?.city} owner={B?.owner} won={f.winner === f.b.team} b />
      </section>

      <p className="tcard-line">
        {f.inGame ? 'Approved by the trade committee, and the latest pull from Madden shows every player and pick on his new team.' : st.line}
        {trade.status === 'pending' && trade.votes && ` ${leanOf(trade).label} so far: ${trade.votes.approve} to approve, ${trade.votes.veto} to veto.`}
        {trade.expires && ` If nobody submits it, it’s wiped in ${left(trade.expires)} (a trade can be built for 24 hours).`}
        {trade.note ? ` ${trade.note}` : ''}{live && ' This page updates on its own.'}
      </p>
      {trade.held && <div className="tcard-warn"><b>Approved, but held.</b> {trade.held}</div>}
      {trade.stuck.map(s => <div key={s.from} className="tcard-warn"><b>{num(s.amount)} MC to the {s.to} didn’t go through.</b> It was taken from the {s.from}; an admin pays it by hand.</div>)}

      <Scale f={f} colors={[A?.bright ?? 'var(--s1)', B?.bright ?? 'var(--s2)']} />

      <div className="tcard-sides">
        <SideCard side={f.a} to={f.b.team} draftYear={files?.trade?.draftYear ?? null} frozen={trade.frozen} />
        <SideCard side={f.b} to={f.a.team} draftYear={files?.trade?.draftYear ?? null} frozen={trade.frozen} />
      </div>
      <p className="tcard-foot muted">
        {trade.frozen ? `Values are what each piece was worth when the trade was approved${trade.at.decided ? ` (${date(trade.at.decided)})` : ''}.`
          : 'Values are today’s, and move as players and picks do.'} The No. 1 pick is 3,000. <Link to="/trade-values">Every player’s value</Link>
      </p>

      <CommitteeBar trade={given!} reload={reload} />

      <div className="grid g2 section">
        {trade.votes && <Vote trade={trade} />}
        <Timeline trade={trade} />
      </div>
    </div>
  )
}

/** The committee's vote: the count, and who voted which way (a veto's reason too, on older trades), for everyone. */
function Vote({ trade }: { trade: TradeCard }) {
  const v = trade.votes!
  const pending = trade.status === 'pending'
  const pips = (n: number, cls: string) => v.needed ? <div className="tcard-pips">{Array.from({ length: Math.max(v.needed, n) }, (_, i) => <i key={i} className={i < n ? cls : ''} />)}</div> : null
  const yes = v.list?.filter(x => x.vote === 'approve') ?? [], no = v.list?.filter(x => x.vote === 'veto') ?? []
  // A veto takes no reason now; trades vetoed before that kept theirs, shown as a quote.
  const bare = no.filter(x => !x.reason), why = no.filter(x => x.reason)
  return (
    <Card title="Committee vote" sub={v.needed ? `${pending ? 'First to' : 'It took'} ${v.needed} ${pending ? 'decides' : 'to decide'}${v.committee ? `: half of the ${v.committee} on the trade committee` : ''}` : pending ? 'Voting is open in Discord' : undefined}>
      {pending && <div className="tcard-lean-line"><LeanPill trade={trade} />{v.needed && <span className="muted">{Math.max(0, v.needed - v.approve)} more to approve it · {Math.max(0, v.needed - v.veto)} more to deny it</span>}</div>}
      <div className="tcard-votes">
        <div className="yes"><b className="display">{v.approve}</b><span className="label">Approve</span>{pips(v.approve, 'y')}</div>
        <div className="no"><b className="display">{v.veto}</b><span className="label">Veto</span>{pips(v.veto, 'n')}</div>
      </div>
      {yes.length > 0 && <div className="tcard-voters"><span className="label">Approved</span>{yes.map((x, i) => <span key={i} className="pill in" title={day(x.at)}>{x.name}</span>)}</div>}
      {bare.length > 0 && <div className="tcard-voters"><span className="label">Vetoed</span>{bare.map((x, i) => <span key={i} className="pill out" title={day(x.at)}>{x.name}</span>)}</div>}
      {why.map((x, i) => (
        <blockquote key={i} className="tcard-veto"><p>{x.reason}</p><footer><b>{x.name}</b> vetoed{x.at ? ` · ${day(x.at)}` : ''}</footer></blockquote>
      ))}
      {v.approve + v.veto === 0 && <div className="muted tcard-note">No votes yet.</div>}
    </Card>
  )
}

function Timeline({ trade }: { trade: TradeCard }) {
  const s = trade.status, at = trade.at
  const decided = s === 'vetoed' ? 'Vetoed by the committee' : s === 'cancelled' ? 'Called off' : 'Approved by the committee'
  const steps: { label: string; at: number | null; on: boolean; bad?: boolean }[] = [
    { label: 'Started in Discord', at: at.created, on: true },
    { label: 'Sent to the trade committee', at: at.submitted, on: !!at.submitted || ['pending', 'approved', 'vetoed', 'done'].includes(s) },
    { label: decided, at: s === 'cancelled' ? at.updated : at.decided, on: ['approved', 'vetoed', 'done', 'cancelled'].includes(s), bad: s === 'vetoed' || s === 'cancelled' },
    ...(s === 'vetoed' || s === 'cancelled' ? [] : [{ label: 'Completed in game', at: at.done, on: s === 'done' }]),
  ]
  return (
    <Card title="Where it stands" sub={at.updated ? `Last change ${day(at.updated)}` : undefined}>
      <ol className="tcard-steps">
        {steps.map((x, i) => <li key={i} className={`${x.on ? 'on' : ''} ${x.bad ? 'bad' : ''}`}><b>{x.label}</b><small>{x.on ? (x.at ? day(x.at) : 'Seen in the latest pull from Madden') : 'Not yet'}</small></li>)}
      </ol>
      {trade.history && trade.history.length > 0 && (
        <details className="tcard-history">
          <summary>Every change ({trade.history.length})</summary>
          {trade.history.map((h, i) => <div key={i}><small className="muted">{day(h.at)}</small><span><b>{h.by}</b> {h.what}</span></div>)}
        </details>
      )}
    </Card>
  )
}

// ---------- every trade ----------
type Filter = 'all' | 'pending' | 'approved' | 'done' | 'vetoed' | 'open'
const IN: Record<Filter, TradeStatus[]> = { all: [], pending: ['pending'], approved: ['approved'], done: ['done'], vetoed: ['vetoed'], open: ['open'] }
const FILTERS: { v: Filter; label: string }[] = [{ v: 'all', label: 'All' }, { v: 'pending', label: 'Voting' }, { v: 'approved', label: 'Approved' }, { v: 'done', label: 'Completed in game' }, { v: 'vetoed', label: 'Vetoed' }, { v: 'open', label: 'Being built' }]

function All() {
  const { data, error, loading, reload, me: roles } = useTrades()
  const files = useTradeFiles()
  const { configured, me, signIn } = useAuth()
  const [filter, setFilter] = useState<Filter>('all')
  const [team, setTeam] = useState('')
  const filled = useMemo(() => (data && files ? data.map(t => fillTrade(t, files.players, files.trade)) : null), [data, files])
  const count = (f: Filter) => (filled ?? []).filter(x => f === 'all' || IN[f].includes(x.trade.status)).length
  const teamsIn = useMemo(() => [...new Set((data ?? []).flatMap(t => t.teams))].sort(), [data])
  const rows = (filled ?? []).filter(f => (filter === 'all' || IN[filter].includes(f.trade.status)) && (!team || f.trade.teams.includes(team)))

  return (
    <div>
      <PageHead eyebrow="Made in Discord with /trade" title="Trade cards"
        right={<>
          {me?.team && <><Link className="btn" to="/trades/new">Make a trade</Link><Link className="btn ghost" to="/trades/offers">My offers</Link></>}
          {data && data.length > 0 && <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team"><option value="">Every team</option>{teamsIn.map(t => <option key={t}>{t}</option>)}</select>}
        </>}>
        Every trade owners have put together with the bot: what each side sends, what it’s worth, and where the trade committee’s vote stands.
        Trades made in Madden are on the <Link to="/offseason/trades">Trades</Link> page.
      </PageHead>

      <PicksNotice note={files?.notice} />
      {error && <Card><p className="tcard-msg">{error}</p><div className="tcard-actions"><button type="button" className="btn ghost" onClick={reload}>Try again</button></div></Card>}
      {!error && !filled && <Loading what="Loading trades" />}
      {filled && <>
        <div className="summary">
          <div className="tile"><div className="label">Being voted on</div><div className="v">{count('pending')}</div><div className="d">Waiting on the trade committee</div></div>
          <div className="tile"><div className="label">Approved</div><div className="v">{count('approved')}</div><div className="d">Waiting to be made in Madden</div></div>
          <div className="tile"><div className="label">Completed in game</div><div className="v">{count('done')}</div><div className="d">Made in Madden</div></div>
          <div className="tile"><div className="label">Vetoed</div><div className="v">{count('vetoed')}</div><div className="d">Turned down by the committee</div></div>
        </div>
        <div className="card-head">
          <Tabs value={filter} onChange={setFilter} options={FILTERS.filter(f => f.v === 'all' || count(f.v) > 0).map(f => ({ v: f.v, label: <>{f.label} <small className="muted">{count(f.v)}</small></> }))} />
          <button type="button" className="btn ghost" onClick={reload} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
        </div>
        {rows.length === 0 && <div className="empty">{data!.length === 0 ? 'No trades yet. Owners start one in Discord with /trade new.' : 'No trades match that.'}</div>}
        <div className="grid" style={{ gap: 12 }}>
          {rows.map(f => <Row key={f.trade.id} f={f} roles={roles} reload={reload} />)}
        </div>
        <p className="tcard-foot muted">
          A trade shows here once it’s been sent to the trade committee. One still being built is only shown to its two owners, and is wiped
          if it isn’t submitted within 24 hours. A trade that’s called off isn’t kept.
          {configured && !me && <> <button type="button" className="tcard-link" onClick={signIn}>Sign in with Discord</button> to see yours.</>}
        </p>
      </>}
    </div>
  )
}

function Row({ f, roles, reload }: { f: Filled; roles: TradeRoles; reload: () => void }) {
  const t = f.trade
  // Anyone on the committee or with the override role gets the strip (it decides what it has to show, and keeps the bot's answer).
  const acts = roles.committee || roles.override
  const side = (s: FilledSide, b?: boolean) => (
    <div className={`side ${b ? 'b' : ''}`}>
      <span className="team-tag"><Logo team={s.team} size={30} /><span>{s.team}</span></span>
      <div className="label" style={{ margin: '6px 0 4px', color: f.winner === s.team ? 'var(--good)' : undefined }}>Send · {fmtValue(s.value)}</div>
      {s.pieces.slice(0, 4).map((p, i) => <div key={i} className="it">{pieceText(p)}{p.value !== null && <small className="muted"> · {fmtValue(p.value)}</small>}</div>)}
      {s.pieces.length > 4 && <div className="it muted">and {s.pieces.length - 4} more</div>}
      {s.pieces.length === 0 && <div className="it muted">Nothing yet</div>}
    </div>
  )
  return (
    <div className="tcard-rowbox fade-in">
    <Link to={`/trades/${t.id}`} className={`trade tcard-row ${STATUS[t.status].tone}`}>
      {side(f.a)}
      <div className="mid">
        <span className="label">Trade {t.id}</span>
        <StatusPill status={t.status} />
        <b className="tcard-row-verdict">{f.winner ? <>Leans {f.winner}</> : f.a.value + f.b.value > 0 ? 'Even' : ''}</b>
        {t.votes && t.status === 'pending' && <><LeanPill trade={t} /><HowPill trade={t} /><span className="muted" style={{ fontSize: 12 }}>{t.votes.approve} approve · {t.votes.veto} veto</span></>}
        {t.expires && <span className="muted" style={{ fontSize: 12 }}>Wiped in {left(t.expires)}</span>}
        <span className="muted" style={{ fontSize: 12 }}>{date(t.at.done ?? t.at.decided ?? t.at.submitted ?? t.at.created)}</span>
      </div>
      {side(f.b, true)}
    </Link>
    {acts && <TradeRowActions trade={t} roles={roles} reload={reload} />}
    </div>
  )
}
