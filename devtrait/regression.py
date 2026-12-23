"""
Dev trait projection.

Replaces the old trained-linear-model approach. A player's score is a weighted
blend of four percentile/curve components (see config.WEIGHTS), and traits are
handed out by apportioning the league-wide target across position groups and
filling each group's slots in score order.

There is no model to train and no training CSVs to keep in sync. Every number
that shapes the output lives in config.py -- and every one of them can be
overridden per league by passing `settings=` to perform_regression().
"""
import numpy as np
import pandas as pd

from . import config as C  # vendored: was `import config as C`

# Canonical internal name for games played, pooled from whichever stat exports
# carry it. Prefixed so it can never collide with a real export column.
GAMES = '__gamesPlayed'
PID = '__playerKey'


class Settings:
    """Per-run knob resolution: an override dict in front of config.py.

    Any attribute not present in the overrides falls through to the module
    defaults, so a league only has to store what it actually changed, and a
    NEW knob added to config.py works immediately for every existing league
    without a migration.

    This exists because the engine used to read config.py globals directly
    while the app separately stored per-league settings -- so the settings UI
    saved values that no run ever actually used.
    """

    def __init__(self, overrides=None):
        self._overrides = dict(overrides or {})
        # Both non-default modes are, at bottom, just a movement cap. 'hard'
        # means "hit the target exactly this season", which is the caps opened
        # all the way up; 'down' means "regression only", which is the rise
        # cap shut to zero. Resolving both here keeps every call site free of
        # mode branching -- the allocator only ever asks how far a player may
        # move, never which mode asked for it.
        mode = self._overrides.get('REGRESSION_MODE',
                                   getattr(C, 'REGRESSION_MODE', 'light'))
        if mode == 'hard':
            self._overrides['MAX_RISE'] = getattr(C, 'HARD_MODE_MAX_RISE', 3)
            self._overrides['MAX_DROP'] = getattr(C, 'HARD_MODE_MAX_DROP', 3)
        elif mode == 'down':
            # MAX_DROP is deliberately left alone: it's a slider, not part of
            # what the mode means. Regression-only says nobody goes up, not
            # that everybody falls as far as they can in one season.
            self._overrides['MAX_RISE'] = 0

    def __getattr__(self, name):
        if name.startswith('_'):
            raise AttributeError(name)
        if name in self._overrides:
            return self._overrides[name]
        return getattr(C, name)

    def as_overrides(self):
        return dict(self._overrides)


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def _first_col(df, candidates):
    """Return the first candidate column that exists in df, else None."""
    if df is None:
        return None
    lookup = {c.lower(): c for c in df.columns}
    for name in candidates:
        if name.lower() in lookup:
            return lookup[name.lower()]
    return None


def _id_key(series):
    """Canonical string form of a join-key column.

    Robust to the same id arriving as int64 in one export and float64 in
    another -- a single blank cell anywhere in an otherwise-integer id
    column silently widens the whole column to float, so plain
    `.astype(str)` turns '553000001' into '553000001.0' in that file only.
    Every player in it then fails to match the same id in a clean int
    column elsewhere, with no diagnostic: the join just returns nothing for
    them.

    A value that parses as a whole number is rendered without a decimal
    point regardless of source dtype; anything else (a non-numeric id
    scheme, an already-clean string) falls back to plain string conversion.
    Blank/unparseable entries become '' rather than the literal 'nan' that
    str(float('nan')) would otherwise produce -- functionally the same for
    matching purposes (neither collides with a real id), just not a magic
    string a reader has to recognize.
    """
    text = series.astype(str).str.strip()
    numeric = pd.to_numeric(series, errors='coerce')
    is_whole = numeric.notna() & (numeric == numeric.round())
    text = text.mask(is_whole, numeric.round().astype('Int64').astype(str))
    return text.mask(series.isna(), '')


def _norm_weights(weights=None):
    """Scale weights so their magnitudes sum to 1.0, preserving sign.

    Magnitude sets how much a component counts; sign sets its direction --
    the same convention STAT_SPECS already uses for individual stats
    (negative = "smaller is better", inverted before being combined). This
    used to normalise on abs(w) and RETURN abs(w), which threw the sign away
    before the caller ever saw it: WEIGHTS['team'] = -0.08 (a plausible "I
    want to reward players on GOOD teams, not bad ones") was silently
    identical to +0.08. There was no way to invert a top-level component's
    direction even though the per-stat knob one layer down already supports
    exactly that. Callers now apply the sign themselves (see _score_group)
    the same way they already do for an inverted stat.

    Defaults to config.WEIGHTS; the override lets the settings-preview
    endpoint recombine already-computed percentiles under a draft weight set
    without touching the config module.
    """
    weights = weights if weights is not None else C.WEIGHTS
    total = sum(abs(w) for w in weights.values())
    if total <= 0:
        raise ValueError('WEIGHTS must contain at least one non-zero weight')
    return {k: w / total for k, w in weights.items()}


def _resolve_group_weights(group, s):
    """The normalised weight set one group actually scores under: the global
    WEIGHTS with that group's GROUP_WEIGHTS override (if any) applied on top.

    Shared by the live engine and the settings-preview endpoint -- previously
    the preview always used the plain global WEIGHTS, so an OL player scored
    differently there than in the real run, and the preview stopped
    reproducing a stored run's own numbers the moment it held any OL.
    """
    group_weights = dict(s.WEIGHTS)
    override = getattr(s, 'GROUP_WEIGHTS', {}).get(group, {})
    group_weights.update(override)
    if sum(abs(v) for v in group_weights.values()) <= 0:
        # Every component landed at zero. Ordinarily that's the caller's
        # global WEIGHTS having nothing left after this group's override
        # zeroed the rest -- e.g. WEIGHTS set to pure-age for a test or a
        # preset, which is a legitimate edit that has nothing to do with
        # OL's stat/age override and shouldn't crash the whole run for it.
        # Fall back to splitting evenly across whichever components this
        # group's own override did NOT itself zero (Overall and team, for
        # OL), rather than raising out of _norm_weights.
        survivors = [k for k in group_weights if override.get(k) != 0] or list(group_weights)
        group_weights = {k: (1.0 if k in survivors else 0.0) for k in group_weights}
    return _norm_weights(group_weights)


def _oriented(value, weight):
    """A 0-100 component, flipped if its weight is negative.

    Shared by the live engine and the settings-preview endpoint so a
    negative top-level WEIGHTS entry means the same thing -- "smaller is
    better for this component" -- in both places.
    """
    return (100.0 - value) if weight < 0 else value


def _percentile(series):
    """Rank-based percentile, 0-100. Robust to the outliers that broke the old
    min-max scaling. Ties share the average rank."""
    if len(series) == 0:
        return pd.Series(dtype=float)
    if series.nunique(dropna=True) <= 1:
        return pd.Series(50.0, index=series.index)
    return series.rank(pct=True, method='average') * 100.0


def _age_score(age, curve=None, floor=None, penalty_only=None, neutral=None):
    """Defaults to config.AGE_CURVE/AGE_FLOOR/etc; overridable so the
    settings-preview endpoint can recompute from stored raw age under a draft
    curve without a full re-run against raw stats."""
    curve = curve if curve is not None else C.AGE_CURVE
    floor = floor if floor is not None else C.AGE_FLOOR
    penalty_only = C.AGE_PENALTY_ONLY if penalty_only is None else penalty_only
    neutral = neutral if neutral is not None else C.AGE_NEUTRAL
    try:
        age = float(age)
    except (TypeError, ValueError):
        return neutral
    score = floor
    for max_age, value in curve:
        if age <= max_age:
            score = value
            break
    if penalty_only:
        score = min(score, neutral)
    return float(score)


def _dedupe(df, key):
    """Collapse duplicate keys, keeping the most productive row.

    Merging on name alone can otherwise cartesian-explode when two players
    share a name (there really are two Josh Allens). Returns (df, n_dropped).
    """
    if df is None or key not in df.columns:
        return df, 0
    dupes = int(df[key].duplicated().sum())
    if not dupes:
        return df, 0
    numeric = df.select_dtypes(include=[np.number]).columns
    order = df[numeric].sum(axis=1) if len(numeric) else pd.Series(0, index=df.index)
    keep = df.assign(_rank=order).sort_values('_rank', ascending=False)
    keep = keep.drop_duplicates(subset=[key], keep='first').drop(columns='_rank')
    return keep, dupes


def _fold_capped_tiers(slots, s):
    """Route a group's above-ceiling slots into the highest tier it can
    actually reach, in place, per config.MAX_TIER.

    A group with no cap is untouched. One with a cap (OL at Superstar) has
    its X-Factor share -- computed the same as everyone else's, off
    POSITION_SHARES -- redirected into its Superstar bucket rather than
    reserved and left empty. That's what makes a strong O-line class still
    earn more Superstars: the capacity a bigger X-Factor share would have
    given it doesn't just vanish.
    """
    max_tier = getattr(s, 'MAX_TIER', None)
    if not max_tier:
        return
    for group, cap in max_tier.items():
        target = s.DEV_MAPPING.get(cap)
        if target is None or target not in slots:
            continue
        for value in range(3, cap, -1):
            name = s.DEV_MAPPING.get(value)
            if name is None or name not in slots or group not in slots[name]:
                continue
            n = slots[name].pop(group)
            if not n:
                continue
            # vendored addition: CAPPED_SLOTS_SPREAD hands the tier's slots to the groups that CAN hold it
            # (in proportion to their own share of it, largest remainder), so the league still reaches its
            # target for that tier, instead of turning them into extra slots one tier down.
            takers = {g: c for g, c in slots[name].items() if max_tier.get(g, 3) >= value and c > 0}
            if getattr(s, 'CAPPED_SLOTS_SPREAD', False) and takers:
                total = sum(takers.values())
                raw = {g: n * c / total for g, c in takers.items()}
                give = {g: int(v) for g, v in raw.items()}
                for g in sorted(raw, key=lambda g: (-(raw[g] - give[g]), g))[:n - sum(give.values())]:
                    give[g] += 1
                for g, k in give.items():
                    slots[name][g] += k
            else:
                slots[target][group] = slots[target].get(group, 0) + n


