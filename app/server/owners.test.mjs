// node app/server/owners.test.mjs      Checks the owner maths the Owners page and every profile share (owners.js): it must give
// exactly what the Owners page worked out inline before it was moved, on the real records.json and on small cases.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { MIN_GAMES, listedOwners, ownerBook, ownerSlug, ringsOf } from './owners.js'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

// The Owners page's own computation as it was before the move (copied from pages/Owners.tsx at 05f1715, types removed).
function legacy(games, who, madden) {
  const m = new Map()
  const get = o => { if (!m.has(o)) m.set(o, { owner: o, w: 0, l: 0, t: 0, pf: 0, pa: 0, pw: 0, pl: 0, titles: 0, teams: new Map(), tags: new Set(), seasons: new Set(), vs: new Map(), byYear: new Map() }); return m.get(o) }
  for (const g of games) {
    if (g.madden !== madden) continue
    if (g.how && g.how !== 'played') continue
    for (const [meTag, themTag, team, pf, pa] of [[g.ho, g.ao, g.home, g.hs, g.as], [g.ao, g.ho, g.away, g.as, g.hs]]) {
      if (!meTag) continue
      const me = who(meTag), them = themTag ? who(themTag) : null
      const o = get(me)
      o.tags.add(meTag)
      const res = pf > pa ? 0 : pf < pa ? 1 : 2
      const yr = String(g.year)
      o.seasons.add(yr)
      o.teams.set(team, (o.teams.get(team) ?? 0) + 1)
      if (g.week > 18) { if (res === 0) o.pw++; else if (res === 1) o.pl++; if (g.week === 23 && res === 0) o.titles++ }
      else {
        if (res === 0) o.w++; else if (res === 1) o.l++; else o.t++
        o.pf += pf; o.pa += pa
        const y = o.byYear.get(yr) ?? [0, 0]; y[res === 0 ? 0 : 1] += res === 2 ? 0 : 1; o.byYear.set(yr, y)
      }
      if (them) { const v = o.vs.get(them) ?? [0, 0]; if (res === 0) v[0]++; else if (res === 1) v[1]++; o.vs.set(them, v) }
    }
  }
  return [...m.values()].filter(o => o.w + o.l + o.t >= 5)
}
const plain = o => JSON.stringify({ ...o, teams: [...o.teams], tags: [...o.tags], seasons: [...o.seasons], vs: [...o.vs], byYear: [...o.byYear], meets: undefined })

const file = fileURLToPath(new URL('../public/data/records.json', import.meta.url))
if (fs.existsSync(file)) {
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'))
  const who = tag => rec.owners[tag] ?? tag
  const madden = [...new Set(rec.games.map(g => g.madden))].sort((a, b) => Number(b.match(/\d+/)[0]) - Number(a.match(/\d+/)[0]))[0]
  const a = legacy(rec.games, who, madden), b = listedOwners(ownerBook(rec.games, who, madden))
  check(`records.json (${madden}): ${a.length} owners, the same list as the Owners page had`, a.length > 5 && a.map(plain).join('\n') === b.map(plain).join('\n'))
  // Titles: champions.csv is the authority; the week-23 count can disagree. Printed, so a mismatch is seen.
  const rows = b.map(o => ({ owner: o.owner, csvThisMadden: (rec.champions ?? []).filter(c => c.winner_owner === o.owner && c.madden === madden).length, week23: o.titles, csvAll: ringsOf(rec.champions, o.owner).n }))
  const off = rows.filter(r => r.csvThisMadden !== r.week23)
  console.log(off.length ? `INFO  titles, this Madden: champions.csv vs week-23 wins differ for ${off.map(r => `${r.owner} (csv ${r.csvThisMadden}, wk23 ${r.week23})`).join(', ')}` : 'INFO  titles: champions.csv and week-23 wins agree for every listed owner')
  const withMeets = ownerBook(rec.games, who, madden)[0]
  check('every owner-vs-owner record has its games listed (meets) and they add up', [...withMeets.vs].every(([them, [w, l]]) => (withMeets.meets.get(them) ?? []).filter(m => m.res === 'W').length === w && (withMeets.meets.get(them) ?? []).filter(m => m.res === 'L').length === l))
} else console.log('SKIP  records.json is not at', file)

// ---------- small cases ----------
const g = (over) => ({ year: 2028, week: 1, home: 'Bears', away: 'Jets', hs: 20, as: 10, madden: 'M', ho: 'a', ao: 'b', how: 'played', ...over })
const games = [g({}), g({ week: 2, hs: 3, as: 9 }), g({ week: 19, hs: 30, as: 7 }), g({ week: 23, hs: 14, as: 28 }), g({ week: 3, how: 'sim' }), g({ week: 4, ho: null }), g({ madden: 'Old' })]
const book = ownerBook(games, t => t.toUpperCase(), 'M')
const A = book.find(o => o.owner === 'A'), B = book.find(o => o.owner === 'B')
check('regular season: A is 1-1, playoffs 1-1 (week 23 loss), sims and other Maddens left out', A.w === 1 && A.l === 1 && A.pw === 1 && A.pl === 1 && A.titles === 0, A)
check('B won the week-23 game: one title by the old count', B.titles === 1 && B.pw === 1 && B.pl === 1, B)
check('the game with no home owner counts for the away owner only', B.vs.get('A')[0] === 2 && book.length === 2)
check('meets: oldest first, with the result and the score from their side', A.meets.get('B').map(m => m.res).join('') === 'WLWL' && A.meets.get('B')[1].team === 'Bears')
check('only owners with at least MIN_GAMES regular-season games are listed', listedOwners(book).length === 0 && MIN_GAMES === 5)
check('slugs', ownerSlug('Kadi') === 'kadi' && ownerSlug('Cool Roccet 856') === 'cool-roccet-856' && ownerSlug('  José O’Neil ') === 'jose-o-neil' && ownerSlug(null) === '')
check('rings: from champions.csv', JSON.stringify(ringsOf([{ bowl: 3, winner_owner: 'A', winner_team: 'Bears' }, { bowl: 5, winner_owner: 'B', winner_team: 'Jets' }, { bowl: 7, winner_owner: 'A', winner_team: 'Lions' }], 'A')) === '{"n":2,"bowls":[3,7],"team":"Lions"}')

console.log(failed ? `\n${failed} FAILED` : '\nAll passed')
process.exit(failed ? 1 : 0)
