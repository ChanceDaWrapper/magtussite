import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { TradeDetail } from '../lib/live/types'
import { useTradeAsk } from '../lib/offers'
import { SendNote } from './OfferBits'

// What a member of the trade committee may do on a trade's page (/trades/T12): vote, or (the trade override role) force it
// through or down and cancel or remove it. Each is a request the bot checks against the member's Discord roles itself and
// then does exactly as the buttons in Discord do (lib/offers.ts sendRequest posts it and shows the bot's answer). Which
// buttons show comes from `trade.me`, the bot's own list of who holds which role (app/server/trades.js rolesOf).
// The same requests, and the same "force" confirmation, are what the Approve / Veto / Force buttons on the trades list
// (components/TradeRowActions.tsx) use: useTradeAsk (lib/offers.ts) and ForceDialog below.

const REASON_MAX = 400
type Asking = null | { kind: 'force'; choice: 'approve' | 'veto' } | { kind: 'cancel' }

/** "Force approve / deny trade T12?": the confirmation (with an optional reason) before an override. `onGo` gets the reason. */
export function ForceDialog({ id, choice, busy, onGo, onCancel }: { id: string; choice: 'approve' | 'veto'; busy: boolean; onGo: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('')
  const word = choice === 'approve' ? 'approve' : 'deny'
  return (
    <div className="toff-confirm" role="alertdialog" aria-label="Are you sure">
      <p><b>Force {word} trade {id}?</b> It’s decided now, whatever the vote count is{choice === 'approve' ? ', and the MC moves' : ''}.</p>
      <label className="tcard-reason">Reason (optional)
        <textarea value={reason} maxLength={REASON_MAX} rows={2} onChange={e => setReason(e.target.value)} placeholder="Posted with the result" />
      </label>
      <div className="tcard-actions">
        <button type="button" className="btn" disabled={busy} onClick={() => onGo(reason)}>Yes, force {word}</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>Not yet</button>
      </div>
    </div>
  )
}

export function CommitteeBar({ trade, reload }: { trade: TradeDetail; reload: () => void }) {
  const nav = useNavigate()
  const [asking, setAsking] = useState<Asking>(null)
  const gone = useRef(false)                     // the request in flight deletes the trade, so there's no page to come back to
  const { said, vote, force, cancel } = useTradeAsk(r => {
    if (r.pending) return
    setAsking(null)
    if (r.ok && gone.current) nav('/trades')          // a trade that was called off or removed has no page any more
    else reload()
  })

  const { committee, override } = trade.me
  const pending = trade.status === 'pending'
  const canCancel = override && (trade.status === 'open' || pending)
  const canRemove = override && (trade.status === 'vetoed' || trade.status === 'done')
  const approvedNote = override && trade.status === 'approved'
  const voting = committee && pending
  if (!voting && !(override && (pending || canCancel || canRemove || approvedNote))) return null

  const castVote = (v: 'approve' | 'veto') => { gone.current = false; void vote(trade.id, v) }
  const mine = trade.myVote

  return (
    <section className="tcard-committee card section" aria-label="Trade committee">
      <div className="card-head"><h3>For the trade committee</h3></div>

      {voting && (trade.canVote ? (
        <div>
          <p className="muted tcard-note">{mine ? <>Your vote is <b>{mine === 'approve' ? 'approve' : 'veto'}</b>. You can change it until the vote closes.</> : 'You haven’t voted on this one yet. Half of the committee decides it.'}</p>
          <div className="tcard-actions">
            <button type="button" className={`btn ${mine === 'approve' ? '' : 'ghost'}`} disabled={said.busy} aria-pressed={mine === 'approve'} onClick={() => castVote('approve')}>{mine === 'approve' ? 'Approve (your vote)' : 'Approve'}</button>
            <button type="button" className={`btn ${mine === 'veto' ? '' : 'ghost'}`} disabled={said.busy} aria-pressed={mine === 'veto'} onClick={() => castVote('veto')}>{mine === 'veto' ? 'Veto (your vote)' : 'Veto'}</button>
          </div>
        </div>
      ) : <p className="muted tcard-note">You can’t vote on a trade your team is in.</p>)}

      {override && pending && (
        <div className="tcard-actions" style={{ marginTop: voting ? 12 : 0 }}>
          <button type="button" className="btn ghost" disabled={said.busy} onClick={() => setAsking({ kind: 'force', choice: 'approve' })}>Force approve</button>
          <button type="button" className="btn ghost" disabled={said.busy} onClick={() => setAsking({ kind: 'force', choice: 'veto' })}>Force deny</button>
        </div>
      )}
      {(canCancel || canRemove) && (
        <div className="tcard-actions" style={{ marginTop: voting || (override && pending) ? 12 : 0 }}>
          <button type="button" className="btn ghost" disabled={said.busy} onClick={() => setAsking({ kind: 'cancel' })}>{canRemove ? 'Remove' : 'Cancel trade'}</button>
        </div>
      )}
      {approvedNote && <p className="muted tcard-note">This trade can’t be called off or removed: MC has already moved for it. Mark it done in Madden, or force-deny it first.</p>}

      {asking?.kind === 'force' && (
        <ForceDialog key={asking.choice} id={trade.id} choice={asking.choice} busy={said.busy} onCancel={() => setAsking(null)}
          onGo={reason => { gone.current = false; void force(trade.id, asking.choice, reason) }} />
      )}
      {asking?.kind === 'cancel' && (
        <div className="toff-confirm" role="alertdialog" aria-label="Are you sure">
          {canRemove ? (
            <p><b>Remove trade {trade.id}?</b> Its record is deleted from the bot and this site. The posts in Discord are left as they are. This can’t be undone.</p>
          ) : (
            <p><b>Call off trade {trade.id}?</b> It’s deleted, not kept. Its committee post is taken down and both owners are told. This can’t be undone.</p>
          )}
          <div className="tcard-actions">
            <button type="button" className="btn" disabled={said.busy} onClick={() => { gone.current = true; void cancel(trade.id) }}>{canRemove ? 'Yes, remove it' : 'Yes, call it off'}</button>
            <button type="button" className="btn ghost" disabled={said.busy} onClick={() => setAsking(null)}>Not yet</button>
          </div>
        </div>
      )}
      <SendNote said={said} />
    </section>
  )
}
