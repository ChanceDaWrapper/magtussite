import { useMemo, useState, type CSSProperties } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { useLeague } from '../lib/league'
import type { OfferCard } from '../lib/live/types'
import { fillTrade, type Filled, type FilledSide } from '../lib/trades'
import { offerAsTrade, until, useOffer, useOffers, useSend } from '../lib/offers'
import { day, num, pieceText, useTradeFiles } from '../lib/tradeview'
import { Card, Loading, Logo, PageHead, Tabs } from '../components/ui'
import { HeroTeam, Scale, SideCard } from '../components/TradeParts'
import { OfferPill, OwnerGate, SendNote } from '../components/OfferBits'

// Your trade offers: /trades/offers is the list (waiting on you, waiting on them, finished), /trades/offers/O7 is one offer
// drawn like a trade card, with the moves you can make on it. Only the offer's two owners can see it. The bot keeps the
// offers and changes them; every button here files a request and shows the bot's answer (lib/offers.ts).

export default function Offers() {
  const { id } = useParams()
  return (
    <OwnerGate eyebrow="Trade offers" title={id ? `Offer ${id.toUpperCase()}` : 'My offers'}>
      {() => (id ? <One id={id.toUpperCase()} /> : <All />)}
    </OwnerGate>
  )
}

/** What the bot said about the thing you just did on the previous page (the builder passes it along when it sends you here). */
const useArrivalNote = () => (useLocation().state as { note?: string } | null)?.note ?? null

/** The offer as a trade card with the viewer's team first, so "you send" is always on the left. */
const mineFirst = (o: OfferCard): OfferCard => (o.teams[0] === o.mine ? o : { ...o, teams: [o.teams[1], o.teams[0]] })
const otherOf = (o: OfferCard) => o.teams.find(t => t !== o.mine) ?? o.teams[0]

// ---------- the list ----------
function All() {
  const { data, error, loading, reload } = useOffers()
  const files = useTradeFiles()
  const { said, send } = useSend(() => reload())
  const [sure, setSure] = useState(false)
  const note = useArrivalNote()

  const rows = useMemo(() => (data && files ? data.offers.map(mineFirst).map(o => ({ o, f: fillTrade(offerAsTrade(o), files.players, files.trade) })) : null), [data, files])
  const live = rows?.filter(r => r.o.status === 'live') ?? []
  const onMe = live.filter(r => r.o.myTurn), onThem = live.filter(r => !r.o.myTurn)
  const done = rows?.filter(r => r.o.status !== 'live') ?? []

  return (
    <div className="tcard toff">
      <PageHead eyebrow="Trade offers" title="My offers"
        right={<>
          <Link className="btn" to="/trades/new">Make a trade</Link>
          {live.length > 0 && !sure && <button type="button" className="btn ghost" onClick={() => setSure(true)} disabled={said.busy}>Cancel all</button>}
          <button type="button" className="btn ghost" onClick={reload} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
        </>}>
        Private trade offers between you and another owner. Each deal needs both owners to approve it; then it goes to the trade committee.
      </PageHead>

      <SendNote said={said} />
      {!said.message && note && <div className="toff-note ok" role="status">{note}</div>}
      {sure && live.length > 0 && (
        <div className="toff-confirm" role="alertdialog" aria-label="Cancel all offers">
          <p><b>Cancel all {live.length} of your live offers?</b> The other owners are told. You can always send a new offer.</p>
          <div className="tcard-actions">
            <button type="button" className="btn" disabled={said.busy} onClick={() => { setSure(false); void send('offer.cancel_all', {}) }}>Yes, cancel all</button>
            <button type="button" className="btn ghost" onClick={() => setSure(false)}>Keep them</button>
          </div>
        </div>
      )}
      {error && <Card><p className="tcard-msg">{error}</p><div className="tcard-actions"><button type="button" className="btn ghost" onClick={reload}>Try again</button></div></Card>}
      {!error && !rows && <Loading what="Loading your offers" />}

      {data && rows && <>
        <Card className="toff-dm" title="Trade offers from the bot by DM" sub={data.dm === 'on' ? 'On' : 'Off'}
          right={<Tabs value={data.dm} onChange={dm => { if (dm !== data.dm) void send('pref.dm', { dm }) }} options={[{ v: 'on', label: 'On' }, { v: 'off', label: 'Off' }]} />}>
          <p className="toff-dm-line muted">
            When it’s off, the bot asks in a channel whether it may DM you, at most once every 48 hours. Your offers are listed here either way.
            {data.dm === 'off' && data.quietUntil ? ` It won’t ask again before ${day(data.quietUntil)}.` : ''}
          </p>
        </Card>

        <Section title="Waiting on you" empty="Nothing is waiting on you." rows={onMe} />
        <Section title="Waiting on them" empty="You aren’t waiting on anyone." rows={onThem} />
        <Section title="Finished (last 7 days)" empty="Nothing finished this week." rows={done} />
      </>}
    </div>
  )
}

