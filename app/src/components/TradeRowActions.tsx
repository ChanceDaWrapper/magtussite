import { useState } from 'react'
import type { TradeCard, TradeRoles } from '../lib/live/types'
import { useTradeAsk } from '../lib/offers'
import { ForceDialog } from './CommitteeBar'
import { SendNote } from './OfferBits'

// The committee's buttons on a row of the trades list (pages/Trades.tsx): Approve / Veto for a committee member whose own
// team isn't in the trade, Force approve / Force deny for the trade override role. They file the same requests as the
// bar on the trade's own page (lib/offers.ts useTradeAsk, CommitteeBar.tsx ForceDialog) and the bot checks the member's Discord roles
// again, so what shows here is only for convenience. `roles` and each trade's `canVote` / `myVote` / `involved` come from
// the list's own answer (app/functions/api/trades.js), which is read per member and never shared between them.
// Rendered outside the row's link, so pressing a button never opens the trade.

export function TradeRowActions({ trade, roles, reload }: { trade: TradeCard; roles: TradeRoles; reload: () => void }) {
  const [asking, setAsking] = useState<null | 'approve' | 'veto'>(null)
  const { said, vote, force } = useTradeAsk(r => { setAsking(null); if (!r.pending) reload() })

  const pending = trade.status === 'pending'
  const voting = pending && trade.canVote, forcing = pending && roles.override
  const sitsOut = pending && roles.committee && trade.involved
  const mine = trade.myVote
  // The bot's answer stays on the row after the trade has moved on (a vote that decided it), so the strip is kept while it has something to say.
  if (!voting && !forcing && !sitsOut && !said.message) return null

  return (
    <div className="tcard-acts">
      {voting && (
        <div className="tcard-acts-group" role="group" aria-label={`Vote on trade ${trade.id}`}>
          <button type="button" className={`btn ${mine === 'approve' ? '' : 'ghost'}`} disabled={said.busy} aria-pressed={mine === 'approve'} onClick={() => void vote(trade.id, 'approve')}>{mine === 'approve' ? 'Approve (your vote)' : 'Approve'}</button>
          <button type="button" className={`btn ${mine === 'veto' ? '' : 'ghost'}`} disabled={said.busy} aria-pressed={mine === 'veto'} onClick={() => void vote(trade.id, 'veto')}>{mine === 'veto' ? 'Veto (your vote)' : 'Veto'}</button>
        </div>
      )}
      {sitsOut && <span className="muted tcard-acts-note">Your team is in this trade, so you can’t vote on it.</span>}
      {forcing && (
        <div className="tcard-acts-group tcard-acts-force" role="group" aria-label={`Force trade ${trade.id}`}>
          <button type="button" className="btn ghost" disabled={said.busy} onClick={() => setAsking('approve')}>Force approve</button>
          <button type="button" className="btn ghost" disabled={said.busy} onClick={() => setAsking('veto')}>Force deny</button>
        </div>
      )}
      {forcing && asking && (
        <ForceDialog key={asking} id={trade.id} choice={asking} busy={said.busy} onCancel={() => setAsking(null)} onGo={reason => void force(trade.id, asking, reason)} />
      )}
      <SendNote said={said} />
    </div>
  )
}
