// node app/server/picks.test.mjs      Who holds each draft pick: the rules (picks.js) against the cases they share with
// the bot (Magtus Bot, bot/picks.py), and the /api/picks function: two people at once, a lost answer, who may do it.
// picks.cases.json is a byte-identical copy of the bot's tests/fixtures/picks_cases.json (its tests/test_picks_shared.py
// writes it). A stand-in for the database, and the site's own files read from public/: no real service is touched.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { picks } from '../functions/api/picks.js'
import { pickSummary, readPickFile } from './league.js'
import { PickError, importRows, ledgerView, seedOwners, setPick, transfer } from './picks.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)?.slice(0, 900)}`}`); if (!ok) failed++ }

// ---------- the shared cases ----------
const ownFile = fileURLToPath(new URL('./picks.cases.json', import.meta.url))
const botFile = process.env.MAGTUS_BOT_PICK_CASES || fileURLToPath(new URL('../../../../Misc/Magtus Bot/tests/fixtures/picks_cases.json', import.meta.url))
const lf = f => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
if (fs.existsSync(botFile)) check('picks.cases.json is identical to the bot’s picks_cases.json (line endings aside)', lf(ownFile) === lf(botFile))
else console.log(`SKIP  byte-identical check: the bot's file isn't at ${botFile} (set MAGTUS_BOT_PICK_CASES to its path)`)
const { now, teams: TEAMS3, ledgers, cases } = JSON.parse(fs.readFileSync(ownFile, 'utf8'))
const pristine = structuredClone(ledgers)
for (const c of cases) {
  const a = c.args, ledger = c.ledger ? ledgers[c.ledger] : null, base = { by: a.by, teams: TEAMS3, now }
  let got
  try {
    const r = c.do === 'import' ? importRows(ledger, { ...base, rows: a.rows, years: a.years })
      : c.do === 'set' ? setPick(ledger, { ...base, key: a.key, owner: a.owner, reason: a.reason })
        : transfer(ledger, { ...base, teamA: a.team_a, teamB: a.team_b, aSends: a.a_sends, bSends: a.b_sends, reason: a.reason, byId: a.by_id, seed: seedOwners(a.site_picks, TEAMS3) })
    got = { result: r.result, ledger: r.doc && { ...r.doc, version: (ledger?.version ?? 0) + 1 } }
    if (r.doc && (!r.landed(r.doc) || r.landed(ledger))) got = 'landed() is wrong'
  } catch (e) { got = e instanceof PickError ? { error: e.message } : `threw ${e.stack}` }
  check(`case ${c.name}`, isDeepStrictEqual(JSON.parse(JSON.stringify(got)), c.expect), got)
}
check('no change touched the ledger it was given', isDeepStrictEqual(ledgers, pristine))

// ---------- the real file, with the site's own team list ----------
const pub = p => new URL(`../public${p}`, import.meta.url)
const index = JSON.parse(fs.readFileSync(pub('/data/index.json'), 'utf8'))
const dir = index.seasons.find(s => s.season === index.current).dir
const league = JSON.parse(fs.readFileSync(pub(`/data/${dir}/league.json`), 'utf8'))
const NFL = league.teams.map(t => t.name)
const csv = new URL('../../data/manual/m27/s2/picks_import.csv', import.meta.url)
let real = null
if (fs.existsSync(csv)) {
  real = readPickFile(fs.readFileSync(csv, 'utf8'), Object.fromEntries(league.teams.map(t => [t.abbr, t.name])))
  const r = importRows(null, { rows: real.rows, by: 'x', teams: NFL, now })
  check(`the real import file (${real.rows.length} rows) passes: every row kept`, real.problems.length === 0 && pickSummary(real.rows).problems.length === 0 && r.result.rows === real.rows.length, real.problems)
} else console.log('SKIP  the real import file isn’t here')

// ---------- the function, over a stand-in for the database ----------
const ENV = { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_ANON_KEY: 'anon' }
const MIKE = '123456789012345678'
const people = { admin: { id: 'a', discord_id: MIKE, username: 'Mike', role: 'admin', perms: [] }, picks: { id: 'b', discord_id: null, username: 'Pam', role: 'member', perms: ['picks.manage'] },
  fan: { id: 'c', discord_id: '223456789012345678', username: 'Al', role: 'member', perms: ['members.manage'] } }
