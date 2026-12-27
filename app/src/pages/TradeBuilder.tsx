import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useSeason, type Player } from '../lib/data'
import { fmtValue, ordinal } from '../lib/format'
import { useLeague } from '../lib/league'
import type { OfferAction, OfferResult, OfferSide } from '../lib/live/types'
import { dealAsTrade, useOffer, useSend } from '../lib/offers'
import { useTradeFiles } from '../lib/tradeview'
import { fillTrade, useTrades, type TradeFile } from '../lib/trades'
import { Avatar, Card, DevPill, Loading, Logo, PageHead } from '../components/ui'
import { AutoBalance } from '../components/AutoBalance'
import { BuildTrade } from '../components/BuildTrade'
import { PicksNotice } from '../components/PicksNotice'
import { Scale } from '../components/TradeParts'
import { OwnerGate, SendNote } from '../components/OfferBits'
import { MAX_MC, MAX_PIECES } from '../../server/offers.js'
import { mcPick, mcValue } from '../../server/trades.js'

// Make a trade (/trades/new): build a deal with another owner, then either send it as an offer (they approve, then you
// approve, then it goes to the trade committee) or, for a deal you already agreed on, submit it straight to the committee.
// /trades/new?counter=O7 answers an offer with changes. The site never changes anything itself: both buttons file a
// request the bot acts on, and the bot's own answer is shown (lib/offers.ts). Values and the verdict are worked out like a
// trade card (lib/trades.ts: fillTrade), from today's files.

type PickRow = TradeFile['picks'][number]
const keyOf = (p: PickRow) => `${p.year}-${p.rnd}-${p.orig}`
const NOTHING: OfferSide = { players: [], picks: [], mc: 0 }
const pieces = (s: OfferSide) => s.players.length + s.picks.length
const GROUPS: [string, string][] = [['QB', 'Quarterbacks'], ['HB', 'Running backs'], ['WR', 'Receivers'], ['TE', 'Tight ends'], ['OL', 'Offensive line'],
  ['DL', 'Defensive line'], ['LB', 'Linebackers'], ['DB', 'Defensive backs'], ['K', 'Kickers and punters']]
const groupOf = (p: Player) => p.group || 'Other'
const groupName = (g: string) => GROUPS.find(x => x[0] === g)?.[1] ?? 'Long snappers'

export default function TradeBuilder() {
  return <OwnerGate eyebrow="Trades" title="Make a trade">{team => <Builder team={team} />}</OwnerGate>
}