def _anchor_shares(blocks, s):
    """What share of each tier every position group ALREADY holds.

    Read off the roster's own dev traits, so the answer is "linebackers hold
    six percent of this league's Superstars", not "linebackers are seventeen
    percent of the roster". Headcount is the wrong denominator: it says how
    many players a position carries, when the slot question is how many of
    them are stars.

    Counted over the same population that will actually be allocated -- after
    the zero-production drop, not before. A player who isn't in the run can't
    be handed a slot, so reserving one against his current trait would leave
    it unfillable and quietly push his position under target. This is also
    what lets the live preview, which only ever sees persisted players,
    reproduce a real run exactly.

    Cumulative on purpose. A group's Superstar share is measured over
    Superstar-AND-ABOVE, because promoting one of its Superstars to X-Factor
    vacates a Superstar slot the group should keep. Measuring the tiers
    independently would quietly leak that slot to another position.

    Returns {tier: {group: share}}. A tier nobody holds yet returns None for
    that tier, and the caller falls back to POSITION_SHARES -- otherwise a
    brand-new league (and /preview, where everyone starts Normal) would
    anchor to all zeros and hand out no slots at all.

    Reads `display_prev_tier` in preference to `prev_tier` where the caller
    provides it. A manual override substitutes the FORCED tier into
    `prev_tier` (see perform_regression's `overrides` docstring) precisely so
    the rest of the engine treats him like an ordinary held player -- but the
    anchor is meant to answer "what does this position currently hold", and
    that fact doesn't change just because a commissioner is about to correct
    one player's trait. Anchoring on the substituted value would let
    overriding a single lineman quietly resize every other lineman's slot
    quota too.
    """
    tiers = {}
    for tier, value in (('xfactor', 3), ('superstar', 2), ('star', 1)):
        # Cumulative: this tier and everything above it.
        counts = {g: int((f.get('display_prev_tier', f['prev_tier']) >= value).sum())
                 for g, f in blocks.items()}
        tiers[tier] = counts if sum(counts.values()) > 0 else None
    return tiers


def _population_shares(blocks):
    """Each group's share of the total graded population, one number reused
    for all three tiers -- unlike _anchor_shares, which computes a separate
    holdings-based share per tier.

    This is the literal "percentage done from all positions" a commissioner
    asked for after the current-holdings anchor still let a big, currently
    star-heavy position (OL, at the time) get anchored down hard whenever the
    league's total star-plus count ran ahead of target. Population share
    doesn't reference anyone's dev trait at all, so it can't be squeezed by
    that -- a position's slot count is exactly proportional to how much of
    the roster it is, every tier, every run.

    The tradeoff, stated plainly because it is a real one: a position whose
    CURRENT stars are a much bigger or smaller share of the league's stars
    than its share of the roster will move toward its population share,
    potentially by a lot, the moment this is turned on. Anchoring on current
    holdings never has that problem BY CONSTRUCTION -- it exists specifically
    to prevent it -- so choosing population share is choosing "proportionate
    to the roster" over "stable from where things sit today" wherever the two
    disagree. Whatever gap that opens up closes at whatever pace the
    league's regression mode allows (one tier a season in light mode, all at
    once in hard mode) -- this function doesn't decide how fast, only what
    the destination is.
    """
    total = sum(len(f) for f in blocks.values())
    if total <= 0:
        return None
    return {g: len(f) / total for g, f in blocks.items()}


def _tier_quotas(graded_shares, blocks, diag, s):
    """Whole-slot quota per tier per group: an anchored part plus a floated part.

    The anchored part pins each group to a share of the tier -- what it
    currently holds (SLOT_ANCHOR='current', _anchor_shares), its share of
    the roster (SLOT_ANCHOR='population', _population_shares), or, for
    X-Factor/Superstar specifically, a commissioner's own EXPECTED_SHARES
    call, which overrides whichever of those two SLOT_ANCHOR would otherwise
    use FOR THAT TIER ONLY -- Star, and either tier left off/disabled in
    EXPECTED_SHARES, still follows the league's normal anchor. The floated
    part is auctioned regardless of which basis is in play: repeatedly hand
    the next slot to whichever group's best not-yet-included player scores
    highest. That is a marginal-value auction, so a slot goes where it buys
    the most, and a group's headcount never enters into it.

    `blocks` maps group -> its scored frame, already sorted descending by
    SCORE_ADJ, which is the same order _allocate() fills from. Reading the
    candidate at index `n` therefore asks exactly "who is the next player
    this group would promote if it had one more slot".
    """
    anchor_mode = getattr(s, 'SLOT_ANCHOR', 'shares')
    anchored_mode = anchor_mode in ('current', 'population')

    if anchor_mode == 'population':
        # One share per group, identical across all three tiers -- see
        # _population_shares. A None here (no graded players at all) falls
        # through to the same POSITION_SHARES fallback 'current' mode uses.
        pop_basis = _population_shares(blocks)
        anchors = {tier: pop_basis for tier in ('xfactor', 'superstar', 'star')}
        basis_label = "each group's share of the roster"
    elif anchor_mode == 'current':
        anchors = _anchor_shares(blocks, s)
        basis_label = 'current holdings'
    else:
        anchors = {}
        basis_label = 'current holdings'

    # A commissioner's own call, checked ahead of the league's normal anchor
    # -- present and enabled for a tier, it takes over that tier's basis
    # entirely, no matter what SLOT_ANCHOR says. Star is never in here; only
    # X-Factor and Superstar are ever manually set this way.
    expected = getattr(s, 'EXPECTED_SHARES', {}) or {}

    # Regression-only: nobody rises, so a floated slot can only ever go to a
    # group with an incumbent left to keep in that tier. The auction has to
    # know that, or a group bids with a Normal player it cannot promote, wins
    # the slot, and leaves it empty.
    no_rise = getattr(s, 'MAX_RISE', 1) <= 0
    tier_values = {'xfactor': 3, 'superstar': 2, 'star': 1}

    # Cumulative index into each group's ranking. Tier 3 fills from the top,
    # tier 2 from wherever tier 3 stopped, and so on.
    taken = {g: 0 for g in graded_shares}
    quotas, report = {}, {}

    for tier in ('xfactor', 'superstar', 'star'):
        total = s.LEAGUE_TARGETS.get(tier, 0)
        if total <= 0:
            quotas[tier] = {g: 0 for g in graded_shares}
            continue

        manual = expected.get(tier)
        if manual and manual.get('enabled') and manual.get('shares'):
            # Renormalised to the groups this run actually graded, exactly
            # like every other basis -- a group with no data this run can't
            # be reserved a slot regardless of what its slider says.
            basis, tier_basis_label = ({g: manual['shares'].get(g, 0) for g in graded_shares},
                                       'a manually set expected share')
        else:
            basis = anchors.get(tier) if anchored_mode else None
            tier_basis_label = basis_label

        if basis is None:
            # No anchor available: either anchoring is off, or nobody in the
            # league holds this tier yet. Fall back to the configured shares.
            quota = largest_remainder(total, graded_shares or s.POSITION_SHARES)
            report[tier] = {'anchored': total, 'floated': 0, 'basis': 'shares'}
        else:
            # A manually set expected share gets its own float exactly like
            # an anchored one does, regardless of what SLOT_ANCHOR the
            # league otherwise runs (even 'shares', which has no float of
            # its own -- see the basis-is-None branch above).
            float_frac = getattr(s, 'FLOAT_FRACTION', {}).get(tier, 0.0)
            n_float = int(round(total * float(float_frac)))
            n_float = max(0, min(n_float, total))
            quota = largest_remainder(total - n_float, basis)
            cap = getattr(s, 'FLOAT_MAX_PER_GROUP', {}).get(tier)
            awarded = _auction(quota, taken, blocks, n_float, cap,
                               min_prev_tier=tier_values[tier] if no_rise else None)
            report[tier] = {'anchored': total - n_float, 'floated': n_float,
                            'basis': tier_basis_label, 'awards': awarded}

        quotas[tier] = quota
        for g in graded_shares:
            taken[g] = taken.get(g, 0) + quota.get(g, 0)

    if report:
        diag['slot_basis'] = report
    return quotas


def _bid(frame, index, min_prev_tier=None):
    """What a group offers for the next floated slot: the raw Overall of the
    player it would promote with it.

    NOT his SCORE. Score is built from within-group percentiles, so the
    deepest position always bids highest no matter how good anyone actually
    is -- with two hundred linebackers and eight slots, the ninth-best is at
    the 96th percentile automatically, while a group of eighty offers its
    ninth-best at the 89th. Bidding on that hands every floated slot to
    whichever position simply carries the most bodies, which is the exact
    headcount bias anchoring exists to remove. Measured on Overall instead,
    that same linebacker is an 82 against a running back's 85, and loses.

    Walks forward from `index` to the first SCORED row: a held or overridden
    player can sit anywhere in this SCORE_ADJ-sorted frame (a formerly elite
    incumbent who fell below the sample floor still ranks near the top), but
    he cannot actually receive a floated slot -- his outcome was already
    fixed before the auction runs. Bidding with his Overall would rate a
    group's offer on a player it was never actually going to promote, and
    whether or not that happens depends on where a manual override happened
    to fall relative to this position index, moving an unrelated player's
    outcome as a side effect of pinning someone else's.

    `min_prev_tier` skips anyone who could not hold the slot being auctioned.
    It is set in regression-only mode, where a slot is contested solely by
    players already at that tier or above: bidding there with a Normal
    player's Overall would win a group a slot it has nobody to fill, and the
    slot would sit empty while another group that could have used it went
    without.

    Falls back to SCORE_ADJ when the upload carried no Overall column at all,
    which is degraded but still deterministic.
    """
    scored = frame['scored'] if 'scored' in frame.columns else None
    prev = frame['prev_tier'] if (min_prev_tier is not None
                                  and 'prev_tier' in frame.columns) else None
    for i in range(index, len(frame)):
        if scored is not None and not bool(scored.iat[i]):
            continue
        if prev is not None and int(prev.iat[i]) < min_prev_tier:
            continue
        for col in ('ovr_raw', 'SCORE_ADJ'):
            if col not in frame.columns:
                continue
            value = frame[col].iat[i]
            if pd.notna(value):
                return float(value)
        return None
    return None