const allowed = m => !!m && (m.role === 'admin' || m.perms.includes('picks.manage'))
/** supabase/schema.sql's functions in a few lines. `before(fn, n)` runs just before the nth call of a function and may
 *  answer for it; `after` runs once it's done and may lose the answer. */
function database(row = null, { before, after } = {}) {
  const db = { row, calls: [], activity: [], files: [] }
  const answer = (fn, m, a) => {
    if (fn === 'sync_me') return m ? Response.json(m) : new Response('{}', { status: 401 })
    if (fn === 'pick_ledger_view') return Response.json(db.row && (v => ({ years: v.years, imported_at: v.importedAt, imported_by: v.importedBy, version: db.row.version, owners: v.owners, unconfirmed: v.unconfirmed }))(ledgerView(db.row.data, !!m)))
    if (!allowed(m)) return Response.json({ code: '42501', message: 'You are not allowed to change draft picks' }, { status: 403 })
    if (fn === 'pick_ledger_full') return Response.json(db.row)
    if ((db.row?.version ?? 0) !== a.p_expected) return Response.json({ ok: false, conflict: true, version: db.row?.version ?? null })
    db.row = { version: a.p_expected + 1, data: { ...a.p_data, version: a.p_expected + 1 } }
    db.activity.push(a.p_what)
    return Response.json({ ok: true, version: db.row.version })
  }
  db.io = {
    now: () => now, pause: async () => {},
    file: async path => { db.files.push(path); return new Response(fs.readFileSync(pub(path))) },
    fetch: async (url, init) => {
      const fn = url.split('/rpc/')[1], auth = init.headers.Authorization
      db.calls.push([fn, auth ?? null, init.headers.apikey])
      const n = db.calls.filter(c => c[0] === fn).length
      const early = before?.(fn, n, db)
      if (early) return early
      const token = auth?.slice(7)
      if (token === 'expired') return Response.json({ message: 'JWT expired' }, { status: 401 })
      const r = answer(fn, people[token], JSON.parse(init.body))
      after?.(fn, n, db)
      return r
    },
  }
  db.count = fn => db.calls.filter(c => c[0] === fn).length
  return db
}
const ask = async (db, token, body) => {
  const headers = token ? { Authorization: `Bearer ${token}` } : {}
  const r = await picks(new Request('https://site.test/api/picks', body ? { method: 'POST', headers, body: JSON.stringify(body) } : { headers }), ENV, db.io)
  return { status: r.status, cache: r.headers.get('cache-control'), body: await r.json() }
}
const error = console.error
console.error = () => {}                              // the refusals below are logged on purpose
const drop = () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }) }

const full = NFL.flatMap(t => [1, 2, 3, 4, 5, 6, 7].map(round => ({ year: 2029, round, orig: t, owner: t })))
const started = () => ({ version: 1, data: { ...importRows(null, { rows: full, by: 'Mike (website)', teams: NFL, now: 5 }).doc, version: 1 } })
const set = (key, owner) => ({ action: 'picks.set', payload: { key, owner, reason: 'fixing it' } })

let db = database()
let r = await ask(db, null)
check('GET before the first import: picks null, no sign-in, never cached, only the database asked', r.status === 200 && r.body.picks === null && r.cache === 'no-store' && db.calls.length === 1 && db.calls[0].join() === 'pick_ledger_view,,anon', [r, db.calls])
r = await ask(db, 'admin', { action: 'picks.import', payload: { rows: real?.rows ?? full } })
check('POST the first import: done at once, with the list as it is now', r.status === 200 && r.body.ok && /^Imported \d+ picks/.test(r.body.message) && r.body.picks.version === 1 && r.body.picks.importedBy === 'Mike (website)' && db.row.version === 1, r)
check('…one line for the Activity tab', db.activity.length === 1 && /^Draft picks: imported/.test(db.activity[0]), db.activity)
check('…only this season’s own files were read, and not trade.json', db.files.join() === `/data/index.json,/data/${dir}/league.json`, db.files)

