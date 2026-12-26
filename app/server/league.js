// Who runs each team and who holds each draft pick, as the site shows them: the rules behind /api/league
// (app/functions/api/league.js). No network here: the function reads the bot's records and hands them in.
//
// Both come from the Discord bot's database, the one record of each (the bot's teams.py and picks.py). The site never
// writes them: the Admin page files a request (POST /api/league) and the bot does it, after checking in Discord that
// the member asking is an admin there. Checking the site permission below only spares a pointless request.
//
//   team.assign     {team, discord_id}                     members.manage
//   team.unassign   {team}                                 members.manage
//   picks.import    {rows: [{year, round, pick, orig, owner}], years?}   picks.manage
//   picks.set       {key: "2029-7-Broncos", owner, reason}               picks.manage
//   picks.transfer  {team_a, team_b, a_sends: [keys], b_sends: [keys], reason}   picks.manage
//                   (a pick trade made in another bot: every pick both ways at once)

export const LEAGUE_ACTIONS = ['team.assign', 'team.unassign', 'picks.import', 'picks.set', 'picks.transfer']
export const PERM_OF = { 'team.assign': 'members.manage', 'team.unassign': 'members.manage', 'picks.import': 'picks.manage', 'picks.set': 'picks.manage', 'picks.transfer': 'picks.manage' }
/** Settling 32 teams takes 32 requests, so the Admin page gets more room than offers (RATE_LIMIT in offers.js). */
export const LEAGUE_RATE_LIMIT = 60
export const LEAGUE_RATE_MINUTES = 10
/** Three drafts of 7 rounds for up to 32 teams. */
export const MAX_ROWS = 3 * 7 * 32
export const MAX_REASON = 300
/** picks.transfer: the most picks in one, and the reason's length (the bot's picks.py MAX_TRANSFER, MAX_REASON). */
export const MAX_TRANSFER = 20
export const MAX_TRANSFER_REASON = 200
export const KEY_RE = /^(\d{4})-([1-7])-([A-Za-z0-9 .'&-]{2,40})$/

const name = v => (typeof v === 'string' ? v.trim() : '')
const teamName = v => { const t = name(v); return t && t.length <= 40 && /^[A-Za-z0-9 .'&-]+$/.test(t) ? t : '' }
const int = v => (typeof v === 'number' && Number.isInteger(v) ? v : typeof v === 'string' && /^\d{1,4}$/.test(v.trim()) ? Number(v.trim()) : null)

/** Admins can do everything; others only what's ticked for them (the same rule as bot.js's can). */
const allowed = (me, perm) => !!me && (me.role === 'admin' || (me.perms || []).includes(perm))

/** A request from the Admin page, checked for shape only (the bot checks teams, the ledger and the member's roles):
 *  { payload } with only the fields the bot reads, or { error, status }. teams: the league's team names, when the
 *  caller has them; picks.transfer's teams and the teams in its pick keys are then checked against them. */
export function checkLeague(action, payload, me, teams) {
  if (!LEAGUE_ACTIONS.includes(action)) return { error: 'That isn’t something the Admin page can ask for.', status: 400 }
  if (!allowed(me, PERM_OF[action])) return { error: `You need the “${PERM_OF[action]}” permission for that.`, status: 403 }
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null
  if (!p) return { error: 'The request has nothing in it.', status: 400 }
  if (action === 'team.assign' || action === 'team.unassign') {
    const team = teamName(p.team)
    if (!team) return { error: 'Say which team.', status: 400 }
    if (action === 'team.unassign') return { payload: { team } }
    const did = name(String(p.discord_id ?? ''))
    if (!/^\d{17,20}$/.test(did)) return { error: 'A Discord id is 17 to 20 digits (right-click the member in Discord → Copy User ID).', status: 400 }
    return { payload: { team, discord_id: did } }
  }
  if (action === 'picks.set') {
    const key = name(p.key)
    if (!KEY_RE.test(key)) return { error: 'A pick looks like 2029-7-Broncos (year, round, original team).', status: 400 }
    const owner = teamName(p.owner)
    if (!owner) return { error: 'Say which team holds the pick now.', status: 400 }
    const reason = name(p.reason)
    if (!reason) return { error: 'Say why the pick is moving (it’s kept with the pick’s history).', status: 400 }
    if (reason.length > MAX_REASON) return { error: `Keep the reason under ${MAX_REASON} characters.`, status: 400 }
    return { payload: { key, owner, reason } }
  }
  if (action === 'picks.transfer') {
    const league = new Set((teams || []).map(t => String(t).toLowerCase()))
    const known = t => !league.size || league.has(t.toLowerCase())
    const team_a = teamName(p.team_a), team_b = teamName(p.team_b)
    if (!team_a || !team_b || !known(team_a) || !known(team_b)) return { error: 'Say which two teams made the trade.', status: 400 }
    if (team_a.toLowerCase() === team_b.toLowerCase()) return { error: 'A trade is between two different teams.', status: 400 }
    if (!Array.isArray(p.a_sends) || !Array.isArray(p.b_sends)) return { error: 'List the picks each team sends.', status: 400 }
    const a_sends = p.a_sends.map(name), b_sends = p.b_sends.map(name), keys = [...a_sends, ...b_sends]
    if (!keys.length || keys.length > MAX_TRANSFER) return { error: `A transfer moves 1 to ${MAX_TRANSFER} picks.`, status: 400 }
    if (!keys.every(k => { const m = KEY_RE.exec(k); return m && known(m[3]) })) return { error: 'A pick looks like 2029-7-Broncos (year, round, original team).', status: 400 }
    if (new Set(keys.map(k => k.toLowerCase())).size !== keys.length) return { error: 'List each pick once, on one side.', status: 400 }
    const reason = name(p.reason)
    if (!reason) return { error: 'Say why the picks are moving (it’s kept with each pick’s history).', status: 400 }
    if (reason.length > MAX_TRANSFER_REASON) return { error: `Keep the reason to ${MAX_TRANSFER_REASON} characters.`, status: 400 }
    return { payload: { team_a, team_b, a_sends, b_sends, reason } }
  }
  // picks.import
  if (!Array.isArray(p.rows) || !p.rows.length) return { error: 'There are no picks in the file.', status: 400 }
  if (p.rows.length > MAX_ROWS) return { error: `That’s ${p.rows.length} rows; three drafts are at most ${MAX_ROWS}.`, status: 400 }
  const rows = []
  for (const [i, r] of p.rows.entries()) {
    const year = int(r?.year), round = int(r?.round), pick = r?.pick === undefined || r?.pick === null || r?.pick === '' ? null : int(r.pick)
    const orig = teamName(r?.orig), owner = teamName(r?.owner)
    if (year === null || year < 2000 || year > 2100 || round === null || !orig || !owner || (r?.pick !== undefined && r?.pick !== null && r?.pick !== '' && pick === null)) {
      return { error: `Row ${i + 1} isn’t complete (it needs year, round, original team and owner).`, status: 400 }
    }
    rows.push(pick === null ? { year, round, orig, owner } : { year, round, pick, orig, owner })
  }
  const out = { rows }
  if (p.years !== undefined) {
    if (!Array.isArray(p.years) || p.years.length !== 3 || !p.years.every(y => int(y) !== null)) return { error: 'The draft years must be three years.', status: 400 }
    out.years = p.years.map(int)
  }
  return { payload: out }
}

/** What GET /api/league answers. ownerRows: {team: {discord_id, name}} (bot.js ownerRows); ledger: the bot's pick
 *  ledger or null. The owners' Discord ids only for a signed-in member; names for everyone (they're on the site's
 *  team pages already). Picks: {key: owner} for every pick the ledger has, plus which were confirmed by an import. */
export function leagueView(ownerRows, ledger, me) {
  const owners = {}
  for (const [team, o] of Object.entries(ownerRows || {})) {
    owners[team] = me ? { name: o.name || '', discord_id: String(o.discord_id) } : { name: o.name || '' }
  }
  let picks = null
  if (ledger && ledger.picks && typeof ledger.picks === 'object') {
    const held = {}, unconfirmed = []
    for (const [key, p] of Object.entries(ledger.picks)) {
      if (!p || !p.owner) continue
      held[key] = String(p.owner)
      if (!p.confirmed) unconfirmed.push(key)
    }
    picks = {
      years: (ledger.years || []).map(Number),
      importedAt: ledger.imported_at ?? null,
      importedBy: me ? ledger.imported_by ?? null : null,
      version: ledger.version ?? null,
      owners: held,
      unconfirmed,
    }
  }
  return { owners, picks }
}

/** The original team of each pick slot in a year, from trade.json: {slot: team}. A file row's original team is the
 *  team whose own pick sits at its slot (overall pick − 32 × (round − 1)). Only the first draft's slots are distinct
 *  in trade.json; later ones are all projected at 16, so this is for the first draft year. */
export function slotTeams(file, year) {
  const out = {}
  for (const p of file?.picks || []) if (p.year === year && p.rnd === 1) out[p.slot] = p.orig
  return out
}

const csvCells = line => {
  const cells = []; let cur = '', q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++ } else if (c === '"') q = false; else cur += c }
    else if (c === '"') q = true
    else if (c === ',') { cells.push(cur); cur = '' }
    else cur += c
  }
  cells.push(cur)
  return cells.map(x => x.trim())
}

/** The Admin page's pick file, read: one row per pick with owner_team, year, round, pick (overall) and from_abbr (the
 *  original team's abbreviation; blank for the owner's own pick). An `orig` column, when there is one, is used as is.
 *  abbr: {abbreviation: team}. Answers { rows, problems }: rows the bot's import takes, problems one line each. */
export function readPickFile(text, abbr) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim())
  if (!lines.length) return { rows: [], problems: ['The file is empty.'] }
  const head = csvCells(lines[0]).map(h => h.toLowerCase())
  const col = n => head.indexOf(n)
  const need = ['owner_team', 'year', 'round']
  const missing = need.filter(n => col(n) < 0)
  if (missing.length) return { rows: [], problems: [`The file has no ${missing.join(', ')} column (the first line names the columns).`] }
  const byAbbr = Object.fromEntries(Object.entries(abbr || {}).map(([k, v]) => [k.toUpperCase(), v]))
  const rows = [], problems = []
  lines.slice(1).forEach((line, i) => {
    const c = csvCells(line), at = `Line ${i + 2}`
    const owner = c[col('owner_team')] || ''
    const year = int(c[col('year')]), round = int(c[col('round')])
    const pickCell = col('pick') >= 0 ? c[col('pick')] : ''
    const pick = pickCell ? int(pickCell) : null
    let orig = col('orig') >= 0 ? c[col('orig')] : ''
    if (!orig) {
      const fa = col('from_abbr') >= 0 ? (c[col('from_abbr')] || '').toUpperCase() : ''
      orig = fa ? byAbbr[fa] || '' : owner
      if (fa && !orig) { problems.push(`${at}: ${fa} isn’t a team abbreviation I know.`); return }
    }
    if (!owner || year === null || round === null || (pickCell && pick === null)) { problems.push(`${at} isn’t complete.`); return }
    rows.push(pick === null ? { year, round, orig, owner } : { year, round, pick, orig, owner })
  })
  return { rows, problems }
}

