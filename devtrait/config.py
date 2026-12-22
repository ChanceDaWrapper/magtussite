"""
Every tunable knob for the dev trait system lives here.

Nothing in this file is derived from anything else -- change a number, rerun,
see the difference. regression.py reads these and does not hardcode any of them.
"""

# ---------------------------------------------------------------------------
# 1. COMPONENT WEIGHTS
# ---------------------------------------------------------------------------
# How much each input contributes to a player's score.
#
#   stat  -- percentile of the player's production within his position group
#   age   -- explicit curve below; younger = more upside
#   ovr   -- percentile of his Overall within his position group
#   team  -- inverse of his team's win pct (bad teams get a nudge up)
#
# These do NOT have to sum to 1.0 -- they are normalised at runtime, so only
# their ratio to each other matters. Write them however reads best.
# Overall carries the most weight, slightly ahead of production. That is a
# deliberate call for a Madden league rather than a hedge: the rating is the
# one number that means the same thing at every position and in every week of
# the season, while counting stats swing with scheme, snap share and missed
# time. Age sits at zero -- the age curve is still there and still configured,
# it just isn't part of the grade unless you raise this. Team record barely
# registers, enough to nudge a good player on a bad roster and no more.
WEIGHTS = {
    'stat': 0.437,
    'age':  0.000,
    'ovr':  0.505,
    'team': 0.058,
}

# Flat score bonus per tier the player is ALREADY at (xfactor=3, star=1, ...).
# This is what stops the projection whipsawing year to year: an incumbent has to
# be clearly beaten to lose his slot, not just edged out. Set to 0 for no inertia.
INERTIA_BONUS = 3.0


# ---------------------------------------------------------------------------
# 2. AGE CURVE
# ---------------------------------------------------------------------------
# (max_age, score) -- first matching row wins. Anything older gets AGE_FLOOR.
# Scores are on the same 0-100 scale as the percentile components.
AGE_CURVE = [
    (23, 100),
    (26,  80),
    (28,  60),
    (30,  40),
    (32,  20),
]
AGE_FLOOR = 0

# If True, age can only ever hurt a player, never help: anything scoring above
# AGE_NEUTRAL is clamped down to it. Use this if you want age to act purely as a
# regression trigger for older players instead of a boost for young ones.
AGE_PENALTY_ONLY = False
AGE_NEUTRAL = 60


# ---------------------------------------------------------------------------
# 3. LEAGUE TARGETS
# ---------------------------------------------------------------------------
# The aimed-for number of each trait across the whole league.
# Madden's own defaults are roughly 75 xfactor / 100 superstar.
LEAGUE_TARGETS = {
    'xfactor':   40,
    'superstar': 90,
    'star':      350,
}

# How each tier's league target is split across the position groups.
#
#   'population' -- each group's share of every tier is its share of the
#                 whole graded roster, read fresh on every upload. A group
#                 that is twenty percent of the league gets twenty percent
#                 of the X-Factor slots, twenty percent of the Superstar
#                 slots, and twenty percent of the Star slots -- covers a
#                 newly added group (kickers, say) with zero configuration.
#
#   'current'  -- anchor to what the league ALREADY holds instead. Each group
#                 gets the same share of the X-Factor slots that it currently
#                 holds of the league's X-Factors, read fresh out of the
#                 roster file on every upload, and likewise for Superstar and
#                 Star. POSITION_SHARES below is then only a fallback, used
#                 for a tier nobody in the league holds yet.
#
#   'shares'   -- the old behaviour: POSITION_SHARES drives every tier.
#
# 'population' is the default. It was chosen over 'current' specifically
# because 'current' can squeeze a position that is currently star-heavy but
# whose league overall is holding more stars than the target allows: OL held
# eighteen Superstars at eighteen percent of the league's Superstar-plus
# players, and 'current' anchored it down to about thirteen the moment the
# league target came in under what the whole roster already held -- a
# proportionally bigger cut than almost any other position took. Population
# share can't be squeezed that way, at the cost of the opposite tradeoff
# 'current' exists to avoid: a position whose CURRENT stars are a very
# different share of the league than its roster share will move toward its
# population share, potentially by a lot, the day this changes. REGRESSION_
# MODE below is what controls how fast that move actually happens -- 'light'
# glides it in one tier per season; 'hard' applies it all at once.
SLOT_ANCHOR = 'population'

# Anchoring alone would freeze the positional balance forever: a group sitting
# at two X-Factors would hold exactly two indefinitely, and a group at zero
# could never earn one. So a slice of each tier is NOT anchored. Those slots
# are auctioned league-wide to whichever group's next-best player has the
# highest OVERALL, which lets a genuinely strong position gain ground and a
# weak one give it back, without any position's headcount entering into it.
#
# Overall, specifically, and not the player's score. Score is built from
# within-group percentiles, so the deepest position posts the highest one at
# any fixed quota no matter how good anyone is: two hundred linebackers
# competing for eight slots put their ninth-best at the 96th percentile
# automatically, while eighty quarterbacks offer their ninth-best at the 89th.
# Bidding on that hands the pool to whoever carries the most bodies, which is
# the very bias anchoring exists to remove. Overall is the one figure in the
# model on a common scale across positions, and on real data that same
# linebacker is an 82 against a running back's 85, and loses.
#
# X-Factor and Superstar are the hard lines and float only slightly. Star is
# the loose tier and floats far more.
FLOAT_FRACTION = {
    'xfactor':   0.10,
    'superstar': 0.10,
    'star':      0.33,
}

# Ceiling on how many floated slots ONE group may win in a single run.
# Without it the auction is winner-take-most: on a real league one position
# whose next-best players happened to rate highest took six of the thirteen
# floated Superstar slots at once, which is a lurch, not the gradual drift
# that was asked for. Capped, a position that deserves more gains a little
# every season and keeps gaining as long as it keeps deserving it, rather
# than swinging in one upload and back out the next.
FLOAT_MAX_PER_GROUP = {
    'xfactor':   1,
    'superstar': 2,
    'star':      6,
}

