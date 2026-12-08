import { useEffect, useState } from 'react'
import { outLabel, type Out } from '../../server/outs.js'

// Who is out right now (their team plays as a CPU team), from /api/outs: the bot's own record, so it is live where
// the data files are only as fresh as the last publish. Loaded once per page load and shared. If the server function
// isn't there (the dev server, a site without the bot connected) or fails, nobody is out and nothing breaks.
// The rules, and the fixed CPU odds that go with them, are in app/server/outs.js.

let loaded: Promise<Out[]> | null = null
let latest: Out[] = []

/** The out list; never rejects, and gives up after 4 seconds so a slow server can't hold a page up. */
export function loadOuts(): Promise<Out[]> {
  if (!loaded) {
    loaded = Promise.race([
      fetch('/api/outs').then(r => ((r.headers.get('content-type') ?? '').includes('json') ? r.json() : { outs: [] })).then(b => (Array.isArray(b?.outs) ? b.outs as Out[] : [])),
      new Promise<Out[]>(res => setTimeout(() => res([]), 4000)),
    ]).catch(() => []).then(o => { latest = o; return o })
  }
  return loaded
}

/** The outs once they're in (empty until then). */
export function useOuts(): Out[] {
  const [outs, setOuts] = useState<Out[]>(latest)
  useEffect(() => {
    let alive = true
    loadOuts().then(o => { if (alive) setOuts(o) })
    return () => { alive = false }
  }, [])
  return outs
}

/** Who runs a team, for a label: "CPU until Wk 10" while it's out, else the owner's name (or "CPU" with none).
 *  `week`: the week of the game being shown, so a team due back by then isn't labelled out. */
export function ownerLabel(team: { name: string; owner: string }, outs: Out[], week?: number): string {
  const back = outs.find(o => o.team === team.name)?.back
  const out = week !== undefined && back != null && week >= back ? null : outLabel(team.name, outs)
  return out ?? (team.owner || 'CPU')
}
