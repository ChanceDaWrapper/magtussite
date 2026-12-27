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
  { key: 'members.manage', label: 'Manage members', about: 'Change which team a member owns (the bot does it, for a Discord admin)' },
  { key: 'picks.manage', label: 'Manage draft picks', about: 'Import who holds each draft pick, move one by hand, or record a pick trade made in another bot (takes effect at once)' },
  { key: 'ea.import', label: 'Import from EA', about: 'Start an EA import from the Admin page' },
  { key: 'mc.view', label: 'See every wallet', about: 'The MC in circulation and every member’s balance, on the Admin page' },
  { key: 'devtrait.manage', label: 'Dev trait overrides', about: 'Pin, hold or release a player’s dev trait in the Dev Watch projections (applies at the next sync)' },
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
/** The commissioner's call on one player's dev trait projection (devtrait/site.py reads these at every EA sync).
 *  `season` is EA's season index (league.json "idx"); `playerId` is that season's rosterId. pin: hold him at `tier`
 *  (0 Normal .. 3 X-Factor); hold: keep his current trait; release: take him out of a hold and grade him normally. */
export type DevOverrideMode = 'pin' | 'hold' | 'release'
/** Per-position tier targets: { xfactor: { QB: 4, ... }, superstar: { ... } }. A tier left out uses the engine's own numbers. */
export type DevTargets = { xfactor?: Record<string, number>; superstar?: Record<string, number> }
export type DevOverride = { season: number; playerId: number; mode: DevOverrideMode; tier: number | null; note: string | null; updatedAt: string; updatedBy: string | null }
export type TeamLink = { discordId: string; team: string; ownerName: string | null; source: 'admin' | 'league file' | 'bot'; member: string | null }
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

/** A trade made with the bot in Discord (/trade), as the site shows it. The bot keeps the record; the site only reads
 *  it, through its own server function (app/functions/api/trades.js; who sees what is in app/server/trades.js).
 *  open: being built (wiped after 24 hours) · pending: the committee is voting · approved: MC moved, waiting to be
 *  made in Madden · done: made in Madden · vetoed · cancelled (never shown: a called-off trade isn't kept) */
export type TradeStatus = 'open' | 'pending' | 'approved' | 'vetoed' | 'done' | 'cancelled'
/** What one team SENDS. Once a trade is approved its pieces are frozen: named and valued as they were that day.
 *  Before that only the ids come back, and the page fills in today's names and values (lib/trades.ts). */
export type TradeCardSide = {
  /** does the team have an owner in Discord */
  owner: boolean
  /** while it's being built: has this owner said yes */
  accepted: boolean | null
  players: { id: string; name?: string; pos?: string; ovr?: number | null; value?: number | null }[]
  /** key: "2029-1-Bears" (year, round, whose pick it was to begin with) */
  picks: { key: string; label?: string; value?: number | null }[]
  mc: number
  /** what the MC counts for, on the same scale as players and picks; null on a trade approved before MC was valued */
  mcValue: number | null
  /** the side's total when frozen; null while it still follows today's values */
  value: number | null
}
export type TradeVote = { name: string; vote: 'approve' | 'veto'; reason: string; at: number | null }
/** What the bot's "trade_roles" document says about the signed-in member (the bot refreshes it every 10 minutes). It only
 *  decides which buttons the page shows: the bot checks the member's Discord roles again when a request arrives.
 *  committee: may vote (Approve / Veto) · override: holds the trade override role (Force approve / Force deny, Cancel / Remove) */
