// Writes public/data/checked.json: when the EA sync last checked the league (the footer shows it).
//
// After every check that worked, new data or not, the EA sync publishes the site itself (.github/workflows/ea-sync.yml,
// "Publish the site to Vercel") with MAGTUS_SYNC_CHECK=1. That build stamps the time now. Any other build (someone
// pushed code, or pressed Redeploy) keeps the time already on the live site.
// Outside Vercel (your own machine) it does nothing: no file, and the footer just leaves the line out.
import { mkdirSync, writeFileSync } from 'node:fs'

const out = new URL('../public/data/checked.json', import.meta.url)

if (process.env.VERCEL) {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || 'magtussite.vercel.app'
  let live = null
  try {
    const r = await fetch(`https://${host}/data/checked.json?t=${Date.now()}`, { signal: AbortSignal.timeout(8000) })
    if (r.ok) live = await r.json()
  } catch { /* first build, or the site can't be reached: there's just nothing to carry forward */ }

  const production = process.env.VERCEL_ENV === 'production'
  const isCheck = production && process.env.MAGTUS_SYNC_CHECK === '1'
  const checked = isCheck ? new Date().toISOString() : live?.checked ?? null
  mkdirSync(new URL('.', out), { recursive: true })
  writeFileSync(out, JSON.stringify({ checked }) + '\n')
  console.log(`checked.json: ${isCheck ? 'a sync check, stamped now' : 'not a sync check, kept'} (${checked ?? 'no time yet'})`)
}
