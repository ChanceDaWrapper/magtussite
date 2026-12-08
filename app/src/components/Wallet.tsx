import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/live/auth'
import type { MoveKind, Wallet, WalletMove } from '../lib/live/types'
import { ago, ordinal } from '../lib/format'
import { Spark } from './charts'
import { Card, Tabs } from './ui'

// A member's MC wallet: what they hold, every move the bot made for them, and their slice of the server's MC.
// The same card as /wallet in Discord, with the whole history instead of the last dozen lines. Read-only: MC
// only ever moves in Discord. Where the numbers come from: app/functions/api/wallet.js.

/** Discord shortcodes the server's currency might be set to, as the emoji they stand for. */
const SHORTCODES: Record<string, string> = {
  hibiscus: '🌺', moneybag: '💰', coin: '🪙', dollar: '💵', gem: '💎', star: '⭐', cactus: '🌵', cherry_blossom: '🌸',
  sunflower: '🌻', rose: '🌹', tulip: '🌷', blossom: '🌼', fire: '🔥', trophy: '🏆', crown: '👑', football: '🏈',
}
/** The server's currency symbol as something this page can draw: a plain symbol as it is, a Discord shortcode
 *  (":hibiscus:") as its emoji, and '' for anything else (a custom Discord emoji, or a shortcode not listed above). */
export function symbolText(symbol = '') {
  const s = symbol.trim()
  const code = /^:([a-z0-9_+-]+):$/i.exec(s)
  if (code) return SHORTCODES[code[1].toLowerCase()] ?? ''
  return /^<a?:/.test(s) || s.includes(':') ? '' : s
}

/** "🌺 12,450" with the server's own symbol when it can be drawn, else "12,450 MC". */
export function mc(x: number | null | undefined, symbol = '') {
  if (x === null || x === undefined || !isFinite(x)) return '—'
  const n = Math.round(x).toLocaleString('en-US'), sym = symbolText(symbol)
  return sym ? `${sym} ${n}` : `${n} MC`
}
const signed = (x: number) => `${x > 0 ? '+' : '−'}${Math.abs(Math.round(x)).toLocaleString('en-US')}`
const share = (p: number | null) => (p === null ? '' : p > 0 && p < 0.001 ? 'under 0.1%' : `${(p * 100).toFixed(1)}%`)

const KINDS: { v: MoveKind; label: string; one: string }[] = [
  { v: 'bet', label: 'Bets', one: 'Bet' }, { v: 'payout', label: 'Payouts', one: 'Payout' }, { v: 'trade', label: 'Trades', one: 'Trade' },
  { v: 'award', label: 'Awards', one: 'Award' }, { v: 'shop', label: 'Shop', one: 'Shop' }, { v: 'outside', label: 'Outside the bot', one: 'Outside' },
  { v: 'other', label: 'Other', one: 'Other' },
]
const when = (at: number) => new Date(at * 1000).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })

/** Loads a wallet: the signed-in member's, or the one with that Discord id. */
export function useWallet(discordId?: string | null) {
  const { backend, me } = useAuth()
  // Only who is signed in matters here, not the member object itself. Every wallet request touches the member's own
  // row (last seen), the database pushes that change back to this page, and `me` becomes a new object: depending on
  // `me` would ask for the wallet again each time, without end whenever the answer is an error (errors aren't cached).
  const myId = me?.id ?? null, myDiscord = me?.discordId ?? null
  const [state, setState] = useState<{ wallet: Wallet | null; error: string | null; loading: boolean }>({ wallet: null, error: null, loading: true })
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (!backend || !myId) { setState({ wallet: null, error: null, loading: false }); return }
    let alive = true
    setState(s => ({ ...s, error: null, loading: true }))
    backend.wallet(discordId ?? undefined)
      .then(wallet => { if (alive) setState({ wallet, error: null, loading: false }) })
      .catch(e => { if (alive) setState({ wallet: null, error: e instanceof Error ? e.message : String(e), loading: false }) })
    return () => { alive = false }
  }, [backend, myId, myDiscord, discordId, turn])
  const reload = useCallback(() => setTurn(t => t + 1), [])
  return { ...state, reload }
}

