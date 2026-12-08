# Live features: sign-in, members, the Draft room, the Admin page

Most of the site is static files that GitHub publishes every week. A few things can't work that way because they
change by the second or belong to one person. Those live in a small database (Supabase):

| What | Where it lives | Who can change it |
|---|---|---|
| Who has signed in, their team, what they may do | `members` table | Admins (Admin page → Members) |
| Each member's starred prospects | `watchlist` table | Only that member |
| The live draft: status, order, clock, picks | `drafts`, `draft_picks` tables | People who run or manage the draft |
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

### 6. Detailed EA sync logging and automatic team links (recommended)
Add the Supabase **secret key** (`sb_secret_…`, Project Settings → API Keys) to the site repo's GitHub secrets as
`SUPABASE_SECRET_KEY`. With it, every EA sync run:
- writes each step to the Admin page's **Activity** tab (started by whom, nothing new or what was imported, the
  build, the push, the publish to Vercel, and any error with its message);
- sends `Side Scripts/Data/discord_ids.csv` to the database, so an owner listed there gets their team the moment they
  first sign in. Links can also be added or changed by hand on Admin → Members → Discord links (those always win).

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
| Manage members (`members.manage`) | Change which team a member owns |
| Import from EA (`ea.import`) | Start an EA import |

Only admins change roles and permissions, and the last admin can't be demoted.

These rules are enforced in the database, in `supabase/schema.sql`. The website hiding a button is only tidiness.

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
with the vote count. Signed-in team owners and staff also see who voted, each veto's reason and the trade's history.
A trade still being built is shown only to its two owners and staff. `node app/server/trades.test.mjs` checks all of
that against stand-ins.

What the league keeps: a trade still being built is wiped 24 hours after it was started, and a called-off trade
isn't kept at all. The bot deletes both; the site stops showing them at once either way. Vetoed, voting, approved
and completed trades stay. An approved trade shows as **Completed in game** as soon as the site's latest pull from
Madden has every player it moved on his new team and every pick with its new owner (the bot marks it done too).
While the committee votes, the card says which way it's leaning.

What MC counts for in a trade is the commissioner's table, copied from the bot (`MC_POINTS` in
`app/server/trades.js`, the bot's `MC_PICKS`). If the table changes in the bot, change it there too.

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
- **Not built yet**: the Discord bot doesn't read or write this database, so it won't announce picks or sync owners
  until it's taught to (same tables, same rules).
