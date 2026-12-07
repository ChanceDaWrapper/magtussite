// The live side of the site: things that change in real time or belong to one person (sign-in, members,
// watchlists, the draft). Everything else on the site is static files from GitHub.
//
// Pages never talk to the database directly. They use the Backend below, which has two implementations:
//   supabase.ts   the real one (Supabase: Discord sign-in, Postgres, live updates)
//   demo.ts       a stand-in that keeps everything in this browser, for working on the pages without a
//                 database (development only; see backend.ts)
// So changing where live data lives means writing one new file, not touching any page.

/** What a member may be allowed to do. To add one: add a line here, check it with can('its.name') in the page
 *  and with has_perm('its.name') in the database function that does the work (supabase/schema.sql). Admins have
 *  every permission; other members only the ones ticked for them on the Admin page. */
export const PERMS = [
  { key: 'draft.run', label: 'Run the draft', about: 'Enter picks, run the clock, fix a pick, move a traded pick' },
  { key: 'draft.manage', label: 'Manage the draft', about: 'Set up, activate, complete or reset a draft' },
  { key: 'members.manage', label: 'Manage members', about: 'Change which team a member owns' },
  { key: 'ea.import', label: 'Import from EA', about: 'Start an EA import from the Admin page' },
  { key: 'mc.view', label: 'See every wallet', about: 'The MC in circulation and every member’s balance, on the Admin page' },
] as const
export type Perm = (typeof PERMS)[number]['key']

export type Member = {
  id: string; discordId?: string | null; username: string; avatar: string | null; team: string | null
  role: 'member' | 'admin'; perms: string[]; lastSeen: string | null
}

export type Slot = { slot: number; round: number; team: string }
export type DraftPick = { slot: number; round: number; team: string; prospect: string; at: string }
export type DraftStatus = 'scouting' | 'live' | 'complete'
/** One draft's live state. `clockLeft` is set while the clock is paused; otherwise it counts down from
 *  `clockStartedAt` for `clockSeconds`. */
export type LiveDraft = {
  key: string; status: DraftStatus; slots: Slot[]; clockByRound: number[]
  clockStartedAt: string | null; clockSeconds: number; clockLeft: number | null
  picks: DraftPick[]
}
/** One line of the Activity log. `source`: site (someone on the Admin page), sync (the EA sync), database (automatic,
 *  e.g. a new member). `details`: anything extra, shown under the line. */
export type Activity = { id: number; at: string; who: string | null; area: string; what: string; level: 'info' | 'warn' | 'error'; source: string; details: unknown }
/** A Discord account linked to a team: an owner signing in with it lands on that team. */
export type TeamLink = { discordId: string; team: string; ownerName: string | null; source: 'admin' | 'league file'; member: string | null }
export type ClockAction = 'start' | 'pause' | 'resume' | 'add'

/** MC wallets. UnbelievaBoat (in Discord) holds the balances; the bot writes down every MC move it makes. The site
 *  only reads both, through its own server function (app/functions/api/wallet.js): it never moves MC. */
export type MoveKind = 'bet' | 'payout' | 'trade' | 'award' | 'shop' | 'outside' | 'other'
/** One MC move. `at`: unix seconds. `balance`: the cash afterwards. `unsaved`: the "outside the bot" gap as of right
 *  now, which the bot hasn't written down yet. */
export type WalletMove = { id: string; delta: number; reason: string; balance: number | null; at: number; kind: MoveKind; unsaved?: boolean }
export type Wallet = {
  /** the member's Discord user id */
  id: string; mine: boolean; symbol: string
  /** `live`: straight from UnbelievaBoat just now; otherwise the cash the bot noted after its last move (`at`). */
  balance: { cash: number | null; bank: number | null; total: number | null; unlimited: boolean; live: boolean; at: number } | null
  /** newest first */
  moves: WalletMove[]
  totals: { earned: number; spent: number; net: number; by: Partial<Record<MoveKind, { in: number; out: number; n: number }>> }
  /** when the bot's notes for this wallet start (unix seconds) */
  since: number | null
  /** this wallet's slice of all the MC in the server; null when UnbelievaBoat isn't connected */
  server: { total: number; holders: number; held: number; share: number | null; rank: number | null } | null
}
/** Every wallet (commissioners). `live`: from UnbelievaBoat's leaderboard; otherwise from the bot's notes (cash only). */
export type Circulation = {
  symbol: string; live: boolean; at: number; total: number; holders: number; unlimited: number
  members: { id: string; cash: number; bank: number; total: number; rank: number }[]
}

