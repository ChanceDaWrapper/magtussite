# Plan: trade block, admin dashboard, owner profiles

Build after the cleanup wave is pushed. Bot: `Coding/Misc/Magtus Bot`. Site: this repo.
Principle: no new top-level menu items for members.
- The trade block goes under Trades.
- Profiles open from owner names.
- Admin is only visible to head honchos.

## Existing pieces to reuse (scout, 2026-12-08)
- `app/src/pages/Owners.tsx` already computes per-owner W-L, playoff W-L, titles, by-year and the vs map from `records.json` (built at `build_data.py:669-670`, 1267). `RivalryWeb.tsx` and `SeriesCard.tsx` (`lib/series.ts`) already exist.
- Owner identity: `league.json` `teams[].owner` (league name) and `ownerTag` (EA gamertag). The `owners.csv` name map is at `build_data.py:677-683`. Discord id lives only in Supabase members (`app/server/bot.js:25-39`).
- Champions come from `Side Scripts/Data/league_records/champions.csv` → `records.json` `champions`. `Owners.tsx:44` ALSO counts titles from week-23 wins, and the two can disagree.
- Site Mongo reads go through `botDocs`/`botDoc` (`app/server/bot.js:65-97`, collection `betting_docs`, read-only URI). Website writes go through `site_inbox` (INBOX URI), which the bot processes (`bot/site_inbox.py`).
- Head honcho = Discord id in `trade_roles/current` `override` (`app/server/trades.js:146-149` `rolesOf`). `can(me, perm)` is at `bot.js:43`.
- `activity_quiet` docs are per silent owner (`bot/activity_check.py:32`). The play-rate Tally is recomputed and not stored (`bot/activity.py:239-283`).

## 1. Trade block
**Data:** `betting_docs` kind `trade_block`, one doc per listing: `{player_id, team, owner_discord_id, note (≤100 chars), asking (≤60 chars), added_at}`.
- Up to 10 per team.
- A listing is dropped automatically when the player's team changes or he leaves the league. Check during the 5-minute `site_publish` pass against `players.json`.

**Bot:**
- `/tradeblock add player:<autocomplete, own team only> [note] [asking]`
- `/tradeblock remove player:`
- `/tradeblock show [team] [position]` (public, sorted by OVR)
- `/tradeblock mine`
- Reuse the player autocomplete and the `/ms` team and position parsing.
- Only the team's current owner can add or remove. A head honcho can remove anything.
- No pings. No posting to a channel yet; that's a later feature.

**Site:**
- `/trades/block` page with team and position filters. Each row shows the player card bits, the note, the asking price, and **Make offer**, which opens `/trades/new` with that player pre-added on the other side.
- Signed-in owners get add/remove on their own players, via `site_inbox` actions `block.add` and `block.remove`, validated by the bot exactly like the slash commands.
- API `GET /api/block` (cached 30 s).

## 2. Admin dashboard (head honchos only)
**Server-side gate:** `GET /api/admin` returns 403 unless `me.discordId` is in `trade_roles/current.override`. The page at `/admin` is linked in the nav only for head honchos, but the API is what enforces it.

User decision (2026-12-08): keep the bot-health panels. The whole page is admin-only (head honchos).

**Bot** adds kind `admin_status/current` to `site_publish`, written only when it changes:
- quiet owners: from `activity_quiet`, with team and weeks
- inbox health: queue length, oldest pending age, last processed time, failures in the last 24 h
- bot health: start time, last week tick, last publish, last site fetch
- data freshness: `week.json` age, and whether `abilities.json` was skipped (if detectable)

**Page panels:**
- League: pending trades with votes, live offers count, outs with return weeks, quiet owners
- Bot: inbox health, bot health, data freshness
Read-only. Actions stay where they are (trade buttons, bot commands).

## 3. Owner profiles
**Route:** `/owners/:slug`, slugged from the league owner name in `owners.csv`/`league.json`. Owner names everywhere (standings, team page, trades, Owners.tsx, RivalryWeb) link to it.

**Content:**
- current team
- all-time W-L and playoff W-L
- titles, from `champions.csv` as the authority (show the week-23 count only if the CSV is missing)
- record by season
- head-to-head table vs every owner, with game links, reusing the `Owners.tsx` maths. Move it into `lib/owners.ts`, shared by both pages.
- trades made (from trade docs, both offer-made and committee)
- play rate this season: games played vs CPU/out. Published by the bot in `admin_status`? NO. Add a separate public `owner_activity/current` doc holding only `{owner: {played, cpu, out}}`. No quiet streaks.

**Public vs admin:** quiet streaks and inbox health are admin-only. Profiles show only neutral stats.

## Tests
- bot: trade block rules (own team only, a cap of 10, auto-drop on team change, head honcho remove), the `admin_status` payload, `owner_activity`, the site_inbox actions
- site: `/api/admin` returns 403 for non-honchos and 200 for honchos (fake io), `lib/owners.ts` maths matches `Owners.tsx`'s current output, the block API, the build
