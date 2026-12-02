// Writes public/data/checked.json: when the EA sync last checked the league (the footer shows it).
//
// The sync asks Vercel to deploy after every check that worked, new data or not, so a production build IS a check,
// with one exception: a build Vercel started because someone pushed code. That one keeps the time already on the
// live site. Telling them apart:
//   - the commit being built was made by the sync             -> a check (it just pushed new data)
//   - the same commit as the live site is being built again   -> a check (nothing new; the sync's deploy hook)
//   - anything else (a code push)                             -> not a check: carry the live site's time forward
// Outside Vercel (your own machine) it does nothing: no file, and the footer just leaves the line out.
import { mkdirSync, writeFileSync } from 'node:fs'

const SYNC_AUTHOR = 'Magtus EA sync'                    // the git name the workflow commits as (ea-sync.yml)
const out = new URL('../public/data/checked.json', import.meta.url)

if (process.env.VERCEL) {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA || ''
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || 'magtussite.vercel.app'
  let live = null
  try {
    const r = await fetch(`https://${host}/data/checked.json?t=${Date.now()}`, { signal: AbortSignal.timeout(8000) })
    if (r.ok) live = await r.json()
  } catch { /* first build, or the site can't be reached: there's just nothing to carry forward */ }

  const production = process.env.VERCEL_ENV === 'production'
  const bySync = process.env.VERCEL_GIT_COMMIT_AUTHOR_NAME === SYNC_AUTHOR
  const sameAsLive = !!sha && live?.sha === sha
  const isCheck = production && (bySync || sameAsLive)
  const checked = isCheck ? new Date().toISOString() : live?.checked ?? null
  mkdirSync(new URL('.', out), { recursive: true })
  writeFileSync(out, JSON.stringify({ checked, sha: production ? sha : live?.sha ?? '' }) + '\n')
  console.log(`checked.json: ${isCheck ? 'a sync check, stamped now' : 'not a sync check, kept'} (${checked ?? 'no time yet'})`)
}
