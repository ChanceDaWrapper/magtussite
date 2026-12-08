import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { playerHref, sf, useFiles, useSeason, type Player } from '../lib/data'
import { ordinal } from '../lib/format'
import { useLeague } from '../lib/league'
import { useAuth } from '../lib/live/auth'
import type { TradeCard, TradeStatus } from '../lib/live/types'
import { fillTrade, leanOf, STATUS, useTrade, useTrades, type Filled, type FilledSide, type Piece, type TradeFile } from '../lib/trades'
import { Avatar, Card, DevPill, Loading, Logo, PageHead, Tabs, slug } from '../components/ui'

// Trades made with the bot in Discord (/trade), drawn as cards. /trades is every one you may see; /trades/T12 is one
// trade, the page behind the link the bot posts with it. Read-only: building a trade, voting on it and moving the MC
// all stay in Discord. Where it comes from: app/functions/api/trades.js; how a side is added up: lib/trades.ts.

const num = (x: number | null | undefined) => (x === null || x === undefined ? '—' : Math.round(x).toLocaleString('en-US'))
const day = (at: number | null) => (at ? new Date(at * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
/** "5 hours", "40 minutes" until a time (unix seconds). */
const left = (at: number) => { const m = Math.max(0, Math.round((at * 1000 - Date.now()) / 60000)); return m >= 90 ? `${Math.round(m / 60)} hours` : `${m} minute${m === 1 ? '' : 's'}` }
const date = (at: number | null) => (at ? new Date(at * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '')

/** The site's own files a trade is filled in from: today's rosters (names, faces, values) and who holds which pick. */
function useTradeFiles() {
  const { current } = useSeason()
  return useFiles<{ players: Player[]; trade: TradeFile }>({ players: sf(current, 'players'), trade: sf(current, 'trade') })
}

export default function Trades() {
  const { id } = useParams()
  return id ? <One id={id.toUpperCase()} /> : <All />
}

function StatusPill({ status }: { status: TradeStatus }) {
  return <span className={`pill tcard-st ${STATUS[status].tone}`}>{STATUS[status].label}</span>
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

      <section className="tcard-hero fade-in" style={{ '--a': A?.color ?? '#333', '--b': B?.color ?? '#333' } as CSSProperties}>
        <HeroTeam side={f.a} city={A?.city} owner={A?.owner} won={f.winner === f.a.team} />
        <div className="tcard-mid">
          <span className="label">Trade {trade.id}</span>
          <svg viewBox="0 0 48 30" width="54" height="34" aria-hidden="true"><path d="M3 9h36m-7-6 7 6-7 6M45 21H9m7-6-7 6 7 6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <StatusPill status={trade.status} />
          <LeanPill trade={trade} />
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

      <div className="grid g2 section">
        {trade.votes && <Vote trade={trade} />}
        <Timeline trade={trade} />
      </div>
    </div>
  )
}

function HeroTeam({ side, city, owner, won, b }: { side: FilledSide; city?: string; owner?: string; won: boolean; b?: boolean }) {
  return (
    <div className={`tcard-team ${b ? 'b' : ''}`}>
      <Link to={`/teams/${slug(side.team)}`} aria-label={side.team}><Logo team={side.team} size={92} /></Link>
      <div className="tcard-team-id">
        <div className="label">{city ?? ' '}</div>
        <h1 className="display"><Link to={`/teams/${slug(side.team)}`}>{side.team}</Link></h1>
        <div className="tcard-owner">{owner || (side.owner ? '' : 'No owner')}{side.accepted !== null && <span className={`pill ${side.accepted ? 'in' : ''}`}>{side.accepted ? 'Accepted' : 'Not accepted yet'}</span>}</div>
        {won && <span className="pill gold">Ahead on value</span>}
      </div>
    </div>
  )
}

/** The two sides on one bar: how much each sends, and which way it leans. */
function Scale({ f, colors }: { f: Filled; colors: [string, string] }) {
  const total = f.a.value + f.b.value, share = total > 0 ? (f.a.value / total) * 100 : 50
  return (
    <section className="card tcard-scale fade-in">
      <div className="tcard-scale-top">
        <div><span className="label">{f.a.team} send</span><b className="display">{num(f.a.value)}</b></div>
        <div className="tcard-verdict"><span className="label">Value</span><b>{f.verdict}</b></div>
        <div className="r"><span className="label">{f.b.team} send</span><b className="display">{num(f.b.value)}</b></div>
      </div>
      <div className="tcard-bar" role="img" aria-label={`${f.a.team} send ${num(f.a.value)}, ${f.b.team} send ${num(f.b.value)}`}>
        <i style={{ width: `${share}%`, background: colors[0] }} /><i style={{ width: `${100 - share}%`, background: colors[1] }} />
        <span className="tcard-half" />
      </div>
      <div className="tcard-scale-sub muted">
        {f.winner ? <>The {f.winner} get more than they give. A gap inside 5% counts as even.</> : total > 0 ? <>Within 5% of each other.</> : <>Nothing on the table has a value yet.</>}
      </div>
    </section>
  )
}

function SideCard({ side, to, draftYear, frozen }: { side: FilledSide; to: string; draftYear: number | null; frozen: boolean }) {
  return (
    <section className="card tcard-side fade-in">
      <div className="tcard-side-h">
        <Logo team={side.team} size={34} />
        <div><h2 className="display">{side.team} send</h2><div className="label">to the {to}</div></div>
        <b className="display tcard-total">{num(side.value)}</b>
      </div>
      {side.pieces.length === 0 && <div className="empty">Nothing yet.</div>}
      {side.pieces.map(p => <PieceRow key={p.kind === 'player' ? `p${p.id}` : p.kind === 'pick' ? `k${p.key}` : 'mc'} p={p} team={side.team} draftYear={draftYear} frozen={frozen} />)}
      {side.unvalued > 0 && <div className="tcard-note muted">{side.unvalued} piece{side.unvalued === 1 ? ' has' : 's have'} no value yet, so {side.unvalued === 1 ? 'it isn’t' : 'they aren’t'} in the total.</div>}
    </section>
  )
}

function PieceRow({ p, team, draftYear, frozen }: { p: Piece; team: string; draftYear: number | null; frozen: boolean }) {
  let badge: ReactNode, title: ReactNode, sub: ReactNode, warn: string | null = null
  if (p.kind === 'player') {
    badge = <Avatar player={p.player} size={46} />
    title = <>{p.player ? <Link to={playerHref(p.player)}>{p.name}</Link> : p.name}{p.player && <DevPill dev={p.player.dev} />}</>
    sub = [p.pos, p.ovr !== null ? `${p.ovr} OVR` : null, !frozen && p.player ? `${p.player.age} yrs old` : null].filter(Boolean).join(' · ')
    if (p.moved) warn = p.player ? `Not on the ${team} roster now` : 'Not on a roster now'
  } else if (p.kind === 'pick') {
    badge = <span className="tcard-badge pick">{p.rnd ? `R${p.rnd}` : '?'}</span>
    title = p.year && p.rnd ? `${p.year} ${ordinal(p.rnd)}-round pick` : `Pick ${p.key}`
    const own = p.orig.toLowerCase() === team.toLowerCase()
    sub = [own ? 'Their own pick' : p.orig ? `The ${p.orig}’ pick to begin with` : null,
      p.slot && (draftYear === null || p.year === draftYear || frozen) ? `projected #${p.slot} in the round` : p.slot ? 'counted as a mid-round pick this far out' : null].filter(Boolean).join(' · ')
    if (p.missing) warn = 'Not on the site’s pick list'
  } else {
    badge = <span className="tcard-badge mc">MC</span>
    title = `${num(p.amount)} MC`
    sub = p.value === null ? 'Approved before MC was given a trade value' : 'Counted at the league’s MC trade values (400 MC is a top 10 pick)'
  }
  return (
    <div className={`tcard-piece ${warn ? 'warn' : ''}`}>
      {badge}
      <div className="tcard-piece-id"><b>{title}</b><small>{warn ? <span className="tcard-bad">{warn}</span> : sub}</small></div>
      <span className="tcard-val num">{num(p.value)}</span>
    </div>
  )
}

/** The committee's vote: the count for everyone; who and why for team owners and staff. */
function Vote({ trade }: { trade: TradeCard }) {
  const v = trade.votes!
  const { configured, me, signIn } = useAuth()
  const pending = trade.status === 'pending'
  const pips = (n: number, cls: string) => v.needed ? <div className="tcard-pips">{Array.from({ length: Math.max(v.needed, n) }, (_, i) => <i key={i} className={i < n ? cls : ''} />)}</div> : null
  const yes = v.list?.filter(x => x.vote === 'approve') ?? [], no = v.list?.filter(x => x.vote === 'veto') ?? []
  return (
    <Card title="Committee vote" sub={v.needed ? `${pending ? 'First to' : 'It took'} ${v.needed} ${pending ? 'decides' : 'to decide'}${v.committee ? `: half of the ${v.committee} on the trade committee` : ''}` : pending ? 'Voting is open in Discord' : undefined}>
      {pending && <div className="tcard-lean-line"><LeanPill trade={trade} />{v.needed && <span className="muted">{Math.max(0, v.needed - v.approve)} more to approve it · {Math.max(0, v.needed - v.veto)} more to deny it</span>}</div>}
      <div className="tcard-votes">
        <div className="yes"><b className="display">{v.approve}</b><span className="label">Approve</span>{pips(v.approve, 'y')}</div>
        <div className="no"><b className="display">{v.veto}</b><span className="label">Veto</span>{pips(v.veto, 'n')}</div>
      </div>
      {v.list && yes.length > 0 && <div className="tcard-voters"><span className="label">Approved</span>{yes.map((x, i) => <span key={i} className="pill in" title={day(x.at)}>{x.name}</span>)}</div>}
      {no.map((x, i) => (
        <blockquote key={i} className="tcard-veto"><p>{x.reason || 'No reason given.'}</p><footer><b>{x.name}</b> vetoed{x.at ? ` · ${day(x.at)}` : ''}</footer></blockquote>
      ))}
      {v.list && v.approve + v.veto === 0 && <div className="muted tcard-note">No votes yet.</div>}
      {!v.list && v.approve + v.veto > 0 && (
        <div className="muted tcard-note">Who voted, and each veto’s reason, is shown to team owners.
          {configured && !me && <> <button type="button" className="tcard-link" onClick={signIn}>Sign in with Discord</button></>}</div>
      )}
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

function pieceText(p: Piece) {
  if (p.kind === 'player') return `${p.pos} ${p.name}`.trim()
  if (p.kind === 'pick') return p.year && p.rnd ? `${p.year} ${ordinal(p.rnd)}` : p.key
  return `${num(p.amount)} MC`
}

function All() {
  const { data, error, loading, reload } = useTrades()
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
        right={data && data.length > 0 ? <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team"><option value="">Every team</option>{teamsIn.map(t => <option key={t}>{t}</option>)}</select> : undefined}>
        Every trade owners have put together with the bot: what each side sends, what it’s worth, and where the trade committee’s vote stands.
        Trades made in Madden are on the <Link to="/offseason/trades">Trades</Link> page.
      </PageHead>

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
          {rows.map(f => <Row key={f.trade.id} f={f} />)}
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

function Row({ f }: { f: Filled }) {
  const t = f.trade
  const side = (s: FilledSide, b?: boolean) => (
    <div className={`side ${b ? 'b' : ''}`}>
      <span className="team-tag"><Logo team={s.team} size={30} /><span>{s.team}</span></span>
      <div className="label" style={{ margin: '6px 0 4px', color: f.winner === s.team ? 'var(--good)' : undefined }}>Send · {num(s.value)}</div>
      {s.pieces.slice(0, 4).map((p, i) => <div key={i} className="it">{pieceText(p)}{p.value !== null && <small className="muted"> · {num(p.value)}</small>}</div>)}
      {s.pieces.length > 4 && <div className="it muted">and {s.pieces.length - 4} more</div>}
      {s.pieces.length === 0 && <div className="it muted">Nothing yet</div>}
    </div>
  )
  return (
    <Link to={`/trades/${t.id}`} className={`trade tcard-row fade-in ${STATUS[t.status].tone}`}>
      {side(f.a)}
      <div className="mid">
        <span className="label">Trade {t.id}</span>
        <StatusPill status={t.status} />
        <b className="tcard-row-verdict">{f.winner ? <>Leans {f.winner}</> : f.a.value + f.b.value > 0 ? 'Even' : ''}</b>
        {t.votes && t.status === 'pending' && <><LeanPill trade={t} /><span className="muted" style={{ fontSize: 12 }}>{t.votes.approve} approve · {t.votes.veto} veto</span></>}
        {t.expires && <span className="muted" style={{ fontSize: 12 }}>Wiped in {left(t.expires)}</span>}
        <span className="muted" style={{ fontSize: 12 }}>{date(t.at.done ?? t.at.decided ?? t.at.submitted ?? t.at.created)}</span>
      </div>
      {side(f.b, true)}
    </Link>
  )
}