db = database(started())
r = await ask(db, 'picks', set('2029-7-broncos', 'patriots'))
check('POST a set by a member with the permission (no Discord id needed), as that member', r.body.ok && r.body.picks.owners['2029-7-Broncos'] === 'Patriots' && r.body.picks.version === 2 && db.calls.every(c => c[1] === 'Bearer picks'), r)
r = await ask(db, null)
check('GET signed out: who holds each pick, not who imported it, no Discord ids', r.body.picks.owners['2029-7-Broncos'] === 'Patriots' && r.body.picks.importedBy === null && !JSON.stringify(r.body).includes(MIKE), r.body.picks.importedBy)
r = await ask(db, 'expired')
check('GET with an expired sign-in: what a visitor sees', r.status === 200 && r.body.picks.version === 2 && r.body.picks.importedBy === null, r.status)
r = await ask(db, 'admin', set('2029-7-Broncos', 'Patriots'))
check('POST a set that changes nothing: says so, saves nothing', r.body.ok && /Nothing changed/.test(r.body.message) && db.row.version === 2, r)
r = await ask(db, 'admin', { action: 'picks.transfer', payload: { team_a: 'Patriots', team_b: 'Bears', a_sends: ['2029-7-Broncos'], b_sends: ['2029-1-Bears'], reason: 'Neon' } })
check('POST a transfer both ways', r.body.ok && r.body.message === 'Moved 1 pick from the Patriots to the Bears and 1 back: 2029-7-Broncos to the Bears; 2029-1-Bears to the Patriots.' && r.body.picks.owners['2029-1-Bears'] === 'Patriots', r)
check('…kept with who did it', db.row.data.picks['2029-1-Bears'].moves.at(-1).by_id === MIKE)
r = await ask(db, 'admin', { action: 'picks.transfer', payload: { team_a: 'Patriots', team_b: 'Jets', a_sends: ['2029-7-Broncos'], b_sends: [], reason: 'x' } })
check('POST a transfer of a pick someone else has: refused in words, nothing saved, the list still sent', r.status === 200 && !r.body.ok && /is with the Bears, not the Patriots/.test(r.body.message) && r.body.picks.version === 3 && db.row.version === 3, r)
r = await ask(db, 'admin', { action: 'picks.transfer', payload: { team_a: 'Patriots', team_b: 'Rams2', a_sends: ['2029-7-Broncos'], b_sends: [], reason: 'x' } })
check('POST a team that isn’t in the league: refused', r.status === 400, r)

// who may
for (const [who, status] of [[null, 401], ['expired', 401], ['fan', 403]]) {
  db = database(started())
  r = await ask(db, who, set('2029-7-Broncos', 'Patriots'))
  check(`POST by ${who ?? 'a visitor'}: refused (${status}), the ledger never read`, r.status === status && db.count('pick_ledger_full') === 0 && db.row.version === 1, r)
}
db = database(started(), { before: fn => { if (fn === 'pick_ledger_save') people.picks.perms = [] } })
r = await ask(db, 'picks', set('2029-7-Broncos', 'Patriots'))
people.picks.perms = ['picks.manage']
check('POST by someone whose permission was just taken away: the database refuses it', r.status === 403 && db.row.version === 1, r)
r = await ask(database(started()), 'admin', { action: 'team.assign', payload: { team: 'Bears', discord_id: MIKE } })
check('POST about a team: not here', r.status === 400, r)

