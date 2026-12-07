// What a wallet looks like on the site, worked out from what the bot wrote down. No network in here, so it can be
// checked on its own (app/server/wallet.test.mjs). The same rules as the bot's wallet.py:
//
//   - UnbelievaBoat holds the balance; it has no history. The bot writes down every MC move IT makes (a bet, a
//     payout, a trade) with the reason and the balance afterwards ("mc_tx" documents, filed under the member's id).
//   - MC that moved some other way (work, the shop, an admin) shows as ONE "outside the bot" line: the gap between
//     the last balance the bot saw and the balance now. The bot saves that line when the wallet is opened in
//     Discord. The site can't write, so it shows the same line without saving it.
//   - The history is only ever a record. Nothing decides money from it.

export const OUTSIDE = 'Outside the bot (work, shop, admin, UnbelievaBoat itself)'

/** A balance from UnbelievaBoat: a number, or null when it's unlimited (an admin's "Infinity") or unreadable. */
export function amount(value) {
  const x = typeof value === 'string' ? Number(value) : value
  return typeof x === 'number' && Number.isFinite(x) ? x : null
}
const unlimited = value => typeof value === 'string' ? /infinity/i.test(value) : value === Infinity || value === -Infinity

/** What kind of move a reason describes, for the filter and the totals. The bot's reasons:
 *  "GOTW bet: …", "GOTW bet changed: …", "GOTW bet removed: …", "GOTW won: …" (lost, push, void; "GOTW correction, …"),
 *  "Trade T12: A ↔ B", the outside line, and whatever comes later (awards, the shop). */
export function kindOf(reason) {
  const r = String(reason || '')
  if (r.startsWith('Outside the bot')) return 'outside'
  if (/^GOTW bet\b/i.test(r)) return 'bet'
  if (/^GOTW\b/i.test(r)) return 'payout'
  if (/^Trade\b/i.test(r)) return 'trade'
  if (/award/i.test(r)) return 'award'
  if (/shop|abilit/i.test(r)) return 'shop'
  return 'other'
}

/** One wallet. docs: the member's mc_tx documents, any order. live: UnbelievaBoat's answer for them ({cash, bank}),
 *  or null when it wasn't asked or didn't answer. now: unix seconds. */
export function walletView(docs, live, now) {
  const moves = (docs || []).filter(d => d && typeof d.delta === 'number')
    .map(d => ({ id: String(d.id), delta: d.delta, reason: String(d.reason || ''), balance: amount(d.balance), at: Number(d.at) || 0 }))
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const last = [...moves].reverse().find(m => m.balance !== null) || null

  let balance = null
  if (live) {
    const cash = amount(live.cash), bank = amount(live.bank)
    const endless = unlimited(live.cash) || unlimited(live.bank)
    balance = { cash, bank, total: endless || cash === null ? null : cash + (bank || 0), unlimited: endless, live: true, at: now }
    // MC that moved without the bot since its last note: shown, not saved.
    if (cash !== null && last && Math.round(cash - last.balance) !== 0) {
      moves.push({ id: 'outside-now', delta: Math.round(cash - last.balance), reason: OUTSIDE, balance: cash, at: now, unsaved: true })
    }
  } else if (last) {
    balance = { cash: last.balance, bank: null, total: last.balance, unlimited: false, live: false, at: last.at }
  }

  const shown = moves.filter(m => m.delta !== 0).reverse().map(m => ({ ...m, kind: kindOf(m.reason) }))
  const by = {}
  let earned = 0, spent = 0
  for (const m of shown) {
    const k = (by[m.kind] ||= { in: 0, out: 0, n: 0 })
    k.n++
    if (m.delta > 0) { earned += m.delta; k.in += m.delta } else { spent -= m.delta; k.out -= m.delta }
  }
  return { balance, moves: shown, totals: { earned, spent, net: earned - spent, by }, since: moves.length ? moves[0].at : null }
}

/** What the whole server holds, from UnbelievaBoat's leaderboard rows. Unlimited balances are left out and counted. */
export function circulation(rows) {
  const members = []
  let endless = 0
  for (const row of rows || []) {
    const id = String(row.user_id ?? '')
    if (!/^\d+$/.test(id)) continue
    if (unlimited(row.total) || unlimited(row.cash) || unlimited(row.bank)) { endless++; continue }
    const cash = amount(row.cash) ?? 0, bank = amount(row.bank) ?? 0
    const total = amount(row.total) ?? cash + bank
    members.push({ id, cash, bank, total })
  }
  members.sort((a, b) => b.total - a.total)
  members.forEach((m, i) => { m.rank = i + 1 })
  return { total: members.reduce((a, m) => a + m.total, 0), holders: members.filter(m => m.total > 0).length, unlimited: endless, members }
}

/** The same, when UnbelievaBoat isn't connected: the last balance the bot noted for each member it has ever paid or
 *  charged. Cash only, and only as fresh as each member's last move. */
export function circulationFromNotes(docs) {
  const last = new Map()
  for (const d of docs || []) {
    const bal = amount(d && d.balance), id = String((d && d.user_id) ?? '')
    if (bal === null || !/^\d+$/.test(id)) continue
    const seen = last.get(id)
    if (!seen || (Number(d.at) || 0) >= seen.at) last.set(id, { at: Number(d.at) || 0, bal })
  }
  return circulation([...last].map(([id, v]) => ({ user_id: id, cash: v.bal, bank: 0, total: v.bal })))
}

/** One member's slice of the server: { total, holders, held, share (0-1), rank }. */
export function slice(info, userId, held) {
  const row = info.members.find(m => m.id === String(userId))
  const mine = row ? row.total : (held ?? 0)
  return { total: info.total, holders: info.holders, held: mine, share: info.total > 0 ? mine / info.total : null, rank: row ? row.rank : null }
}