# Fallback shares, used only when SLOT_ANCHOR is 'shares', or for a tier that
# nobody in the league currently holds (a brand-new league, or /preview, where
# every player starts at Normal and there is nothing to anchor to).
# They do NOT need to sum to 1.0 -- they are normalised. The shortfall is what
# you are implicitly reserving for positions this system does not score
# (OL, K, P, FB), whose existing traits are left untouched.
POSITION_SHARES = {
    'QB':  0.085,
    'HB':  0.100,
    'WR':  0.200,
    'TE':  0.050,
    'ED':  0.100,
    'IDL': 0.045,
    'LB':  0.045,
    'DB':  0.150,
    'OL':  0.100,
    'K':   0.020,
}

# A commissioner's own call on roughly how many X-Factors or Superstars each
# position SHOULD carry, overriding SLOT_ANCHOR's roster-derived basis for
# that one tier -- Star, and any tier left off here, still anchors however
# SLOT_ANCHOR says to. Still a target, not a hard cap: FLOAT_FRACTION keeps
# its usual slice of the tier up for auction regardless, so a genuinely deep
# position can still earn a bit more than its share here, and a shallow one a
# bit less -- "set it to 16, expect to actually land near 14-18."
#
# {tier: {'enabled': bool, 'shares': {group: share}}}. 'enabled' False (or a
# tier missing entirely) means "leave this tier on its normal anchor" -- the
# shares are kept even when disabled so turning the checkbox back on doesn't
# lose what was dialed in. Shares don't need to sum to 1.0; they're
# normalised the same way POSITION_SHARES is.
EXPECTED_SHARES = {}

# The highest dev tier a group is eligible for at all, keyed by TIER_VALUE
# (3=xfactor, 2=superstar, 1=star). A group absent here has no ceiling below
# X-Factor. Use it for a group Madden itself never hands the top trait to:
# whatever score would have earned X-Factor earns the capped tier instead, and
# the slots that group's X-Factor share would have reserved are folded into
# the capped tier rather than sitting unused (see _fold_capped_tiers in
# regression.py). Empty means no group is capped.
MAX_TIER = {}

# Cap how far a player can move in one season. 1 = one tier per year.
# Set MAX_DROP higher if you would rather hit the league target immediately at
# the cost of some violent single-season regressions.
MAX_RISE = 1
MAX_DROP = 1

# How aggressively to converge on LEAGUE_TARGETS.
#
#   'light'  -- respect MAX_RISE/MAX_DROP above. An incumbent can only fall one
#               tier per season, so a league that starts far from target glides
#               toward it over 2-3 seasons and will sit ABOVE target in the
#               meantime. Gentler on owners; the counts you see are not the
#               counts you asked for until it converges.
#
#   'hard'   -- ignore the movement caps and fill the targets exactly this
#               season, in pure score order. You get precisely the league you
#               asked for immediately, at the cost of some players dropping
#               more than one tier at once.
#
#               Caveat: a player below MIN_GAMES is held at his current trait
#               in EVERY mode -- there is no evidence to demote him on -- and
#               still occupies a slot. So if a position group already holds
#               more superstars than its superstar quota, even hard mode lands
#               above target for that tier. Lower MIN_GAMES to shrink that set.
#
#   'down'   -- regression only. Nobody is promoted, ever; the run's whole job
#               is to walk an over-target league back under its caps. Every
#               weight, stat spec and slider still decides WHO keeps what --
#               the scores are computed exactly as in the other two modes --
#               but a player's own current trait is his ceiling, so the only
#               question each slot answers is which incumbents keep theirs and
#               which are cut. MAX_DROP still applies (it's a slider, not a
#               mode), so a league far over target still glides down over a
#               season or two rather than collapsing in one run; raise it if
#               you want the trim to land faster.
#
#               Expect a tier to finish at or UNDER target rather than on
#               it: a slot a trimmed player vacates cannot be handed to
#               anyone, so the counts only ever move one way. A position
#               holding more than its own share also trims even when the
#               league total is already inside the cap -- positional balance
#               still applies, it just can no longer be topped back up.
#
#               Because nobody can rise, a slot is only ever contested by
#               players who ALREADY hold that tier or better. A Normal player
#               posting a monster season can't take an X-Factor slot here and
#               -- crucially -- doesn't burn one either (see _allocate): if he
#               did, one great season out of nowhere would quietly evict an
#               incumbent nobody was judging him against.
#
# The tab switch on the league settings page writes this.
REGRESSION_MODE = 'light'
REGRESSION_MODES = ('light', 'hard', 'down')

# Shown wherever a run or a league reports which mode produced it. Keyed here
# rather than spelled out in each template, so adding a fourth mode doesn't
# mean hunting down three hand-written ternaries that each quietly assume
# there are only two.
REGRESSION_MODE_LABELS = {
    'light': 'Light regression',
    'hard':  'Hard line',
    'down':  'Regression only',
}

# What the caps become in 'hard' mode -- 3 is the full tier range, i.e. no cap.
HARD_MODE_MAX_RISE = 3
HARD_MODE_MAX_DROP = 3


# ---------------------------------------------------------------------------
# 4. MINIMUM SAMPLE
# ---------------------------------------------------------------------------
# A player below his group's floor is not scored at all -- he KEEPS his current
# trait and still consumes a slot. This is what separates "washed" from
# "backup" and "injured", which raw percentiles cannot do on their own.
#
# If a games-played column is found in the stat exports, MIN_GAMES is used.
# Otherwise the per-group volume floor below is used as the fallback.
#
# HEADS UP: this is the default for a NEW league only. An existing league
# carries its own stored copy (league_settings.min_games), and Settings puts
# that stored value in FRONT of this module -- so editing the number here
# changes nothing for a league you have already created. The live lever is the
# "Min games" field on the league settings page.
#
# Set it above the games played at the point of the season you are uploading
# and every player falls below the floor, is held, and the run reports zero
# progressions and zero regressions. The run page now calls that out.
MIN_GAMES = 1