type Row = { o: OfferCard; f: Filled }

function Section({ title, empty, rows }: { title: string; empty: string; rows: Row[] }) {
  return (
    <section className="toff-section">
      <div className="card-head"><h2 className="display">{title} <small className="muted">{rows.length}</small></h2></div>
      {rows.length === 0 && <div className="empty">{empty}</div>}
      <div className="grid" style={{ gap: 12 }}>{rows.map(r => <OfferRow key={r.o.id} {...r} />)}</div>
    </section>
  )
}

function OfferRow({ o, f }: Row) {
  const side = (s: FilledSide, b?: boolean) => (
    <div className={`side ${b ? 'b' : ''}`}>
      <span className="team-tag"><Logo team={s.team} size={30} /><span>{s.team}</span></span>
      <div className="label" style={{ margin: '6px 0 4px', color: f.winner === s.team ? 'var(--good)' : undefined }}>{s.team === o.mine ? 'You send' : 'They send'} · {num(s.value)}</div>
      {s.pieces.slice(0, 4).map((p, i) => <div key={i} className="it">{pieceText(p)}{p.value !== null && <small className="muted"> · {num(p.value)}</small>}</div>)}
      {s.pieces.length > 4 && <div className="it muted">and {s.pieces.length - 4} more</div>}
      {s.pieces.length === 0 && <div className="it muted">Nothing</div>}
    </div>
  )
  const turn = o.status !== 'live' ? null : o.myTurn ? 'Your move' : `Waiting on the ${o.turn}`
  return (
    <Link to={`/trades/offers/${o.id}`} className={`trade tcard-row toff-row fade-in ${o.myTurn ? 'mine' : ''}`}>
      {side(f.a)}
      <div className="mid">
        <span className="label">Offer {o.id}</span>
        <OfferPill status={o.status} />
        {turn && <b className="tcard-row-verdict">{turn}</b>}
        <span className="muted" style={{ fontSize: 12 }}>{f.winner ? `Leans ${f.winner}` : f.a.value + f.b.value > 0 ? 'Even' : ''}</span>
        <span className="muted" style={{ fontSize: 12 }}>Revision {o.rev}{o.status === 'live' && o.at.expires ? ` · lapses in ${until(o.at.expires)}` : o.at.moved ? ` · ${day(o.at.moved)}` : ''}</span>
      </div>
      {side(f.b, true)}
    </Link>
  )
}

