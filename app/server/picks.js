// The pick ledger's rules: who holds each draft pick, and what the Admin page may do to it (/api/picks,
// app/functions/api/picks.js). No network here: the function reads the ledger, hands it in and saves what comes back.
//
// The ledger is one document in the site's database (supabase/schema.sql, pick_ledger), which the Discord bot reads and
// writes too. This is the bot's bot/picks.py in JavaScript, where the document is described: import_rows, set,
// plan_transfer and transfer, rule for rule and word for word. Change a rule in both; picks.cases.json, the same file in
// both repos, holds them to the same answers.
//
// One thing the bot knows and the site doesn't: which trades are approved and still waiting on Madden. The site doesn't
// ask, so it never needs the bot. It is safe without: a pick moves only from the team that holds it now, so a trade the
// ledger already took can't be recorded twice; the bot never forces an approved trade's pick away from the team it's
// with; and after an import the bot puts approved trades back in by itself within 5 minutes. When a change touches a
// pick a trade moved or is waiting for, the answer names that trade (tradeNote).
import { MAX_TRANSFER, MAX_TRANSFER_REASON as MAX_REASON } from './league.js'

const ROUNDS = 7, PER_ROUND = 32, MAX_ERRORS = 12
export const MANUAL = 'manual transfer'
export const NO_LEDGER = "There's no pick ledger yet. Import the picks from Madden first (Admin → Draft picks)."

/** Something the admin can fix; the message says what. */
export class PickError extends Error {}

const low = x => String(x ?? '').trim().toLowerCase()
const same = (a, b) => low(a) === low(b)
/** Text cut to n characters as Python counts them (an emoji is one). */
const cut = (s, n) => Array.from(s).slice(0, n).join('')
const len = s => Array.from(s).length
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export const pickKey = (year, rnd, orig) => `${year}-${rnd}-${orig}`

/** "2029-7-Broncos" -> { year, rnd, orig }, or null when it isn't a pick key. */
export function parseKey(key) {
  const m = /^(\d{4})-([1-9])-(.+)$/.exec(String(key ?? '').trim())
  return m ? { year: Number(m[1]), rnd: Number(m[2]), orig: m[3].trim() } : null
}
/** The team's name as the league spells it, matched without case; null when it isn't one. */
const canon = (name, teams) => (low(name) ? teams.find(t => same(t, name)) ?? null : null)
/** A pick key as the ledger spells it; null when it isn't a pick key or its team isn't one of `teams`. */
export function canonKey(key, teams) {
  const p = parseKey(key), team = p && canon(p.orig, teams)
  return team ? pickKey(p.year, p.rnd, team) : null
}
const whole = v => {
  if (typeof v === 'string' ? !/^\s*[+-]?\d+(\.\d*)?\s*$/.test(v) : typeof v !== 'number') return null
  return Number.isInteger(Number(v)) ? Number(v) : null
}
const short = problems => problems.slice(0, MAX_ERRORS).map(p => `- ${p}`).join('\n')
  + (problems.length > MAX_ERRORS ? `\n- ...and ${problems.length - MAX_ERRORS} more` : '')

/** trade.json's owner of every pick it lists, by ledger key: who holds a pick of a draft the ledger doesn't cover.
 *  null without trade.json. */
export function seedOwners(sitePicks, teams) {
  if (!sitePicks) return null
  const out = {}
  for (const p of sitePicks) {
    const key = canonKey(pickKey(p.year, p.rnd, p.orig), teams)
    if (key) out[key] = String(p.owner || parseKey(key).orig)
  }
  return out
}

// ---------- who holds a pick ----------
const holder = (doc, key) => doc?.picks?.[key]?.owner || parseKey(key).orig
const yearsOf = doc => (doc?.years || []).map(Number)
/** The whole rule: its entry's owner, else its original team in a draft the ledger covers, else `elsewhere`. */
const holderIn = (doc, key, elsewhere) =>
  (!doc.picks?.[key] && !yearsOf(doc).includes(parseKey(key).year) ? String(elsewhere) : holder(doc, key))

