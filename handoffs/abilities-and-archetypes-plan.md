# Plan: archetype calculator + ability eligibility

## Decisions
- **One engine, in the site's Python data build.** It writes `abilities.json` per season. The bot reads that over HTTP (`bot/site_data.py`, the same way it reads `players.json`) and does no maths. The site renders the same JSON. So there's no second copy of the logic to drift.
- **Sources of truth, copied into the site repo and loaded from file:**
  - `data/abilities/Madden27_Abilities_by_Position.csv`, from `C:\Users\tripl\Downloads\Madden27_Abilities_by_Position.csv`, unchanged.
  - `data/abilities/maddenGradeWeights.json`, from `C:\Users\tripl\OneDrive\Desktop\Everything\Coding\CFB\CFB Transfer Application\data\maddenGradeWeights.json`.
  - Swapping either file and rebuilding is the whole update.
- **Python port of `maddenOverall.js`** (CFB Transfer Application `lib/maddenOverall.js`, 203 lines, `fs`/`path` only), as `madden_grade.py` with `grade_all` and `best_grade`.
  - Parity test: dump every current player's ratings, run the JS and the Python on them, and require identical archetype grades for 100% of players. Node is available locally. The test is skipped with a notice if the CFB folder isn't present.
- **Ratings source:** `cards.json` has the full column set, so use it: `cols`, and per-player values. `players.json` ratings are sparse. Write one map from site keys to Madden field names, e.g. `aware` → `AwarenessRating`, `speed` → `SpeedRating`, `tough` → `ToughnessRating`. Any weight key with no source is a reported gap, never guessed.
- **Calibration (the "run tests" part):** for every current player, compare the calculator's best overall against EA's stored `ovr`. Report:
  - % exact, % within 1, mean error, by position
  - the 10 worst players
  Each player gets `ovr_match: exact|close|off` (off = more than 2 points). Ability rows for an `off` player are marked "estimated".
- **Equipped abilities:** from `cards.json` `info[pid].abilities`.
- **Dev trait:** from `players.json` `dev`.

## Eligibility rules
Follow the pasted spec exactly:
- Map positions: LE/RE→EDGE, LT/RT→OT, LG/RG→OG, FS/SS→S, LOLB/ROLB→OLB, MLB→MLB, K/P→K/P.
- Row rating = OVR if "Any (Overall)", else that archetype's calculated rating.
- Tiers:
  - Bronze = rating.
  - Silver = rating plus all Silver attributes.
  - Gold = rating plus all Gold attributes.
  - Report the highest tier met.
- **Close:** within 3 points of Bronze, or of the next tier. List each shortfall as attribute and points.
- **X-Factor:** rating check plus X-Factor dev trait. X-Factor slot only.
- **Superstar:** needs a dev trait in the config list (default Superstar, X-Factor). Show the Ability Slots column. Slot unlocks aren't in the export, so slots are shown, not enforced.
- **"Cannot be equipped"** rows: skipped, but shown as "Has it" if equipped.
- **"Not listed (site page broken)"** rows: "Requirements unknown – admin review", never eligible.
- Attribute names in the CSV ("Throw Under Pressure", "Change Of Direction"…) map to site keys. Write one table for this. An unknown name fails the build loudly.
- A missing needed rating gives "missing rating: X", not a guess.

## Output: `app/public/data/<season>/abilities.json`
- Per player: archetype ratings (all), best archetype, `ovr_match`, equipped, eligible (ability, type, tier, slots, estimated?), close (ability, missing list).
- Also an index by ability name → qualifying players sorted by tier, then rating. This powers `/abilities who`.
- Don't output "not eligible" lists; the site/bot can derive them if asked.
- Plus a calibration block.

## Bot
`/abilities player:<name>`, `/abilities team:<team>`, `/abilities who:<ability>`, with autocomplete from the JSON. Public replies, no pings. If the reply is too long, split it into pages or truncate it, with a link to the site. No assignment or approval logic: the shop stays manual.

## Site
- The player page's Abilities card gets "Eligible now" and "Close" sections, with "Show not eligible" collapsed.
- A new `/abilities` page: search an ability, see who qualifies.

## Tests
- Python unit tests for the tier logic, using made-up players. Each case is one test:
  - Bronze only
  - Silver, short by N
  - Gold
  - X-Factor without the dev trait
  - "3 or 4" slots shown
  - broken row never eligible
  - Any (Overall)
  - position mapping
  - missing rating
- JS/Python parity test.
- Calibration run printed.
- Bot tests for the command formatting from a fixture JSON.
- Everything passes: the site build, the bot's `run_all`, and ruff.