# The floor as a SHARE of the season as well as an absolute number -- the
# higher of the two wins. A raw count can't be right at both ends of the year:
# set for the end of a season it holds the entire league in week four, and set
# for week four it stops protecting anyone by December. A share tracks
# whatever point you upload at on its own.
#
# The absolute MIN_GAMES above stays as the companion floor, because a share
# alone produces a floor of one game in week one, where a single good outing
# would be treated as a fully trusted season and the run would swing wildly.
# Whichever is higher governs; by midseason that's always the share.
#
# 0.0 disables the share and leaves MIN_GAMES as the only floor, which is the
# behaviour every run before this shipped had.
MIN_GAMES_SHARE = 0.0

# How a counting stat is compared between players.
#
#   'total'    -- season totals, ranked as-is. What every run before this
#                 used. A player who missed seven weeks is ranked against
#                 men who played seventeen, so missed time is indistinguishable
#                 from bad play.
#
#   'per_game' -- every counting stat is divided by games played before it is
#                 ranked. An injured starter and a healthy one become directly
#                 comparable, which is the entire point: 2,900 yards in ten
#                 games beats 3,900 in seventeen, as it should.
#
# The tradeoff, stated plainly: per-game grades a part-timer identically to a
# workhorse posting the same rate. Volume stops being a virtue. That is the
# deliberate consequence of judging on rate, and it is why this is a switch
# rather than simply the new behaviour.
#
# It also closes a quiet loophole. Interceptions carry a negative weight for
# quarterbacks, so under totals, missing games LOWERS your interception count
# and helps your score -- missed time hurt a QB on six stats and helped him on
# one. Per-game, that stops.
#
# Takes effect on the next upload only: the stored percentile is already
# blended, so no re-score can recover the raw values to redo this from.
STAT_BASIS = 'total'
STAT_BASES = ('total', 'per_game')

# Stats that are ALREADY a rate and must never be divided by games again.
# Passer rating and completion percentage are per-attempt figures; dividing
# them by games would turn a 140 rating into an 8.
RATE_STATS = frozenset({'passerAvgRating', 'passAvgCompPct'})

# A rookie's production is the least meaningful sample in the whole roster --
# small snap counts, a new scheme, a defense that hasn't adjusted to him yet
# -- so he is held untouched for this many YEARS OF EXPERIENCE, not games.
# 0 protects only true first-year rookies; 1 (the default) also protects a
# player in his second season, matching "a rookie, or was one last year".
# Set to 0 to protect first-years only; there is no way to select "nobody"
# except the enable switch below -- a slider whose own value means "off" is a
# very easy way to fat-finger real second-year protection back on by
# nudging a number, so the switch is a separate, deliberate flip instead.
#
# Independent of MIN_GAMES: a rookie is held for his ENTIRE grace window even
# after he clears the games floor, since a rookie who has SUFFICIENT games to
# be scored is exactly the case this exists to prevent judging on.
#
# HEADS UP: same story as MIN_GAMES above -- an existing league carries its
# own stored copy, edited from the league settings page. This is only the
# default for a brand-new one.
ROOKIE_GRACE_ENABLED = True
ROOKIE_GRACE_YEARS = 1

# A player with ZERO production in every stat column his position is scored
# on is dropped entirely -- not held, not counted toward a dev slot, not shown
# in the output. This is a harder rule than MIN_GAMES/VOLUME_FLOOR above: a
# few real games with modest but nonzero production still gets held (could be
# an injury cutting a season short); literal all-zero across every stat is
# almost always a healthy scratch/benched player with no snaps to evaluate,
# not someone worth holding a trait or a league slot for.
DROP_ALL_ZERO_STATS = True

# Rate/average stats do NOT count as evidence of production for the all-zero
# check above. Madden floors passer rating at 39.58 even on zero attempts, so
# a benched QB reads as "nonzero" on rating while having thrown for nothing.
# Only counting stats prove a player actually did something.
NON_PRODUCTION_STATS = {
    'passerAvgRating',
    'passAvgCompPct',
    # Not every export carries a TFL column for every player, and a blank
    # there means "not recorded", not "never made one" -- see
    # FILL_MISSING_WITH_MIN below. Treating it as production would let a
    # filled-in baseline keep a genuinely unproductive player from being
    # dropped by DROP_ALL_ZERO_STATS.
    'tacklesforloss',
}


# Stats where a missing value means "not recorded" rather than "zero", and
# should be filled with the least favourable value actually present in that
# upload instead of 0. Filling with 0 would rank an unrecorded player below
# every recorded player, which is a stronger claim than the data supports.
#
# Direction-aware, because "least favourable" depends on the stat's sign in
# STAT_SPECS: for a positive stat like TFL that is the column minimum, but for
# an inverted stat like sacks allowed it is the MAXIMUM. Filling an inverted
# stat with its minimum would hand missing data the best possible score.
#
# Applied only when computing percentiles, so the raw blank is still visible
# to the zero-production drop and to the stat tables.
FILL_MISSING_WITH_WORST = {
    'tacklesforloss',
}

# Stats no Madden/NeonSportz export carries, entered by hand instead (see the
# manual stats page). Keyed by the same raw stat name STAT_SPECS uses, valued
# by how the entry page labels the column.
#
# A stat listed here still behaves like any other in STAT_SPECS -- it is
# weighted, percentiled and displayed identically. The only difference is
# where the number comes from. Which position groups get an entry table is
# NOT configured here: any group whose STAT_SPECS mentions the stat gets one,
# so adding it to a group (or dialling its weight up from zero) is the single
# switch that turns entry on for that position.
MANUAL_STATS = {
    'tacklesforloss': 'Tackles for loss',
}

# Stats where a missing value means "genuinely unknown" and the player should
# be neither rewarded nor punished for it -- they score at the neutral 50th
# percentile for that component alone.
#
# The distinction from the set above matters: a receiver with no row in the
# receiving export really did catch nothing, so 0 is the honest answer. But a
# derived rate that couldn't be computed (no denominator supplied), or a rank
# joined from a file that didn't resolve, is unknown -- not bad -- and should
# neither help nor hurt. Empty until a stat with that shape is added.
NEUTRAL_WHEN_MISSING = set()

