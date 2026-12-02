// The real backend: Supabase (Discord sign-in, Postgres, live updates). Loaded only when the site is configured
// for it (backend.ts), so the library isn't downloaded by pages that don't need it.
//
// Reads go straight to the tables (row level security decides what comes back). Every change calls one of the
// database functions in supabase/schema.sql, which check the caller's permissions themselves.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Activity, Backend, ClockAction, DraftStatus, LiveDraft, Member, Slot } from './types'

type MemberRow = { id: string; username: string; avatar_url: string | null; team: string | null; role: 'member' | 'admin'; perms: string[] | null; last_seen: string | null }
const member = (r: MemberRow): Member => ({ id: r.id, username: r.username, avatar: r.avatar_url, team: r.team, role: r.role, perms: r.perms ?? [], lastSeen: r.last_seen })

/** A database error, in words a person can act on (the functions raise plain sentences). */
function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message)
}

export function supabaseBackend(url: string, anonKey: string): Backend {
  const db: SupabaseClient = createClient(url, anonKey, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } })
  const rpc = async (fn: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(fn, args); fail(error); return data }
  let offset: Promise<number> | null = null

  return {
    kind: 'supabase',

    onAuth(cb) {
      let alive = true, last: string | null | undefined
      // sync_me refreshes the name/avatar from Discord and returns the member row (team, role, permissions)
      const load = async (signedIn: boolean) => {
        if (!signedIn) { last = null; if (alive) cb(null); return }
        try {
          const row = await rpc('sync_me') as MemberRow
          if (alive) cb(member(row))
        } catch { if (alive) cb(null) }
      }
      const { data } = db.auth.onAuthStateChange((event, session) => {
        // token refreshes fire this too; only a change of person (or sign-out) needs a reload
        const id = session?.user.id ?? null
        if (id === last && event !== 'USER_UPDATED') return
        last = id
        // not awaited inside the callback: supabase-js holds a lock while it runs
        setTimeout(() => { void load(!!session) }, 0)
      })
      // my own row changing (an admin gave me a team or a permission) should show without signing in again
      const ch = db.channel('me').on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'members' }, p => {
        if ((p.new as MemberRow).id === last && alive) cb(member(p.new as MemberRow))
      }).subscribe()
      return () => { alive = false; data.subscription.unsubscribe(); void db.removeChannel(ch) }
    },
    async signIn() {
      // "identify" is all the site needs from Discord: who you are (name, avatar). Back to this same page after.
      const { error } = await db.auth.signInWithOAuth({ provider: 'discord', options: { redirectTo: window.location.href, scopes: 'identify' } })
      fail(error)
    },
    async signOut() { fail((await db.auth.signOut()).error) },
    async token() { return (await db.auth.getSession()).data.session?.access_token ?? null },
    clockOffset() {
      offset ??= (async () => {
        try {
          const t0 = Date.now(), server = Date.parse(await rpc('server_now') as string), t1 = Date.now()
          return server - (t0 + t1) / 2
        } catch { return 0 }
      })()
      return offset
    },

    async members() {
      const { data, error } = await db.from('members').select('id, username, avatar_url, team, role, perms, last_seen').order('username')
      fail(error)
      return (data as MemberRow[]).map(member)
    },
    async updateMember(id, patch) { await rpc('member_update', { p_id: id, p_team: patch.team ?? '', p_role: patch.role, p_perms: patch.perms }) },

    async watchlist() {
      const { data, error } = await db.from('watchlist').select('item')
      fail(error)
      return (data as { item: string }[]).map(r => r.item)
    },
    async setWatch(item, on) {
      const me = (await db.auth.getUser()).data.user?.id
      if (!me) throw new Error('Not signed in')
      const q = on ? db.from('watchlist').upsert({ user_id: me, item }) : db.from('watchlist').delete().eq('user_id', me).eq('item', item)
      fail((await q).error)
    },

    async draft(key) {
      const [d, p] = await Promise.all([
        db.from('drafts').select('*').eq('key', key).maybeSingle(),
        db.from('draft_picks').select('slot, round, team, prospect, at').eq('draft_key', key).order('slot'),
      ])
      fail(d.error); fail(p.error)
      if (!d.data) return null
      const r = d.data as { key: string; status: DraftStatus; slots: Slot[]; clock_by_round: number[]; clock_started_at: string | null; clock_seconds: number; clock_left: number | null }
      return { key: r.key, status: r.status, slots: r.slots, clockByRound: r.clock_by_round, clockStartedAt: r.clock_started_at,
        clockSeconds: r.clock_seconds, clockLeft: r.clock_left === null ? null : Number(r.clock_left), picks: p.data as LiveDraft['picks'] }
    },
    onDraft(key, cb) {
      // any change to the draft or its picks: tell the page to read it again (it's small, and re-reading can't drift)
      const ch = db.channel(`draft:${key}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'drafts', filter: `key=eq.${key}` }, cb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'draft_picks', filter: `draft_key=eq.${key}` }, cb)
        .subscribe()
      return () => { void db.removeChannel(ch) }
    },
    async draftSetup(key, slots, clockByRound) { await rpc('draft_setup', { p_key: key, p_slots: slots, p_by_round: clockByRound }) },
    async draftStatus(key, status) { await rpc('draft_status', { p_key: key, p_status: status }) },
    async draftClock(key, action: ClockAction, seconds = 15) { await rpc('draft_clock', { p_key: key, p_action: action, p_seconds: seconds }) },
    async draftClockRounds(key, clockByRound) { await rpc('draft_clock_rounds', { p_key: key, p_by_round: clockByRound }) },
    async draftPick(key, prospect, label) { await rpc('draft_pick', { p_key: key, p_prospect: prospect, p_label: label }) },
    async draftUndo(key) { await rpc('draft_undo', { p_key: key }) },
    async draftFix(key, slot, prospect, label) { await rpc('draft_fix', { p_key: key, p_slot: slot, p_prospect: prospect, p_label: label }) },
    async draftTrade(key, slot, team) { await rpc('draft_trade', { p_key: key, p_slot: slot, p_team: team }) },
    async draftReset(key) { await rpc('draft_reset', { p_key: key }) },

    async activity(limit = 80) {
      const { data, error } = await db.from('activity').select('id, at, actor_name, area, what').order('at', { ascending: false }).limit(limit)
      fail(error)
      return (data as { id: number; at: string; actor_name: string | null; area: string; what: string }[]).map((r): Activity => ({ id: r.id, at: r.at, who: r.actor_name, area: r.area, what: r.what }))
    },
    async eaImport(force) {
      const token = (await db.auth.getSession()).data.session?.access_token
      if (!token) throw new Error('Sign in first')
      const r = await fetch('/api/ea-sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ force }) })
      const body = await r.json().catch(() => ({})) as { message?: string }
      if (!r.ok) throw new Error(body.message ?? `The server said ${r.status}`)
      return body.message ?? 'EA import started'
    },
  }
}
