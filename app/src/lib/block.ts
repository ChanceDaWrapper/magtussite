// The trade block, as the site reads it (functions/api/block.js; the rules are the bot's: bot/trade_block.py). Adding and
// removing are requests filed through lib/offers.ts (block.add, block.remove) that the bot checks and answers.
import { useEffect, useState } from 'react'
import { useAuth } from './live/auth'
import type { Backend, BlockList } from './live/types'
import { askSite, useLoad } from './trades'

let changedAt = 0
/** The block has just been changed by you: the next read skips the server's 30 seconds of cache. */
export const blockChanged = () => { changedAt = Date.now() }
const read = (backend: Backend | null): Promise<BlockList> => {
  const fresh = Date.now() - changedAt < 10000
  return backend ? backend.block(fresh) : askSite<BlockList>(`/api/block${fresh ? '?fresh=1' : ''}`)
}

/** The block, again every minute while the page is open. */
export function useBlock() {
  const { backend } = useAuth()
  return useLoad<BlockList>('block', () => read(backend), 60)
}

const known = new Map<string, { at: number; honcho: Promise<boolean> }>()

/** Is the signed-in member a head honcho (the trade override role)? null until known, false when signed out. Only decides
 *  what the menu and the Admin page show: /api/admin is what refuses everyone else. */
export function useHoncho(): boolean | null {
  const { backend, me, loading } = useAuth()
  const [honcho, setHoncho] = useState<boolean | null>(null)
  const key = me?.discordId ?? ''
  useEffect(() => {
    if (loading) return
    if (!backend || !key) { setHoncho(false); return }
    let alive = true
    const hit = known.get(key)
    const ask = hit && Date.now() - hit.at < 60000 ? hit.honcho : read(backend).then(b => !!b.me?.honcho).catch(() => false)
    if (!hit || ask !== hit.honcho) known.set(key, { at: Date.now(), honcho: ask })
    ask.then(v => { if (alive) setHoncho(v) })
    return () => { alive = false }
  }, [backend, key, loading])
  return honcho
}