export interface Backend {
  /** 'demo' shows a banner so nobody mistakes it for the real thing. */
  kind: 'supabase' | 'demo'
  /** Calls back now and on every sign-in / sign-out with the signed-in member (or null). `problem` explains a sign-in
   *  that didn't work (Discord or the database said no), so the page can say so instead of quietly looking signed out.
   *  Returns "stop". */
  onAuth(cb: (me: Member | null, problem?: string) => void): () => void
  signIn(): Promise<void>
  signOut(): Promise<void>
  /** The signed-in member's access token, for the site's own server functions (api/). */
  token(): Promise<string | null>
  /** Milliseconds to add to this device's clock to get the server's (so every screen counts down together). */
  clockOffset(): Promise<number>

  members(): Promise<Member[]>
  updateMember(id: string, patch: { team: string | null; role: Member['role']; perms: string[] }): Promise<void>

  watchlist(): Promise<string[]>
  setWatch(item: string, on: boolean): Promise<void>

  draft(key: string): Promise<LiveDraft | null>
  /** Calls back whenever that draft changes. Returns "stop". */
  onDraft(key: string, cb: () => void): () => void
  draftSetup(key: string, slots: Slot[], clockByRound: number[]): Promise<void>
  draftStatus(key: string, status: DraftStatus): Promise<void>
  draftClock(key: string, action: ClockAction, seconds?: number): Promise<void>
  draftClockRounds(key: string, clockByRound: number[]): Promise<void>
  draftPick(key: string, prospect: string, label: string): Promise<void>
  draftUndo(key: string): Promise<void>
  draftFix(key: string, slot: number, prospect: string, label: string): Promise<void>
  draftTrade(key: string, slot: number, team: string): Promise<void>
  draftReset(key: string): Promise<void>

  teamLinks(): Promise<TeamLink[]>
  setTeamLink(discordId: string, team: string): Promise<void>
  deleteTeamLink(discordId: string): Promise<void>

  activity(limit?: number): Promise<Activity[]>
  /** Ask the site's server to start the EA sync. Resolves with a message to show. */
  eaImport(force: boolean): Promise<string>

  /** A member's MC wallet: yours, or (team owners and commissioners) the one with that Discord id. */
  wallet(discordId?: string): Promise<Wallet>
  /** Every wallet and the MC in circulation (needs mc.view). */
  circulation(): Promise<Circulation>
}

/** Admins can do everything; others only what's been ticked for them. */
export function can(me: Member | null, perm: Perm): boolean {
  return !!me && (me.role === 'admin' || me.perms.includes(perm))
}
/** Anyone who has a reason to open the Admin page. */
export function canAdmin(me: Member | null): boolean {
  return !!me && (me.role === 'admin' || me.perms.length > 0)
}

/** Seconds left on a draft's clock, at `now` (ms, already corrected with clockOffset). */
export function clockLeft(d: LiveDraft, now: number): number {
  if (d.status !== 'live') return 0
  if (d.clockLeft !== null) return d.clockLeft
  if (!d.clockStartedAt) return d.clockSeconds
  return Math.max(0, d.clockSeconds - (now - Date.parse(d.clockStartedAt)) / 1000)
}
/** The slot on the clock (the first one without a pick), or null when every pick is in. */
export function onTheClock(d: LiveDraft): Slot | null {
  return d.slots.find(s => s.slot === d.picks.length + 1) ?? null
}
