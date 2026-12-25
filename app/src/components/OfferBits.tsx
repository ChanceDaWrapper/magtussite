// Small pieces the offer pages share (pages/Offers.tsx, pages/TradeBuilder.tsx).
import type { ReactNode } from 'react'
import { useAuth } from '../lib/live/auth'
import type { OfferStatus } from '../lib/live/types'
import { OFFER_STATUS, type Said } from '../lib/offers'
import { Loading, PageHead } from './ui'

/** Offers are for signed-in members who own a team. Anyone else gets a short note instead of `children`, which is given
 *  the member's team. */
export function OwnerGate({ eyebrow, title, children }: { eyebrow: string; title: string; children: (team: string) => ReactNode }) {
  const { configured, loading, me, teamLoading, signIn } = useAuth()
  const head = <PageHead eyebrow={eyebrow} title={title} />
  if (!configured) return <div>{head}<div className="empty">Sign-in isn’t set up on this site yet.</div></div>
  if (loading || teamLoading) return <Loading />
  if (!me) return (
    <div>{head}
      <div className="crash"><h2 className="display">Sign in as a team owner</h2>
        <p className="muted">Trade offers are private between two owners. Sign in with the Discord account your team is linked to.</p>
        <div className="crash-actions"><button type="button" className="btn" onClick={signIn}>Sign in with Discord</button></div></div>
    </div>
  )
  if (!me.team) return (
    <div>{head}
      <div className="crash"><h2 className="display">Sign in as a team owner</h2>
        <p className="muted">Your account isn’t linked to a team yet, so there is nothing to trade with. A commissioner links your Discord account to your team on the Admin page.</p></div>
    </div>
  )
  return <>{children(me.team)}</>
}

export function OfferPill({ status }: { status: OfferStatus }) {
  return <span className={`pill tcard-st ${OFFER_STATUS[status].tone}`}>{OFFER_STATUS[status].label}</span>
}

/** What happened to the last thing you pressed: "Sending…", then the bot's own message. */
export function SendNote({ said }: { said: Said }) {
  if (!said.message) return null
  return <div className={`toff-note ${said.busy ? 'busy' : said.ok ? 'ok' : 'bad'}`} role="status" aria-live="polite">{said.message}</div>
}
