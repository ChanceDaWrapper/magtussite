# Plan: the website replaces the graphics

Goal: everything the Side Scripts graphics and posts show (about 90 scripts) has a home on the site,
and the site still feels small.

**Built (2026-11-04):**
- the five menus with hover dropdowns, following the calendar
- hover tips on stat words
- the week hub: Players of the Week, the All-Week Team, report cards, scorigami, next week
- news (stories, storylines, the week's graphics)
- props for every game
- the GOTW slate
- clinch scenarios from week 15
- the Tank-O-Meter from week 12
- the offseason pages: draft grades, trades, futures
- the season review

**Left out on purpose:** the heat check.

**Next up:** a scouting page (matchup_scout / scout_extra).

## How it stays easy: five rules

1. **Five menus, never more:** This Week · League · Teams · Players · History, plus search.
   Every page lives under one of them.
2. **Most graphics become sections, not pages.** A graphic about one team becomes a section on the
   team page. A graphic about one player goes on the player page, and one about one game on the game
   page. Only league-wide views get their own page. That way most graphics land on
   pages that already exist.
3. **This Week is the front door.** It answers "what happened, and what's next?" Pick any past week
   and the whole page shows the league as it stood then. That replaces the weekly to_post folder.
4. **The site follows the calendar.** Draft, trade and preseason sections show in the offseason. The
   tank-o-meter and clinch scenarios show late in the season. The season review shows after the
   Super Bowl. Out-of-season things fold into History, so pages never pile up.
5. **One look everywhere:** the same cards, charts and tabs on every page. Each page opens with a
   short summary, with the depth underneath. Hover tips on stats replace the how-to-read guide.

## The map: every graphic and where it goes

✅ = already on the site, 🟡 = partly there, ⬜ = to build.

### This Week (new hub, one page per week)

| Section | Replaces |
|---|---|
| Headlines, stories, scores strip | ⬜ recap_poster, mspn_news, Data/news |
| Every game: final, line result, tale of the tape (links to the game page) | 🟡 game_recap (the game page exists) |
| Players of the Week, All-Week Team in formation | ⬜ potw, all_week_team |
| Heat check (on fire / ice cold) | ⬜ heat_check |
| Report cards (each team vs our projection) | ⬜ report_cards |
| Power movers, scorigami alerts, records broken | 🟡 power_cards (movers), scorigami |
| Next week: GOTW ballot and hype, lines, props | 🟡 gotw_vote, gotw_ballot, gotw_hype, gotw, props_card, vegas, props |
| Next week: scouting per game (mismatches, trends) | ⬜ matchup_scout, scout_extra |
| Clinch / elimination this week | ⬜ clinch |

### League

| Page | Replaces |
|---|---|
| **Standings**, with a "played games only" toggle (force wins and sims split out) and division cards | ✅ standings · ⬜ real_standings, division_cards, division_boards |
| **Power**, with a new "Team styles" tab: off vs def, luck, scoring DNA, streaks, ATS, chaos, close games, home/away, run/pass | ✅ rankings, power_race · 🟡 league_boards · ⬜ style_boards |
| **Playoffs**: odds ticker with weekly change, animated odds replay, projected bracket, seed scenarios, paths per team, spoiler, race for #1 pick | ✅ predictmadden, race_boards · ⬜ playoff_ticker, playoff_odds_race, bracket, seed_scenarios, playoffscenario, spoiler, tank_o_meter, draft.py |
| **Schedule**: road ahead, strength of schedule (played vs left, strength of victory), schedule luck, remaining grid | ✅ schedule · ⬜ road_ahead, schedule_strength, schedule_luck, schedule_grid |
| **AFC vs NFC** (new page): scoreboard, running tally, territory map, tug of war, by division, who carried each side, Conference Battle MC | ⬜ conferences, afc_vs_nfc, interconference_boards, interconference_map, tug_of_war, conference_battle, conference_battle_card |
| **Lines & Props** (new page): every line and prop, the model's report card (ATS, line accuracy, prop hit rates, calibration) | 🟡 schedule (picks) · ⬜ vegas backtest, props history |
| **Matchup machine** | ✅ |

### Teams

The team page gets tabs: **Overview · Schedule · Roster · Stats · Moves · History**.

| Tab | Replaces |
|---|---|
| Overview: rank and move, record and streak, odds, record against our lines, the story | ⬜ team_checkin |
| Schedule: results, road ahead, paths to the playoffs | ✅ results · ⬜ playoffscenario (per team) |
| Roster: starting lineup in formation, depth chart, ratings, age profile, cap | ✅ roster list · ⬜ lineup_card, roster_boards |
| Stats: team stats with league ranks, drives, value to the team | ✅ drives, value · 🟡 team_stat_leaders |
| Moves: trades (who won), draft class, pick ownership | ⬜ trade_lookback, draft_cards (per team), draft_picks |
| History: season EKG, past seasons, Wrapped at season end | ⬜ season_art, wrapped |

League-wide team views on the Teams page: ⬜ **position group rankings** (talent and production for QB,
HB, WR, TE, OL, DL, LB, CB and S: the nine `<group>_rankings` scripts) and ⬜ **cap and age** across
the league (roster_boards).

### Players

| Page | Replaces |
|---|---|
| **Leaders**, with position tabs (QB, RB, receivers, defense, kicking) and each tab's charts: gunslingers vs game managers, accuracy vs aggression, air yards, workhorse vs efficiency, YAC, hands, TD luck, QB + receiver stacks | ✅ stats explorer · ⬜ qb_boards, rb_boards, receiver_boards, defense_boards, qbrankings, tdratio |
| **Awards**: odds, races, MVP value, All-Pro teams | ✅ award_odds, award_odds_cards, award_races, MVP value · ⬜ allpro, awards |
| **Top 100**, with movement | ⬜ top100, top100_cards |
| **Longest plays** (runs, catches, field goals on a field) | ⬜ longest_plays, longest_fgs |
| **Fantasy**: projections, PPR leaders, Fantasy League | ⬜ fantasy.py, Fantasy League |
| **Player page**: the trading card look (rarity by dev), heat check, value, game log, career | ✅ page · ⬜ player_cards look |
| **Compare** | ✅ compare, compare_card |

### History

| Page | Replaces |
|---|---|
| **Record book**: Magtus Bowls and rings, scorigami, all-time records | ✅ |
| **Owners** | ✅ |
| **Mount Rushmore**: top careers by legacy score | ⬜ mount_rushmore |
| **Season review**, one per past season: champion, seeds, award winners (cover-story style), leaders, how our lines did | ⬜ season_review, yearbook, award_cards, magazine_cover |
| **Offseason** (front and center in the offseason): draft board, pick grades, class grades, redraft, offseason grades, trade scorecard, preseason futures | 🟡 draft classes · ⬜ draft_cards, draft_grades, draft_pick_card, redraft, offseason_grades, trade_winners, preseason_odds |

### Stays outside the site (for now)

These are videos and animations made to post directly in Discord: recap_video, gotw_intro,
power_card_anim, and the GIF versions of playoff_odds_race and longest_plays.

The site gets live, interactive versions of the last two. The video stays a video, and the site can
link to it.

Also outside: tools that aren't for viewers (negotiations, cfb_scheduler, maddenupload, brothers).

## The work, in phases

Each phase ends with a working, deployed site.

0. **Foundation:**
   - the five menus and page tabs
   - the This Week page shell with the week picker
   - calendar awareness
   - hover tips
   - shareable links for filters
   - upgrade React Router (see security)
   - go live on Vercel
1. **The weekly posts:**
   - This Week, last week: headlines, game cards, POTW, All-Week Team, heat check, report cards, scorigami
   - This Week, next week: GOTW, lines, props, scouting, clinch
   - the playoff ticker
2. **League depth:** Team styles, AFC vs NFC, Schedule (road ahead, strength of schedule, luck),
   Lines & Props with the model's report card, bracket and scenarios.
3. **Players:** position tabs with their charts, position group rankings, All-Pro, Top 100,
   longest plays, Fantasy, the trading card look.
4. **Teams:** the tabbed team page (check-in, lineup in formation, roster and cap, trades, paths).
5. **History and offseason:**
   - Mount Rushmore and the season review pages
   - the offseason hub: draft, grades, redraft, trades, futures
   - Wrapped
6. **Hands-off updates:** drop the zips in one place and the site rebuilds itself (see "Updates" below).

**How the data side works:** many graphics compute their numbers inside the drawing script. For each
one, the math moves into a shared function that both the graphic and `build_data.py` call. The
graphics keep working, and the numbers on the site and in Discord always match. No duplicate script
names, and the README gets updated as things move.

## Updates (phase 6)

Today the process is: zips → `python weekly.py` → `python build_data.py` → push.

The goal is that you upload the zips and the site rebuilds itself. There are two ways:

- **Simple:** a `publish.py` in League Website that does the whole chain in one command on your PC:
  import → build → commit → push. Vercel redeploys on the push.
  - Nothing new to secure.
  - Your PC still does the work.
- **Fully online:** Side Scripts goes into a private GitHub repo, and you upload the zips on
  GitHub's site. A GitHub Action runs the build and pushes, and Vercel deploys.
  - Works from your phone.
  - It means moving Side Scripts' data (about 140 MB) into a repo.

**Recommendation:** start with the simple way, and move online later if you want phone uploads.

## Security

The site is static, so there's very little to attack:

- no logins
- no database
- no server code
- nothing visitors type gets saved

What's worth doing:

| What | Why | Effort |
|---|---|---|
| 2-step login on GitHub and Vercel | Whoever can push to magtussite can change the site. Your accounts are the real lock | 5 min |
| Upgrade React Router (`npm audit fix`) | 7.9.4 has known bugs. Most only hit sites with a server (this one has none), but the upgrade costs nothing | 1 min |
| Security headers in `vercel.json` | Stops other sites framing the page, locks scripts to our own domain, etc. Standard for any site | 10 min |
| Decide how public it should be | The data shows gamertags and Discord names. Fine for most leagues, but it's the league's call. Options: public; unlisted (no search engines); or password-protected (Vercel charges for this; a free gate isn't real security) | a choice |
| Keep the repo free of secrets | Checked today: no tokens, passwords or webhooks in Side Scripts or the site. The poster's browser profile is temporary and not in the folder. The zip import only takes known file names, so a bad zip can't write elsewhere | done |
| If uploads go online | GitHub Actions secrets for the Vercel token, the narrowest permissions, and runs only from your own pushes | part of phase 6 |

Real security work only starts with features that save what people do: pick'em, comments, logins.
Then you need accounts, a database and abuse limits. None of that is in this plan.