/** What an import would change, against what the site shows now: [{key, from, to}], by year, round, team.
 *  current(key): who holds it now. Picks the file leaves out aren't listed (the import leaves them as they are). */
export function pickDiff(rows, current) {
  const out = []
  for (const r of rows) {
    const key = `${r.year}-${r.round}-${r.orig}`
    const now = current(key) ?? r.orig
    if (String(now).toLowerCase() !== String(r.owner).toLowerCase()) out.push({ key, from: now, to: r.owner })
  }
  return out.sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }))
}

/** A quick look at a file before it's sent: rows per year, and any pick listed twice or any overall pick used twice.
 *  The bot checks all of this again (and more: known teams, a complete first year), so this is only for the preview. */
export function pickSummary(rows) {
  const perYear = {}, seen = new Map(), slots = new Map(), twice = []
  for (const r of rows) {
    perYear[r.year] = (perYear[r.year] || 0) + 1
    const key = `${r.year}-${r.round}-${String(r.orig).toLowerCase()}`
    if (seen.has(key)) twice.push(`${r.year} round ${r.round} ${r.orig} is listed twice.`)
    seen.set(key, true)
    if (r.pick !== undefined) {
      const s = `${r.year}-${r.pick}`
      if (slots.has(s)) twice.push(`${r.year} pick ${r.pick} is listed twice (${slots.get(s)} and ${r.orig}).`)
      slots.set(s, r.orig)
      if (r.pick < 32 * (r.round - 1) + 1 || r.pick > 32 * r.round) twice.push(`${r.year} pick ${r.pick} isn’t in round ${r.round}.`)
    }
  }
  return { perYear, problems: twice }
}

/** trade.json with each pick's owner from the bot's pick ledger (leagueView's `picks`), the one record the bot trades
 *  from. Slots and values stay trade.json's. The bot's rule (trades.build_assets): a pick the ledger lists is that
 *  owner's; else, in a draft the ledger covers, its original team's; else (a draft it doesn't cover) trade.json's
 *  owner. The ledger lists a pick in a draft it doesn't cover once an approved trade has moved it. No ledger yet: the
 *  file as it is. */
export function applyLedger(file, ledger) {
  if (!file || !ledger || !ledger.owners) return file
  const years = new Set((ledger.years || []).map(Number))
  return {
    ...file,
    picks: (file.picks || []).map(p => {
      const listed = ledger.owners[`${p.year}-${p.rnd}-${p.orig}`]
      return { ...p, owner: listed ?? (years.has(Number(p.year)) ? p.orig : p.owner) }
    }),
  }
}