# ---------------------------------------------------------------------------
# UPLOAD ROLES
# ---------------------------------------------------------------------------
# Every kind of file the upload flow understands, and how to find it. This is
# the single place a new role gets added -- ingest.py's ZIP matching, the
# individual-file upload form, and app.py's required/optional file checks are
# all DERIVED from this table rather than each hand-listing roles of their
# own, which is what let them drift: app.py used to keep its own separate
# REQUIRED_FILES/OPTIONAL_FILES lists that just happened to still agree with
# ingest.py's, rather than being guaranteed to.
#
#   label:        shown on the individual-CSV upload box and review page.
#   required:     True means perform_regression can't run at all without it.
#                 False means only the groups that depend on it are affected
#                 (held/neutral), not the whole upload.
#   zip_patterns: substring(s) matched against a member filename inside an
#                 uploaded ZIP (case-insensitive; the longest/most-specific
#                 match wins when a filename could satisfy more than one
#                 role -- see ingest.extract_zips). NeonSportz's own naming
#                 convention covers the four stat files; the rest are
#                 hand-chosen for names a commissioner would plausibly use.
#   hint:         optional -- a short note shown under the upload box, for a
#                 role whose expected shape isn't self-evident from its name.
#
# A role used by the engine also needs an entry in GROUP_PRIMARY_SOURCE below
# pointing at it, so the sample-floor check knows which file's games-played
# count to judge that group on.
UPLOAD_ROLES = {
    'players':   {'label': 'Players',    'required': True,  'zip_patterns': ['player']},
    'passing':   {'label': 'Passing',    'required': True,  'zip_patterns': ['passing']},
    'rushing':   {'label': 'Rushing',    'required': True,  'zip_patterns': ['rushing']},
    'receiving': {'label': 'Receiving',  'required': True,  'zip_patterns': ['receiv']},
    'defense':   {'label': 'Defense',    'required': True,  'zip_patterns': ['defense']},
    'teams':     {'label': 'Standings',  'required': False, 'zip_patterns': ['rank', 'standing', 'team']},
}


# Which stat export supplies each group's production, and therefore which
# gamesPlayed count the sample check should use. A two-way player can appear in
# several exports with different counts (Travis Hunter: 5 games receiving, 7 on
# defense) -- judging his receiving line means counting his receiving games.
GROUP_PRIMARY_SOURCE = {
    'OL':  'passing',
    'K':   'passing',
    'QB':  'passing',
    'HB':  'rushing',
    'WR':  'receiving',
    'TE':  'receiving',
    'ED':  'defense',
    'IDL': 'defense',
    'LB':  'defense',
    'DB':  'defense',
}

VOLUME_FLOOR = {
    'QB':  ('passTotalYds',        500),
    'HB':  ('rushTotalYds',        150),
    'WR':  ('recTotalYds',         150),
    'TE':  ('recTotalYds',         100),
    'ED':  ('defTotalSacks',         2),
    'IDL': ('defTotalTackles',      10),
    'LB':  ('defTotalTackles',      20),
    'DB':  ('defTotalDeflections',   3),
    # OL and K are in STATLESS_GROUPS and never reach this fallback -- listed
    # anyway so a lookup here can't KeyError if that ever changes.
    'OL':  ('defTotalTackles',       0),
    'K':   ('defTotalTackles',       0),
}


# ---------------------------------------------------------------------------
# 5. POSITION GROUPS
# ---------------------------------------------------------------------------
# Each Madden position maps to exactly ONE group. This is deliberate: the old
# system had LOLB/ROLB in both the edge and linebacker tables, which produced
# two contradictory projections for the same player.
#
# Both naming schemes are listed. Madden 26 uses REDGE/LEDGE and MIKE/WILL/SAM;
# older exports use RE/LE and MLB. Listing both means either export works.
POSITION_GROUPS = {
    'QB':  ['QB'],
    'HB':  ['HB'],
    'WR':  ['WR'],
    'TE':  ['TE'],
    'ED':  ['REDGE', 'LEDGE', 'RE', 'LE'],
    'IDL': ['DT'],
    'LB':  ['MIKE', 'WILL', 'SAM', 'MLB'],
    'DB':  ['CB', 'FS', 'SS'],
    'OL':  ['C', 'LG', 'RG', 'LT', 'RT'],
    'K':   ['K'],
}

# Groups with no counting-stat evidence at all, by DESIGN rather than because
# an upload happened to omit a file. Neither OL nor K has an export this
# system reads -- there is no "pancakes" column, and the kicking/punting file
# NeonSportz produces is ignored on upload (see upload.html) -- so both are
# scored on Overall and team record only (see GROUP_WEIGHTS below), and the
# sample floor (MIN_GAMES/VOLUME_FLOOR) is meaningless for them: there is no
# production to have too little of.
#
# Distinguishing this from an ordinary missing stat file matters. Without it,
# a group with an empty STAT_SPECS entry looks IDENTICAL to a group whose
# stat file just wasn't uploaded this run, and the "no evidence, leave it
# alone" guard in perform_regression would skip grading it entirely.
STATLESS_GROUPS = {'OL', 'K'}

# Legacy only. Madden 26 separates edge from linebacker at the position level,
# so this never fires on a current export. Older exports lump both into
# LOLB/ROLB, and those get split by production: at or above this sack total the
# player is graded as an edge rusher, below it as a linebacker. Either way he
# lands in exactly one table.
OLB_POSITIONS = ['LOLB', 'ROLB']
OLB_EDGE_SACK_MIN = 5.0


