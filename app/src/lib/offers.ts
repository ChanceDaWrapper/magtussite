// Trade offers, as the site draws them (pages/Offers.tsx, pages/TradeBuilder.tsx). The bot keeps the offers and is the
// only thing that changes them. The site reads them (app/functions/api/offers.js) and, to change one, files a request
// the bot picks up: sendRequest below files it and waits for the bot's answer. Names and values come from the site's own
// files, added up the same way as a trade card (lib/trades.ts: fillTrade).
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from './live/auth'
import { getBackend } from './live/backend'
import type { LeagueAction, OfferAction, OfferCard, OfferList, OfferPayload, OfferResult, OfferSide, OfferStatus, TradeCard } from './live/types'
import { tradeChanged, useLoad } from './trades'
import { mcValue } from '../../server/trades.js'
import { LEAGUE_ACTIONS as LEAGUE } from '../../server/league.js'

export const OFFER_STATUS: Record<OfferStatus, { label: string; tone: 'build' | 'vote' | 'good' | 'done' | 'bad' | 'off' }> = {
  live: { label: 'Live', tone: 'vote' },
  agreed: { label: 'Agreed', tone: 'good' },
  denied: { label: 'Denied', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'off' },
  expired: { label: 'Expired', tone: 'off' },
}

/** What a request asks for, for the message while it's being sent. */
export const BOT_SLOW = 'The bot didn’t answer in 30 seconds. It may be offline, or the site isn’t connected to it yet. Check again in a minute.'
const POLL_EVERY = 2000, GIVE_UP_AFTER = 30000

/** "5 hours", "40 minutes": how long until a time (unix seconds). */
export function until(at: number): string {
  const m = Math.round((at * 1000 - Date.now()) / 60000)
  if (m < 1) return 'less than a minute'
  return m >= 90 ? `${Math.round(m / 60)} hours` : `${m} minute${m === 1 ? '' : 's'}`
}

/** A deal as a trade card, so fillTrade can name and value it. `accepted`: who has approved (null: not shown). */
export function dealAsTrade(id: string, teams: [string, string], sides: Record<string, OfferSide>, accepted?: Record<string, boolean> | null, at?: OfferCard['at']): TradeCard {
  const side = (team: string) => {
    const s = sides[team] ?? { players: [], picks: [], mc: 0 }
    return { owner: true, accepted: accepted ? !!accepted[team] : null, players: s.players.map(id => ({ id })), picks: s.picks.map(key => ({ key })),
      mc: s.mc, mcValue: s.mc ? mcValue(s.mc) : 0, value: null }
  }
  return {
    id, n: 0, status: 'open', teams, sides: { [teams[0]]: side(teams[0]), [teams[1]]: side(teams[1]) }, frozen: false, votes: null,
    myVote: null, canVote: false, involved: false, viaOffer: false,
    at: { created: at?.created ?? null, submitted: null, decided: null, done: null, updated: at?.moved ?? null },
    history: null, expires: null, note: null, held: null, stuck: [], post: null,
  }
}
export const offerAsTrade = (o: OfferCard) => dealAsTrade(o.id, o.teams, o.sides, o.status === 'live' ? o.approved : null, o.at)

// Reading: one request is shared by everything on the page that asks for the same thing at about the same time (the
// menu's badge and the page itself), and after a change the next reads skip the server's few seconds of cache.
let changedAt = 0
const recent = new Map<string, { at: number; p: Promise<unknown> }>()
function once<T>(key: string, get: (fresh: boolean) => Promise<T>): Promise<T> {
  const hit = recent.get(key)
  if (hit && Date.now() - hit.at < 4000 && hit.at > changedAt) return hit.p as Promise<T>
  const p = get(Date.now() - changedAt < 10000)
  recent.set(key, { at: Date.now(), p })
  p.catch(() => recent.delete(key))
  return p
}

const NONE: OfferList = { offers: [] }

/** Your offers. Loaded again every 30 seconds while the page is visible, and only for someone signed in
 *  with a team (anyone else has none, and nothing is asked of the server). */
