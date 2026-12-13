// node app/server/pickequiv.test.mjs      Checks the pick-equivalent label for a trade value (src/lib/pickequiv.ts) and that
// its copy of the pick chart (src/lib/pick_chart.json) is still the builder's: Side Scripts core/pick_ledger.py _CHART,
// read by running Python (MADDEN_PYTHON, else py / python3 / python) on the Side Scripts folder beside this repo
// (MADDEN_SIDE_SCRIPTS to point elsewhere). That one check is skipped, saying so, when neither can be found.
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

const read = p => fs.readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8')
const copy = JSON.parse(read('../src/lib/pick_chart.json'))

/** pick_ledger._CHART as Python has it, or null (with the reason) when Python or Side Scripts isn't there. */
function sourceChart() {
  const side = process.env.MADDEN_SIDE_SCRIPTS || fileURLToPath(new URL('../../../Side Scripts', import.meta.url))
  if (!fs.existsSync(path.join(side, 'core', 'pick_ledger.py'))) return [null, `no Side Scripts at ${side} (set MADDEN_SIDE_SCRIPTS)`]
  const code = 'import json, os, sys; sys.path.insert(0, os.path.join(sys.argv[1], "core")); import pick_ledger; print(json.dumps(pick_ledger._CHART))'
  for (const py of process.env.MADDEN_PYTHON ? [process.env.MADDEN_PYTHON] : ['py', 'python3', 'python']) {
    const r = spawnSync(py, ['-B', '-c', code, side], { encoding: 'utf8' })
    if (r.status === 0) return [JSON.parse(r.stdout.trim().split('\n').at(-1)), null]
    if (!r.error) return [null, `${py} failed: ${(r.stderr || '').trim().split('\n').at(-1)}`]
  }
  return [null, 'no Python found (set MADDEN_PYTHON)']
}

const [source, why] = sourceChart()
if (source) {
  check('the chart copy is pick_ledger._CHART, all 224 picks', source.length === 224 && copy.length === 224 && source.every((v, i) => v === copy[i]),
    [source.length, copy.length, source.findIndex((v, i) => v !== copy[i])])
} else {
  console.log(`SKIP  the chart copy vs pick_ledger._CHART: ${why}`)
}
const chart = source || copy

// Compile the helper on the spot (it imports the chart as JSON), so this runs with plain node.
const js = ts.transpileModule(read('../src/lib/pickequiv.ts').replace("import chart from './pick_chart.json'", `const chart = ${JSON.stringify(copy)}`),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { pickEquiv } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

const at = o => chart[o - 1]
for (const [v, want] of [
  [3000, '≈ the No. 1 pick'], [5000, '≈ the No. 1 pick'], [2800, '≈ the No. 1 pick'], [2799, '≈ early 1st'],
  [at(2), '≈ early 1st'], [at(10), '≈ early 1st'], [at(11), '≈ mid 1st'], [at(22), '≈ late 1st'], [at(32), '≈ late 1st'],
  [at(33), '≈ early 2nd'], [at(64), '≈ late 2nd'], [at(100), '≈ early 4th'], [at(192), '≈ late 6th'], [at(193), '≈ early 7th'],
  [at(224), '≈ late 7th'], [1.8, '≈ late 7th'], [2, '≈ late 7th'], [5.9, '≈ late 7th'], [10.2, '≈ mid 7th'], [39, '≈ early 5th'],
  [1.79, '≈ below a 7th'], [1.7, '≈ below a 7th'], [0.1, '≈ below a 7th'], [0, '≈ not worth a pick'], [-5, '≈ not worth a pick'],
]) check(`${v} -> ${want}`, pickEquiv(v) === want, pickEquiv(v))
check('null gives nothing', pickEquiv(null) === '' && pickEquiv(undefined) === '' && pickEquiv(NaN) === '')
for (const v of [419, 287, 141, 45, 0]) console.log(`${v} -> ${pickEquiv(v)}`)
process.exit(failed ? 1 : 0)