const entryOf = (picks, key, owner) => {
  const { year, rnd, orig } = parseKey(key)
  picks[key] ??= { year, rnd, orig, owner: owner || orig, confirmed: false, moves: [] }
  picks[key].moves ??= []
  return picks[key]
}
const equal = (a, b) => { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every(x => a[x] === b[x]) }
/** Whether a ledger already has each of these moves ({key: move}): a save whose answer was lost did land. */
const hasMoves = made => doc => Object.entries(made).every(([k, m]) => (doc?.picks?.[k]?.moves || []).some(x => equal(m, x)))

// Each change takes the ledger (null: none yet), leaves it alone, and answers
//   { result, doc: the ledger to save (null: nothing to change), landed: doc => is this very change in it already }
// `now` is unix seconds, `by` the name kept with each move. A PickError says why it can't be done.

/** An admin gives one pick to `owner` by hand. result: { key, from, to, changed }. */
export function setPick(ledger, { key: typed, owner, reason, by, teams, now }) {
  const p = parseKey(typed)
  if (!p) throw new PickError(`\`${typed}\` isn't a pick. A pick looks like 2029-7-Broncos (year, round, original team).`)
  if (p.rnd > ROUNDS) throw new PickError(`There's no round ${p.rnd}: rounds are 1 to ${ROUNDS}.`)
  const orig = canon(p.orig, teams), to = canon(owner, teams)
  if (!orig) throw new PickError(`\`${p.orig}\` isn't a team I know.`)
  if (!to) throw new PickError(`\`${owner}\` isn't a team I know.`)
  const why = String(reason ?? '').trim()
  if (!why) throw new PickError("Say why the pick is moving (it's kept with the pick's history).")
  if (!ledger) throw new PickError(NO_LEDGER)
  const key = pickKey(p.year, p.rnd, orig), years = yearsOf(ledger)
  if (years.length && !years.includes(p.year)) throw new PickError(`The ledger covers the ${years.join(', ')} drafts, not ${p.year}.`)
  const from = holder(ledger, key)
  if (same(from, to)) return { result: { key, from, to, changed: false }, doc: null, landed: null }
  const doc = structuredClone(ledger)
  const entry = entryOf(doc.picks ??= {}, key)
  const move = { at: now, from, to, by, why: cut(why, MAX_REASON) }
  Object.assign(entry, { owner: to, confirmed: true })
  entry.moves.push(move)
  return { result: { key, from, to, changed: true }, doc, landed: hasMoves({ [key]: move }) }
}

const recorded = (entry, move, reason) => {
  const last = entry?.moves?.at(-1) || {}
  return !!entry && same(entry.owner, move.to) && last.source === MANUAL && same(last.from, move.from) && same(last.to, move.to) && last.why === reason
}

