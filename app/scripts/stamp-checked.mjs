// Writes public/data/checked.json: when the EA sync last checked the league (the footer shows it).
//
// The site is published from GitHub Actions to Cloudflare Pages (.github/workflows/ea-sync.yml after every EA check,
// site-publish.yml after a code push). The sync's build sets MAGTUS_SYNC_CHECK=1 and stamps the time now. Any other
// build passes MAGTUS_LIVE_URL and keeps the time already on the live site.
// On your own machine (neither set) it does nothing: no file, and the footer just leaves the line out.
// (Vercel builds still work the old way while that address runs: they keep the live time.)
import { mkdirSync, writeFileSync } from 'node:fs'

const out = new URL('../public/data/checked.json', import.meta.url)
const isCheck = process.env.MAGTUS_SYNC_CHECK === '1' && (!process.env.VERCEL || process.env.VERCEL_ENV === 'production')
const live = process.env.MAGTUS_LIVE_URL
  || (process.env.VERCEL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'magtussite.vercel.app'}` : '')

if (isCheck || live) {
  let kept = null
  if (!isCheck) {
    try {
      const r = await fetch(`${live.replace(/\/$/, '')}/data/checked.json?t=${Date.now()}`, { signal: AbortSignal.timeout(8000) })
      if (r.ok) kept = (await r.json())?.checked ?? null
    } catch { /* first build, or the site can't be reached: there's just nothing to carry forward */ }
  }
  const checked = isCheck ? new Date().toISOString() : kept
  mkdirSync(new URL('.', out), { recursive: true })
  writeFileSync(out, JSON.stringify({ checked }) + '\n')
  console.log(`checked.json: ${isCheck ? 'a sync check, stamped now' : 'not a sync check, kept'} (${checked ?? 'no time yet'})`)
}