function Builder({ team }: { team: string }) {
  const nav = useNavigate()
  const [params] = useSearchParams()
  const counterId = (params.get('counter') ?? '').trim().toUpperCase() || null
  const counter = useOffer(counterId)
  const offer = counter.data ?? null
  const { league, teams } = useLeague()
  const { current, index } = useSeason()
  const year = index?.seasons.find(s => s.season === current)?.year ?? null          // this season's rookies were drafted in it (or, after the Madden draft, the year after)
  const files = useTradeFiles()
  const trades = useTrades()

  const [to, setTo] = useState('')
  const [mine, setMine] = useState<OfferSide>(NOTHING)
  const [theirs, setTheirs] = useState<OfferSide>(NOTHING)
  const [confirming, setConfirming] = useState(false)
  const [panel, setPanel] = useState<'balance' | 'build' | null>(null)      // which of Auto-balance and Build trade has its preview open
  const [result, setResult] = useState<OfferResult | null>(null)
  const sent = useRef<OfferAction | null>(null)
  const { said, send } = useSend(r => {
    setResult(r)
    if (!r.ok || r.pending) return
    if (sent.current === 'trade.new') { setMine(NOTHING); setTheirs(NOTHING); setConfirming(false); return }
    const id = r.offer_id ?? counterId
    nav(id ? `/trades/offers/${id}` : '/trades/offers', { state: { note: r.message } })      // the page it lands on shows what the bot said
  })

  // Answering an offer: fill both sides and the other team from it, once for each revision.
  const counterMode = !!counterId
  const canCounter = !!offer && offer.status === 'live' && offer.myTurn
  const mineName = counterMode && offer ? offer.mine : team
  const seeded = useRef('')
  useEffect(() => {
    if (!offer || !canCounter) return
    const key = `${offer.id}:${offer.rev}`
    if (seeded.current === key) return
    seeded.current = key
    const other = offer.teams.find(t => t !== offer.mine) ?? ''
    setTo(other); setMine(offer.sides[offer.mine] ?? NOTHING); setTheirs(offer.sides[other] ?? NOTHING)
  }, [offer, canCounter])

  // Make offer on the trade block (/trades/new?add=<player id>): the player goes on the other side, once.
  const addId = (params.get('add') ?? '').trim()
  const prefilled = useRef(false)
  useEffect(() => {
    if (!addId || counterMode || prefilled.current || !files) return
    prefilled.current = true
    const p = files.players.find(x => String(x.id) === addId)
    if (!p || !p.team || p.team === team) return
    setTo(p.team); setTheirs({ ...NOTHING, players: [String(p.id)] })
  }, [addId, counterMode, files, team])

  // Pieces in a trade the committee has approved but that hasn't been made in Madden yet can't be put in another deal.
  // Their picks already belong to the team receiving them.
  const locks = useMemo(() => {
    const players = new Map<string, string>(), picks = new Map<string, { trade: string; to: string }>()
    if (!trades.data || !files) return { players, picks }
    for (const t of trades.data) {
      if (t.status !== 'approved' || fillTrade(t, files.players, files.trade).trade.status !== 'approved') continue
      const [a, b] = t.teams
      for (const [from, dest] of [[a, b], [b, a]]) {
        for (const p of t.sides[from].players) players.set(p.id, t.id)
        for (const k of t.sides[from].picks) picks.set(k.key, { trade: t.id, to: dest })
      }
    }
    return { players, picks }
  }, [trades.data, files])

  const all = useMemo(() => new Map((files?.players ?? []).map(p => [String(p.id), p])), [files])
  const pickIndex = useMemo(() => new Map((files?.trade?.picks ?? []).map(p => [keyOf(p), p])), [files])
  const rosterOf = (t: string) => (files?.players ?? []).filter(p => p.team === t).sort((a, b) => b.ovr - a.ovr || a.name.localeCompare(b.name))
  const picksOf = (t: string) => (files?.trade?.picks ?? []).filter(p => (locks.picks.get(keyOf(p))?.to ?? p.owner) === t).sort((a, b) => a.year - b.year || a.rnd - b.rnd || a.slot - b.slot)
  const lockedPicks = useMemo(() => new Map([...locks.picks].map(([k, v]) => [k, v.trade])), [locks])

  const f = useMemo(() => (files && to ? fillTrade(dealAsTrade('deal', [mineName, to], { [mineName]: mine, [to]: theirs }), files.players, files.trade) : null), [files, to, mineName, mine, theirs])
  const nothing = pieces(mine) + pieces(theirs) === 0 && !mine.mc && !theirs.mc
  const ready = !!to && !nothing && !!f
  const owner = teams.get(to)?.owner
  const colorOf = (t: string, i: number) => teams.get(t)?.bright ?? `var(--s${i + 1})`

  function go(action: OfferAction) {
    sent.current = action
    setResult(null)
    const sides = { [mineName]: mine, [to]: theirs }
    if (action === 'offer.counter' && offer) void send(action, { offer_id: offer.id, rev: offer.rev, sides })
    else void send(action, { to_team: to, sides })
  }

  const head = <PageHead eyebrow="Trades" title={counterMode ? `Counter offer ${counterId}` : 'Make a trade'}>
    {counterMode ? 'Change what each side sends and send it back. The other owner then approves, counters or denies it.'
      : <>Build a deal with another owner. <b>Send offer</b> goes to them privately; when you both approve it, it goes to the trade committee. <b>Submit trade</b> skips the offer, for a deal you’ve already agreed on.</>}
  </PageHead>

  if (counterMode && !offer) {
    return <div>{head}{counter.error ? <Card><p className="tcard-msg">{counter.error}</p><div className="tcard-actions"><Link className="btn ghost" to="/trades/offers">My offers</Link></div></Card> : <Loading what={`Loading offer ${counterId}`} />}</div>
  }
  if (counterMode && offer && !canCounter) {
    return (
      <div>{head}
        <Card><p className="tcard-msg">{offer.status === 'live' ? `Offer ${offer.id} isn’t waiting on you: it’s with the ${offer.turn}.` : `Offer ${offer.id} is ${offer.status}, so it can’t be countered.`}</p>
          <div className="tcard-actions"><Link className="btn" to={`/trades/offers/${offer.id}`}>Open the offer</Link><Link className="btn ghost" to="/trades/new">Start a new trade</Link></div></Card>
      </div>
    )
  }

  const choose = (t: string) => { setTo(t); setTheirs(NOTHING); setResult(null); setConfirming(false) }

  return (
    <div className="tcard tbuild">
      {head}
      <PicksNotice note={files?.notice} />

      {!counterMode && (
        <div className="tbuild-pick">
          <label className="label" htmlFor="tbuild-to">Trade with</label>
          <select id="tbuild-to" className="select" value={to} onChange={e => choose(e.target.value)}>
            <option value="">Pick a team…</option>
            {[...league.teams].filter(t => t.name !== team).sort((a, b) => a.name.localeCompare(b.name)).map(t => (
              <option key={t.name} value={t.name} disabled={!t.owner}>{t.city} {t.name}{t.owner ? ` · ${t.owner}` : ' · no owner'}</option>
            ))}
          </select>
          {to && <Logo team={to} size={34} />}
        </div>
      )}

      {!to && <div className="empty">Pick the team you want to trade with.</div>}

      {to && f && <>
        <Scale f={f} colors={[colorOf(mineName, 0), colorOf(to, 1)]} />
        <div className="tbuild-cols">
          <Column team={mineName} you owner={teams.get(mineName)?.owner} roster={rosterOf(mineName)} picks={picksOf(mineName)} side={mine} set={setMine}
            all={all} pickIndex={pickIndex} lockedPlayers={locks.players} lockedPicks={lockedPicks} year={year} draftYear={files?.trade?.draftYear ?? null} value={f.a.value} />
          <Column team={to} owner={owner} roster={rosterOf(to)} picks={picksOf(to)} side={theirs} set={setTheirs}
            all={all} pickIndex={pickIndex} lockedPlayers={locks.players} lockedPicks={lockedPicks} year={year} draftYear={files?.trade?.draftYear ?? null} value={f.b.value} />
        </div>
        <p className="tcard-foot muted">Values are today’s. The No. 1 pick is 3,000. <Link to="/trade-values">Every player’s value</Link>. Players and picks already in a trade the committee approved, which hasn’t been made in Madden yet, are locked.</p>

        <div className="tbuild-bar">
          {confirming && (
            <div className="toff-confirm" role="alertdialog" aria-label="Submit this trade to the committee">
              <p><b>Only use this if you and {owner || `the ${to} owner`} already agreed.</b> It goes straight to the trade committee.</p>
              <div className="tcard-actions">
                <button type="button" className="btn" disabled={said.busy} onClick={() => { setConfirming(false); go('trade.new') }}>Yes, submit it</button>
                <button type="button" className="btn ghost" onClick={() => setConfirming(false)}>Not yet</button>
              </div>
            </div>
          )}
          <div className="tbuild-verdict"><span className="label">Value</span><b>{f.verdict}</b></div>
          <div className="tbuild-buttons">
            <button type="button" className="btn" disabled={!ready || said.busy} onClick={() => go(counterMode ? 'offer.counter' : 'offer.new')}>{counterMode ? 'Send counter' : 'Send offer'}</button>
            {!counterMode && <button type="button" className="btn ghost" disabled={!ready || said.busy} onClick={() => setConfirming(true)}>Submit trade</button>}
            <AutoBalance mine={mine} theirs={theirs} setMine={setMine} setTheirs={setTheirs} mineName={mineName} to={to} rosterOf={rosterOf} picksOf={picksOf}
              lockedPlayers={locks.players} lockedPicks={lockedPicks} year={year} ready={!!files && year !== null && !trades.loading}
              open={panel === 'balance'} onOpen={() => setPanel('balance')} />
            <BuildTrade mine={mine} theirs={theirs} setMine={setMine} setTheirs={setTheirs} mineName={mineName} to={to} rosterOf={rosterOf} picksOf={picksOf}
              lockedPlayers={locks.players} lockedPicks={lockedPicks} year={year} ready={!!files && year !== null && !trades.loading}
              open={panel === 'build'} onOpen={() => setPanel('build')} />
          </div>
          <SendNote said={said} />
          {result?.ok && result.trade_id && <div className="tcard-actions"><Link className="btn ghost" to={`/trades/${result.trade_id}`}>See trade {result.trade_id}</Link><Link className="btn ghost" to="/trades/offers">My offers</Link></div>}
          {result?.pending && <div className="tcard-actions"><Link className="btn ghost" to="/trades/offers">My offers</Link></div>}
        </div>
      </>}
    </div>
  )
}