function planTransfer(doc, { teamA, teamB, aSends, bSends, reason, teams, seed }) {
  if (!reason) throw new PickError("Say why the picks are moving (it's kept with each pick's history).")
  if (len(reason) > MAX_REASON) throw new PickError(`Keep the reason to ${MAX_REASON} characters.`)
  if (!doc) throw new PickError(NO_LEDGER)
  const a = canon(teamA, teams), b = canon(teamB, teams)
  if (!a) throw new PickError(`\`${teamA}\` isn't a team I know.`)
  if (!b) throw new PickError(`\`${teamB}\` isn't a team I know.`)
  if (a === b) throw new PickError('A transfer is between two different teams.')
  const moves = []
  for (const [from, to, keys] of [[a, b, aSends], [b, a, bSends]]) {
    for (const typed of keys || []) {
      const key = canonKey(typed, teams)
      if (!key) throw new PickError(`\`${typed}\` isn't a pick. A pick looks like 2029-7-Broncos (year, round, original team).`)
      if (parseKey(key).rnd > ROUNDS) throw new PickError(`There's no round ${parseKey(key).rnd}: rounds are 1 to ${ROUNDS}.`)
      if (moves.some(m => m.key === key)) throw new PickError(`${key} is listed twice.`)
      moves.push({ key, from, to })
    }
  }
  if (!moves.length || moves.length > MAX_TRANSFER) throw new PickError(`A transfer moves 1 to ${MAX_TRANSFER} picks; this one has ${moves.length}.`)
  const entries = doc.picks || {}
  if (moves.every(m => recorded(entries[m.key], m, reason))) return { teams: [a, b], moves, done: true }
  const years = yearsOf(doc).sort((x, y) => x - y), wrong = []
  for (const m of moves) {
    const { year } = parseKey(m.key)
    if (!entries[m.key] && !years.includes(year)) {
      // not listed, and a draft the ledger doesn't cover: trade.json's owner. Without trade.json the sending team is
      // taken at its word, up to the draft after the last.
      if (seed && !seed[m.key]) { wrong.push(`${m.key} isn't a pick in the ledger or on the website.`); continue }
      if (!seed && years.length && !(years[0] <= year && year <= years.at(-1) + 1)) { wrong.push(`${m.key}: the ledger covers the ${years.join(', ')} drafts.`); continue }
    }
    const now = holderIn(doc, m.key, seed?.[m.key] || m.from)
    if (!same(now, m.from)) wrong.push(`${m.key} is with the ${now}, not the ${m.from}.`)
  }
  if (wrong.length) throw new PickError(`Nothing moved:\n${short(wrong)}`)
  return { teams: [a, b], moves, done: false }
}

/** A trade made in another bot: every pick both ways, or none. result: { teams, moves, done, changed }. */
export function transfer(ledger, { teamA, teamB, aSends, bSends, reason, by, byId, teams, seed, now }) {
  const why = String(reason ?? '').trim()
  const plan = planTransfer(ledger, { teamA, teamB, aSends, bSends, reason: why, teams, seed })
  if (plan.done) return { result: { ...plan, changed: false }, doc: null, landed: null }
  const doc = structuredClone(ledger), made = {}
  doc.picks ??= {}
  for (const m of plan.moves) {
    const entry = entryOf(doc.picks, m.key, m.from)
    made[m.key] = { at: now, from: m.from, to: m.to, by, ...(byId ? { by_id: String(byId) } : {}), why, source: MANUAL }
    Object.assign(entry, { owner: m.to, confirmed: true })
    entry.moves.push(made[m.key])
  }
  return { result: { ...plan, changed: true }, doc, landed: hasMoves(made) }
}