export function useOffers() {
  const { backend, me } = useAuth()
  const team = me?.team ?? null, who = me?.id ?? ''
  return useLoad<OfferList>(`offers:${who}:${team ?? ''}`, async () => (backend && team ? once(`${who}:list`, fresh => backend.offers(fresh)) : NONE), team ? 30 : 0)
}

/** One offer ("O7"), or nothing at all for `null`. Loaded again every 30 seconds while it's live. */
export function useOffer(id: string | null) {
  const { backend, me } = useAuth()
  const who = me?.id ?? ''
  const [live, setLive] = useState(false)
  const r = useLoad<OfferCard | null>(`offer:${id ?? ''}:${who}`, () => {
    if (!id) return Promise.resolve(null)
    return backend && me ? once(`${who}:${id}`, fresh => backend.offer(id, fresh)) : Promise.reject(new Error('Sign in with Discord to see your offers.'))
  }, live ? 30 : 0)
  const status = r.data?.status
  useEffect(() => { setLive(status === 'live') }, [status])
  return r
}

/** Ask the bot to do something and wait for its answer: files the request, then asks how it's going every 2 seconds for
 *  up to 30. Resolves with the bot's own message, or says the bot hasn't answered yet (the request stays filed and goes
 *  through when it's back). Never rejects: a problem comes back as { ok: false, message }. */
export async function sendRequest(action: OfferAction | LeagueAction, payload: OfferPayload): Promise<OfferResult> {
  const backend = await getBackend()
  if (!backend) return { ok: false, message: 'Sign in with Discord first.' }
  let id: string
  // The Admin page's requests about who runs a team go through /api/league; everything else through /api/offers. Both answer the same way.
  const league = (LEAGUE as string[]).includes(action)
  try { id = (league ? await backend.askLeague(action as LeagueAction, payload) : await backend.askOffers(action as OfferAction, payload)).request } catch (e) { return { ok: false, message: e instanceof Error ? e.message : String(e) } }
  changedAt = Date.now()
  const started = Date.now()
  for (;;) {
    try {
      const r = await backend.request(id)
      if (r.status === 'done' || r.status === 'failed') {
        changedAt = Date.now()
        return r.result ?? { ok: r.status === 'done', message: r.status === 'done' ? 'Done.' : 'The bot couldn’t do that.' }
      }
    } catch { /* a blip: keep asking until the time is up */ }
    if (Date.now() - started >= GIVE_UP_AFTER) return { ok: true, pending: true, message: BOT_SLOW }
    await new Promise(r => setTimeout(r, POLL_EVERY))
  }
}

export type Said = { busy: boolean; message: string | null; ok: boolean }

/** For a page's buttons: `send` shows "Sending…", then the bot's message (`said`), then calls `after` (reload the page, say). */
export function useSend(after?: (r: OfferResult) => void) {
  const [said, setSaid] = useState<Said>({ busy: false, message: null, ok: true })
  const last = useRef(after)
  useEffect(() => { last.current = after })
  const send = useCallback(async (action: OfferAction | LeagueAction, payload: OfferPayload) => {
    setSaid({ busy: true, message: 'Sending…', ok: true })
    const r = await sendRequest(action, payload)
    setSaid({ busy: false, message: r.message, ok: r.ok && !r.pending })      // no answer in time shows as a warning, not a success
    last.current?.(r)
    return r
  }, [])
  return { said, send }
}

/** The requests a committee member can file about a trade (the bar on its page, the buttons on the trades list), with the
 *  sending state (`said`) for the buttons that file them. `after` runs when the bot has answered, or the wait ran out
 *  (r.pending). A trade changed: the next read of the trades skips the server's few seconds of cache. */
export function useTradeAsk(after: (r: OfferResult) => void) {
  const { said, send } = useSend(r => { if (!r.pending) tradeChanged(); after(r) })
  return {
    said,
    vote: (id: string, vote: 'approve' | 'veto') => send('trade.vote', { trade_id: id, vote }),
    force: (id: string, choice: 'approve' | 'veto', reason: string) => send('trade.force', { trade_id: id, choice, ...(reason.trim() ? { reason: reason.trim() } : {}) }),
    cancel: (id: string) => send('trade.cancel', { trade_id: id }),
  }
}
