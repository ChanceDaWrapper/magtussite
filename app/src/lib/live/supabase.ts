// The real backend: Supabase (Discord sign-in, Postgres, live updates). Loaded only when the site is configured
// for it (backend.ts), so the library isn't downloaded by pages that don't need it.
//
// Reads go straight to the tables (row level security decides what comes back). Every change calls one of the
// database functions in supabase/schema.sql, which check the caller's permissions themselves.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Activity, Backend, BlockList, Circulation, ClockAction, DevOverride, DevTargets, DraftStatus, LeaguePicks, LiveDraft, Member, OfferCard, OfferList, OfferRequest, PicksAnswer, Slot, TeamLink, TradeCard, TradeRoles, Wallet } from './types'
import { askSite } from '../trades'

type MemberRow = { id: string; discord_id?: string | null; username: string; avatar_url: string | null; team: string | null; role: 'member' | 'admin'; perms: string[] | null; last_seen: string | null }
const member = (r: MemberRow): Member => ({ id: r.id, discordId: r.discord_id ?? null, username: r.username, avatar: r.avatar_url, team: r.team, role: r.role, perms: r.perms ?? [], lastSeen: r.last_seen })

/** A database error, in words a person can act on (the functions raise plain sentences). */
function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message)
}

/** An error Supabase or Discord sent back in the address after sign-in (?error_description=... or #error_description=...),
 *  read before the client tidies the address. */