def _auction(quota, taken, blocks, n_float, cap=None, min_prev_tier=None):
    """Hand out `n_float` extra slots one at a time to the group bidding
    highest, up to `cap` slots for any one group. Mutates `quota`; returns
    {group: won}.

    The cap is what makes this a drift rather than a lurch: uncapped, whichever
    position happens to field the highest-rated marginal players takes most of
    the pool in a single run.

    `min_prev_tier` is passed straight to _bid -- see there for why a
    regression-only run has to ignore players who cannot hold the tier.
    """
    awards = {}
    for _ in range(n_float):
        best_group, best_score = None, None
        for group, frame in blocks.items():
            if group not in quota:
                continue
            if cap is not None and awards.get(group, 0) >= cap:
                continue
            nxt = taken.get(group, 0) + quota.get(group, 0)
            if nxt >= len(frame):
                continue  # group has nobody left to promote
            bid = _bid(frame, nxt, min_prev_tier)
            if bid is None:
                continue
            if best_score is None or bid > best_score:
                best_group, best_score = group, bid
        if best_group is None:
            break  # every group exhausted; leave the rest unfilled
        quota[best_group] += 1
        awards[best_group] = awards.get(best_group, 0) + 1
    return awards


def largest_remainder(total, shares):
    """Hamilton apportionment: split `total` into whole slots across `shares`
    so the parts sum to exactly `total`. Replaces the old while-loop that
    nudged an entire distribution by 0.01 until a count matched (and hung
    forever when the target exceeded the roster size)."""
    denom = sum(shares.values())
    if denom <= 0 or total <= 0:
        return {k: 0 for k in shares}
    exact = {k: total * v / denom for k, v in shares.items()}
    out = {k: int(np.floor(v)) for k, v in exact.items()}
    leftover = total - sum(out.values())
    ranked = sorted(exact.items(), key=lambda kv: kv[1] - np.floor(kv[1]), reverse=True)
    for k, _ in ranked[:leftover]:
        out[k] += 1
    return out


# ---------------------------------------------------------------------------
# inputs
# ---------------------------------------------------------------------------

def _build_team_strength(teams, diag, s=None):
    """team name -> 0-100 where 100 is the worst record.

    Returns (mapping, ok). When no usable standings file is supplied every team
    scores a neutral 50, so the component contributes nothing rather than
    silently skewing the result.
    """
    s = s or Settings()
    if teams is None or len(teams) == 0:
        diag['team'] = 'no standings file uploaded - component neutral (50)'
        return {}, False

    name_col = _first_col(teams, s.TEAM_NAME_COLUMNS)

    # The export carries one row per team per week. Collapse to the most recent
    # snapshot, otherwise week 0 (every team 0-0) can win the lookup.
    order = [c for c in s.STANDINGS_ORDER_COLUMNS if c in teams.columns]
    if order and name_col:
        before = len(teams)
        teams = (teams.sort_values(order)
                      .drop_duplicates(subset=[name_col], keep='last'))
        if before != len(teams):
            latest = ', '.join(f'{c}={teams[c].max()}' for c in order)
            diag['standings_week'] = (f'collapsed {before} weekly rows to '
                                      f'{len(teams)} teams at {latest}')
        # Structured, machine-comparable form of the same fact -- the human
        # string above is for the diagnostics panel; this is what a later
        # upload's freshness check compares against to catch "same standings
        # snapshot as last time, only the stat files moved forward."
        diag['standings_snapshot'] = {c: int(teams[c].max()) for c in order}
        diag['standings_snapshot']['team_count'] = len(teams)
    win_col  = _first_col(teams, s.TEAM_WIN_COLUMNS)
    loss_col = _first_col(teams, s.TEAM_LOSS_COLUMNS)
    tie_col  = _first_col(teams, s.TEAM_TIE_COLUMNS)

    if not name_col or not win_col or not loss_col:
        diag['team'] = (f'standings file missing name/win/loss columns '
                        f'(saw: {", ".join(map(str, teams.columns[:12]))}) - component neutral (50)')
        return {}, False

    wins   = pd.to_numeric(teams[win_col], errors='coerce').fillna(0)
    losses = pd.to_numeric(teams[loss_col], errors='coerce').fillna(0)
    ties   = pd.to_numeric(teams[tie_col], errors='coerce').fillna(0) if tie_col else 0
    games  = wins + losses + ties
    win_pct = np.where(games > 0, (wins + 0.5 * ties) / games.replace(0, np.nan), 0.5)

    mapping = {}
    for name, pct in zip(teams[name_col].astype(str), win_pct):
        mapping[name.strip().lower()] = float((1.0 - pct) * 100.0)

    diag['team'] = f'matched on "{name_col}" using {win_col}/{loss_col} ({len(mapping)} teams)'
    return mapping, True


def _cpu_teams(teams, diag, s=None):
    """Which teams in this export are CPU-run, as a set of lowered names.

    A team is CPU-run when its own "who's playing this team" column is blank
    -- Madden leaves that empty for a team nobody claimed. Reads the same
    teams file _build_team_strength does, matched on the same TEAM_NAME_
    COLUMNS, so a name that resolves for the win/loss lookup resolves here
    too.

    Returns an empty set (not None) when the column can't be found, so a
    caller can always iterate the result without a None check -- an export
    that doesn't carry the column just freezes nobody.
    """
    s = s or Settings()
    if teams is None or len(teams) == 0:
        diag['cpu_teams_column'] = 'no standings file uploaded'
        return set()

    name_col = _first_col(teams, s.TEAM_NAME_COLUMNS)
    user_col = _first_col(teams, getattr(s, 'TEAM_USER_COLUMNS', ()))
    if not name_col or not user_col:
        diag['cpu_teams_column'] = (
            f'not found (saw: {", ".join(map(str, teams.columns[:12]))})')
        return set()

    claimed = teams[user_col].astype(str).str.strip()
    is_cpu = claimed.isna() | claimed.eq('') | claimed.str.lower().isin(('nan', 'none'))
    cpu = {str(n).strip().lower() for n in teams.loc[is_cpu, name_col]}
    diag['cpu_teams_column'] = user_col
    diag['cpu_teams'] = sorted(str(n) for n in teams.loc[is_cpu, name_col])
    return cpu


def _is_cpu_team(team, cpu_teams):
    if not cpu_teams or not isinstance(team, str):
        return False
    key = team.strip().lower()
    if key in cpu_teams:
        return True
    return any(key and (key in other or other in key) for other in cpu_teams)


def _lookup_team_score(team, mapping):
    if not mapping or not isinstance(team, str):
        return 50.0
    key = team.strip().lower()
    if key in mapping:
        return mapping[key]
    for other, value in mapping.items():          # "Blues" vs "Buffalo Blues"
        if key and (key in other or other in key):
            return value
    return 50.0


def _choose_key(players, stat_sources, diag, s=None):
    """Pick the (roster column, stat column) pair both sides actually have.

    Falls back to fullName on BOTH sides if no id pair matches -- mixing an id
    key on one side with a name key on the other joins nothing.
    """
    s = s or Settings()
    for roster_col, stat_col in s.PLAYER_KEY_PAIRS:
        if roster_col not in players.columns:
            continue
        if any(stat_col in s.columns for s in stat_sources if s is not None):
            diag['player_key'] = f'{roster_col} <-> {stat_col}'
            return roster_col, stat_col
    diag['player_key'] = 'fullName (no shared id column - names must be unique)'
    return None, None


def _stat_columns_wanted(s):
    """Every stat column a run needs carried out of the exports.

    Each scored stat -- with a production number's SOURCES in its place,
    since it is computed after the merge (config.DERIVED_STATS) and its
    sources sit in no spec of their own, so nothing else would carry them --
    plus everything the run page SHOWS, scored or not: passer rating is in no
    grade any more, but a quarterback table without it would read as a
    column of zeros rather than "not scored".
    """
    derived = getattr(s, 'DERIVED_STATS', {})
    wanted = set()
    for spec in s.STAT_SPECS.values():
        for col in spec:
            wanted.update(derived[col] if col in derived else [col])
    for cols in s.DISPLAY_STATS.values():
        wanted.update(c for c in cols if c not in derived)
    return wanted


def _combine_stints(df, key, s=None):
    """One row per player, a traded player's team-by-team rows added up.

    Keyed on a real roster id, duplicate rows are one man's split season, so
    his counting stats are their SUM. Keeping only his fullest stint -- what
    _dedupe does, and what the merge used to do -- graded Zack Baun on 22 of
    his 41 solo tackles and Trey Hendrickson on 17 of his 18 sacks. A rate
    stat can't be added, so it comes from his busiest stint. min_count=1
    keeps a stat nobody recorded blank instead of turning it into 0: a blank
    TFL means "not read off the game", which the scoring treats differently.
    Returns (df, rows folded in).
    """
    s = s or Settings()
    folded = int(df[key].duplicated().sum())
    if not folded:
        return df, 0
    rate = [c for c in df.columns if c in getattr(s, 'RATE_STATS', ())]
    counting = [c for c in df.columns if c != key and c not in rate]
    numbers = df[counting].apply(pd.to_numeric, errors='coerce')
    combined = numbers.groupby(df[key]).sum(min_count=1)
    if rate:
        busiest, _ = _dedupe(df, key)
        combined = combined.join(busiest.set_index(key)[rate])
    combined.index.name = key
    return combined.reset_index(), folded