/** Read and check an import without changing anything: { clean, years, problems }. picks.py check_rows has the rules. */
export function checkRows(rows, teams, wanted) {
  if (!Array.isArray(rows) || !rows.length) return { clean: [], years: [], problems: ['There are no picks in the file.'] }
  if (rows.length > teams.length * ROUNDS * 3 + 50) return { clean: [], years: [], problems: [`That's ${rows.length} rows: more than three drafts' worth of picks.`] }
  const clean = [], problems = []
  rows.forEach((r, i) => {
    const row = i + 1, where = `Row ${row}`
    if (!r || typeof r !== 'object' || Array.isArray(r)) { problems.push(`${where} isn't a pick.`); return }
    const typed = r.round ?? r.rnd, none = r.pick === null || r.pick === undefined || r.pick === ''
    const year = whole(r.year), rnd = whole(typed), pick = none ? null : whole(r.pick)
    const orig = canon(r.orig, teams), owner = canon(r.owner, teams)
    if (year === null || year < 2000 || year > 2200) problems.push(`${where}: \`${r.year}\` isn't a draft year.`)
    else if (rnd === null || rnd < 1 || rnd > ROUNDS) problems.push(`${where}: \`${typed}\` isn't a round (1 to ${ROUNDS}).`)
    else if (!orig) problems.push(`${where}: \`${r.orig}\` isn't a team I know (the pick's original team).`)
    else if (!owner) problems.push(`${where}: \`${r.owner}\` isn't a team I know (who holds the pick).`)
    else if (!none && (pick === null || pick < PER_ROUND * (rnd - 1) + 1 || pick > PER_ROUND * rnd)) {
      problems.push(`${where}: pick ${r.pick} isn't in round ${rnd} (picks ${PER_ROUND * (rnd - 1) + 1}-${PER_ROUND * rnd}).`)
    } else clean.push({ year, rnd, orig, owner, pick, row })
  })
  if (!clean.length) return { clean: [], years: [], problems }
  const start = Math.min(...clean.map(r => r.year))
  const years = wanted?.length ? wanted.map(Number) : [start, start + 1, start + 2]
  const seen = new Map(), overall = new Map(), slotOf = new Map(), teamAt = new Map()
  const into = (map, key, first, second, value) => { if (!map.has(key)) map.set(key, { first, second, values: new Set() }); map.get(key).values.add(value) }
  for (const r of clean) {
    if (!years.includes(r.year)) problems.push(`Row ${r.row}: the ${r.year} draft isn't one of ${years.join(', ')}.`)
    const k = pickKey(r.year, r.rnd, r.orig)
    if (seen.has(k)) problems.push(`Row ${r.row}: the ${r.year} round ${r.rnd} pick of the ${r.orig} is also row ${seen.get(k)}.`)
    else seen.set(k, r.row)
    if (r.pick !== null) {
      const k2 = `${r.year} ${r.pick}`, slot = r.pick - PER_ROUND * (r.rnd - 1)
      if (overall.has(k2)) problems.push(`Row ${r.row}: ${r.year} pick ${r.pick} is also row ${overall.get(k2)}.`)
      else overall.set(k2, r.row)
      into(slotOf, `${r.year} ${r.orig}`, r.year, r.orig, slot)
      into(teamAt, `${r.year} ${slot}`, r.year, slot, r.orig)
    }
  }
  const sorted = map => [...map.values()].sort((a, b) => order(a.first, b.first) || order(a.second, b.second))
  for (const { first: year, second: team, values } of sorted(slotOf)) {
    if (values.size > 1) problems.push(`The ${team}' ${year} picks don't agree on where they pick: slots ${[...values].sort(order).join(', ')}.`)
  }
  for (const { first: year, second: slot, values } of sorted(teamAt)) {
    if (values.size > 1) problems.push(`In ${year}, slot ${slot} of every round is claimed by more than one team: ${[...values].sort(order).join(', ')}.`)
  }
  const missing = teams.flatMap(t => Array.from({ length: ROUNDS }, (_, i) => i + 1).filter(rd => !seen.has(pickKey(years[0], rd, t))).map(rd => `${t} round ${rd}`))
  if (missing.length) {
    problems.push(`The ${years[0]} draft must be complete, and ${missing.length} of its picks aren't in the file: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', ...' : ''}.`)
  }
  return { clean, years, problems }
}

/** Load who holds the picks Madden's screens show. Only the picks in the file change; everything else, in any year, is
 *  left exactly as it is. The trades the ledger had taken are forgotten, so the bot gives it the approved ones again.
 *  result: the bot's report (picks.py import_rows), with every trade's move the file contradicts under `overrides`. */
