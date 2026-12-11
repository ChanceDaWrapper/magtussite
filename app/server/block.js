// The trade block, as the site shows it: players an owner is shopping, from the bot's "trade_block" documents (one per
// listing). The bot is the only writer and the only judge of who may list or remove (bot/trade_block.py); the site files
// block.add / block.remove through POST /api/offers (checkRequest in offers.js keeps the limits below). No network in here.
//
// The bot's document: { player_id, team, owner_discord_id, note, asking, added_at (unix seconds) }.
// What leaves the server: everything but owner_discord_id.

export const MAX_NOTE = 100
export const MAX_ASKING = 60
export const MAX_PER_TEAM = 10

const text = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

/** The listings, newest first. Anything that isn't a listing (no player or no team) is skipped. */
export function blockView(docs) {
  const rows = []
  for (const d of Array.isArray(docs) ? docs : []) {
    if (!d || typeof d !== 'object' || d.player_id === undefined || d.player_id === null || typeof d.team !== 'string' || !d.team) continue
    rows.push({ player_id: String(d.player_id), team: d.team, note: text(d.note, MAX_NOTE), asking: text(d.asking, MAX_ASKING), added_at: Number.isFinite(d.added_at) ? d.added_at : 0 })
  }
  return rows.sort((a, b) => b.added_at - a.added_at)
}

/** What the page needs to know about the viewer: their team (who may list) and whether a head honcho (who may remove any). */
export const blockMe = (me, roles) => ({ team: me && me.team ? String(me.team) : null, honcho: !!(roles && roles.override) })