# ---------------------------------------------------------------------------
# 5b. WHO GETS GRADED
# ---------------------------------------------------------------------------
# Retired players and free agents carry no team, so they cannot be scored on
# team record and should not consume a league dev slot. Practice squad players
# are on a roster but are not competing for playing time.
EXCLUDE_RETIRED = True
EXCLUDE_FREE_AGENTS = True
EXCLUDE_PRACTICE_SQUAD = True


# ---------------------------------------------------------------------------
# 5c. DERIVED STATS
# ---------------------------------------------------------------------------
# Columns COMPUTED from other columns before any scoring happens, as
# {new column: {source column: points per unit}}. The result behaves as an
# ordinary stat from then on: it can be weighted in STAT_SPECS, shown in
# DISPLAY_STATS, and counts as production for the zero-production drop.
#
# WHY EVERY POSITION IS NOW SCORED ON ONE PRODUCTION NUMBER. Each stat used
# to be ranked as its own percentile within the position, and the ranks then
# averaged by weight. Ranks keep the ORDER of a column and throw away the
# DISTANCES in it, and audited on the 2026-10-02 export that produced three
# kinds of wrong answer (scripts/audit_stats.py reproduces all of them):
#
#   * magnitude lost at the top. Ashton Jeanty out-gained Jaylen Warren by
#     415 scrimmage yards on the same 13 TDs and graded lower: 1,391 rushing
#     yards is just "99th percentile", while Warren's extra 141 receiving
#     yards bought a similar jump in a thinner column. George Kittle's 15 TE
#     touchdowns counted barely more than Cole Kmet's 4.
#   * a "fewer is better" stat rewarding not playing. A backup's 0
#     interceptions on 28 throws ranked best in the league, and Tyson
#     Bagent out-graded Drake Maye's 4,280-yard season on stats.
#   * no fixed exchange rate. What one receiving TD was worth in rushing
#     yards ran from 27 to 510 depending on which back you asked; one LB
#     sack, from 2 to 49 solo tackles.
#
# Adding the stats up first, in fixed units, and ranking the total ONCE
# fixes all three: a TD is worth the same number of yards for everyone, an
# interception subtracts from what a quarterback produced instead of
# rewarding a man who barely threw, and the ranking sees real distances.
# The defensive ball-production stat below was the first of these, and the
# audit found it was the only position whose trade-off already held steady.
#
# Keep every source column OUT of STAT_SPECS when its production number is
# in it -- weighting a source as well would count it twice.
DERIVED_STATS = {
    # ---- offense: the standard fantasy exchange rate ----------------------
    # A yard is a yard, rushed or caught: 10 of them = 1 point. A rushing or
    # receiving TD = 6, a passing TD = 4, 25 passing yards = 1, an
    # interception -2, half a point per catch. Used because it is the one
    # yards-versus-touchdowns rate everyone already agrees on, not one tuned
    # here to produce particular answers.
    'qbProduction': {
        'passTotalYds':  0.04,
        'passTotalTDs':  4.0,
        'passTotalInts': -2.0,
        'rushTotalYds':  0.1,
        'rushTotalTDs':  6.0,
    },
    'hbProduction': {
        'rushTotalYds': 0.1,
        'rushTotalTDs': 6.0,
        'recTotalYds':  0.1,
        'recTotalTDs':  6.0,
    },
    'recProduction': {          # wide receivers and tight ends alike
        'recTotalYds':     0.1,
        'recTotalTDs':     6.0,
        'recTotalCatches': 0.5,
    },

    # ---- defense: the league's own weights, made constant -----------------
    # No standard rate fits this league's rules (an interception worth 1.5
    # breakups; tackles scored for a linebacker but not a corner), so these
    # are the stat weights each position was tuned with under the old rank
    # averaging, converted to per-unit values that keep each stat's SAME pull
    # on the ranking: weight / spread of that stat among graded players on
    # the 2026-10-02 export, rounded, and expressed per sack (ED, IDL) or per
    # pass breakup (LB, DB). What changes is only that the rate no longer
    # depends on where a player happens to sit in each column.
    #
    #   ED   from sacks .55, TFL .30, solo tackles .15
    #   IDL  from sacks .37, TFL .41, solo tackles .19
    #   LB   from ball production .63, sacks .15, solo tackles .14, TFL .08 --
    #        the 70% coverage / 30% edge blend, with tackles kept at the edge
    #        spec's full weight rather than diluted by DB's deliberate zero
    #        (a corner piling up tackles is usually losing; a linebacker
    #        isn't). An interception is still exactly 1.5 breakups.
    'edProduction': {
        'defTotalSacks':   1.0,
        'tacklesforloss':  0.40,
        'defTotalTackles': 0.12,
    },
    'idlProduction': {
        'defTotalSacks':   1.0,
        'tacklesforloss':  0.58,
        'defTotalTackles': 0.19,
    },
    'lbProduction': {
        'defTotalDeflections': 1.0,
        'defTotalInts':        1.5,
        'defTotalSacks':       1.13,
        'tacklesforloss':      0.22,
        'defTotalTackles':     0.076,
    },
    # Breakups plus 1.5x interceptions: one pick counts as 1.5 breakups, the
    # league's rule. Ranked as one count, a defender with no interceptions
    # simply earns no bonus on top of his breakups instead of being dragged
    # to the bottom of a separately-ranked interception column -- the case
    # (13 breakups, no picks, regressed out of Star) that started all this.
    'defBallProduction': {
        'defTotalDeflections': 1.0,
        'defTotalInts':        1.5,
    },
}


