// Which backend the live features use (see types.ts). Decided once, loaded lazily:
//
//   1. VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are set  ->  Supabase (the real thing)
//   2. development only, and localStorage "liveDemo.on" = "1"  ->  the in-browser stand-in (demo.ts)
//   3. otherwise  ->  none: the site works as before, the Draft page shows scouting only, there is no sign-in
//
// The anon key is meant to be public (it's in every visitor's browser); the database's own rules are what
// protect the data. Never put the service-role key in a VITE_ variable.
import type { Backend } from './types'

const URL_ = import.meta.env.VITE_SUPABASE_URL as string | undefined
const KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

function demoWanted(): boolean {
  if (!import.meta.env.DEV) return false
  try { return localStorage.getItem('liveDemo.on') === '1' } catch { return false }
}

/** True when live features exist at all on this build (so pages can hide sign-in rather than show a dead button). */
export const liveConfigured: boolean = !!(URL_ && KEY) || demoWanted()

let loading: Promise<Backend | null> | null = null
/** The backend, or null when the site isn't set up for live features. Safe to call from anywhere, any number of times. */
export function getBackend(): Promise<Backend | null> {
  loading ??= (async () => {
    if (URL_ && KEY) return (await import('./supabase')).supabaseBackend(URL_, KEY)
    if (import.meta.env.DEV && demoWanted()) return (await import('./demo')).demoBackend()
    return null
  })()
  return loading
}