def _build_stat_table(passing, rushing, receiving, defense, stat_key, diag, s=None,
                      extra_sources=None):
    """One row per player carrying every stat column we might need."""
    s = s or Settings()
    sources = {'passing': passing, 'rushing': rushing,
               'receiving': receiving, 'defense': defense}
    # Any additional {role_name: DataFrame} -- e.g. an offensive-line sheet
    # that NeonSportz doesn't export and the commissioner supplies another
    # way. Treated identically to the built-in four: same id matching, same
    # games-played pooling, same per-role games for the sample floor.
    sources.update(extra_sources or {})
    wanted = _stat_columns_wanted(s)

    frames, games_frames, per_source_games, traded = [], [], [], 0
    found_games = None
    for label, src in sources.items():
        if src is None or len(src) == 0:
            continue
        src = src.rename(columns={'player__fullName': 'fullName'})

        # Prefer the stable roster id over the player's name. Two players can
        # share a name; a rosterId is unique and present in every export.
        # _id_key normalises int/float formatting so an id in one export and
        # the same id widened to float in another (pandas does this the
        # moment a single cell is blank) still line up.
        by_id = bool(stat_key and stat_key in src.columns)
        if by_id:
            src = src.assign(**{PID: _id_key(src[stat_key])})
        elif 'fullName' in src.columns:
            src = src.assign(**{PID: src['fullName'].astype(str)})
        else:
            continue

        # Games played has to be pooled across every file, not taken from the
        # first one that happens to carry it -- a defender never appears in the
        # passing export, and would otherwise read as zero games played.
        gcol = _first_col(src, s.GAMES_PLAYED_COLUMNS)
        if gcol:
            found_games = found_games or gcol
            games = src[[PID, gcol]].copy()
            games[gcol] = pd.to_numeric(games[gcol], errors='coerce')
            if by_id:
                # Nine games in one city and eight in another is a 17-game
                # season, not a 9-game one -- the sample floor and per-game
                # scoring both read this.
                own = games.groupby(PID, as_index=False)[gcol].sum(min_count=1)
            else:
                own, _ = _dedupe(games, PID)
            games_frames.append(own.rename(columns={gcol: GAMES}))
            # Also keep this source's count on its own, so a group can ask for
            # the games that actually produced the stats it is judging.
            per_source_games.append(own.rename(columns={gcol: GAMES + '_' + label}))

        cols = [PID] + [c for c in src.columns if c in wanted]
        sub = src[cols].copy()
        # A player traded mid-season has one row per team. Keyed on his roster
        # id those rows are one man's season and are added up. Keyed on name
        # they might be two different men who share one (there really are two
        # Josh Allens), so the fullest line is kept instead of merging them.
        sub, dropped = _combine_stints(sub, PID, s) if by_id else _dedupe(sub, PID)
        traded += dropped
        frames.append(sub)

    if not frames:
        raise ValueError('None of the stat files contained any usable columns.')

    table = frames[0]
    for extra in frames[1:]:
        overlap = [c for c in extra.columns if c in table.columns and c != PID]
        table = table.merge(extra.drop(columns=overlap), on=PID, how='outer')

    if games_frames:
        pooled = pd.concat(games_frames, ignore_index=True)
        pooled[GAMES] = pd.to_numeric(pooled[GAMES], errors='coerce')
        pooled = pooled.groupby(PID, as_index=False)[GAMES].max()
        table = table.merge(pooled, on=PID, how='left')
    for own in per_source_games:
        table = table.merge(own, on=PID, how='left')

    if traded:
        diag['traded'] = (f'{traded} extra team stint(s), from players traded mid-season, '
                          f'added into their season totals')
    return table, (found_games if games_frames else None)


# ---------------------------------------------------------------------------
# scoring
# ---------------------------------------------------------------------------

def _assign_group(row_position, sacks, s=None):
    """Every position resolves to exactly one group (or None if unscored)."""
    s = s or Settings()
    for group, positions in s.POSITION_GROUPS.items():
        if row_position in positions:
            return group
    if row_position in s.OLB_POSITIONS:
        return 'ED' if (sacks or 0) >= s.OLB_EDGE_SACK_MIN else 'LB'
    return None


def _drop_zero_production(df, group, diag, s=None):
    """Remove players with zero production in every stat this position is
    scored on. Distinct from the MIN_GAMES/VOLUME_FLOOR hold: a handful of
    real games with modest production still gets held (could be a genuine
    injury); literal zero everywhere has nothing to project and isn't worth a
    slot, so it's dropped rather than held.
    """
    s = s or Settings()
    if not s.DROP_ALL_ZERO_STATS or len(df) == 0:
        return df
    # Judge on POSITIVE counting stats only: a floored passer rating is not
    # production (NON_PRODUCTION_STATS), and for an inverted stat -- sacks
    # allowed, a rank -- zero is the BEST outcome, not evidence of nothing
    # happening. Before this filtered on weight sign too, a lineman who
    # allowed zero sacks (a flawless season) could be judged "zero
    # production" and silently deleted rather than scored. A zero-weight
    # stat (explicitly excluded from scoring, e.g. DB's benched tackles
    # column) is excluded for the same reason: it isn't evidence either way.
    # A production number (config.DERIVED_STATS) is judged on what went INTO
    # it -- its positive sources, minus anything that isn't evidence of
    # playing -- never on the total itself. The total includes a filled-in
    # TFL baseline for anyone nobody read a TFL for, which would keep a
    # player with literally nothing else on his line from ever being dropped.
    derived = getattr(s, 'DERIVED_STATS', {})
    cols = []
    for c, w in s.STAT_SPECS[group].items():
        if w <= 0:
            continue
        sources = [src for src, m in derived[c].items() if m > 0] if c in derived else [c]
        cols += [src for src in sources
                 if src in df.columns and src not in s.NON_PRODUCTION_STATS]
    cols = list(dict.fromkeys(cols))
    if not cols:
        return df
    values = df[cols].apply(pd.to_numeric, errors='coerce').fillna(0)
    all_zero = (values == 0).all(axis=1)
    dropped = int(all_zero.sum())
    if dropped:
        diag.setdefault('zero_stat_dropped', {})[group] = dropped
    return df[~all_zero].reset_index(drop=True)


def _group_games(df, group, s):
    """The games-played series this group is judged on, or None.

    Prefers the group's own primary stat source over the pooled maximum: a
    quarterback's passing sheet knows how many games he actually threw in,
    which is the sample his passing stats came out of. Hoisted out of the
    sample-floor check so per-game scoring divides by exactly the same number
    the floor compares against -- two different games figures in one run would
    be a genuinely confusing thing to debug.
    """
    own = GAMES + '_' + s.GROUP_PRIMARY_SOURCE.get(group, '')
    source = own if own in df.columns else GAMES
    if source not in df.columns:
        return None
    return pd.to_numeric(df[source], errors='coerce')


def _add_derived_stats(df, diag, s=None):
    """Attach every config.DERIVED_STATS column, before anything is scored.

    See that table for why a combined ball-production count exists at all
    rather than two separately-ranked stats. A source column the upload
    didn't carry contributes nothing instead of voiding the whole stat, so
    an export missing interceptions still yields a breakups-only total --
    and the diagnostics say which pieces were actually found, because a
    silently half-built stat is worse than an obviously missing one.
    """
    s = s or Settings()
    fill_worst = getattr(s, 'FILL_MISSING_WITH_WORST', frozenset())
    by_group = df['group'] if 'group' in df.columns else pd.Series(0, index=df.index)
    for name, sources in getattr(s, 'DERIVED_STATS', {}).items():
        present = {c: m for c, m in sources.items() if c in df.columns}
        if not present:
            diag.setdefault('derived_stats_missing', {})[name] = sorted(sources)
            continue
        total = None
        for col, multiplier in present.items():
            raw = pd.to_numeric(df[col], errors='coerce')
            if col in fill_worst:
                # A blank here means "not recorded" (a TFL nobody read off the
                # game), so it contributes the least favourable value anyone
                # at the same position actually posted -- exactly what the
                # separately-ranked column used to get. Filled with 0 inside a
                # total instead, every unread player would sink below every
                # read one. Which end is "least favourable" follows the sign.
                worst = raw.groupby(by_group).transform('min' if multiplier > 0 else 'max')
                raw = raw.fillna(worst)
            values = raw.fillna(0) * multiplier
            total = values if total is None else total + values
        df[name] = total
        diag.setdefault('derived_stats', {})[name] = ' + '.join(
            f'{m:g}x {c}' for c, m in sorted(present.items()))
        absent = sorted(set(sources) - set(present))
        if absent:
            diag.setdefault('derived_stats_partial', {})[name] = absent
    return df


def _injury_flags(roster, diag, s):
    """Who the roster export says is hurt RIGHT NOW, as a boolean Series.

    Hurt means on IR, or carrying weeks left on an injury, or having a named
    injury -- whichever of those columns the export actually has. All three
    are optional and a file with none of them flags nobody.

    This is a snapshot, not a season history: a player who missed seven weeks
    and came back reads as healthy here, because the export only knows about
    the injury he has today. That is precisely why it can't be the answer to
    missed time -- see config.STAT_BASIS. What it is good for is explaining a
    hold on the run page: "injured" tells the commissioner something that
    "below the sample floor" doesn't.
    """
    flags = pd.Series(False, index=roster.index)
    found = []

    ir_col = _first_col(roster, getattr(s, 'INJURY_IR_COLUMNS', ()))
    if ir_col:
        flags |= roster[ir_col].astype(str).str.strip().str.lower().isin(
            ('true', '1', 'yes', 't'))
        found.append(ir_col)

    len_col = _first_col(roster, getattr(s, 'INJURY_LENGTH_COLUMNS', ()))
    if len_col:
        flags |= pd.to_numeric(roster[len_col], errors='coerce').fillna(0) > 0
        found.append(len_col)

    name_col = _first_col(roster, getattr(s, 'INJURY_NAME_COLUMNS', ()))
    if name_col:
        named = roster[name_col].astype(str).str.strip()
        flags |= named.notna() & ~named.str.lower().isin(('', 'nan', 'none', 'healthy'))
        found.append(name_col)

    diag['injury_columns'] = found or 'not found - nobody flagged injured'
    if found:
        diag['injured_count'] = int(flags.sum())
    return flags


