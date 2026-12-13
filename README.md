# Magtus League Website

An interactive stats site for the league (pages and charts, no pictures). Five menus, each a hover
(or tap) dropdown:

- **This Week**: the **week hub** (scores, Players of the Week, the All-Week Team in formation, report cards,
  scorigami, and what's next), **news** (every week's stories and storylines, plus a few of that week's
  graphics), **schedule & lines**, **player props** for every game, the **Game of the Week** slate for every
  week left, and **clinch scenarios** late in the season
- **League**: standings, power rankings, playoff odds, clinch scenarios and the **Tank-O-Meter** (late in the
  season), drives
- **Teams**: every team page, the matchup machine, owners
- **Players**: stats (leaders, the advanced numbers the boards use, and the stat explorer), **advanced stats** (the
  QB / RB / receiver / defense boards as interactive charts), award races, MVP value, compare players
- **History**: the **season review** (any season), **playoff brackets** (every saved season, with who owned each
  team that season), **award winners** (every season since Season I), the record book, and last offseason's
  draft, trades and futures

The menus follow the calendar (`app/src/lib/phase.ts`, from where `build_data.py` says the season is):

| When | What changes |
|---|---|
| Preseason (nothing played yet) and offseason (Super Bowl played) | The first menu becomes **Offseason**: draft (every pick graded), trades (who's winning each deal), futures (preseason odds, and how they held up) |
| After the Super Bowl | The **season review** leads the offseason menu and the home page |
| Week 12 on (`TANK_FROM` in `site_extras.py`) through the playoffs | The **Tank-O-Meter** (race for the No. 1 pick) joins the League menu and home page |
| Week 15 on (`CLINCH_FROM`), regular season | **Clinch scenarios** show (menu, home page, week hub) |

Stat words with a dotted underline explain themselves on hover or tap (`app/src/lib/glossary.ts`). Search in
the header finds any team or player; the season picker covers every season the games file has.

## How it fits together

| Path | What it is |
|---|---|
| `build_data.py` | Turns the league exports into the site's data (`app/public/data/*.json`). It uses the Side Scripts folder next to this one (`Madden/Side Scripts`: its `Data/` and models), so keep the two folders side by side, or set `MADDEN_SIDE_SCRIPTS` |
| `publish.py`, `Publish.cmd` | The one-step weekly update: zips from Downloads -> imported -> site data -> committed and pushed |
| `site_extras.py` | The weekly and seasonal extras `build_data.py` adds, from the same Side Scripts code the graphics use (so the site and Discord always match): the season phase, report cards / All-Week Team / Players of the Week, news (`Side Scripts/core/newsroom.py`, or `Side Scripts/Data/news/week<N>.json` when it's there), props, the GOTW slate, clinch scenarios, No. 1 pick odds, the draft class and trades |
| `trade_values.py`, `trade-values.json` | Every rostered player's trade value (players.json `tv`, trade.json `players`): the league's calculator with its low-OVR rules (`low_ovr` in the JSON), placed on the trade builder's pick chart (Side Scripts `core/pick_ledger.py`). Checks: `python test_trade_values.py`; `python trade_values.py app/public/data/m27/s2` prints the top 15 |
| `app/public/news/` | A few of each week's graphics for the news page (WebP, 1600 wide), copied from `Side Scripts/graphs/<year>/week_NN/pictures/` when they're there. Which ones: `NEWS_IMAGES` in `site_extras.py` |
| `app/` | The site itself (React + Vite) |
| `.cache/` | Past weeks' playoff odds, simulated once (rebuilt automatically when an old result changes) |

## Updating it each week

1. Download from Neon into your Downloads folder: the **basic** export, and one **stats** export per week
   (just that week). Download them in week order.
2. Double-click **`Publish.cmd`** (or run `python publish.py`). That's it: it imports the zips (each stats
   zip goes to the next week that's been played but has no stats; ones already used are recognized and
   skipped), saves the week's power rankings and league records, rebuilds the site's data, and commits and
   pushes this folder and Side Scripts' `Data/`. About a minute (longer the first time the news is
   written). No graphics: `python weekly.py` in Side Scripts still makes those when you want them.

`python publish.py --local` does steps 1-3 only (nothing committed), to look first with `npm run dev`;
`--no-push` commits without pushing. `python build_data.py` alone rebuilds from what's already imported.

The history pages read `Side Scripts/Data/league_records/`: `champions.csv`, `awards.csv` and `owners.csv`
are kept by hand (after each title game, add the bowl; after each awards post, add the winners); the
brackets come from `games.csv` and `seeds.csv`, which the publish (and the weekly run) save and never delete.

## Starting a new season (same Madden)

What happens by itself, once the EA sync pulls the new season:

- **The season folder**: a new `seasonIndex` in the games file is a new season (`app/public/data/m27/s3/`, ...), and
  the season before it stays as it was. A season with only its preseason games builds with no games: phase
  "preseason", every team 0-0, and no odds, schedule strength, GOTW slate or props until the regular-season
  schedule is in.
- **The draft year**: `trade.json` moves to the next three drafts as soon as the drafted class shows on the rosters
  (100+ rookies drafted in rounds 1-7 with that `rookieYear`, `site_extras.next_draft`), even before MC_draft.csv
  has it. The held draft's picks drop out; until the new season's games start, every pick counts as mid-round (16).
- **The bot follows**: it reads `index.json` / `trade.json` for the current season and its draft years, the trade
  window opens in the offseason and preseason on its own, each season's activity is counted on its own (a new season
  starts at zero), and GOTW / props are cleared for the old season (the site drops those files once they're out of
  date and writes the new season's when its schedule is in; a Game of the Week bet still open from the old season
  waits for the bot's `/gotw closeold`).

What to do by hand:

1. **Neon basic import** (`Publish.cmd`) after the Madden draft and after offseason trades, if you want
   `MC_draft.csv` (the draft class pages) and `MC_trades.csv` (pick ownership) up to date: the EA sync doesn't
   bring either.
2. **Side Scripts `core/seasondata.py` `STARTING_QB`**: add the new calendar year's rows (starters the export can't
   tell, e.g. a rookie QB), and **`Data/gotw_picks.csv`**: the new year's Game of the Week picks.
3. **The bot's legacy season offset**: only for a new Madden (`seasonIndex` starts again at 0), never for a new
   season of the same one.
4. **Dry run first**: `python scripts/dry_run_new_season.py` builds the offseason, the drafted class, a
   preseason-only new season and a scheduled one from a copy of Side Scripts into a scratch folder (nothing here or in
   Side Scripts changes) and checks each one; `--quick` is faster, `--help` for the rest.

Known limits:

- A trade of picks only isn't marked done by itself (nothing on the rosters changes): an admin marks it with the
  bot's `/trade done`.
- Offseason roster moves (re-signings, cuts, the draft class) only come in when EA advances the franchise and the
  sync pulls it.
- No real offseason or preseason EA export has been seen yet: save the first one (`Data/history/`, the raw pull)
  as a sample, and run the dry run against it.

## Looking at it

- Once: `npm --prefix app install`
- `npm --prefix app run dev`, then open http://localhost:5173
- `npm --prefix app run build` makes the finished site in `app/dist/` (what gets hosted; `app/vercel.json`
  has the hosting settings)
