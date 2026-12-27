# Live features: sign-in, members, the Draft room, the Admin page

Most of the site is static files that GitHub publishes every week. A few things can't work that way because they
change by the second or belong to one person. Those live in a small database (Supabase):

| What | Where it lives | Who can change it |
|---|---|---|
| Who has signed in, their team, what they may do | `members` table | Admins (Admin page → Members) |
| Each member's starred prospects | `watchlist` table | Only that member |
| The live draft: status, order, clock, picks | `drafts`, `draft_picks` tables | People who run or manage the draft |
| Who holds each draft pick | `pick_ledger` table (one row) | People who manage draft picks, and the Discord bot |
| A log of every change made by hand | `activity` table | Written automatically |
| MC wallets: balances and every MC move | Not here: UnbelievaBoat and the bot's own database. The site only reads them (step 9) | Nobody, from the site. MC moves in Discord |
| Trades made with the bot: the pieces, the vote | Not here: the bot's own database. The site only reads it (step 10) | Nobody, from the site. Trades are built and voted on in Discord |
| The scouting data for a draft class | A static file, built by `draft_class.py` | Whoever runs the script and pushes |

**Until the steps below are done, nothing breaks.** The site has no sign-in button, the Draft room shows scouting
only (with a watchlist kept in the browser), and `/admin` says sign-in isn't set up.

---

## One-time setup (about 30 minutes)

You need to do these yourself: they create accounts and handle secrets.

### 0. Hosting: Cloudflare Pages
The site is built by GitHub Actions and uploaded to Cloudflare Pages: by the EA sync after every check, and by
**Publish site** (`.github/workflows/site-publish.yml`) after every push to main. Nothing builds on Cloudflare's side,
so it doesn't matter who wrote a commit. (Vercel's free plan refuses to build a private repo's commits written by
anyone but you, which is why the sync's updates never went live there.)
1. Make a free Cloudflare account. Copy the **Account ID** (Workers & Pages overview, right side, or the URL after
   `dash.cloudflare.com/`).
2. **My Profile → API Tokens → Create Token → Create Custom Token**: permission **Account → Cloudflare Pages → Edit**,
   your account only. Nothing else.
3. GitHub → magtussite → **Settings → Secrets and variables → Actions → Secrets**: add `CLOUDFLARE_API_TOKEN` (the
   token) and `CLOUDFLARE_ACCOUNT_ID` (the id). Add the two variables from step 4 as well.
4. **Actions → Publish site → Run workflow**. The first run creates the Pages project and prints its address
   (`https://magtussite.pages.dev`, unless that name was taken).

`app/public/_headers` sets how long browsers cache each kind of file. Unknown addresses get the app's page (Pages
does that when there's no top-level `404.html`); a missing file under `/data/` gets a real 404 (`app/public/data/404.html`).