def _stat_percentile(df, group, diag, s=None):
    """The 0-100 stat score for every player in one position group.

    Lifted out of _score_group so the re-score replay (settings_preview)
    grades a run's saved raw stats with this exact code -- one implementation,
    so a re-score under unchanged settings reproduces the upload exactly and
    a change to a stat formula or weight applies without uploading again.
    Returns (df, scores): df gains the position's production number if it
    had to build it.
    """
    s = s or Settings()
    derived = getattr(s, 'DERIVED_STATS', {})
    if any(c in derived and c not in df.columns for c in s.STAT_SPECS.get(group, {})):
        # Built here, per position and AFTER the zero-production drop, rather
        # than once on the whole merged upload: a blank that is filled with
        # "the least favourable value posted at his position" then means over
        # exactly the players graded -- the same population the re-score
        # replay rebuilds from saved raw stats, so the two cannot disagree.
        df = _add_derived_stats(df, diag, s)
    spec = {c: w for c, w in s.STAT_SPECS[group].items()
            if c in df.columns and w != 0}
    # Per-game scoring, when asked for: every counting stat is divided by
    # games played before it is ranked, so a man who missed seven weeks is
    # compared on rate rather than on a total he never had the chances to
    # post. See config.STAT_BASIS for the tradeoff this makes.
    per_game = getattr(s, 'STAT_BASIS', 'total') == 'per_game'
    played = _group_games(df, group, s) if per_game else None
    if per_game and played is None:
        # No games column in this upload -- silently ranking totals as though
        # they were rates would be worse than saying so.
        diag.setdefault('stat_basis_degraded', []).append(group)
    # A production number is missing a stat when one of its SOURCES is: the
    # number still builds from what is there (see _add_derived_stats), but
    # the run page's "stat columns not found" warning has to name the column
    # the upload lacked, or a dropped interceptions column would go unsaid.
    missing = []
    for c, w in s.STAT_SPECS[group].items():
        if w == 0:
            continue
        if c in derived:
            missing += [src for src in derived[c] if src not in df.columns]
        elif c not in df.columns:
            missing.append(c)
    if missing:
        diag.setdefault('missing_stats', {})[group] = missing

    if spec:
        total_w = sum(abs(w) for w in spec.values())
        composite = np.zeros(len(df))
        fill_worst = getattr(s, 'FILL_MISSING_WITH_WORST', frozenset())
        neutral_missing = getattr(s, 'NEUTRAL_WHEN_MISSING', frozenset())
        rate_stats = getattr(s, 'RATE_STATS', frozenset())
        for col, weight in spec.items():
            values = pd.to_numeric(df[col], errors='coerce')
            if played is not None and col not in rate_stats:
                # Only where he actually played: 0 games becomes NaN, which
                # the missing-value handling below already treats as "no
                # production", which is exactly what it is. Rate stats are
                # already per-attempt and are left alone -- dividing a 140
                # passer rating by ten games would make it an 8.
                values = values / played.where(played > 0)
            missing = values.isna()

            if col in neutral_missing:
                # Rank the recorded values ONLY. Filling a missing entry with
                # a placeholder first and ranking everyone together would
                # distort the recorded players' percentiles too -- a fake 0
                # sitting in the pool pulls every real rank down a notch, even
                # though the placeholder itself gets overwritten to neutral
                # afterward. The set of players with real data has to be
                # ranked as if the missing ones weren't there at all.
                oriented = np.full(len(values), 50.0)
                if (~missing).any():
                    pct = _percentile(values[~missing]).to_numpy()
                    oriented[~missing.to_numpy()] = (100.0 - pct) if weight < 0 else pct
            else:
                if col in fill_worst:
                    # A blank means "not recorded", so fall back to the least
                    # favourable value anyone in this upload actually posted.
                    # Which end that is depends on the stat's direction: for a
                    # positive stat the worst is the minimum, for an inverted
                    # one (sacks allowed, a rank) it's the maximum -- filling
                    # an inverted stat with its minimum would hand missing
                    # data a perfect score. Done here, not on the raw frame,
                    # so the zero-production drop still sees the real blank.
                    worst = values.max() if weight < 0 else values.min()
                    values = values.fillna(0.0 if pd.isna(worst) else worst)
                else:
                    values = values.fillna(0)
                pct = _percentile(values).to_numpy()
                oriented = (100.0 - pct) if weight < 0 else pct
            composite += abs(weight) * oriented
        stat = composite / total_w
    else:
        stat = np.full(len(df), 50.0)
    return df, pd.Series(stat, index=df.index)


def _score_group(df, group, ovr_col, games_col, diag, s=None):
    """Attach stat_pct / age_score / ovr_pct / team_score / SCORE to a group."""
    s = s or Settings()
    df, df['stat_pct'] = _stat_percentile(df, group, diag, s)

    df['age_score'] = df['age'].apply(
        lambda a: _age_score(a, curve=s.AGE_CURVE, floor=s.AGE_FLOOR,
                             penalty_only=s.AGE_PENALTY_ONLY, neutral=s.AGE_NEUTRAL))

    if ovr_col and ovr_col in df.columns:
        raw_ovr = pd.to_numeric(df[ovr_col], errors='coerce')
        df['ovr_pct'] = _percentile(raw_ovr).fillna(50.0)
        # Kept alongside the percentile because the two answer different
        # questions. The percentile says "how good for his position"; the raw
        # rating is the only number in the model that means the same thing at
        # every position, which is what an auction between positions needs.
        df['ovr_raw'] = raw_ovr
    else:
        df['ovr_pct'] = 50.0
        df['ovr_raw'] = np.nan

    # Round the four components to the precision they are STORED at, before
    # anything is computed from them. _shape() rounds these to 1dp on the way
    # to the database, so scoring on the unrounded values meant the engine and
    # the settings preview -- which can only ever read back the rounded ones --
    # were working from subtly different numbers. That was invisible while each
    # group was allocated in isolation, because a hundredth of a point rarely
    # flips a player across his own group's quota line. It stops being
    # invisible once floated slots are auctioned BETWEEN groups: that is a long
    # chain of "whose next player scores higher", and a hundredth of a point
    # decides each link, so the preview diverged from the run it is supposed to
    # reproduce exactly. Rounding here makes stored and computed identical by
    # construction. A tenth of a percentile is far below the resolution of
    # anything this model is claiming to measure.
    for col in ('stat_pct', 'age_score', 'ovr_pct', 'team_score'):
        df[col] = pd.to_numeric(df[col], errors='coerce').fillna(50.0).round(1)

    # A group can override individual components of the top-level WEIGHTS --
    # OL has no production stat and no meaningful age curve, so it zeroes
    # both rather than silently carrying a "stat" weight that is really just
    # a constant 50 added to everyone. Normalising AFTER the override means
    # the components that remain pick up the zeroed one's share instead of a
    # chunk of the score just vanishing.
    w = _resolve_group_weights(group, s)
    df['SCORE'] = (abs(w['stat']) * _oriented(df['stat_pct'], w['stat'])
                   + abs(w['age'])  * _oriented(df['age_score'], w['age'])
                   + abs(w['ovr'])  * _oriented(df['ovr_pct'], w['ovr'])
                   + abs(w['team']) * _oriented(df['team_score'], w['team']))

    # Incumbency: harder to displace a player already holding the tier. This is
    # what keeps projections from whipsawing between seasons.
    df['SCORE_ADJ'] = df['SCORE'] + s.INERTIA_BONUS * df['prev_tier']

    # Minimum sample. A player below the floor is not judged at all -- he keeps
    # what he has. Without this a healthy backup and a washed starter look
    # identical, because both post near-zero counting stats.
    # Count the games that produced the stats being judged, not every game the
    # player dressed for. Falls back to the pooled max across all exports.
    if group in getattr(s, 'STATLESS_GROUPS', frozenset()):
        # There is no production to have too little of, so there is nothing
        # for a sample floor to protect against. Judged on Overall and team
        # record every time -- both are known the moment he is on the roster.
        df['scored'] = True
    else:
        floor_games = _group_games(df, group, s)
        if games_col and floor_games is not None:
            df['scored'] = floor_games.fillna(0) >= s.MIN_GAMES
        else:
            col, floor = s.VOLUME_FLOOR[group]
            if col in df.columns:
                df['scored'] = pd.to_numeric(df[col], errors='coerce').fillna(0) >= floor
            else:
                df['scored'] = True

    # A CPU-run team is frozen roster-wide, regardless of everything above --
    # a great game out of the AI is not evidence about anyone. Ahead of rookie
    # grace below purely so the two get reported as distinct reasons rather
    # than whichever check happens to run last winning the label.
    if 'team_frozen' in df.columns:
        df.loc[df['team_frozen'], 'scored'] = False

    # A rookie (or recent one) is held regardless of everything above --
    # games played, the sample floor, even a STATLESS_GROUPS position that is
    # normally always scored. His own sample is the thing this whole check
    # exists to distrust.
    if 'rookie_grace' in df.columns:
        df.loc[df['rookie_grace'], 'scored'] = False

    # A standing "release" call overrules the sample floor, rookie grace and
    # a frozen CPU team above: the commissioner has decided the stats behind
    # this ONE player ARE good enough to judge him on, so let him compete for
    # a slot on them, whatever policy is in force for everyone else.
    if 'manual_release' in df.columns:
        df.loc[df['manual_release'], 'scored'] = True

    # A standing "hold" call freezes him regardless of anything above,
    # release included -- his real incoming trait stands untouched. Applied
    # after release rather than before so a hold always wins if the two
    # somehow disagree (they can't both be set on the same player through
    # the UI, which stores one mode per portrait, but the ordering costs
    # nothing and removes the need to trust that invariant here too).
    if 'manual_hold' in df.columns:
        df.loc[df['manual_hold'], 'scored'] = False

    # A manual override always wins: force-held regardless of whatever the
    # sample floor (or the rookie grace period, just above) just decided.
    # prev_tier was already swapped to the override's value upstream, so this
    # is what makes it his locked tier rather than his real incoming one.
    if 'overridden' in df.columns:
        df.loc[df['overridden'], 'scored'] = False
    return df