// ---------- one offer ----------
function One({ id }: { id: string }) {
  const { data, error, loading, reload } = useOffer(id)
  const files = useTradeFiles()
  const { teams } = useLeague()
  const { said, send } = useSend(() => reload())
  const note = useArrivalNote()
  const given = data ? mineFirst(data) : null
  const f = useMemo(() => (given && files ? fillTrade(offerAsTrade(given), files.players, files.trade) : null), [given, files])

  if (error) return (
    <div>
      <PageHead eyebrow="Trade offers" title={`Offer ${id}`} />
      <Card>
        <p className="tcard-msg">{error}</p>
        <div className="tcard-actions"><button type="button" className="btn ghost" onClick={reload}>Try again</button><Link className="btn ghost" to="/trades/offers">My offers</Link></div>
      </Card>
    </div>
  )
  if (!given || !f) return <Loading what={`Loading offer ${id}`} />

  const o = given
  const other = otherOf(o)
  const A = teams.get(f.a.team), B = teams.get(f.b.team)
  const live = o.status === 'live'
  const ask = (action: 'offer.approve' | 'offer.deny') => () => { void send(action, { offer_id: o.id, rev: o.rev }) }

  let line: string
  if (live) {
    line = o.myTurn ? 'It’s your move. Approve it, counter with changes, or deny it.'
      : `It’s with the ${o.turn} now.${o.approved[o.mine] ? ' You approved this revision; when they approve it too it goes to the trade committee.' : ''}`
  } else if (o.status === 'agreed') line = `You both approved it, and it went to the trade committee${o.tradeId ? ` as ${o.tradeId}` : ''}.`
  else if (o.status === 'denied') line = 'This offer was denied.'
  else if (o.status === 'cancelled') line = 'This offer was cancelled.'
  else line = 'Nobody answered in time, so this offer lapsed.'

  return (
    <div className="tcard toff">
      <div className="tcard-top">
        <Link to="/trades/offers" className="label">← My offers</Link>
        <div className="tcard-actions">
          {live && <button type="button" className="btn ghost" onClick={reload} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>}
        </div>
      </div>

      <section className="tcard-hero fade-in" style={{ '--a': A?.color ?? '#333', '--b': B?.color ?? '#333' } as CSSProperties}>
        <HeroTeam side={f.a} city={A?.city} owner={A?.owner} won={f.winner === f.a.team} />
        <div className="tcard-mid">
          <span className="label">Offer {o.id}</span>
          <svg viewBox="0 0 48 30" width="54" height="34" aria-hidden="true"><path d="M3 9h36m-7-6 7 6-7 6M45 21H9m7-6-7 6 7 6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <OfferPill status={o.status} />
        </div>
        <HeroTeam side={f.b} city={B?.city} owner={B?.owner} won={f.winner === f.b.team} b />
      </section>

      <p className="tcard-line">
        {line}{' '}
        <span className="muted">Revision {o.rev}, written by the {o.author ?? other}.{live && o.at.expires ? ` It lapses in ${until(o.at.expires)} if nobody moves.` : ''}</span>
      </p>

      <div className="toff-actions">
        {live && o.myTurn && <>
          <button type="button" className="btn" disabled={said.busy} onClick={ask('offer.approve')}>Approve</button>
          <Link className="btn ghost" to={`/trades/new?counter=${o.id}`}>Counter</Link>
          <button type="button" className="btn ghost" disabled={said.busy} onClick={ask('offer.deny')}>Deny</button>
        </>}
        {live && <button type="button" className="btn ghost" disabled={said.busy} onClick={() => { void send('offer.cancel', { offer_id: o.id }) }}>Cancel offer</button>}
        {o.status === 'agreed' && o.tradeId && <Link className="btn" to={`/trades/${o.tradeId}`}>See trade {o.tradeId}</Link>}
      </div>
      <SendNote said={said} />
      {!said.message && note && <div className="toff-note ok" role="status">{note}</div>}

      <Scale f={f} colors={[A?.bright ?? 'var(--s1)', B?.bright ?? 'var(--s2)']} />
      <div className="tcard-sides">
        <SideCard side={f.a} to={f.b.team} draftYear={files?.trade?.draftYear ?? null} frozen={false} />
        <SideCard side={f.b} to={f.a.team} draftYear={files?.trade?.draftYear ?? null} frozen={false} />
      </div>
      <p className="tcard-foot muted">Values are today’s, and move as players and picks do. The No. 1 pick is 3,000. <Link to="/trade-values">Every player’s value</Link></p>

      <Card title="Every move" sub={o.at.moved ? `Last move ${day(o.at.moved)}` : undefined}>
        {o.history.length === 0 && <div className="muted">Nothing written down yet.</div>}
        <div className="toff-history">
          {[...o.history].reverse().map((h, i) => <div key={i}><small className="muted">{day(h.at)}</small><span><b>{h.by}</b> {h.what}</span></div>)}
        </div>
        {o.origin && <div className="tcard-note muted">Started {o.origin === 'site' ? 'on the site' : 'in Discord'}.</div>}
      </Card>
    </div>
  )
}