export function importRows(ledger, { rows, years: wanted, by, teams, now }) {
  if (teams.length < 2) throw new PickError("I don't have the league's team list yet (no Neon upload), so I can't check the picks.")
  const { clean, years, problems } = checkRows(rows, teams, wanted)
  if (problems.length) throw new PickError(`Nothing was imported. Fix these and try again:\n${short(problems)}`)
  const old = ledger || {}, oldPicks = old.picks || {}
  const picks = structuredClone(oldPicks)
  const oldYears = yearsOf(old), keptYears = oldYears.filter(y => !years.includes(y))
  const ledgerYears = [...new Set([...oldYears, ...years])].sort((a, b) => a - b)
  const listed = new Set(), changed = [], overrides = []
  for (const r of clean) {
    const key = pickKey(r.year, r.rnd, r.orig), prev = oldPicks[key] || {}
    listed.add(key)
    const before = holder(old, key)
    const moves = (prev.moves || []).map(m => ({ ...m, before_import: true }))
    if (!same(before, r.owner)) {
      const move = { at: now, from: before, to: r.owner, by, why: 'import from Madden' }
      const last = prev.moves?.at(-1), trade = String(last?.trade || '')
      if (trade && same(last.to, before)) {
        move.overrides = trade
        overrides.push({ key, from: before, to: r.owner, trade })
      }
      moves.push(move)
      changed.push({ key, from: before, to: r.owner })
    }
    picks[key] = { year: r.year, rnd: r.rnd, orig: r.orig, owner: r.owner, confirmed: true, moves, ...(r.pick !== null ? { madden_overall: r.pick } : {}) }
  }
  const doc = { version: Number(old.version || 0), imported_at: now, imported_by: by, years: ledgerYears, picks, trades: {} }
  if (old.archive && Object.keys(old.archive).length) doc.archive = structuredClone(old.archive)
  if (old.rolls?.length) doc.rolls = structuredClone(old.rolls)
  const names = [...teams].sort(order)
  const grid = years.flatMap(y => Array.from({ length: ROUNDS }, (_, i) => i + 1).flatMap(rd => names.map(t => pickKey(y, rd, t))))
  const unsure = grid.filter(k => !picks[k]?.confirmed)
  return {
    result: {
      years, rows: clean.length, changed, overrides, not_in_file: grid.filter(k => !listed.has(k)), kept_years: keptYears,
      kept: Object.keys(picks).filter(k => keptYears.includes(parseKey(k)?.year)).length, ledger_years: ledgerYears,
      confirmed: new Set(grid).size - unsure.length, not_confirmed: unsure,
    },
    doc, landed: there => there?.imported_at === now && there?.imported_by === by,
  }
}

// ---------- the Admin page's three actions ----------
/** Trades with a say in these picks, from the ledger alone: one that moved the pick last, or is waiting for it. */
function tradeNote(ledger, keys) {
  const ids = new Set()
  for (const key of keys) {
    const last = ledger?.picks?.[key]?.moves?.at(-1)
    if (last?.trade && !last.before_import) ids.add(String(last.trade))
    for (const [id, t] of Object.entries(ledger?.trades || {})) if ((t?.waiting || []).some(w => w?.key === key)) ids.add(id)
  }
  if (!ids.size) return ''
  const one = ids.size === 1
  return ` Trade ${[...ids].join(', ')} ${one ? 'has' : 'have'} a say in ${keys.length === 1 ? 'this pick' : 'these picks'}: if ${one ? 'it’s' : 'they’re'} approved but not made in Madden yet, check ${one ? 'it' : 'them'} in Discord, or the bot may move the pick for ${one ? 'it' : 'them'} again.`
}