# ---------------------------------------------------------------------------
# 6. STAT WEIGHTS PER GROUP
# ---------------------------------------------------------------------------
# Raw CSV column -> weight. Negative weight means lower is better (INTs).
# Weights are normalised per group, so they do not have to sum to anything.
# A column that is missing from the upload is skipped and the rest re-normalise.
STAT_SPECS = {
    # Every position is scored on ONE production number from DERIVED_STATS,
    # ranked once -- see that table for why averaging separate per-stat
    # ranks was replaced. The exchange rates between stats (how a rushing
    # yard stacks up against a catch, a sack against a tackle) live in those
    # formulas now; a weight here only says how a production number blends
    # with anything else beside it.
    #
    # Production alone, like every other position. Passer rating and
    # completion % used to be a quarter of the grade, and were dropped after
    # an audit (2026-10-03) showed them doing two kinds of damage:
    #
    #   * mostly double counting. Rating is built from yards per attempt,
    #     TD rate, interception rate and completion % -- three of those four
    #     are already in qbProduction, in volume form.
    #   * re-introducing rank averaging one level up. A ranked production
    #     number blended with ranked efficiency compresses a 3x production
    #     gap into a handful of percentile points while stretching a modest
    #     rating gap across sixty: Tyson Bagent's 28-attempt cameo still
    #     out-graded Lamar Jackson even after shrinking his rating toward
    #     average by attempts.
    #
    # Quarterback quality the box score misses is carried by Overall, which
    # is half of every player's score.
    'QB': {
        'qbProduction': 1.00,
    },
    # A rushing yard and a receiving yard count the same. That is what an
    # earlier re-weighting was reaching for -- two backs with near-identical
    # yards and TDs, one earned through catches, came out far apart -- and
    # pushing the receiving weight up to fix it overshot into the opposite
    # error (Warren over Jeanty). An exchange rate has no weight to overshoot.
    'HB': {
        'hbProduction': 1.00,
    },
    'WR': {
        'recProduction': 1.00,
    },
    'TE': {
        'recProduction': 1.00,
    },
    'ED': {
        'edProduction': 1.00,
    },
    'IDL': {
        'idlProduction': 1.00,
    },
    # Still 70% coverage / 30% edge -- see lbProduction in DERIVED_STATS.
    'LB': {
        'lbProduction': 1.00,
    },
    # Scored on ball production (see DERIVED_STATS above): breakups plus
    # 1.5x interceptions, as one number ranked once. The 150%-of-a-deflection
    # rule lives in that multiplier now, not in a weight here -- which is the
    # only way to honour it without a zero-interception season dropping an
    # elite pass defender to the 18th percentile.
    #
    # Tackles stay at zero on purpose: a defensive back piling up tackles is
    # usually one being thrown at and giving up the catch, so volume there is
    # as often bad news as good. Still shown on the run page, just not scored.
    'DB': {
        'defBallProduction': 1.00,
        'defTotalTackles':   0.00,
    },
    # Empty: neither has a counting stat this system reads at all. See
    # STATLESS_GROUPS and GROUP_WEIGHTS -- the stat component is neutral by
    # construction, and GROUP_WEIGHTS zeroes its weight to 0 too, so it is
    # honestly absent from the score rather than a hidden constant.
    'OL': {},
    'K':  {},
}

# Per-group override of the top-level WEIGHTS (config section 1), for a group
# that should not be judged on every component the rest of the league is.
# Anything not listed here keeps its normal WEIGHTS value; anything listed
# replaces it before the weights are renormalised, so the remaining
# components pick up its share rather than that fraction of the score just
# vanishing.
#
# OL has no production stat and no meaningful "upside" reading off Madden's
# generic age curve the way a skill position does, so it is scored purely on
# Overall and team record -- whatever ratio between those two the WEIGHTS
# sliders are already set to, just without stat or age diluting it.
# Kickers get the same treatment as OL and for the same reason: no stat,
# and Madden's generic age curve doesn't mean much for a specialist position.
GROUP_WEIGHTS = {
    'OL': {'stat': 0, 'age': 0},
    'K':  {'stat': 0, 'age': 0},
}


# ---------------------------------------------------------------------------
# 7. COLUMN DETECTION
# ---------------------------------------------------------------------------
# The exports vary between Madden versions and between NeonSportz view presets,
# so each of these is a candidate list -- the first column that actually exists
# is used. If none is found the component degrades to neutral (50) and says so
# in the diagnostics panel rather than silently guessing.
OVERALL_COLUMNS = [
    'playerBestOvr', 'playerSchemeOvr', 'overall', 'overallRating', 'ovr', 'playerOvr',
]
# Injury status, read off the roster export when it carries it. All three are
# optional; a file with none of them simply reports nobody injured.
#
# WORTH KNOWING WHAT THIS IS: a snapshot of who is hurt AT EXPORT TIME, not a
# record of who missed time this season. A quarterback who broke his hand in
# week 3 and was back by week 12 reads as perfectly healthy here. So these
# columns cannot fix the "he missed seven weeks and still graded badly"
# problem -- only STAT_BASIS='per_game' can, because only games played carries
# that history. What these DO buy is a better explanation on the run page for
# someone hurt right now, and the option to leave a man on IR alone.
INJURY_IR_COLUMNS = ['isOnIR', 'onIR']
INJURY_LENGTH_COLUMNS = ['injuryLength', 'injuryWeeks']
INJURY_NAME_COLUMNS = ['injury', 'injuryName']

GAMES_PLAYED_COLUMNS = [
    'player__gamesPlayed', 'gamesPlayed', 'gamesPlayedCount', 'games',
]
# Seasons of NFL experience -- 0 for a true rookie, 1 for his second season,
# and so on. Deliberately NOT an "isRookie" flag: Madden flips that at the
# START of the new league year, well before a real upload happens, so a
# rookie who just finished his first season already reads as a non-rookie by
# the time an offseason export is taken. yearsPro doesn't have that problem
# -- it counts actual seasons played, so "grace period" below can still find
# him.
ROOKIE_YEARS_COLUMNS = ['yearsPro', 'yrsPro', 'seasonsPlayed']
TEAM_NAME_COLUMNS = [
    'teamName', 'displayName', 'name', 'team', 'nickName', 'abbrName',
]
# The column that names who is actually PLAYING a team, as opposed to it
# being run by the CPU -- Madden leaves this blank for a team nobody claimed.
# Read alongside TEAM_NAME_COLUMNS from the same teams export.
TEAM_USER_COLUMNS = ['userName', 'coachName', 'ownerName', 'humanName']

