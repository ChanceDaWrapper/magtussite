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
  backend: Backend | null
  can: (perm: Perm) => boolean
  /** Has any reason to see the Admin page. */
  admin: boolean
  signIn: () => void
  signOut: () => void
}
const Ctx = createContext<Auth>({ configured: false, loading: false, me: null, backend: null, can: () => false, admin: false, signIn: () => {}, signOut: () => {} })

export function AuthProvider({ children }: { children: ReactNode }) {
  const [backend, setBackend] = useState<Backend | null>(null)
  const [me, setMe] = useState<Member | null>(null)
  const [loading, setLoading] = useState(liveConfigured)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!liveConfigured) return
    let stop = () => {}, alive = true
    getBackend().then(b => {
      if (!alive) return
      if (!b) { setLoading(false); return }
      setBackend(b)
      stop = b.onAuth((m, why) => { setMe(m); setLoading(false); if (why) setProblem(why); else if (m) setProblem(null) })
    }).catch(e => { setLoading(false); setProblem(`Sign-in couldn’t start: ${e instanceof Error ? e.message : String(e)}`) })
    return () => { alive = false; stop() }
  }, [])
  const value = useMemo<Auth>(() => ({
    configured: liveConfigured, loading, me, backend,
    can: p => canDo(me, p), admin: canAdmin(me),
    signIn: () => { void backend?.signIn() },
    signOut: () => { void backend?.signOut() },
  }), [backend, me, loading])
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