const importedText = r => {
  let msg = `Imported ${r.rows} picks for the ${r.years.join(', ')} drafts: ${r.changed.length} changed hands; ${r.not_in_file.length} not in the file, left unchanged.`
  if (r.kept_years.length) {
    msg += ` The ${r.kept_years.join(', ')} draft${r.kept_years.length > 1 ? 's aren’t' : ' isn’t'} in the file: the ${plural(r.kept, 'pick')} listed there ${r.kept === 1 ? 'is' : 'are'} left as ${r.kept === 1 ? 'it was' : 'they were'}. The list now covers the ${r.ledger_years.join(', ')} drafts.`
  }
  if (r.overrides.length) {
    const shown = r.overrides.slice(0, 12).map(o => `${o.key} to the ${o.to} (overrides trade ${o.trade})`).join(', ')
    msg += ` The file gives ${plural(r.overrides.length, 'pick')} a trade had moved to another team: ${shown}${r.overrides.length > 12 ? `, and ${r.overrides.length - 12} more` : ''}.`
  }
  return `${msg} Approved trades still waiting on Madden get their picks back within about 5 minutes (the Discord bot does that).`
}
const movedText = r => {
  const [a, b] = r.teams
  if (!r.changed) return `That transfer between the ${a} and the ${b} is already recorded. Nothing changed.`
  const toB = r.moves.filter(m => m.to === b).map(m => m.key), toA = r.moves.filter(m => m.to === a).map(m => m.key)
  const [giver, getter, out, back] = toB.length ? [a, b, toB, toA] : [b, a, toA, toB]
  const lead = `Moved ${plural(out.length, 'pick')} from the ${giver} to the ${getter}`
  return back.length ? `${lead} and ${back.length} back: ${out.join(', ')} to the ${getter}; ${back.join(', ')} to the ${giver}.` : `${lead}: ${out.join(', ')}.`
}

/** Do one Admin action (its payload checked by league.js checkLeague) to the ledger. who: { by, byId, teams, sitePicks
 *  (trade.json's picks, or null), now }. Answers { message, what (the Activity line), doc, landed }: doc null when there
 *  is nothing to change. Throws a PickError when it can't be done; the ledger handed in is never touched. */
export function changePicks(action, payload, ledger, who) {
  if (action === 'picks.import') {
    const { result, doc, landed } = importRows(ledger, { ...who, rows: payload.rows, years: payload.years })
    return { message: importedText(result), doc, landed,
      what: `Draft picks: imported ${result.rows} for the ${result.years.join(', ')} drafts, ${result.changed.length} changed hands` }
  }
  if (action === 'picks.set') {
    const { result: r, doc, landed } = setPick(ledger, { ...who, ...payload })
    if (!r.changed) return { message: `The ${r.key} pick is already with the ${r.to}. Nothing changed.`, doc, landed, what: '' }
    return { message: `The ${r.key} pick moved from the ${r.from} to the ${r.to}.${tradeNote(ledger, [r.key])}`, doc, landed,
      what: `Draft picks: ${r.key} moved from the ${r.from} to the ${r.to} (${cut(payload.reason, MAX_REASON)})` }
  }
  const { result: r, doc, landed } = transfer(ledger, { ...who, teamA: payload.team_a, teamB: payload.team_b, aSends: payload.a_sends,
    bSends: payload.b_sends, reason: payload.reason, seed: seedOwners(who.sitePicks, who.teams) })
  const message = movedText(r) + (r.changed ? tradeNote(ledger, r.moves.map(m => m.key)) : '')
  return { message, doc, landed, what: `Draft picks: ${movedText(r)} (${payload.reason})` }
}

// ---------- what the pages get ----------
/** What pick_ledger_view answers (snake case, null before the first import), as the pages use it. */
export const picksView = v => (v ? { years: (v.years || []).map(Number), importedAt: v.imported_at ?? null, importedBy: v.imported_by ?? null,
  version: v.version ?? null, owners: v.owners || {}, unconfirmed: v.unconfirmed || [] } : null)

/** The same from the whole ledger, for the answer to a change. Its histories (Discord ids) stay out. `member`: signed in. */
export function ledgerView(doc, member) {
  if (!doc) return null
  const held = Object.entries(doc.picks || {}).filter(([, p]) => p?.owner)
  return picksView({ ...doc, imported_by: member ? doc.imported_by : null, owners: Object.fromEntries(held.map(([k, p]) => [k, String(p.owner)])),
    unconfirmed: held.filter(([, p]) => p.confirmed !== true).map(([k]) => k).sort(order) })
}