### 1. Create the Supabase project
1. Go to supabase.com, create a project (the free plan is enough). Pick a region near you.
2. In the project: **SQL Editor → New query**, paste all of [`supabase/schema.sql`](../supabase/schema.sql), press **Run**.
   It creates the tables, the rules for who may do what, and switches on live updates. It's safe to run again
   whenever that file changes.

   A member's Discord id is read from Supabase's own sign-in record (`auth.identities`), which members can't edit,
   and that record always wins: every sign-in sets the id on file to the one Discord signed them in with, and
   empties it if they have no Discord sign-in. Supabase links a Discord account to at most one sign-in, so a wrong
   id on another member's row (left from an older version that trusted editable metadata) is emptied when the
   real owner signs in, and both cases are written to **Activity** as warnings (once a day each). Nobody's
   **team** is changed by that: the warning says an admin should check it. The script also makes one Discord id
   belong to one member (index `members_discord_id_key`). If two members already share an id it skips that
   index and prints a `NOTICE` saying how to find them. Clear the wrong ones, then run the script again.

   **How to check it** (after running the script; any signed-in member can do this, ideally on a spare account):
   1. On the signed-in site, open the browser console and try to change your own Discord id the way a member could.
      The site's client isn't reachable from the console, so this calls Supabase's sign-in API directly (the
      publishable key is public; use your own Project URL and key, which you note in the next item):
      ```js
      const BASE = 'https://<Project ID>.supabase.co', KEY = 'sb_publishable_…'
      const s = JSON.parse(localStorage[Object.keys(localStorage).find(k => /^sb-.+-auth-token$/.test(k))])
      await fetch(`${BASE}/auth/v1/user`, { method: 'PUT', headers: { apikey: KEY, Authorization: `Bearer ${s.access_token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { provider_id: '1' } }) }).then(r => r.json())
      ```
      The answer's `user_metadata.provider_id` should now read `"1"`: the change is accepted, which is why the
      database must not trust it. (No console handy? In the dashboard's SQL editor,
      `update auth.users set raw_user_meta_data = raw_user_meta_data || '{"provider_id":"1"}' where id = '<the member's id>';`
      does the same.)
   2. Sign out and sign in again.
   3. **Admin → Members**: your Discord id (under your name) and your team are the same as before, not `1`.
      Nothing about it appears in **Activity** either, because the forged value is simply never read.
   4. **Before turning on website trade requests**, once: list the members whose Discord id on file isn't the one
      Discord signed them in with (left over from before this fix). Run this in the SQL editor:
      ```sql
      select m.username, m.team, m.discord_id as on_file, i.provider_id as signed_in_as
      from public.members m
      left join auth.identities i on i.user_id = m.id and i.provider = 'discord'
      where m.discord_id is distinct from i.provider_id
      order by m.username;
      ```
      A row means that member's id (or lack of one) is wrong, and a wrong id decides who sees a trade offer, so
      these need fixing first. They fix themselves the next time each person signs in (`sync_me()` sets
      `discord_id` to `signed_in_as`, and empties it from another member's row that holds it); you can also make
      them sign in again, or fix a row by hand with
      `update public.members set discord_id = '<signed_in_as>' where id = '<the member's id>';` (empty the other
      holder's id first: one id fits one member). Either way, check the **team** of every member listed: the
      script never changes a team, so one given through a wrong id stays until you change it in **Admin → Members**.
      An empty `on_file` next to a `signed_in_as` just means that person hasn't signed in since this fix; it
      fills in at their next sign-in.
3. Note two values:
   - **Project URL**: `https://<Project ID>.supabase.co`, with the Project ID from **Project Settings → General**.
   - **Publishable key** (`sb_publishable_…`): from **Project Settings → API Keys**. It is meant to be public.
     (Older projects call it the "anon" key.)

   Never use the **secret key** (`sb_secret_…`, or `service_role`) anywhere in this site.

### 2. Set up Discord sign-in on the bot's application
The bot's existing application can do the sign-in too; you don't need a second one. (Make a separate one only if you
want the approval screen to show a different name or icon than the bot's.)

1. discord.com/developers/applications → open the bot's application.
2. **OAuth2**: copy the **Client ID** and **Client Secret**. The Client Secret is not the bot token. Discord only
   shows it once, so you may have to press **Reset Secret**; that leaves the bot token alone. If the bot's code or
   its Railway settings use the client secret anywhere, update it there too.
3. **OAuth2 → Redirects**: add `https://<your-project-ref>.supabase.co/auth/v1/callback`
   (Supabase shows this exact address on its Discord provider screen). Keep any redirects already listed.

Don't touch the **Bot** tab or the bot token: sign-in doesn't use them.

### 3. Connect them
1. Supabase → **Authentication → Providers → Discord**: switch it on, paste the Client ID and Secret.
   If there is an "Allow users without an email" switch, turn it on: the site doesn't use anyone's email.
   (Supabase's Discord sign-in may still ask for it on the approval screen.)
2. Supabase → **Authentication → URL Configuration**:
   - **Site URL**: `https://magtussite.pages.dev` (the address step 0 printed, if Cloudflare gave a different one)
   - **Redirect URLs**: add `https://magtussite.pages.dev/**` and `http://localhost:5173/**`
     (keep `https://magtussite.vercel.app/**` until you stop using the old address)

### 4. Tell the site
The site is built on GitHub, so the two public sign-in values go there.
GitHub → magtussite → **Settings → Secrets and variables → Actions → Variables** tab:

| Variable | Value |
|---|---|
| `VITE_SUPABASE_URL` | the Project URL from step 1 |
| `VITE_SUPABASE_ANON_KEY` | the publishable key from step 1 |

The server function behind the Import button reads them too. Cloudflare → **Workers & Pages → magtussite →
Settings → Variables and Secrets** (Production): add the same two as plain text, plus `GITHUB_DISPATCH_TOKEN` (see
step 7). Then run **Actions → Publish site → Run workflow**. The sidebar now has **Sign in with Discord**.

### 5. Sign in first
**The first person to sign in becomes the admin.** Sign in yourself before telling anyone. Check `/admin` opens.
After that, everyone who signs in is a plain member until an admin changes it.

### 6. Detailed EA sync logging (recommended)
Add the Supabase **secret key** (`sb_secret_…`, Project Settings → API Keys) to the site repo's GitHub secrets as
`SUPABASE_SECRET_KEY`. With it, every EA sync run:
- writes each step to the Admin page's **Activity** tab (started by whom, nothing new or what was imported, the
  build, the push, the publish to Vercel, and any error with its message);
- (it used to send `Side Scripts/Data/discord_ids.csv` for team links; the Discord bot keeps those now, see 12).

The secret key stays in GitHub. Never put it in Cloudflare, Vercel or anywhere with `VITE_` in the name.

### 7. The "Import from EA" button (optional)
The button starts the same GitHub job that runs every two hours. It needs a GitHub token that only the server sees:
1. GitHub → Settings → Developer settings → **Fine-grained tokens** → generate one for the `magtussite` repository
   only, with **Actions: Read and write**. Nothing else.
2. Put it in Cloudflare as `GITHUB_DISPATCH_TOKEN` (Workers & Pages → magtussite → Settings → Variables and Secrets,
   Production, type **Secret**). Then run **Actions → Publish site**.

How it stays safe: the browser never sees that token. It sends the member's own sign-in to `app/functions/api/ea-sync.js`,
which asks the database whether that member has the `ea.import` permission before starting anything.

### 8. The two-hourly timer (needed)
GitHub's own schedule for the EA sync is unreliable: on this repo it fired once in 33 hours. The database starts the
sync instead, every two hours at 17 past, the same way the Import button does:
1. Supabase → SQL Editor: store a GitHub token in the vault. It can be the same token as step 7, or a new one with the
   same scope (`magtussite` only, **Actions: Read and write**). Type it in yourself:
   `select vault.create_secret('github_pat_…', 'github_dispatch_token');`
2. Run `supabase/ea_timer.sql`.
3. Test it now: `select public._ea_timer_tick();`. A new EA sync run should show on GitHub's Actions tab within a
   minute. If GitHub refuses the token, the next tick writes the reason to Admin → Activity.

---

## Running a draft

1. **Publish the class** (any time before): `python draft_class.py` builds
   `app/public/data/<m27>/draftclass_<year>.json` from the newest export in `Draft Class Scout/classes`. Commit
   and push. The Draft room now shows scouting for it. Rerun it whenever you edit the class or want fresh team needs.
2. **Set up** (Admin → Draft → *Set up the draft*): saves the pick order so traded picks can be moved. Members see
   no change.
3. **Rehearse if you like**: people who run the draft see a "Live board (preview)" tab. Entered picks are hidden
   from everyone else until the draft is activated. *Reset the draft* wipes a rehearsal.
4. **Draft night**: *Activate the draft*. The live board opens for everyone. As Madden makes each pick, find the
   player and confirm. The clock restarts by itself for the next pick; at zero it waits for Madden.
5. **During**: *A pick was traded* moves a pick; *Correct an earlier pick* fixes a mistake; *Undo* takes back the
   latest pick; the clock can be paused, restarted or extended.
6. **After the last pick** the draft marks itself complete and the board stays up as the results.

---

## Who can do what

A member is an **admin** (everything) or a **member** with any of these ticked on Admin → Members:

| Permission | Allows |
|---|---|
| Run the draft (`draft.run`) | Enter picks, run the clock, fix a pick, move a traded pick |
| Manage the draft (`draft.manage`) | Set up, activate, complete or reset a draft |
| Manage members (`members.manage`) | Change which team a member owns (the bot does it, for a Discord admin) |
| Manage draft picks (`picks.manage`) | Import who holds each pick, move one, or record a trade made in another bot (at once, without the bot) |
| Import from EA (`ea.import`) | Start an EA import |

Only admins change roles and permissions, and the last admin can't be demoted.

These rules are enforced in the database, in `supabase/schema.sql`, and for teams by the Discord bot (see 12).
The website hiding a button is only tidiness.

---

## How it's built (for changing it later)

```
app/src/lib/live/
  types.ts      the shapes, the PERMS list, and the Backend interface every page talks to
  backend.ts    picks the backend: Supabase if configured, otherwise none
  supabase.ts   the real backend (the only file that knows Supabase exists)
  demo.ts       an in-browser stand-in for development
  auth.tsx      <AuthProvider> / useAuth(): who is signed in, can('some.permission')
  draft.ts      the scouting file's types, useLiveDraft(), useWatchlist()
app/src/pages/DraftRoom.tsx, Admin.tsx     the two pages
app/src/components/draft/                  the profile overlay and the live board
app/functions/api/ea-sync.js               the one server function (Cloudflare; app/api/ea-sync.js is the Vercel copy)
.github/deploy-cloudflare.sh               builds the site and uploads it (used by both workflows)
supabase/schema.sql                        tables, rules, and every change as a checked function
draft_class.py                             builds the scouting file
```

Common changes:
- **A new permission**: add a line to `PERMS` in `types.ts`, check it with `can('x.y')` in the page and
  `has_perm('x.y')` in the database function that does the work. The Members table picks it up by itself.
- **A new admin tool**: write a component in `Admin.tsx`, add one line to `TABS`.
- **A new thing a member can save** (a favourite team, say): a table like `watchlist` with the same "only my own"
  rule, and two methods on the Backend.
- **A different database some day**: write one new file that implements `Backend`. No page changes.
- **Scouting wording, grades, how much is hidden**: `draft_class.py` (the knobs are commented where they're used).

### 9. MC wallets (optional)
A signed-in member sees their MC wallet on their Account page: the balance, every move the bot made for them (bets,
payouts, trades) and their slice of the server's MC. Commissioners get **Admin → MC**: the MC in circulation and
every wallet. All of it is read-only. The site never moves MC.

The numbers aren't in Supabase. The bot writes every MC move to its own database (MongoDB Atlas), and UnbelievaBoat
holds the balances. The site's server function `app/functions/api/wallet.js` reads both for whoever is signed in.

1. **A read-only database user.** MongoDB Atlas → the bot's project → **Database Access → Add New Database User**:
   password sign-in, built-in role **Only read any database**. Copy the cluster's connection string (**Connect →
   Drivers**) and put that user's name and password in it.
2. **Let Cloudflare in.** Atlas → **Network Access**: Cloudflare has no fixed addresses, so the list must allow
   `0.0.0.0/0` (the bot on Railway very likely needs the same, so it is probably there already).
3. Cloudflare → **Workers & Pages → magtussite → Settings → Variables and Secrets** (Production), type **Secret**:

   | Name | Value |
   |---|---|
   | `MONGODB_URI_READONLY` | the connection string from step 1 |
   | `UNBELIEVABOAT_TOKEN` | optional: the UnbelievaBoat application token the bot uses |
   | `DISCORD_GUILD_ID` | optional (plain text is fine): the Discord server's id |

   Without the last two, a wallet shows the balance the bot noted after its last move instead of the live one, and
   there is no "share of the server" or bank balance. With them the site asks UnbelievaBoat directly (it only ever
   reads). That token can also change balances, so it goes in as a Secret and nowhere else.
4. Run **Actions → Publish site**. The publish turns on Cloudflare's Node.js mode for the project by itself (the
   `nodejs_compat` flag, which the database driver needs). If Cloudflare ever refuses the wallet function, the publish
   goes out without it and says so in Admin → Activity, so the league's data never waits on this.
5. To let someone who isn't an admin see Admin → MC, tick **See every wallet** for them on Admin → Members.

Who sees what: anyone signed in sees their own wallet. Members with a team can open another member's (like `/wallet`
in Discord). Every wallet at once needs the `mc.view` permission. `node app/server/wallet.test.mjs` checks all of that
against stand-ins.

### 10. Trade cards (nothing more to set)
Every trade built in Discord with `/trade` has a page: `/trades` lists them, `/trades/T12` is one trade drawn as a
card (both sides, what each piece is worth, which way it leans, the committee's vote, where it stands). The bot
posts that link with the trade. The page is read-only.

It reads the bot's records through `app/functions/api/trades.js`, with the same `MONGODB_URI_READONLY` secret as the
wallets (step 9). It needs nothing else, and works without sign-in being set up at all.

Who sees what (`app/server/trades.js`): anyone with the link sees a trade once it has been sent to the committee,
with the vote count and who voted which way (a veto takes no reason now; older trades keep theirs), all public (signed
out included). Signed-in team owners and staff also see the trade's history.
A trade still being built is shown only to its two owners and staff. `node app/server/trades.test.mjs` checks all of
that against stand-ins.

What the league keeps: a trade still being built is wiped 24 hours after it was started, and a called-off trade
isn't kept at all. The bot deletes both; the site stops showing them at once either way. Vetoed, voting, approved
and completed trades stay. An approved trade shows as **Completed in game** as soon as the site's latest pull from
Madden has every player it moved on his new team (the bot marks it done too). Picks never decide it: the pick ledger
moved them when the trade was approved, so a trade of picks or MC alone waits for an admin's Done (`/trade done`).
While the committee votes, the card says which way it's leaning.

What MC counts for in a trade is the commissioner's table, copied from the bot (`MC_POINTS` in
`app/server/trades.js`, the bot's `MC_PICKS`). If the table changes in the bot, change it there too.

### 11. Making trades on the site (offers)
`/trades/new` builds a deal. **Send offer** sends it privately to the other owner (both approve, then it goes to the
committee); **Submit trade** sends it straight to the committee. `/trades/offers` lists a member's offers. Only the
two owners ever see an offer. **Auto-balance** uses `app/server/balance.js`, a copy of the bot's
`bot/trade_balance.py`; both run the same cases (`app/server/balance.cases.json` must stay byte-identical to the bot's
`tests/fixtures/balance_cases.json`).

The site never changes a trade itself. It writes a request into the `site_inbox` collection in the bot's database;
the bot picks it up within a few seconds, checks it with the same rules as Discord, and writes back the answer.

Turn it on, in this order:
1. **Do step 1.2's check first.** The schema fix must be applied (re-run `supabase/schema.sql`) and the "Before turning
   on website trade requests" query must come back clean. Until then a member could pose as another owner.
2. **MongoDB Atlas → Database Access → Custom Roles → Add**: name `siteInbox`, action **insert** on collection
   `site_inbox` of the bot's database (`magtusbot` unless `MONGODB_DB_NAME` says otherwise). Nothing else.
3. **Database Users → Add New Database User**: password login, role `siteInbox` only. Copy its connection string.
4. Check the read-only user from step 9 can read every collection in that database (role `read` on the database);
   the site reads the bot's answers from `site_inbox` with it.
5. **Cloudflare → the Pages project → Settings → Variables and Secrets → Production → Add**: `MONGODB_URI_INBOX` =
   that connection string, type **Secret**.
6. **GitHub → Actions → Publish site → Run workflow**, so the setting takes effect.
7. In Discord, give the bot **Manage Channels** and **Manage Permissions** on the **Trade Chats** category (id
   `1579954816132841593`, the *Trade chats category* in `/settings`). Every offer gets its own private text channel there
   (only its two owners, the bot and the trade override role can see it), and the offer isn't made if the bot can't open
   one. There are no trade DMs any more, so there's nothing else to set up for them.

**Committee voting on the site.** On `/trades/T12` a member of the trade committee sees **Approve** / **Veto** for a pending
trade (and can change their vote) unless their own team is in it. A member holding the **trade override role**
(the bot's *Trade override role* setting, nobody else, not even other Discord admins) also sees **Force approve** /
**Force deny** and **Cancel trade** (open or voting) / **Remove** (vetoed or completed; an approved trade can't be
removed, because its MC has moved). These go through the same inbox (`trade.vote`, `trade.force`, `trade.cancel`; no
team needed) and the bot checks the member's Discord roles itself, with the same rules as the Discord buttons. Which
buttons show comes from the bot's `trade_roles` document (kind `trade_roles`, id `current`: the committee and
override members' Discord ids), which the bot refreshes every 10 minutes, so a newly added committee member may need
up to 10 minutes before the buttons appear. It needs the bot's **Server Members Intent**, as the committee's size does.
No extra setting is needed on the site.

Without `MONGODB_URI_INBOX` the builder still shows, and sending says the site isn't connected yet.
`node app/server/offers.test.mjs` and `node app/server/balance.test.mjs` check the rules against stand-ins.

### 12. Who runs each team, and who holds each pick (one record of each)
The site and the Discord bot use the same record of each:
- **Who runs each team** is the bot's `team_stint` documents. `/team assign`, `/join` and the Admin page's **Members →
  Every team** board change it; the board files a request (`team.assign` / `team.unassign`) that the bot carries out.
  After every change the bot writes the website's copy (`team_links` with source `bot`, and `members.team`) with the
  secret key, and puts the whole copy right every 5 minutes. On the site, a member's team comes from the bot's record
  (`whoIs` in `app/server/bot.js`); the website's copy is only used while the bot's database can't be reached, and for
  a team the bot has nobody on yet.
- **Who holds each pick** is the pick ledger: one row in this site's own database (`pick_ledger`), which the site and
  the bot both read and write. The Admin page's **Draft picks** tab imports it from Madden's draft pick screens (a
  file) or moves one pick by hand (`picks.import` / `picks.set`), and records a pick trade made in another bot, both
  sides in one step (`picks.transfer`; the bot's `/magpicks transfer` does the same). These go through `/api/picks`
  and count at once, whether or not the bot is running. An approved trade moves its picks in it by itself (the
  bot). Every trade page shows it (owners from the ledger, slots and values still from `trade.json`); before the first
  import, everything goes by `trade.json` as before. When it can't be read, the pages say so and show the last list
  that browser saw.

The bot only changes a team for a **Discord admin** (the server's owner, an administrator, the `ADMIN_ROLE_ID` role, or
Manage Server when that isn't set), checked in Discord on each request; on the site the tab needs **Manage members**, but
that only hides buttons. Draft picks go by the site's own **Manage draft picks** (`picks.manage`), which the database
checks on every change: being a Discord admin neither gives it nor is needed. Every change is a line in Activity.

Turn it on, in this order:
1. **Supabase → SQL Editor**: re-run `supabase/schema.sql`. It lets `team_links` hold the bot's rows, stops the Admin
   page changing a member's team directly (only the bot does, with the secret key), retires the old link box, and
   makes the `pick_ledger` table. Do this before the bot: the new bot can't handle trades until the table is there.
2. **Deploy the bot** (Railway) with this change, and check its variables: `SUPABASE_URL` and `SUPABASE_SECRET_KEY`
   must both be set, or the bot changes teams in Discord but says the website wasn't updated, and keeps a pick list
   of its own that the site can't see (its log has an error about it at start).
3. **Publish the site** (GitHub → Actions → Publish site → Run workflow). Teams need `MONGODB_URI_READONLY`
   and `MONGODB_URI_INBOX` (steps 9 and 11); draft picks need nothing new.
4. **Admin → Draft picks → Import from Madden**: upload the pick file (columns `owner_team,year,round,pick,from_abbr`;
   `from_abbr` blank for a team's own pick, else the original team's abbreviation, e.g. `DEN`). Check the preview of
   what changes hands, then Import. The first year must be complete; later years can be partial.
5. **Admin → Members → Every team**: check every team's owner. A team whose owner was only ever linked by the league
   file has nobody in the bot yet: pick the member, or type their Discord ID. Until a team has someone in the bot, a
   member's old link to it still counts on the site.
6. Give **Manage draft picks** to anyone besides admins who should import picks (Admin → Members), if anyone.

`node app/server/league.test.mjs` and `picks.test.mjs` check the site's half against stand-ins; the bot's
`tests/test_picks.py` and `test_picks_store.py` the bot's. The rules about picks are in both (`app/server/picks.js`,
the bot's `bot/picks.py`), held together by one file of cases (`picks.cases.json`).

### Working on it without touching the real database
With the dev server running, in the browser console:

```js
localStorage.setItem('liveDemo.on', '1'); location.reload()
```

Sign-in then uses made-up members kept in that browser: `liveDemoAs` = `u-admin` (default), `u-owner` or `u-fan`
picks who you are. It follows the same rules as the database. It only exists in development builds.
`localStorage.removeItem('liveDemo.on')` turns it off.

To develop against the real project instead, put the two `VITE_SUPABASE_…` values in `app/.env.local` (never
committed). With that file there, `npm --prefix app run dev -- --mode demo` still gives you the stand-in
(`app/.env.demo` blanks the two values for that mode); it includes made-up MC wallets and trades.

---

## Things to know
- **Free plan pause**: Supabase pauses a free project after about a week with no activity. Open the site (or the
  Supabase dashboard) the day before a draft, or use the paid plan for that month.
- **What is stored about a person**: their Discord id, display name and avatar address, the team and permissions
  you give them, and their watchlist. Supabase's own sign-in records may also hold their Discord email address,
  which the site never reads or shows.
- **If live updates ever stall** the page re-reads the draft every 15 seconds anyway, and again whenever the tab
  comes back into view.
- **Not built yet**: the Discord bot doesn't read the live draft, so it won't announce its picks until it's taught to
  (same tables, same rules).

## Owners who are out (CPU teams)

When an admin marks an owner out (`/activity out` in the bot), their team plays as a CPU team until they're back. The bot
saves the list as the `activity_outs` document (`team`, `since_week`, `return_week`; no Discord ids or names) every 5
minutes and right after `/activity out` / `/activity in`. `app/functions/api/outs.js` reads it with the same
`MONGODB_URI_READONLY` secret (nothing new to set up; without it nobody shows as out).

- The team page and game previews say "CPU until Wk N" ("CPU" with no return week): `app/src/lib/outs.ts`.
- Odds: for a game still to play, a person against a CPU team (no owner, or out that week) is 90% / 10%, CPU against CPU
  is 50 / 50. `applyCpuOdds` (`app/server/outs.js`) does it once when `league.json` loads (`fetchJson` in `lib/data.ts`), so
  every page that reads a game's `line.hwp` (team pages, previews, the home page, the schedule, What-If) gets it.
  What it can't change: numbers the site's Python build computes ahead of time with no view of the live out list (playoff,
  seed, clinch, draft and awards odds, the Game of the Week ranking, projected wins), and `/matchup`'s what-if picker.
  They use the model's win chances until the next publish.
