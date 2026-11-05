# Magtus League Website

An interactive stats site for the league (pages and charts, no pictures):

- **Home**: latest scores, power top 10, Super Bowl odds, award favorites, stat leaders, next week's lines
- **Standings**: division / conference / league, with playoff and division odds
- **Power rankings**: the ranking race, offense vs defense, luck meter, strength of schedule
- **Playoff odds**: every outcome from 10,000 simulated seasons, seed chances, win totals, the race week by week
- **Awards** and **MVP value**: each contender's case (stats / value to his team / record / QB), value vs winning, the value race, with-and-without records
- **Stats**: leaders and a full stat explorer (team, position, rookies, minimum games, per game)
- **Drives**: how every possession ends, efficiency, week by week
- **Schedule**: every game with the model's line, upsets, nail-biters, how the model's picks did
- **Matchup machine**: the model's line for any two teams plus a tale of the tape
- **Compare**: up to three players side by side
- **Team, player and game pages**: box scores, drive by drive, rosters, game logs, ratings, careers
- **Owners** and the **record book**: owner records and head-to-heads, Magtus Bowl history and rings, scorigami, all-time records, draft classes

Search in the header finds any team or player; the season picker covers every season the games file has.

## How it fits together

| Path | What it is |
|---|---|
| `build_data.py` | Turns the league exports into the site's data (`app/public/data/*.json`). It uses the Side Scripts folder next to this one (`Madden/Side Scripts`: its `Data/` and models), so keep the two folders side by side, or set `MADDEN_SIDE_SCRIPTS` |
| `app/` | The site itself (React + Vite) |
| `.cache/` | Past weeks' playoff odds, simulated once (rebuilt automatically when an old result changes) |

## Updating it each week

1. Load the week's exports the usual way in Side Scripts (`python weekly.py`, or `python core/datafiles.py`
   to just import the newest Neon zips from Downloads).
2. Here: `python build_data.py` (about 20 seconds). `--quick` skips the odds history and award odds
   and keeps the last ones.

The Magtus Bowl list comes from `Side Scripts/Data/league_records/champions.csv` (kept by hand: add a row
after each title game).

## Looking at it

- Once: `npm --prefix app install`
- `npm --prefix app run dev`, then open http://localhost:5173
- `npm --prefix app run build` makes the finished site in `app/dist/` (what gets hosted; `app/vercel.json`
  has the hosting settings)