// two at once
const other = db => { db.row = { version: db.row.version + 1, data: { ...setPick(db.row.data, { key: '2029-1-Jets', owner: 'Bears', reason: 'the other one', by: 'Bot', teams: NFL, now }).doc } } }
db = database(started(), { before: (fn, n, d) => { if (fn === 'pick_ledger_save' && n === 1) other(d) } })
r = await ask(db, 'admin', set('2029-7-Broncos', 'Patriots'))
check('someone else saves in between: redone on top, both changes stand', r.body.ok && db.row.version === 3 && db.row.data.picks['2029-1-Jets'].owner === 'Bears' && db.row.data.picks['2029-7-Broncos'].owner === 'Patriots' && r.body.picks.owners['2029-1-Jets'] === 'Bears', r)
db = database(started(), { before: (fn, n, d) => { if (fn === 'pick_ledger_save' && n === 1) other(d) } })
r = await ask(db, 'admin', { action: 'picks.transfer', payload: { team_a: 'Jets', team_b: 'Lions', a_sends: ['2029-1-Jets', '2029-2-Jets'], b_sends: [], reason: 'x' } })
check('…and what they moved is checked again: refused whole', !r.body.ok && /2029-1-Jets is with the Bears/.test(r.body.message) && db.row.version === 2, r)
db = database(null, { before: (fn, n, d) => { if (fn === 'pick_ledger_save' && n === 1) d.row = started() } })
r = await ask(db, 'admin', { action: 'picks.import', payload: { rows: full } })
check('two first imports at once: the second goes on top of the first', r.body.ok && db.row.version === 2, r)
db = database(started(), { before: fn => (fn === 'pick_ledger_save' ? Response.json({ ok: false, conflict: true, version: 9 }) : null) })
r = await ask(db, 'admin', set('2029-7-Broncos', 'Patriots'))
check('it never settles: gives up after a few tries and says nothing was saved', r.status === 409 && /nothing was saved/.test(r.body.message) && db.count('pick_ledger_save') === 6 && db.row.version === 1, r)

// lost answers
db = database(started(), { after: (fn, n) => { if (fn === 'pick_ledger_save' && n === 1) drop() } })
r = await ask(db, 'admin', set('2029-7-Broncos', 'Patriots'))
check('saved, but the answer was lost: found, not done twice', r.body.ok && /moved from the Broncos to the Patriots/.test(r.body.message) && db.count('pick_ledger_save') === 1 && db.row.version === 2 && db.activity.length === 1, r)
db = database(started(), { after: (fn, n, d) => { if (fn === 'pick_ledger_save' && n === 1) { d.row = { version: 3, data: setPick(d.row.data, { key: '2029-7-Broncos', owner: 'Bears', reason: 'after', by: 'Bot', teams: NFL, now }).doc }; drop() } } })
r = await ask(db, 'admin', set('2029-7-Broncos', 'Patriots'))
check('…and somebody moved the pick on since: still found, not moved back', r.body.ok && db.count('pick_ledger_save') === 1 && db.row.data.picks['2029-7-Broncos'].owner === 'Bears' && r.body.picks.owners['2029-7-Broncos'] === 'Bears', r)
db = database(started(), { before: (fn, n) => { if (fn === 'pick_ledger_save' && n === 1) drop() } })
r = await ask(db, 'admin', set('2029-7-Broncos', 'Patriots'))
check('the save never arrived: made on the second try, once', r.body.ok && db.row.version === 2 && db.row.data.picks['2029-7-Broncos'].moves.length === 1, r)
db = database(started(), { before: (fn, n) => { if (fn === 'pick_ledger_full' && n > 1) drop() }, after: fn => { if (fn === 'pick_ledger_save') drop() } })
r = await ask(db, 'admin', set('2029-7-Broncos', 'Patriots'))
check('…and the database stays away: says it can’t tell, never “not saved”', r.status === 502 && /can’t tell/.test(r.body.message), r)

// not there
r = await ask(database(started(), { before: fn => { if (fn === 'pick_ledger_view') drop() } }), null)
check('GET with the database down: an error, never “not imported yet”', r.status === 502 && !('picks' in r.body), r)
r = await ask(database(null, { before: fn => (fn === 'pick_ledger_view' ? Response.json({ code: 'PGRST202', message: 'no function' }, { status: 404 }) : null) }), null)
check('GET before the schema is run: says to run it', r.status === 503 && r.body.setup && /schema\.sql/.test(r.body.message), r)
db = database(started()); db.io.file = async () => new Response('<!doctype html>')
r = await ask(db, 'admin', set('2029-7-Broncos', 'Patriots'))
check('POST without the league’s team list: nothing changed', r.status === 502 && db.row.version === 1, r)
r = await picks(new Request('https://site.test/api/picks'), {}, db.io)
check('no Supabase settings: says so', r.status === 503)
console.error = error

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
