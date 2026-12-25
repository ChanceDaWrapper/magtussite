// Who is signed in, for the whole site. Wrap the app in <AuthProvider>; any page reads it with useAuth().
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { getBackend, liveConfigured } from './backend'
import { can as canDo, canAdmin, type Backend, type Member, type Perm } from './types'

type Auth = {
  /** False when this build has no live backend: hide sign-in and anything that needs it. */
  configured: boolean
  /** True until we know whether someone is signed in (avoid flashing "Sign in" at a signed-in member). */
  loading: boolean
  me: Member | null
  /** True while the signed-in member's team is still being looked up (`me.team` is null until then): say nothing, or
   *  that it's loading, never "no team". */
  teamLoading: boolean
  backend: Backend | null
  can: (perm: Perm) => boolean
  /** Has any reason to see the Admin page. */
  admin: boolean
  signIn: () => void
  signOut: () => void
}
const Ctx = createContext<Auth>({ configured: false, loading: false, me: null, teamLoading: false, backend: null, can: () => false, admin: false, signIn: () => {}, signOut: () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [backend, setBackend] = useState<Backend | null>(null)
  const [row, setRow] = useState<Member | null>(null)                  // the member as the database has them
  const [loading, setLoading] = useState(liveConfigured)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!liveConfigured) return
    let stop = () => {}, alive = true
    getBackend().then(b => {
      if (!alive) return
      if (!b) { setLoading(false); return }
      setBackend(b)
      stop = b.onAuth((m, why) => { setRow(m); setLoading(false); if (why) setProblem(why); else if (m) setProblem(null) })
    }).catch(e => { setLoading(false); setProblem(`Sign-in couldn’t start: ${e instanceof Error ? e.message : String(e)}`) })
    return () => { alive = false; stop() }
  }, [])
  // Who runs which team is the Discord bot's record. The row's `team` is only the website's copy of it, which the bot
  // updates every few minutes, so ask the server, which reads the record (api/block -> whoIs, bot.js teamOf). Ask again
  // when the member or that copy changes, never on every change to the row: each server call updates the row's "last
  // seen", which comes straight back here.
  const [answer, setAnswer] = useState<{ id: string; team: string | null | undefined } | null>(null)
  const id = row?.id ?? null, discordId = row?.discordId ?? null, siteTeam = row?.team ?? null
  useEffect(() => {
    if (!backend || !id) return
    let alive = true
    backend.block()
      .then(b => b.me?.team, () => undefined)                           // undefined: the server couldn't say
      .then(team => { if (alive) setAnswer({ id, team }) })
    return () => { alive = false }
  }, [backend, id, discordId, siteTeam])
  const known = row && answer?.id === row.id ? answer : null
  const teamLoading = !!row && !known
  // The website's copy stands only when the bot's record couldn't be read.
  const me = useMemo(() => row && { ...row, team: !known ? null : known.team === undefined ? row.team : known.team }, [row, known])
  const value = useMemo<Auth>(() => ({
    configured: liveConfigured, loading, me, teamLoading, backend,
    can: p => canDo(me, p), admin: canAdmin(me),
    signIn: () => { void backend?.signIn() },
    signOut: () => { void backend?.signOut() },
  }), [backend, me, teamLoading, loading])
  return (
    <Ctx.Provider value={value}>
      {children}
      {problem && <div className="dr-toast bad" role="alert" style={{ cursor: 'pointer' }} title="Dismiss" onClick={() => setProblem(null)}>{problem}</div>}
    </Ctx.Provider>
  )
}

export function useAuth(): Auth {
  return useContext(Ctx)
}
