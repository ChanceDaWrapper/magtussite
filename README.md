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

## Looking at it

- Once: `npm --prefix app install`
- `npm --prefix app run dev`, then open http://localhost:5173
- `npm --prefix app run build` makes the finished site in `app/dist/` (what gets hosted; `app/vercel.json`
  has the hosting settings)