def _allocate(df, group, slots, diag, max_rise=None, max_drop=None, s=None):
    """Fill this group's slots in score order, respecting movement caps.

    max_rise/max_drop default to the resolved settings (which already account
    for REGRESSION_MODE -- 'hard' opens the caps all the way so the targets
    are hit exactly this season, 'down' shuts the rise cap to zero so the run
    can only ever take traits away). The explicit overrides exist so the
    settings-preview endpoint can re-run allocation under draft caps.
    """
    s = s or Settings()
    max_rise = s.MAX_RISE if max_rise is None else max_rise
    max_drop = s.MAX_DROP if max_drop is None else max_drop
    # The highest tier this group is eligible for at all (config.MAX_TIER --
    # e.g. OL capped at Superstar). Applied as a hard clamp below, on BOTH
    # the scored and the held path: quota[3]==0 for a capped group already
    # keeps a *scored* player from being newly assigned tier 3, but a HELD
    # player (below the sample floor) skips the quota logic entirely and
    # would otherwise just keep whatever prev_tier he already has -- which
    # can legitimately be 3 if that trait predates the cap, or was set by
    # hand. Without this clamp "no X-Factor OL, ever" wasn't actually true.
    ceiling = getattr(s, 'MAX_TIER', {}).get(group, 3)
    # A stable, deterministic tiebreak on PID: two players can land on the
    # exact same SCORE_ADJ (the four score inputs are all rounded to 1dp, and
    # INERTIA_BONUS is a coarse per-tier step, so ties are routine, not rare).
    # pandas' default sort is quicksort, which is NOT stable -- an unrelated
    # change anywhere else in the frame (an override elsewhere in the SAME
    # group changing ITS row's SCORE_ADJ) could silently reshuffle which of
    # two tied players sorts first, moving who wins a margin slot for a
    # reason that has nothing to do with either of them.
    sort_key = [PID] if PID in df.columns else []
    df = df.sort_values(['SCORE_ADJ'] + sort_key, ascending=[False] + [True] * len(sort_key),
                        kind='mergesort').reset_index(drop=True)
    quota = {3: slots['xfactor'].get(group, 0),
             2: slots['superstar'].get(group, 0),
             1: slots['star'].get(group, 0)}

    # Held players keep their trait but still occupy a slot -- the clamped
    # trait, so a held player above the ceiling is counted against the tier
    # he's actually capped down to, not a tier the group no longer has a
    # quota for at all.
    held_tier = df['prev_tier'].clip(upper=ceiling)
    used = {3: 0, 2: 0, 1: 0}
    for tier in (3, 2, 1):
        used[tier] = int(((~df['scored']) & (held_tier == tier)).sum())

    projected = []
    for i in range(len(df)):
        prev = int(df.at[i, 'prev_tier'])
        if not df.at[i, 'scored']:
            projected.append(min(prev, ceiling))
            continue
        # With no rise allowed (REGRESSION_MODE='down'), a player's own
        # current trait is his ceiling, so he only ever contests tiers he
        # ALREADY holds -- and, just as importantly, doesn't burn the ones he
        # doesn't. Without this a Normal player posting the best season in the
        # group would spend the X-Factor slot he can't be given, evicting an
        # incumbent to leave the slot standing empty: the tier would drain
        # toward zero instead of trimming to target, which is the opposite of
        # what a regression-only run is for.
        reach = min(ceiling, prev) if max_rise <= 0 else ceiling
        want = 0
        for tier in (3, 2, 1):
            if tier > reach:
                continue
            if used[tier] < quota[tier]:
                want = tier
                break
        # Spend the slot he QUALIFIED for, not the one the movement cap let
        # him actually reach. Charging it to where he lands instead left the
        # unreachable slot unspent, so the next player down was offered the
        # very same one, and the one after him, indefinitely -- every player
        # in the queue collected a free one-tier promotion off a slot nobody
        # could ever fill. A group holding no X-Factors but allotted seven
        # would hand out seven Superstars and then keep going: one synthetic
        # group ballooned from an allotted nineteen Superstar-plus to forty.
        # The cap governs how far a player travels in a season, not whether
        # the league had a place for him.
        if want >= 1:
            used[want] += 1
        capped = max(prev - max_drop, min(want, prev + max_rise))
        capped = max(0, min(ceiling, capped))
        projected.append(capped)

    df['proj_tier'] = projected
    # Reported against where players actually LANDED, which is the number the
    # commissioner sees, rather than against slots spent.
    landed = df['proj_tier'].value_counts()
    for tier, label in ((3, 'xfactor'), (2, 'superstar')):
        over = int(landed.get(tier, 0)) - quota[tier]
        if over > 0:
            diag.setdefault('over_target', {}).setdefault(label, {})[group] = over
    return df


# ---------------------------------------------------------------------------
# output shaping
# ---------------------------------------------------------------------------

# Which stats each group shows in the UI. Lives in config.py so adding a
# position group or a new stat is a single-file change -- kept aliased here
# because persistence.py and settings_preview.py already import it.
_DISPLAY_STATS = C.DISPLAY_STATS


def _round_score(value):
    """A score at the 1dp it is stored at -- identically in every caller.

    The engine and the re-score replay (settings_preview) compute the same
    weighted blend in a different order, so a score sitting EXACTLY on a .x5
    boundary comes out a hair either side of it and the two round opposite
    ways: .437 x 71.8 + .505 x 85.2 + .058 x 35.3 is exactly 76.45, stored
    as 76.4 by one path and 76.5 by the other, and "re-score under unchanged
    settings changes nothing" stops being true. Snapping to nine places first
    collapses that float noise, so both land on the same value before the
    real rounding.
    """
    return round(round(float(value), 9), 1)


def _tidy(value):
    if isinstance(value, float) and np.isfinite(value) and float(value).is_integer():
        return int(value)
    return value


def _shape(df, group, s=None):
    """Produce exactly the columns templates/stats.html reads."""
    s = s or Settings()
    out = pd.DataFrame()
    # A column with any blank cells reads as float64 (pandas has no int-NaN),
    # which would otherwise print as "1370.0" -- and an outright missing
    # portrait prints as the literal string "nan" -- either breaks the
    # portrait URL. Route every value through numeric first so a real id
    # renders as a plain integer string and a missing one renders as ''.
    raw_id = pd.to_numeric(df['portraitId'], errors='coerce')
    out['portraitId'] = raw_id.astype('Int64').astype(str).replace('<NA>', '')
    out['Full Name']  = df['fullName']
    out['Team']       = df['team']
    out['Age']        = df['age']
    out['Position']   = df['position']
    decimals = getattr(s, 'DECIMAL_STATS', {})
    for col in _DISPLAY_STATS[group]:
        if col in df.columns:
            values = pd.to_numeric(df[col], errors='coerce').fillna(0)
            if col in decimals:
                out[s.DISPLAY_NAMES[col]] = values.round(decimals[col]).map(_tidy)
            else:
                # A counting stat: show it whole. Scoring already happened on
                # the raw value, so this is presentation only.
                out[s.DISPLAY_NAMES[col]] = values.round().astype(int)
        else:
            out[s.DISPLAY_NAMES[col]] = 0
    # The REAL incoming trait, not the value an override substituted for
    # `prev_tier` -- see perform_regression's docstring on `overrides`. Falls
    # back to prev_tier for any caller (settings_preview, older tests) that
    # never set display_prev_tier at all.
    out['Prev. Dev'] = df.get('display_prev_tier', df['prev_tier']).map(s.DEV_MAPPING)
    out['Proj. Dev'] = df['proj_tier'].map(s.DEV_MAPPING)
    # The four inputs behind Score, exposed so the UI can show "why" a player
    # moved instead of just the final number. Each is 0-100 before weighting.
    out['Stat %']    = df['stat_pct'].round(1)
    out['Age Score'] = df['age_score'].round(1)
    out['Ovr %']     = df['ovr_pct'].round(1)
    out['Team %']    = df['team_score'].round(1)
    out['Score']     = df['SCORE'].map(_round_score)
    out['OVR']       = pd.to_numeric(df.get('ovr_raw'), errors='coerce') if 'ovr_raw' in df else np.nan
    out['Held']      = ~df['scored']
    # Distinct from Held: every overridden player IS held (that's the
    # mechanism), but not every held player was overridden -- most are held
    # because the sample floor caught them. The run page needs to tell "the
    # engine couldn't judge him" apart from "I told it what to do with him".
    out['Overridden'] = df['overridden'] if 'overridden' in df.columns else False
    # A third reason a player can be Held, alongside the sample floor and a
    # manual override: still within his rookie grace window. Broken out for
    # the same reason Overridden is -- "held because he's a rookie" and
    # "held because he didn't play enough" call for different messages on
    # the run page.
    out['RookieHeld'] = df['rookie_grace'] if 'rookie_grace' in df.columns else False
    # A fourth reason, alongside the sample floor, rookie grace and a tier
    # pin: a standing "hold" call, with no tier of his own chosen -- he's
    # frozen at whatever he actually holds.
    out['ManualHeld'] = df['manual_hold'] if 'manual_hold' in df.columns else False
    # A CPU-run team's whole roster held at once -- a fifth reason, alongside
    # the sample floor, rookie grace, a tier pin and a manual hold.
    out['TeamHeld'] = df['team_frozen'] if 'team_frozen' in df.columns else False
    # Not a reason to hold on its own -- the sample floor already caught him,
    # or he was scored normally. This just says WHY he's short of games, which
    # "below the sample floor" alone can't distinguish from a backup.
    out['Injured'] = df['injured'] if 'injured' in df.columns else False
    # Games played, kept so a held player's row can say "9 of 17" rather than
    # leaving the commissioner to guess whether the floor was close.
    out['Games'] = (pd.to_numeric(df['__gamesPlayedForDisplay'], errors='coerce')
                    if '__gamesPlayedForDisplay' in df.columns else np.nan)
    # The raw stats he was graded on, kept with the run (never shown) so a
    # later Re-score can grade them again under changed formulas or weights
    # -- see settings_preview._recompute. Blanks are left out rather than
    # stored as 0: a blank TFL is "not recorded" and has to stay that way.
    wanted = _stat_columns_wanted(s)
    keep = [c for c in df.columns
            if c in wanted or c == GAMES or str(c).startswith(GAMES + '_')]
    numbers = df[keep].apply(pd.to_numeric, errors='coerce')
    out['_inputs'] = [{c: float(v) for c, v in zip(keep, vals) if pd.notna(v)}
                      for vals in numbers.itertuples(index=False, name=None)]

    # Read the table top-down as a depth chart: the projected trait is what the
    # commissioner is about to go apply, so it leads. Previous trait breaks the
    # tie (grouping "was already a Star" apart from "just got promoted"), and
    # score breaks that -- which also makes the order deterministic rather than
    # dependent on whatever order allocation happened to leave behind.
    order = pd.DataFrame({
        'proj': df['proj_tier'].to_numpy(),
        'prev': df['prev_tier'].to_numpy(),
        'score': df['SCORE'].to_numpy(),
    })
    ranked = order.sort_values(['proj', 'prev', 'score'], ascending=False).index
    return out.iloc[ranked].reset_index(drop=True)