export type TradeRoles = { committee: boolean; override: boolean }
export type TradeCard = {
  id: string; n: number; status: TradeStatus; teams: [string, string]; sides: Record<string, TradeCardSide>; frozen: boolean
  /** the signed-in member's own vote on this pending trade; null when none, or when it isn't pending */
  myVote: 'approve' | 'veto' | null
  /** a committee member on a pending trade whose own team isn't in it: may vote */
  canVote: boolean
  /** the signed-in member's team (by Discord account, or the team they hold) is one of the two in it */
  involved: boolean
  /** An offer both owners approved made this trade; false: it was submitted straight to the committee. */
  viaOffer: boolean
  /** null before it's submitted. `list` (who voted which way, and each veto's reason): public. `needed`: how many
   *  votes decide it, when the bot wrote that down. */
  votes: { approve: number; veto: number; lean: 'approve' | 'veto' | 'split' | null; needed: number | null; committee: number | null; list: TradeVote[] | null } | null
  /** unix seconds */
  at: { created: number | null; submitted: number | null; decided: number | null; done: number | null; updated: number | null }
  history: { at: number | null; by: string; what: string }[] | null
  /** while it's being built: when it's wiped if nobody submits it (unix seconds) */
  expires: number | null
  /** why it was called off */
  note: string | null
  /** approved by the vote but not gone through (an owner no longer has a piece or the MC) */
  held: string | null
  /** MC the bot took from one owner but couldn't hand to the other */
  stuck: { from: string; to: string; amount: number }[]
  /** the trade's post in Discord: the result post once decided (the committee's post is deleted then), else the committee's */
  post: string | null
}

/** One trade, and what the signed-in member may do with it (`me`: both false when signed out). */
export type TradeDetail = TradeCard & { me: TradeRoles }
/** Every trade you may see, and what the signed-in member may do on them (`me`: both false when signed out). */
export type TradeListing = { trades: TradeCard[]; me: TradeRoles }

/** A trade offer: one owner's private proposal to another, made with the bot (in its own private Discord chat) or on the site. The bot keeps the
 *  record and is the only writer; the site reads it (app/functions/api/offers.js; who sees what is in
 *  app/server/offers.js: only its two owners) and files requests for the bot to act on.
 *  live: waiting on someone · agreed: both approved, it became a trade (`tradeId`) · denied · cancelled · expired */