# Freeze every dev trait on a CPU-run team, roster-wide, no exceptions typed
# in by hand. A CPU team's stats are the league simulating itself rather than
# anyone actually playing -- there is no "he had a huge game" to judge there,
# only however the AI happened to play that team out. Off by default: most
# leagues have opinions about which vacated teams should still be graded (a
# team between owners for one season, say), and this is the blunt version
# for a league that would rather not think about it at all.
#
# A manual release still overrides this for one named player, same as it
# overrides the sample floor and rookie grace -- the freeze is a policy
# default, not the last word.
FREEZE_CPU_TEAMS = False

TEAM_WIN_COLUMNS  = ['totalWins', 'seasWins', 'wins', 'winCount']
TEAM_LOSS_COLUMNS = ['totalLosses', 'seasLosses', 'losses', 'lossCount']
TEAM_TIE_COLUMNS  = ['totalTies', 'seasTies', 'ties', 'tieCount']

# The standings export carries one row per team PER WEEK, so it has to be
# collapsed to the most recent snapshot before the records mean anything.
# These are sorted on, in order, and the last row per team wins.
STANDINGS_ORDER_COLUMNS = ['seasonIndex', 'stageIndex', 'weekIndex']

# Stable player key, preferred over name matching. Listed as (roster column,
# stat column) PAIRS -- the first pair where both sides exist wins. Pairing
# matters: matching a roster rosterId against a stat portraitId would silently
# join nothing, since they are different id spaces.
# If no pair matches, both sides fall back to fullName.
PLAYER_KEY_PAIRS = [
    ('rosterId', 'player__rosterId'),
    ('portraitId', 'player__portraitId'),
]

# Roster status columns used by the EXCLUDE_* switches above.
RETIRED_COLUMN = 'isRetired'
FREE_AGENT_COLUMN = 'isFreeAgent'
PRACTICE_SQUAD_COLUMN = 'isOnPracticeSquad'


# ---------------------------------------------------------------------------
# 8. DISPLAY
# ---------------------------------------------------------------------------
DEV_MAPPING = {0: 'normal', 1: 'star', 2: 'superstar', 3: 'xfactor'}
TIER_VALUE  = {'normal': 0, 'star': 1, 'superstar': 2, 'xfactor': 3}

# How a tier is spelled for a human. The run page keeps its own copy as a
# Jinja `tier_names` local; this is the one the Python-side exports read.
TIER_NAMES = {'xfactor': 'X-Factor', 'superstar': 'Superstar',
              'star': 'Star', 'normal': 'Normal'}

# Every (from, to) tier pair, in READING order for each direction: a
# regression lists its steepest drop first (X-Factor -> Superstar before
# Star -> Normal), a progression its smallest climb first. Lives here rather
# than in either exporter so the text report and the image cards group and
# order their sections identically by construction.
_TIER_DESC = ('xfactor', 'superstar', 'star', 'normal')
TIER_PAIRS_DOWN = [(a, b) for i, a in enumerate(_TIER_DESC)
                   for b in _TIER_DESC[i + 1:]]
TIER_PAIRS_UP = [(a, b) for i, a in enumerate(_TIER_DESC[::-1])
                 for b in _TIER_DESC[::-1][i + 1:]]

# Raw CSV column -> the header the stats template expects. Shared across groups.
DISPLAY_NAMES = {
    'fullName':            'Full Name',
    'team':                'Team',
    'age':                 'Age',
    'position':            'Position',
    'devTrait':            'Prev. Dev',
    'passTotalYds':        'Passing Yards',
    'passTotalTDs':        'Passing TDs',
    'passTotalInts':       'Passing INTs',
    'passAvgCompPct':      'Comp %',
    'passerAvgRating':     'Passer Rating',
    'rushTotalYds':        'Rushing Yards',
    'rushTotalTDs':        'Rushing TDs',
    'recTotalYds':         'Receiving Yards',
    'recTotalTDs':         'Receiving TDs',
    'recTotalCatches':     'Catches',
    'defTotalSacks':       'Sacks',
    'defTotalTackles':     'Tackles',
    'defTotalDeflections': 'Deflections',
    'defBallProduction':   'Ball Production',
    'qbProduction':       'Production',
    'hbProduction':       'Production',
    'recProduction':      'Production',
    'edProduction':       'Production',
    'idlProduction':      'Production',
    'lbProduction':       'Production',
    'defTotalInts':        'Interceptions',
    'tacklesforloss':      'TFL',
}


# Where player headshots come from. EA rehosts these under a new path with
# each release -- Madden 25 used /madden25/portraits/256/, Madden 27 uses the
# path below -- so pointing the app at a new year is a one-line change here
# rather than a hunt through the templates. The portraitId from the players
# export is appended, plus '.png'.
PORTRAIT_BASE = 'https://ratings-images-prod.pulse.ea.com/madden-nfl-27/portraits/'

# The /preview page grades real NFL production rather than an invented
# league -- refreshed with scripts/fetch_nfl_season.py, which writes CSVs
# under data/nfl_<season>/. Bump PREVIEW_SEASON and re-run that script once
# next season's stats are in.
PREVIEW_SEASON = 2025


# Stats that are genuinely fractional, and how many decimal places each keeps.
# Everything else in DISPLAY_NAMES is a counting stat (yards, TDs, catches,
# tackles) and is shown as a whole number -- "6.8 rushing TDs" is meaningless
# and reads as a broken import. Add a rate stat here when you add one to
# DISPLAY_NAMES; anything absent is rounded to an integer for display.
#
# Note this only affects presentation. Scoring always uses the raw value, so
# rounding here can never change a projection.
DECIMAL_STATS = {
    # Half sacks are real -- shown whole, 7.5 read as 8 on the run page.
    'defTotalSacks': 1,
    # Breakups plus 1.5x picks lands on a half for an odd interception count,
    # and every production number is in fractional points.
    'defBallProduction': 1,
    'qbProduction': 1, 'hbProduction': 1, 'recProduction': 1,
    'edProduction': 1, 'idlProduction': 1, 'lbProduction': 1,
    'passAvgCompPct':  1,
    'passerAvgRating': 1,
}


