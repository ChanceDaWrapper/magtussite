// node app/server/pickequiv.test.mjs      Checks the pick-equivalent label for a trade value (src/lib/pickequiv.ts) and that
// its copy of the pick chart is still trade-values.json's.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

const read = p => fs.readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const original = JSON.parse(read('../../trade-values.json')).pick_online_by_overall
const copy = JSON.parse(read('../src/lib/pick_chart.json'))
check('the chart copy matches trade-values.json', JSON.stringify(original) === JSON.stringify(copy), copy.length)

// Compile the helper on the spot (it imports the chart as JSON), so this runs with plain node.
const js = ts.transpileModule(read('../src/lib/pickequiv.ts').replace("import chart from './pick_chart.json'", `const chart = ${JSON.stringify(copy)}`),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { pickEquiv } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

const at = o => original[o - 1]
for (const [v, want] of [
  [3000, '≈ the No. 1 pick'], [5000, '≈ the No. 1 pick'], [at(2), '≈ early 1st'], [at(10), '≈ early 1st'], [at(11), '≈ mid 1st'],
  [at(22), '≈ late 1st'], [at(32), '≈ late 1st'], [at(33), '≈ early 2nd'], [at(64), '≈ late 2nd'], [at(224), '≈ late 7th'],
  [at(225), '≈ below a 7th'], [1, '≈ below a 7th'], [0, '≈ not worth a pick'], [-5, '≈ not worth a pick'],
]) check(`${v} -> ${want}`, pickEquiv(v) === want, pickEquiv(v))
check('null gives nothing', pickEquiv(null) === '' && pickEquiv(undefined) === '' && pickEquiv(NaN) === '')
for (const v of [419, 287, 141, 45, 0]) console.log(`${v} -> ${pickEquiv(v)}`)
process.exit(failed ? 1 : 0)
