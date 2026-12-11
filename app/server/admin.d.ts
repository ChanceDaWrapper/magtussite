// Types for admin.js (the head honchos' dashboard), shared by the server function and the Admin page.
import type { Out } from './outs.js'

export type PendingTrade = { id: string; teams: string[]; approve: number; veto: number; needed: number | null; committee: number | null; submitted_at: number | null }
export type AdminView = {
  league: { pending: PendingTrade[]; liveOffers: number; outs: Out[] }
  bot: {
    published: number | null
    quiet: { team: string; weeks: number; since_week: number | null }[]
    inbox: { queue: number | null; oldest_new_at: number | null; last_done_at: number | null; failed_24h: number | null }
    bot: { started_at: number | null; week: { season: number | null; stage: string | null; week: number | null } | null; site_fetch_at: number | null }
    data: { built: string | null; abilities: boolean }
  }
}
export function pendingTrades(docs: unknown): PendingTrade[]
export function statusView(doc: unknown): AdminView['bot']
export function adminView(input: { trades: unknown; offers: unknown; outs: unknown; status: unknown }): AdminView