# ---------------------------------------------------------------------------
# 9. WHAT EACH GROUP SHOWS IN THE UI
# ---------------------------------------------------------------------------
# Which raw stat columns appear as table columns for each position group, and
# what the table is called. Every one of these must have an entry in
# DISPLAY_NAMES above.
#
# The stats page renders by looping over these, so a new group appears in the
# UI automatically -- there is no per-group markup to copy.
# Compact labels for the stat chips on the run page's change list, keyed by
# raw stat so a stat missing here just falls back to its DISPLAY_NAME.
SHORT_NAMES = {
    'passTotalYds': 'Pass Yds', 'passTotalTDs': 'Pass TD', 'passTotalInts': 'INT',
    'passAvgCompPct': 'Comp %', 'passerAvgRating': 'Rating',
    'rushTotalYds': 'Rush Yds', 'rushTotalTDs': 'Rush TD',
    'recTotalCatches': 'Rec', 'recTotalYds': 'Rec Yds', 'recTotalTDs': 'Rec TD',
    'defTotalSacks': 'Sacks', 'tacklesforloss': 'TFL', 'defTotalTackles': 'Tkl',
    'defTotalDeflections': 'PD', 'defTotalInts': 'INT',
    'defBallProduction': 'Ball Prod',
    'qbProduction': 'Prod', 'hbProduction': 'Prod', 'recProduction': 'Prod',
    'edProduction': 'Prod', 'idlProduction': 'Prod', 'lbProduction': 'Prod',
}

DISPLAY_STATS = {
    # The production number each position is graded on comes LAST, so the
    # change cards (which show the first three columns) keep showing the raw
    # stats a commissioner recognises, and the table still shows the number
    # that actually decided the grade.
    'QB':  ['passTotalYds', 'passTotalTDs', 'passTotalInts', 'passAvgCompPct',
            'passerAvgRating', 'rushTotalYds', 'rushTotalTDs', 'qbProduction'],
    'HB':  ['rushTotalYds', 'rushTotalTDs', 'recTotalYds', 'recTotalTDs', 'hbProduction'],
    'WR':  ['recTotalCatches', 'recTotalYds', 'recTotalTDs', 'recProduction'],
    'TE':  ['recTotalCatches', 'recTotalYds', 'recTotalTDs', 'recProduction'],
    'ED':  ['defTotalSacks', 'tacklesforloss', 'defTotalTackles', 'edProduction'],
    'IDL': ['defTotalSacks', 'tacklesforloss', 'defTotalTackles', 'idlProduction'],
    'LB':  ['defTotalTackles', 'defTotalSacks', 'tacklesforloss',
            'defTotalDeflections', 'defTotalInts', 'lbProduction'],
    'DB':  ['defBallProduction', 'defTotalDeflections', 'defTotalInts'],
    'OL':  [],
    'K':   [],
}

GROUP_LABELS = {
    'QB':  'Quarterbacks (QB)',
    'HB':  'Running Backs (RB)',
    'WR':  'Wide Receivers (WR)',
    'TE':  'Tight Ends (TE)',
    'ED':  'Edge Rushers (EDGE)',
    'IDL': 'Interior Defensive Line (IDL)',
    'LB':  'Linebackers (LB)',
    'DB':  'Defensive Backs (DB)',
    'OL':  'Offensive Line (OL)',
    'K':   'Kickers (K)',
}


# ---------------------------------------------------------------------------
# EXTENDING THIS FILE
# ---------------------------------------------------------------------------
# Adding a new STAT to an existing group (e.g. tackles-for-loss on IDL):
#   1. STAT_SPECS[group]['defTotalTFL'] = <weight>
#   2. DISPLAY_NAMES['defTotalTFL'] = 'TFL'
#   3. (optional) add it to DISPLAY_STATS[group] to show it as a table column
#   Nothing else. The upload validator reports it as missing-and-skipped if a
#   given export doesn't carry it, and the weights re-normalise around it, so
#   old exports keep working while new ones pick it up automatically.
#
# Adding a new POSITION GROUP (a specialists group, say):
#   1. POSITION_GROUPS['ST'] = ['K', 'P']
#   2. POSITION_SHARES['ST'] = <share of each league target>
#   3. STAT_SPECS['ST']      = {<stat column>: <weight>, ...}
#   4. VOLUME_FLOOR['ST']    = ('<a counting stat>', <minimum>)
#   5. GROUP_PRIMARY_SOURCE['ST'] = '<which uploaded file carries its stats>'
#   6. DISPLAY_STATS['ST'] and GROUP_LABELS['ST']
#   7. DISPLAY_NAMES for any new stat columns
#   8. (optional) MAX_TIER['ST'] if the group should top out below X-Factor
#   The engine, the stats page, the settings page's position-share editor, and
#   the upload validator all read these, so no other file needs editing.
#
# Sourcing stats that NeonSportz does not export (typed in by hand, or read
# off a screenshot): add ONE entry to UPLOAD_ROLES above --
#   UPLOAD_ROLES['scouting'] = {'label': 'Scouting', 'required': False,
#                               'zip_patterns': ['scout']}
# -- and point GROUP_PRIMARY_SOURCE at it if it feeds a scored group. That's
# it: ingest.py's ZIP matching (ROLES/REQUIRED_ROLES/ZIP_ROLE_PATTERNS) and
# the individual-file upload form (one box per role, in upload.html) are
# both DERIVED from this table, not maintained separately -- no other file
# needs editing, and there is nowhere else a new role needs to be listed.
# The uploaded file only ever needs a DataFrame with a player id column and
# the stat columns named in STAT_SPECS/DISPLAY_NAMES above.
#
# The upload form also accepts more than one ZIP at once (NeonSportz itself
# always splits an export into two -- see ingest.extract_zips), so a role
# living in either zip, or a separate zip of its own, works without any
# special-casing: matching pools every zip's members together regardless of
# how many were uploaded.