function returnedError(): string | null {
  const read = (s: string) => { const p = new URLSearchParams(s); return p.get('error_description') ?? p.get('error') }
  const why = read(window.location.search) ?? read(window.location.hash.replace(/^#/, ''))
  if (!why) return null
  // take the error out of the address, so a reload or a shared link doesn't show it again
  const q = new URLSearchParams(window.location.search)
  for (const k of ['error', 'error_code', 'error_description']) q.delete(k)
  window.history.replaceState(window.history.state, '', window.location.pathname + (q.size ? `?${q}` : ''))
  return why.replace(/\+/g, ' ')
}

export function supabaseBackend(url: string, anonKey: string): Backend {
  const signInError = returnedError()
  const db: SupabaseClient = createClient(url, anonKey, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } })
  const rpc = async (fn: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(fn, args); fail(error); return data }
  let offset: Promise<number> | null = null
  /** GET one of the site's own server functions as the signed-in member. */
  const api = async <T,>(path: string, send?: unknown): Promise<T> => {
    const token = (await db.auth.getSession()).data.session?.access_token
    if (!token) throw new Error('Sign in first')
    // `send`: a JSON body, which makes it a POST
    const r = await fetch(path, send === undefined ? { headers: { Authorization: `Bearer ${token}` } }
      : { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(send) })
    // The dev server has no server functions: it answers every address with the site's own page.
    if (!(r.headers.get('content-type') ?? '').includes('json')) throw new Error(import.meta.env.DEV ? 'This comes from the site’s server, which the local dev server doesn’t run. It works on the published site.' : 'This isn’t connected on the site yet.')
    const body = await r.json().catch(() => ({})) as T & { message?: string }
    if (!r.ok) throw new Error(body.message ?? `The server said ${r.status}`)
    return body
  }
  /** The same, for what also works signed out (it answers with more when you're signed in). */
  const open = async <T,>(path: string): Promise<T> => askSite<T>(path, (await db.auth.getSession()).data.session?.access_token)

  return {
    kind: 'supabase',

    onAuth(cb) {
      let alive = true, last: string | null | undefined
      // sync_me refreshes the name/avatar from Discord and returns the member row (team, role, permissions)
      let told = false                       // the returned sign-in error is reported once, with the first answer
      const problem = () => { if (told || !signInError) return undefined; told = true; return `Sign-in didn’t finish: ${signInError}` }
      const load = async (signedIn: boolean) => {
        if (!signedIn) { last = null; if (alive) cb(null, problem()); return }
        try {
          const row = await rpc('sync_me') as MemberRow
          if (alive) cb(member(row))
        } catch (e) {
          console.error('Signed in, but loading the member failed:', e)
          if (alive) cb(null, `You signed in with Discord, but the site couldn’t load your account: ${e instanceof Error ? e.message : String(e)}`)
        }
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
      const { data, error } = await db.from('members').select('id, discord_id, username, avatar_url, team, role, perms, last_seen').order('username')
      fail(error)
      return (data as MemberRow[]).map(member)
    },
    // p_team: the member's team as it is. schema.sql's member_update ignores it now, but a database still on the older
    // function writes it, so sending anything else would clear their team there. Drop it once every database is updated.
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

    async teamLinks() {
      const [l, m] = await Promise.all([db.from('team_links').select('discord_id, team, owner_name, source').order('team'), db.from('members').select('discord_id, username')])
      fail(l.error); fail(m.error)
      const who = new Map((m.data as { discord_id: string | null; username: string }[]).map(x => [x.discord_id, x.username]))
      return (l.data as { discord_id: string; team: string; owner_name: string | null; source: TeamLink['source'] }[])
        .map((r): TeamLink => ({ discordId: r.discord_id, team: r.team, ownerName: r.owner_name, source: r.source, member: who.get(r.discord_id) ?? null }))
    },

    async devOverrides(season) {
      const { data, error } = await db.from('dev_overrides').select('season, player_id, mode, tier, note, updated_at, updated_by').eq('season', season).order('updated_at', { ascending: false })
      fail(error)
      return (data as { season: number; player_id: number | string; mode: DevOverride['mode']; tier: number | null; note: string | null; updated_at: string; updated_by: string | null }[])
        .map((r): DevOverride => ({ season: r.season, playerId: Number(r.player_id), mode: r.mode, tier: r.tier, note: r.note, updatedAt: r.updated_at, updatedBy: r.updated_by }))
    },
    async devOverrideSet(season, playerId, mode, tier, note) { await rpc('dev_override_set', { p_season: season, p_player_id: playerId, p_mode: mode, p_tier: tier, p_note: note }) },
    async devOverrideDelete(season, playerId) { await rpc('dev_override_delete', { p_season: season, p_player_id: playerId }) },
    async devTargets(season) {
      const { data, error } = await db.from('dev_targets').select('targets').eq('season', season).maybeSingle()
      fail(error)
      return (data as { targets: DevTargets } | null)?.targets ?? null
    },
    async devTargetsSet(season, targets) { await rpc('dev_targets_set', { p_season: season, p_targets: targets }) },
    async devTargetsClear(season) { await rpc('dev_targets_clear', { p_season: season }) },

    async activity(limit = 80) {
      const { data, error } = await db.from('activity').select('id, at, actor_name, area, what, level, source, details').order('at', { ascending: false }).limit(limit)
      fail(error)
      return (data as { id: number; at: string; actor_name: string | null; area: string; what: string; level: Activity['level']; source: string; details: unknown }[])
        .map((r): Activity => ({ id: r.id, at: r.at, who: r.actor_name, area: r.area, what: r.what, level: r.level ?? 'info', source: r.source ?? 'site', details: r.details }))
    },
    async eaImport(force) {
      const token = (await db.auth.getSession()).data.session?.access_token
      if (!token) throw new Error('Sign in first')
      const r = await fetch('/api/ea-sync', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ force }) })
      const body = await r.json().catch(() => ({})) as { message?: string }
      if (!r.ok) throw new Error(body.message ?? `The server said ${r.status}`)
      return body.message ?? 'EA import started'
    },
    wallet: discordId => api<Wallet>(`/api/wallet${discordId ? `?id=${encodeURIComponent(discordId)}` : ''}`),
    circulation: () => api<Circulation>('/api/wallet?all=1'),
    trade: async (id, fresh) => { const r = await open<{ trade: TradeCard; me?: TradeRoles }>(`/api/trades?id=${encodeURIComponent(id)}${fresh ? '&fresh=1' : ''}`); return { ...r.trade, me: r.me ?? { committee: false, override: false } } },
    trades: async fresh => { const r = await open<{ trades: TradeCard[]; me?: TradeRoles }>(`/api/trades${fresh ? '?fresh=1' : ''}`); return { trades: r.trades, me: r.me ?? { committee: false, override: false } } },

    offers: fresh => api<OfferList>(`/api/offers${fresh ? '?fresh=1' : ''}`),
    offer: async (id, fresh) => (await api<{ offer: OfferCard }>(`/api/offers?id=${encodeURIComponent(id)}${fresh ? '&fresh=1' : ''}`)).offer,
    block: fresh => open<BlockList>(`/api/block${fresh ? '?fresh=1' : ''}`),
    admin: () => api('/api/admin'),
    askOffers: (action, payload) => api<{ request: string }>('/api/offers', { action, payload }),
    request: id => api<OfferRequest>(`/api/offers?request=${encodeURIComponent(id)}`),
    league: fresh => open(`/api/league${fresh ? '?fresh=1' : ''}`),
    askLeague: (action, payload) => api<{ request: string }>('/api/league', { action, payload }),
    picks: async () => (await open<{ picks: LeaguePicks | null }>('/api/picks')).picks,
    changePicks: (action, payload) => api<PicksAnswer>('/api/picks', { action, payload }),
  }

}