// ---------- one team's column ----------
type ColumnProps = {
  team: string; you?: boolean; owner?: string; roster: Player[]; picks: PickRow[]; side: OfferSide; set: (s: OfferSide) => void
  all: Map<string, Player>; pickIndex: Map<string, PickRow>; lockedPlayers: Map<string, string>; lockedPicks: Map<string, string>
  year: number | null; draftYear: number | null; value: number
}

function Column({ team, you, owner, roster, picks, side, set, all, pickIndex, lockedPlayers, lockedPicks, year, draftYear, value }: ColumnProps) {
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<Set<string>>(new Set())
  const full = pieces(side) >= MAX_PIECES
  const flip = (key: string) => setOpen(o => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n })
  const togglePlayer = (id: string) => set({ ...side, players: side.players.includes(id) ? side.players.filter(x => x !== id) : [...side.players, id] })
  const togglePick = (key: string) => set({ ...side, picks: side.picks.includes(key) ? side.picks.filter(x => x !== key) : [...side.picks, key] })
  const setMc = (text: string) => set({ ...side, mc: Math.min(MAX_MC, Number(text.replace(/\D/g, '').slice(0, 8)) || 0) })

  const ql = q.trim().toLowerCase()
  const shown = roster.filter(p => !ql || p.name.toLowerCase().includes(ql) || p.pos.toLowerCase() === ql)
  const present = [...new Set(roster.map(groupOf))]
  const order = [...GROUPS.map(g => g[0]), ...present.filter(g => !GROUPS.some(x => x[0] === g))].filter(g => present.includes(g))
  const years = [...new Set(picks.map(p => p.year))]
  const allKeys = [...order.map(g => `g:${g}`), ...years.map(y => `y:${y}`)]
  const isOpen = (key: string) => !!ql && key.startsWith('g:') || open.has(key)

  return (
    <section className="card tbuild-col fade-in">
      <div className="tcard-side-h">
        <Logo team={team} size={34} />
        <div><h2 className="display">{you ? `You send` : `${team} send`}</h2><div className="label">{you ? team : owner || 'No owner'} · {pieces(side)} of {MAX_PIECES} pieces</div></div>
        <b className="display tcard-total" title="What this side sends is worth">{fmtValue(value)}</b>
      </div>

      <div className="tbuild-sel" aria-label={`${team} send`}>
        {side.players.map(id => {
          const p = all.get(id), off = !p || p.team !== team
          const name = p ? `${p.pos} ${p.name}` : `Player ${id}`
          return <button key={`p${id}`} type="button" className={`tbuild-chip ${off ? 'warn' : ''}`} onClick={() => togglePlayer(id)} aria-label={`Take ${name} out`} title={off ? `Not on the ${team} roster now` : 'Take out'}>
            {name}{p && <small>{p.ovr} OVR</small>}<i aria-hidden="true">✕</i></button>
        })}
        {side.picks.map(key => {
          const [y, r] = key.split('-'), p = pickIndex.get(key), off = !p || !picks.some(x => keyOf(x) === key)
          const name = `${y} round ${r} pick`
          return <button key={`k${key}`} type="button" className={`tbuild-chip ${off ? 'warn' : ''}`} onClick={() => togglePick(key)} aria-label={`Take the ${name} out`} title={off ? `Not the ${team}’ pick now` : 'Take out'}>
            {y} R{r}{p && p.orig !== team && <small>from {p.orig}</small>}<i aria-hidden="true">✕</i></button>
        })}
        {pieces(side) === 0 && <span className="muted tbuild-none">Nothing yet. Pick players and picks below.</span>}
      </div>

      <label className="tbuild-mc">
        <span className="label">MC</span>
        <input className="input" inputMode="numeric" autoComplete="off" placeholder="0" aria-label={`MC the ${team} send`} value={side.mc ? String(side.mc) : ''} onChange={e => setMc(e.target.value)} />
        <small className="muted" aria-live="polite">{side.mc ? `${mcPick(side.mc) ? `≈ ${mcPick(side.mc)} · ` : ''}counts as ${fmtValue(mcValue(side.mc))}` : 'Counted at the league’s MC trade values'}</small>
      </label>

      <div className="tbuild-tools">
        <input className="input" type="search" placeholder="Find a player or position" aria-label={`Find a ${team} player`} value={q} onChange={e => setQ(e.target.value)} />
        <button type="button" className="tcard-link" onClick={() => setOpen(open.size ? new Set() : new Set(allKeys))}>{open.size ? 'Collapse all' : 'Expand all'}</button>
      </div>
      {full && <div className="tcard-note muted">A side can hold at most {MAX_PIECES} players and picks.</div>}

      <h3 className="tbuild-h">Players</h3>
      {order.map(g => {
        const rows = shown.filter(p => groupOf(p) === g), key = `g:${g}`
        if (!rows.length) return null
        const on = rows.filter(p => side.players.includes(String(p.id))).length
        return (
          <div key={g} className="tbuild-group">
            <button type="button" className="tbuild-gh" aria-expanded={isOpen(key)} onClick={() => flip(key)}>
              <span>{groupName(g)}</span><small className="muted">{rows.length}</small>{on > 0 && <span className="pill in">{on} in</span>}
              <i aria-hidden="true">{isOpen(key) ? '−' : '+'}</i>
            </button>
            {isOpen(key) && rows.map(p => {
              const id = String(p.id), lock = lockedPlayers.get(id), picked = side.players.includes(id)
              return (
                <button key={id} type="button" className={`tbuild-row ${picked ? 'on' : ''} ${lock ? 'locked' : ''}`} aria-pressed={picked} disabled={!!lock || (!picked && full)} onClick={() => togglePlayer(id)}>
                  <Avatar player={p} size={34} />
                  <span className="tbuild-id">
                    <b>{p.name}{year !== null && p.rookieYear != null && p.rookieYear >= year &&<span className="pill gold">Rookie</span>}<DevPill dev={p.dev} /></b>
                    <small>{p.pos} · {p.ovr} OVR · {p.age} yrs old{lock ? ` · locked: in trade ${lock}` : ''}</small>
                  </span>
                  <span className="tcard-val num">{fmtValue(p.tv ?? null)}</span>
                </button>
              )
            })}
          </div>
        )
      })}
      {shown.length === 0 && <div className="muted tbuild-none">{roster.length ? 'No player matches that.' : `No ${team} players in the latest data.`}</div>}

      <h3 className="tbuild-h">Picks</h3>
      {years.map(y => {
        const rows = picks.filter(p => p.year === y), key = `y:${y}`
        const on = rows.filter(p => side.picks.includes(keyOf(p))).length
        return (
          <div key={y} className="tbuild-group">
            <button type="button" className="tbuild-gh" aria-expanded={isOpen(key)} onClick={() => flip(key)}>
              <span>{y} draft</span><small className="muted">{rows.length}</small>{on > 0 && <span className="pill in">{on} in</span>}
              <i aria-hidden="true">{isOpen(key) ? '−' : '+'}</i>
            </button>
            {isOpen(key) && rows.map(p => {
              const k = keyOf(p), lock = lockedPicks.get(k), picked = side.picks.includes(k)
              const sub: ReactNode = [p.orig === team ? 'Their own pick' : `The ${p.orig}’ pick to begin with`, p.year === draftYear ? `projected #${p.slot} in the round` : 'counted as a mid-round pick this far out', lock ? `locked: in trade ${lock}` : null].filter(Boolean).join(' · ')
              return (
                <button key={k} type="button" className={`tbuild-row ${picked ? 'on' : ''} ${lock ? 'locked' : ''}`} aria-pressed={picked} disabled={!!lock || (!picked && full)} onClick={() => togglePick(k)}>
                  <span className="tcard-badge pick">R{p.rnd}</span>
                  <span className="tbuild-id"><b>{p.year} {ordinal(p.rnd)}-round pick</b><small>{sub}</small></span>
                  <span className="tcard-val num">{fmtValue(p.value)}</span>
                </button>
              )
            })}
          </div>
        )
      })}
      {picks.length === 0 && <div className="muted tbuild-none">{team} have no picks on the site’s pick list.</div>}
    </section>
  )
}
