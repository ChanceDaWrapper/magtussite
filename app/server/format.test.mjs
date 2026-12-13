// node app/server/format.test.mjs      Checks how a trade value is written (src/lib/format.ts fmtValue): one decimal under 10,
// the whole number with thousands commas from 10 up, 0 as "0". The bot's fmt_value (bot/trades.py) is the same rule.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

let failed = 0
const check = (name, ok, got) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `   got ${JSON.stringify(got)}`}`); if (!ok) failed++ }

// Compile the helper on the spot, so this runs with plain node.
const js = ts.transpileModule(fs.readFileSync(fileURLToPath(new URL('../src/lib/format.ts', import.meta.url)), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
const { fmtValue } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)

for (const [v, want] of [
  [0, '0'], [0.04, '0'], [-0.04, '0'], [0.4, '0.4'], [1.8, '1.8'], [3.3, '3.3'], [5.9, '5.9'], [5, '5.0'], [9.9, '9.9'],
  [9.96, '10'], [10, '10'], [10.2, '10'], [10.6, '11'], [39, '39'], [419.4, '419'], [999.5, '1,000'], [1228.9, '1,229'], [7357.2, '7,357'],
  [null, '—'], [undefined, '—'], [NaN, '—'],
]) check(`${v} -> ${want}`, fmtValue(v) === want, fmtValue(v))
process.exit(failed ? 1 : 0)
