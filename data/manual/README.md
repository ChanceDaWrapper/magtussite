# Hand-collected stats the EA export doesn't carry

`m27/sN/` matches the site's season folders (app/public/data/m27/sN).

- `MC_tfl.csv`: tackles for loss from the game's defense leaderboard (player__rosterId, player__fullName,
  team__displayName, defTotalTFL). The list only shows leaders: a player who isn't on it is blank, not 0.
- `MC_blocking.csv`: offensive line from the game's blocking leaderboard (rosterId, fullName, team, position,
  gamesPlayed, downsPlayed, sacksAllowed). Regular season.
- `picks_import.csv`: who holds each draft pick (owner_team, year, round, pick, from_abbr, orig), built from Madden's
  draft pick screens. It's the file to load on Admin > Draft picks > Import. Last updated 2026-12-26.

Season 2 (2028) was read off screen recordings of the in-game stat lists on 2026-12-22 and matched to rosterIds
(282 TFL rows: 270 exact, 12 likely; 222 OL rows, all exact).