# ---------------------------------------------------------------------------
# entry point
# ---------------------------------------------------------------------------

def perform_regression(passing, rushing, receiving, defense, players, teams=None,
                       settings=None, extra_sources=None, overrides=None,
                       manual_stats=None, forced_hold=None, forced_release=None):
    """Project a dev trait for every scoreable player.

    settings: an optional dict of per-league overrides (the shape
    LeagueSettings.as_dict() produces). Anything absent falls back to
    config.py, so callers that don't care can omit it entirely.

    extra_sources: optional {role_name: DataFrame} of stat files beyond the
    standard four -- an offensive-line sheet, a tackles-for-loss export, or
    anything else a league starts tracking later. They flow through the same
    id matching and games-played logic as the built-ins, so supporting a new
    position group is a config.py change plus handing its data in here.

    overrides: optional {portrait_id (str) -> tier (0-3)}, a commissioner's
    manual call on a player the data can't judge fairly -- benched, a
    prolonged healthy scratch, anything that reads as "held" for the wrong
    reason. An overridden player is force-held at the given tier: he still
    occupies a slot in it (exactly like an ordinary held player), and the
    tier he's held AT is the override, not whatever his real incoming trait
    happened to be. His REAL incoming trait is still what the run displays as
    "Prev. Dev", so the page reads as the actual drop (or hold) being made --
    "X-Factor -> Normal" -- rather than a no-op. See the 'overridden'/
    'display_prev_tier' columns below for how that split is carried through.

    manual_stats: optional {portrait_id (str) -> {stat_key: value}} for stats
    no export carries and a commissioner types in instead (see
    config.MANUAL_STATS -- tackles for loss). Merged into the stat table as
    if it had been uploaded, and takes precedence over an uploaded value for
    the same player and stat, because someone typing a number in is a more
    deliberate act than a column happening to exist.

    forced_hold: optional iterable of portrait_id (str), a commissioner's
    standing call to freeze a player untouched -- like a sample-floor or
    rookie-grace hold, but invoked by hand instead of a rule, and with no
    tier chosen ahead of time: he keeps whatever he actually holds. Unlike
    `overrides`, his REAL incoming trait is what he's held at (nothing is
    substituted into `prev_tier`), because there is no forced tier to display
    separately from it.

    forced_release: optional iterable of portrait_id (str), the opposite of a
    hold -- forces a player to be SCORED despite the sample floor or rookie
    grace, using whatever stats he has. A commissioner's call that the data
    the engine is distrusting is actually good enough to judge him on.

    Returns (results, diagnostics) where results maps group name -> DataFrame
    ('QB', 'HB', 'WR', 'TE', 'ED', 'IDL', 'LB', 'DB', 'OL') and diagnostics
    reports what was detected, what degraded, and how far the league sits
    from target.
    """
    s = settings if isinstance(settings, Settings) else Settings(settings)
    diag = {}

    roster_key, stat_key = _choose_key(
        players, [passing, rushing, receiving, defense], diag, s)
    stat_table, games_col = _build_stat_table(
        passing, rushing, receiving, defense, stat_key, diag, s,
        extra_sources=extra_sources)
    diag['games_column'] = games_col or (
        'not found - using per-position volume floors from config.VOLUME_FLOOR')

    # Record the sample floor next to the column it reads. A run where nothing
    # moved needs to be able to say WHY on the page: an upload taken early in
    # the season has nobody at MIN_GAMES yet, so every trait is held and the
    # whole run is a no-op that otherwise looks identical to "no changes due".
    if games_col and GAMES in stat_table.columns:
        _played = pd.to_numeric(stat_table[GAMES], errors='coerce')
        if _played.notna().any():
            diag['games_played_max'] = int(_played.max())

    # Season length, read as the most games anyone in this upload has played.
    # No standings file needed, and a seventeen or eighteen game season -- or
    # a mid-season upload -- is handled without being told which it is.
    season_length = diag.get('games_played_max') or 0
    diag['season_length'] = int(season_length)

    # The floor the run will actually use: the higher of the absolute minimum
    # and the share of the season. Resolved onto the settings object rather
    # than passed around, so _score_group's comparison and the number reported
    # on the page cannot drift apart -- there is only one MIN_GAMES from here
    # down. The league's own stored setting is untouched; only this run's
    # resolved view of it moves.
    share = float(getattr(s, 'MIN_GAMES_SHARE', 0.0) or 0.0)
    floor = int(s.MIN_GAMES)
    if share > 0 and season_length:
        from_share = int(round(share * season_length))
        if from_share > floor:
            floor = from_share
            diag['min_games_from_share'] = {
                'share': share, 'season_length': int(season_length), 'floor': floor}
    s._overrides['MIN_GAMES'] = floor
    diag['min_games'] = floor

    roster = players.copy()
    roster['injured'] = _injury_flags(roster, diag, s)
    ovr_col = _first_col(roster, s.OVERALL_COLUMNS)
    diag['overall_column'] = ovr_col or (
        'not found - Overall component neutral (50); add the column or drop its weight')

    years_col = _first_col(roster, getattr(s, 'ROOKIE_YEARS_COLUMNS', ()))
    if getattr(s, 'ROOKIE_GRACE_ENABLED', False):
        diag['rookie_grace_column'] = years_col or (
            'not found - rookie grace period has nothing to check against and did not hold anyone')

    # Retired players, free agents and practice squad bodies are not competing
    # for a dev slot and would otherwise dilute every percentile.
    total_in = len(roster)
    dropped = {}
    for flag, column, label in (
            (s.EXCLUDE_RETIRED, s.RETIRED_COLUMN, 'retired'),
            (s.EXCLUDE_FREE_AGENTS, s.FREE_AGENT_COLUMN, 'free agents'),
            (s.EXCLUDE_PRACTICE_SQUAD, s.PRACTICE_SQUAD_COLUMN, 'practice squad')):
        if flag and column in roster.columns:
            mask = roster[column].astype(str).str.lower().isin(('true', '1'))
            if mask.any():
                dropped[label] = int(mask.sum())
                roster = roster[~mask]
    if dropped:
        diag['roster_filter'] = (f'{total_in} rows in, excluded '
                                 + ', '.join(f'{n} {k}' for k, n in dropped.items())
                                 + f' -> {len(roster)} graded')

    keep = ['portraitId', 'fullName', 'team', 'position', 'devTrait', 'age']
    missing_core = [c for c in keep if c not in roster.columns]
    if missing_core:
        raise ValueError(f'players file is missing required column(s): {", ".join(missing_core)}')
    if ovr_col:
        keep.append(ovr_col)
    if years_col:
        keep.append(years_col)
    # Derived above rather than read from a named column, so it isn't picked
    # up by the optional-column appends -- but it still has to survive the
    # narrowing below or it never reaches the merge at all.
    if 'injured' in roster.columns:
        keep.append('injured')
    # Copy rather than rename: when the key column IS portraitId, renaming it
    # away would take the player photo with it.
    key_values = roster[roster_key] if roster_key else roster['fullName']
    roster = roster.assign(**{PID: _id_key(key_values) if roster_key else key_values.astype(str)})

    roster = roster[[PID] + keep].dropna(subset=['fullName', 'position', 'team'])
    roster, roster_dupes = _dedupe(roster, PID)
    if roster_dupes:
        diag['roster_collisions'] = f'{roster_dupes} duplicate player key(s) in the players file'

    # Left join: a rostered player with no stat line still appears, falls below
    # the sample floor, and holds his trait. The old inner joins dropped him.
    merged = roster.merge(stat_table, on=PID, how='left')

    team_map, _ = _build_team_strength(teams, diag, s)
    merged['team_score'] = merged['team'].apply(lambda t: _lookup_team_score(t, team_map))

    merged['prev_tier'] = (pd.to_numeric(merged['devTrait'], errors='coerce')
                           .fillna(0).clip(0, 3).astype(int))
    # Kept pristine for display. A manual override replaces `prev_tier` below
    # with the FORCED tier, because every downstream mechanism -- the held
    # slot consumption, the final output -- keys off `prev_tier` for a
    # non-scored player. Swapping it there is what makes the rest of the
    # engine treat an override exactly like an ordinary held player, with zero
    # changes to the allocator. But the run page should show what actually
    # happened in Madden ("X-Factor -> Normal"), not the value we just
    # substituted, so the real one survives here under a different name.
    merged['display_prev_tier'] = merged['prev_tier']
    merged['overridden'] = False
    merged['manual_hold'] = False
    merged['manual_release'] = False
    if overrides or forced_hold or forced_release:
        # Keyed on portraitId -- the id this app uses everywhere a human
        # picks a player (the run page, player history) -- but PID is
        # whatever join key this particular upload actually matched players
        # on (typically rosterId; portraitId isn't even guaranteed unique
        # across an export). Translating through the roster's own portraitId
        # column, rather than keying these sets/dicts on PID directly, is
        # what lets a portrait_id captured from the UI keep working across
        # uploads that resolve to a different roster_key.
        portrait_to_pid = dict(zip(_id_key(merged['portraitId']), merged[PID]))
        # vendored addition: a key written "pid:<id>" is the join key itself (the site's rosterId), not a
        # portraitId -- portraitIds are shared between players, so the site names players this way.
        _pids = set(merged[PID])
        for _k in list(overrides or {}) + list(forced_hold or []) + list(forced_release or []):
            if isinstance(_k, str) and _k.startswith('pid:'):
                _v = _id_key(pd.Series([_k[4:]])).iloc[0]
                if _v in _pids:
                    portrait_to_pid[_k] = _v
        if overrides:
            translated = {portrait_to_pid[pid]: tier
                         for pid, tier in overrides.items() if pid in portrait_to_pid}
            forced = merged[PID].map(translated)
            has_override = forced.notna()
            merged.loc[has_override, 'prev_tier'] = forced[has_override].astype(int)
            merged['overridden'] = has_override
        if forced_hold:
            held_pids = {portrait_to_pid[pid] for pid in forced_hold if pid in portrait_to_pid}
            merged['manual_hold'] = merged[PID].isin(held_pids)
        if forced_release:
            released_pids = {portrait_to_pid[pid] for pid in forced_release if pid in portrait_to_pid}
            merged['manual_release'] = merged[PID].isin(released_pids)

    # Hand-entered stats land here, after the roster/stat merge, so they sit
    # in exactly the column a real export would have filled -- percentiles,
    # the zero-production drop and the stat tables all read them without
    # knowing the difference. Keyed on portraitId and translated through the
    # roster the same way overrides are, for the same reason: portraitId is
    # what the UI collects, PID is whatever key this upload actually joined on.
    if manual_stats:
        portrait_to_row = {}
        for idx, portrait in zip(merged.index, _id_key(merged['portraitId'])):
            portrait_to_row.setdefault(portrait, idx)
        applied = {}
        for portrait, values in manual_stats.items():
            row = portrait_to_row.get(str(portrait))
            if row is None:
                continue
            for stat_key, value in values.items():
                if stat_key not in merged.columns:
                    merged[stat_key] = np.nan
                merged.at[row, stat_key] = value
                applied[stat_key] = applied.get(stat_key, 0) + 1
        if applied:
            diag['manual_stats'] = applied

    # A rookie's own sample is the least trustworthy in the league, so he is
    # held for his first ROOKIE_GRACE_YEARS seasons regardless of anything
    # else -- games played, whether his position even has a sample floor
    # (OL and K are always "scored", but not a rookie one of them). A missing
    # years-pro value (years_col not found, or a blank cell) does NOT count
    # as a rookie -- silently holding the whole league because the column
    # couldn't be read would be a much worse failure than protecting nobody,
    # and diag['rookie_grace_column'] already says the check couldn't run.
    if getattr(s, 'ROOKIE_GRACE_ENABLED', False) and years_col:
        years_pro = pd.to_numeric(merged[years_col], errors='coerce')
        # vendored fix: years pro counts from 0, so his first N seasons are 0..N-1 (was `<=`, which held N+1)
        merged['rookie_grace'] = years_pro.notna() & (years_pro < s.ROOKIE_GRACE_YEARS)
    else:
        merged['rookie_grace'] = False

    # A CPU-run team's stats are the league simulating itself, not anyone
    # actually playing. Detected unconditionally -- the settings page shows
    # which teams that is regardless, the same way Position balance shows a
    # readout nobody has to act on -- but only actually FROZEN when the
    # commissioner has turned that on, using the teams file's own claimed/
    # unclaimed column rather than a hand-kept list that goes stale the
    # moment a team changes hands.
    cpu_teams = _cpu_teams(teams, diag, s)
    is_cpu = merged['team'].apply(lambda t: _is_cpu_team(t, cpu_teams))
    merged['team_frozen'] = is_cpu if getattr(s, 'FREEZE_CPU_TEAMS', False) else False


    sacks = (pd.to_numeric(merged['defTotalSacks'], errors='coerce').fillna(0)
             if 'defTotalSacks' in merged.columns else pd.Series(0, index=merged.index))
    # `sack_count`, not `s` -- `s` is the settings resolver in this scope.
    merged['group'] = [_assign_group(pos, sack_count, s)
                       for pos, sack_count in zip(merged['position'], sacks)]


    unscored = merged['group'].isna().sum()
    # Name the actual ungraded positions rather than a hardcoded list, so this
    # stays accurate when a group is added (e.g. OL) or a Madden version
    # renames something.
    ungraded_positions = sorted(
        {str(p) for p, g in zip(merged['position'], merged['group']) if g is None})
    diag['unscored_positions'] = (
        f'{unscored} players at positions this system does not grade '
        f'({"/".join(ungraded_positions) or "none"}) - traits left untouched')

    # A group whose stat file wasn't uploaded has nothing to judge on. Scoring
    # it anyway would give every player in it an identical neutral 50 and then
    # hand out real dev traits on that basis -- omitting the optional O-line
    # sheet would silently reassign every lineman in the league off no
    # evidence at all. Such groups are left exactly as they are, like any
    # position this system doesn't grade.
    #
    # Their share is also withheld from the slot maths below. Reserving slots
    # for a group that can't fill them would leave the league quietly UNDER
    # target, so the shares are renormalised across the groups actually being
    # graded -- which means adding the O-line sheet redistributes slots rather
    # than inventing them.
    ungraded_groups = []
    graded_shares = {}
    statless = getattr(s, 'STATLESS_GROUPS', frozenset())
    derived = getattr(s, 'DERIVED_STATS', {})
    for group in s.POSITION_GROUPS:
        present = merged[merged['group'] == group]
        # A production number isn't built until the position is scored (see
        # _stat_percentile), so the upload "has" it when it has any of its
        # SOURCES -- asking for the number itself here would declare every
        # position statless and grade nobody.
        has_stats = group in statless or any(
            any(src in merged.columns for src in derived.get(col, [col]))
            for col, w in s.STAT_SPECS.get(group, {}).items() if w != 0)
        if len(present) and not has_stats:
            ungraded_groups.append(f'{group} ({len(present)})')
            continue
        graded_shares[group] = s.POSITION_SHARES.get(group, 0)

    # Two passes, not one. Scoring has to finish for EVERY group before any
    # group's quota is known, because the floated slots are auctioned between
    # groups: deciding whether the next slot belongs to a linebacker or a
    # safety means comparing the two candidates, which means both must already
    # have scores. The old single pass could size a group's quota before the
    # next group had been looked at.
    blocks, results = {}, {}
    for group in s.POSITION_GROUPS:
        block = merged[merged['group'] == group].copy()
        if group not in graded_shares:
            block = block.iloc[0:0]

        block = _drop_zero_production(block, group, diag, s)
        if len(block) == 0:
            results[group] = _shape(block.assign(**{
                'stat_pct': [], 'age_score': [], 'ovr_pct': [],
                'SCORE': [], 'proj_tier': [], 'scored': []}), group, s)
            continue
        # Stamped before scoring so _shape can report it whether or not the
        # group is judged on per-game rates -- a held player's "9 of 17" is
        # worth showing under either basis.
        group_games = _group_games(block, group, s)
        if group_games is not None:
            block['__gamesPlayedForDisplay'] = group_games
        block = _score_group(block, group, ovr_col, games_col, diag, s)
        # Sorted here so the auction can read "the next player this group
        # would promote" straight off the index, in the same order _allocate
        # fills from.
        # See the matching comment in _allocate: PID as a stable tiebreak so
        # an unrelated row's SCORE_ADJ change can't silently reorder a tie
        # elsewhere in the same group.
        sort_key = [PID] if PID in block.columns else []
        blocks[group] = block.sort_values(
            ['SCORE_ADJ'] + sort_key, ascending=[False] + [True] * len(sort_key),
            kind='mergesort').reset_index(drop=True)

    slots = _tier_quotas(graded_shares, blocks, diag, s)
    _fold_capped_tiers(slots, s)
    diag['slots'] = slots

    for group, block in blocks.items():
        results[group] = _shape(_allocate(block, group, slots, diag, s=s), group, s)

    if ungraded_groups:
        diag['groups_without_stats'] = (
            'no stat file for ' + ', '.join(ungraded_groups) +
            ' - those players keep their current trait')

    if 'zero_stat_dropped' in diag:
        diag['zero_stat_dropped_total'] = sum(diag['zero_stat_dropped'].values())

    every = pd.concat([r for r in results.values() if len(r)], ignore_index=True) \
        if any(len(r) for r in results.values()) else pd.DataFrame(columns=['Prev. Dev', 'Proj. Dev'])
    counts = every['Proj. Dev'].value_counts().to_dict() if len(every) else {}
    diag['league_counts'] = {k: int(counts.get(k, 0))
                             for k in ('xfactor', 'superstar', 'star', 'normal')}
    diag['league_targets'] = dict(s.LEAGUE_TARGETS)
    diag['regression_mode'] = s.REGRESSION_MODE
    diag['movement_caps'] = {'max_rise': s.MAX_RISE, 'max_drop': s.MAX_DROP}
    if len(every):
        prev = every['Prev. Dev'].map(s.TIER_VALUE)
        proj = every['Proj. Dev'].map(s.TIER_VALUE)
        diag['progressions'] = int((proj > prev).sum())
        diag['regressions']  = int((proj < prev).sum())
        diag['unchanged']    = int((proj == prev).sum())
        diag['held']         = int(every['Held'].sum())
        if 'RookieHeld' in every.columns:
            diag['rookie_held'] = int(every['RookieHeld'].sum())
        if 'ManualHeld' in every.columns:
            diag['manual_held'] = int(every['ManualHeld'].sum())
        if 'TeamHeld' in every.columns:
            diag['team_held'] = int(every['TeamHeld'].sum())
        # Every single player held means the run made no decisions at all.
        # Surfaced as its own diagnostic because the failure is silent
        # otherwise -- the page just shows a full league of "unchanged".
        #
        # Measured against players the sample floor could actually hold, not
        # the whole league -- a STATLESS_GROUPS group (OL: no counting stat
        # exists to have too little of) is never held by the floor, so it
        # would otherwise make "held == everyone" impossible to reach on a
        # league that carries one, even when every group the floor DOES
        # apply to is fully blocked.
        statless = getattr(s, 'STATLESS_GROUPS', frozenset())
        floor_eligible = sum(len(r) for g, r in results.items() if g not in statless)
        if floor_eligible and diag['held'] == floor_eligible:
            diag['sample_floor_blocked'] = {
                'held': diag['held'],
                'min_games': diag.get('min_games'),
                'games_played_max': diag.get('games_played_max'),
            }
    return results, diag