export function WalletCard({ discordId, title = 'MC wallet', className = '' }: { discordId?: string | null; title?: string; className?: string }) {
  const { wallet: w, error, loading, reload } = useWallet(discordId)
  const [kind, setKind] = useState<MoveKind | 'all'>('all')
  const [all, setAll] = useState(false)
  useEffect(() => { setKind('all'); setAll(false) }, [discordId])

  const kinds = useMemo(() => KINDS.filter(k => w?.totals.by[k.v]), [w])
  const moves = useMemo(() => (w?.moves ?? []).filter(m => kind === 'all' || m.kind === kind), [w, kind])
  // the balance after each move, oldest first, for the line beside the balance
  const trail = useMemo(() => (w?.moves ?? []).filter(m => m.balance !== null).map(m => m.balance).reverse(), [w])

  const refresh = <button type="button" className="btn ghost wal-refresh" onClick={reload} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
  if (!w) return (
    <Card className={className} title={title} right={error ? refresh : undefined}>
      {loading ? <p className="muted">Opening the wallet…</p> : <p className="muted">{error ?? 'Sign in to see your wallet.'}</p>}
    </Card>
  )

  const b = w.balance, sym = w.symbol
  const fresh = !b ? '' : b.live ? 'Live from UnbelievaBoat' : `As of the bot’s last move, ${ago(b.at * 1000)}`
  const shown = all ? moves : moves.slice(0, 12)
  return (
    <Card className={`wal ${className}`} title={title} sub={fresh || undefined} right={refresh}>
      <div className="wal-top">
        <div className="wal-bal">
          <span className="label">{b?.live && b.bank ? 'Cash' : 'Balance'}</span>
          <b className="display num">{b ? (b.unlimited ? 'Unlimited' : mc(b.cash, sym)) : '—'}</b>
          {b?.live && !!b.bank && !b.unlimited && <span className="muted">{mc(b.bank, sym)} in the bank · <b>{mc(b.total, sym)}</b> in all</span>}
          {!b && <span className="muted">The bot hasn’t moved any MC for this wallet yet, so there’s no balance on file.</span>}
        </div>
        {trail.length > 1 && <div className="wal-trail" title="The balance after each move"><Spark values={trail} width={220} height={54} color="var(--accent)" /><span className="label">Balance over {trail.length} moves</span></div>}
      </div>

      <div className="stat-tiles wal-tiles">
        <div className="tile"><span className="label">Earned</span><div className="v good num">{w.totals.earned ? `+${Math.round(w.totals.earned).toLocaleString('en-US')}` : '0'}</div><div className="d">MC in, over {w.moves.filter(m => m.delta > 0).length} moves</div></div>
        <div className="tile"><span className="label">Spent</span><div className="v bad num">{w.totals.spent ? `−${Math.round(w.totals.spent).toLocaleString('en-US')}` : '0'}</div><div className="d">MC out, over {w.moves.filter(m => m.delta < 0).length} moves</div></div>
        <div className="tile"><span className="label">Net</span><div className={`v num ${w.totals.net > 0 ? 'good' : w.totals.net < 0 ? 'bad' : ''}`}>{w.totals.net ? signed(w.totals.net) : '0'}</div><div className="d">{w.since ? `since ${new Date(w.since * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : 'no moves yet'}</div></div>
        {w.server && (
          <div className="tile"><span className="label">The server</span><div className="v num">{w.server.rank ? ordinal(w.server.rank) : '—'}</div>
            <div className="d">{share(w.server.share) ? `${share(w.server.share)} of ` : ''}{mc(w.server.total, sym)} across {w.server.holders} members</div></div>
        )}
      </div>

      {kinds.length > 0 && (
        <div className="wal-kinds">
          {kinds.map(k => { const t = w.totals.by[k.v]!; return (
            <span key={k.v} className="wal-kind"><span className="label">{k.label}</span>
              <span className="num">{t.in > 0 && <b className="good">+{Math.round(t.in).toLocaleString('en-US')}</b>}{t.in > 0 && t.out > 0 && ' · '}{t.out > 0 && <b className="bad">−{Math.round(t.out).toLocaleString('en-US')}</b>}</span></span>
          ) })}
        </div>
      )}

      <div className="wal-head">
        <h3>History <small className="muted">{moves.length} move{moves.length === 1 ? '' : 's'}</small></h3>
        {kinds.length > 1 && <Tabs value={kind} onChange={v => { setKind(v); setAll(false) }} options={[{ v: 'all' as const, label: 'All' }, ...kinds.map(k => ({ v: k.v, label: k.label }))]} />}
      </div>
      {shown.length ? (
        <ul className="wal-list">
          {shown.map(m => <Move key={m.id} m={m} sym={sym} />)}
        </ul>
      ) : <p className="muted">Nothing yet. Bets, payouts and trades show here as they happen.</p>}
      {moves.length > shown.length && <button type="button" className="btn ghost wal-more" onClick={() => setAll(true)}>Show all {moves.length}</button>}

      <p className="muted wal-foot">Every move the bot made: bets, payouts, trades. MC that moved any other way (work, the shop, an admin) shows as one “outside the bot” line.
        The bot keeps each member’s 60 or so most recent moves. MC itself only moves in Discord{w.mine ? <>: <code>/wallet</code> shows this same card there</> : ''}.</p>
    </Card>
  )
}

function Move({ m, sym }: { m: WalletMove; sym: string }) {
  const k = KINDS.find(x => x.v === m.kind)
  return (
    <li className="wal-row">
      <b className={`wal-amt num ${m.delta > 0 ? 'good' : 'bad'}`}>{signed(m.delta)}</b>
      <span className="wal-why"><span>{m.reason}</span><small className="muted"><span className="pill">{k?.one ?? 'Other'}</span> <span title={when(m.at)}>{m.unsaved ? 'since the bot’s last move' : ago(m.at * 1000)}</span></small></span>
      <span className="wal-after num muted" title="The balance afterwards">{m.balance !== null ? mc(m.balance, sym) : ''}</span>
    </li>
  )
}
