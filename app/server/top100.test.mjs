// node app/server/top100.test.mjs      Checks how the Top 100 list is matched to a season's players (src/lib/top100.ts),
// and every top100.json under public/data: typed in by hand, so ranks 1-100 in order and teams the season knows.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

// Compile the helper on the spot, so this runs with plain node.
const js = ts.transpileModule(fs.readFileSync(fileURLToPath(new URL('../src/lib/top100.ts', import.meta.url)), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { nameKey, matchTop100, rankTier, posSide } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

for (const [a, b] of [
  ['Ja’Marr Chase', "Ja'Marr Chase"], ['Brian Thomas Jr.', 'Brian Thomas Jr'], ['Kenneth Walker III', 'Kenneth Walker'],
  ['Will McDonald IV', 'will mcdonald'], ['Jaxon Smith-Njigba', 'Jaxon Smith Njigba'], ['K.C. Concepcion', 'KC Concepcion Jr'],
]) check(`same man: ${a} / ${b}`, nameKey(a) === nameKey(b), [nameKey(a), nameKey(b)])
check('different men: Josh Allen / Josh Hines-Allen', nameKey('Josh Allen') !== nameKey('Josh Hines-Allen'))

const teams = [{ name: 'Bills', abbr: 'BUF' }, { name: 'Broncos', abbr: 'DEN' }, { name: 'Cardinals', abbr: 'AZ' }]
const players = [
  { id: 1, name: 'Justin Jefferson', team: 'Broncos' }, { id: 2, name: 'Justin Jefferson', team: 'Bills' },
  { id: 3, name: 'Myles Garrett', team: 'Bills' }, { id: 4, name: "Ja'Marr Chase", team: 'Cardinals' },
]
const one = (name, team) => matchTop100([{ rank: 1, name, team }], players, teams)[0]
check('two of a name: the one on the listed team', one('Justin Jefferson', 'BUF').player?.id === 2, one('Justin Jefferson', 'BUF'))
check('two of a name, neither there: no link', one('Justin Jefferson', 'AZ').player === undefined, one('Justin Jefferson', 'AZ'))
check('one of a name who has moved: still him, listed team kept', one('Myles Garrett', 'DEN').player?.id === 3 && one('Myles Garrett', 'DEN').club?.name === 'Broncos', one('Myles Garrett', 'DEN'))
check('ARI is the Cardinals', one('Ja’Marr Chase', 'ARI').club?.name === 'Cardinals' && one('Ja’Marr Chase', 'ARI').player?.id === 4, one('Ja’Marr Chase', 'ARI'))
check('nobody of that name: no link, team kept', one('Nobody Here', 'DEN').player === undefined && one('Nobody Here', 'DEN').club?.name === 'Broncos', one('Nobody Here', 'DEN'))

const tiers = [1, 10, 11, 25, 26, 50, 51, 100].map(rankTier).join()
check('rank tiers change at 11, 26 and 51', tiers === 'gold,gold,silver,silver,bronze,bronze,plain,plain', tiers)
const sides = ['QB', 'LT', 'FB', 'CB', 'REDGE', 'MIKE', 'K', 'LS'].map(posSide).join()
check('position chips: offense, defense, special teams', sides === 'off,off,off,def,def,def,st,st', sides)

const data = new URL('../public/data/', import.meta.url)
const lists = fs.readdirSync(data, { recursive: true }).map(f => String(f).replace(/\\/g, '/')).filter(f => f.endsWith('/top100.json'))
for (const file of lists) {
  const read = f => JSON.parse(fs.readFileSync(new URL(f, data), 'utf8'))
  const list = read(file).players
  check(`${file}: ranks 1-100 in order`, list.length === 100 && list.every((p, i) => p.rank === i + 1), list.length)
  const unknown = matchTop100(list, [], read(file.replace('top100.json', 'league.json')).teams).filter(r => !r.club)
  check(`${file}: every team is one of the season's`, !unknown.length, unknown.map(r => `${r.rank} ${r.team}`))
}
process.exit(failed ? 1 : 0)
