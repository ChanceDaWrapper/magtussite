// Types for offers.js, so the site's demo backend (src/lib/live/demo.ts) can run the same rules as the server.
import type { OfferCard, OfferAction, OfferRequest, OfferSide } from '../src/lib/live/types'
import type { Viewer } from './trades'

/** The bot's own record of an offer (see the top of offers.js). */
export type OfferDoc = Record<string, unknown>

export const STATUSES: string[]
export const SHOW_DAYS: number
export const ACTIONS: OfferAction[]
export const NO_TEAM: string[]
export const MAX_REASON: number
export const RATE_LIMIT: number
export const RATE_MINUTES: number
export const MAX_MC: number
export const MAX_PIECES: number
export function offerView(doc: OfferDoc, me: Viewer, now?: number): OfferCard | null
export function offerList(docs: OfferDoc[], me: Viewer, now?: number): OfferCard[]
export function checkRequest(action: string, payload: unknown, me: { team: string | null }):
  { payload: Record<string, unknown>; error?: undefined } | { error: string; payload?: undefined }
export function requestView(row: Record<string, unknown> | null): OfferRequest | null
export function prefView(doc: Record<string, unknown> | null, now?: number): { dm: 'on' | 'off'; quietUntil: number | null }
export type { OfferSide }