export type OfferStatus = 'live' | 'agreed' | 'denied' | 'cancelled' | 'expired'
/** What one team SENDS: roster ids, pick keys ("2029-1-Bears"), MC. The page fills in names and values (lib/trades.ts). */
export type OfferSide = { players: string[]; picks: string[]; mc: number }
export type OfferCard = {
  id: string; n: number; status: OfferStatus; teams: [string, string]; sides: Record<string, OfferSide>
  /** +1 on every counter; an answer names the revision it's answering */
  rev: number
  /** who wrote this revision, and whose move it is (null once it's over) */
  author: string | null; turn: string | null
  /** who has approved this revision */
  approved: Record<string, boolean>
  /** the viewer's team in this offer, and whether it's their move */
  mine: string; myTurn: boolean
  /** unix seconds. `expires`: it lapses if nobody moves by then. */
  at: { created: number | null; moved: number | null; expires: number | null }
  history: { at: number | null; by: string; what: string }[]
  /** the trade it became, once both owners approved */
  tradeId: string | null
  origin: 'discord' | 'site' | null
  /** the offer's private chat in Discord, while it exists (null before it's made and after it's deleted) */
  chatUrl: string | null
}
/** Your offers. */
export type OfferList = { offers: OfferCard[] }
/** What the site can ask the bot to do. The payloads are checked by app/server/offers.js (checkRequest). */
export type OfferAction = 'offer.new' | 'offer.approve' | 'offer.counter' | 'offer.deny' | 'offer.cancel' | 'offer.cancel_all' | 'trade.new' | 'trade.vote' | 'trade.force' | 'trade.cancel' | 'block.add' | 'block.remove'
export type OfferPayload = Record<string, unknown>
/** The trade block (app/server/block.js): `me` is there when signed in (their team may list its players; a head honcho may remove any). */
export type { Listing, BlockMe } from '../../../server/block.js'
export type BlockList = { listings: import('../../../server/block.js').Listing[]; connected: boolean; me?: import('../../../server/block.js').BlockMe }
export type { AdminView } from '../../../server/admin.js'
/** The bot's answer to a request. `pending`: the bot hasn't answered yet (this site-side note is not from the bot). */
export type OfferResult = { ok: boolean; message: string; offer_id?: string; trade_id?: string; pending?: boolean }
/** A request on its way: new (filed) · working (the bot has it) · done · failed. */
export type OfferRequest = { status: 'new' | 'working' | 'done' | 'failed'; result: OfferResult | null }
/** Who runs each team (the bot's record), who holds each pick (the pick ledger), and what the Admin page can change. */
export type { LeagueAction, LeaguePicks, LeagueView, PickAction, PickRow, PicksAnswer } from '../../../server/league.js'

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
  /** A member's role and permissions. `team` is their team as it is, passed through unchanged: the Discord bot changes
   *  teams (the Admin page's team board), and supabase.ts says why it's still sent. */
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

  /** The website's copy of who runs each team (team_links), which the Discord bot keeps. Read-only here. */
  teamLinks(): Promise<TeamLink[]>

  /** The dev trait overrides saved for a season (needs devtrait.manage). They apply at the next EA sync. */
  devOverrides(season: number): Promise<DevOverride[]>
  devOverrideSet(season: number, playerId: number, mode: DevOverrideMode, tier: number | null, note: string): Promise<void>
  devOverrideDelete(season: number, playerId: number): Promise<void>
  /** The commissioner's per-position tier targets for a season, or null for the engine's defaults (needs devtrait.manage). Apply at the next EA sync. */
  devTargets(season: number): Promise<DevTargets | null>
  devTargetsSet(season: number, targets: DevTargets): Promise<void>
  devTargetsClear(season: number): Promise<void>

  activity(limit?: number): Promise<Activity[]>
  /** Ask the site's server to start the EA sync. Resolves with a message to show. */
  eaImport(force: boolean): Promise<string>

  /** A member's MC wallet: yours, or (team owners and commissioners) the one with that Discord id. */
  wallet(discordId?: string): Promise<Wallet>
  /** Every wallet and the MC in circulation (needs mc.view). */
  circulation(): Promise<Circulation>

  /** One trade made with the bot ("T12"). Works signed out for a trade that has been sent to the committee. */
  trade(id: string, fresh?: boolean): Promise<TradeDetail>
  /** Every trade you may see, newest first. `fresh`: skip the server's few seconds of cache (after a vote). */
  trades(fresh?: boolean): Promise<TradeListing>

  /** Your trade offers (sign-in required). `fresh`: skip the server's few seconds of cache (after you changed something). */
  offers(fresh?: boolean): Promise<OfferList>
  /** One of your offers ("O7"). */
  offer(id: string, fresh?: boolean): Promise<OfferCard>
  /** Ask the bot to do something (offers.ts sendRequest waits for its answer). Resolves with the request's id. */
  askOffers(action: OfferAction, payload: OfferPayload): Promise<{ request: string }>
  /** The trade block, with who you are on it once signed in. */
  block(fresh?: boolean): Promise<BlockList>
  /** The head honchos' dashboard. Refused (403) for anyone else: the server decides, not this page. */
  admin(): Promise<import('../../../server/admin.js').AdminView>
  /** How a request is going, and the bot's answer once it has one. */
  request(id: string): Promise<OfferRequest>

  /** Who runs each team: the bot's record, the one copy the bot and the site read.
   *  Works signed out (owners by name). `fresh`: skip the server's few seconds of cache. */
  league(fresh?: boolean): Promise<import('../../../server/league.js').LeagueView>
  /** Ask the bot to change one (the Admin page). The bot does it only for a Discord admin. Resolves with the request's id. */
  askLeague(action: import('../../../server/league.js').LeagueAction, payload: OfferPayload): Promise<{ request: string }>
  /** Who holds each draft pick, or null before the first import. Works signed out. Rejects when it can't be read. */
  picks(): Promise<import('../../../server/league.js').LeaguePicks | null>
  /** Change who holds picks (the Admin page). Done by the time it answers; `ok` false says why it wasn't. */
  changePicks(action: import('../../../server/league.js').PickAction, payload: Record<string, unknown>): Promise<import('../../../server/league.js').PicksAnswer>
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
