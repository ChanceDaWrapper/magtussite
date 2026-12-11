// What the Owners page and every owner's profile (/owners/:slug) are built from: each owner's record in the games they
// actually played in one Madden, from records.json. No network, no React: both pages call this, so they can't disagree
// (app/server/owners.test.mjs checks it against the page's old inline maths).

/** The week the Magtus Bowl is played; any game after week 18 is a playoff game. */
export const TITLE_WEEK = 23
export const LAST_REGULAR_WEEK = 18
/** The Owners page only lists owners with at least this many games. */
export const MIN_GAMES = 5

/** "Kadi" -> "kadi", "Cool Roccet 856" -> "cool-roccet-856": what an owner's profile address is made from. */
export const ownerSlug = name => String(name ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/**
 * Every owner who played in `madden`, keyed by league name.
 *   games   records.json `games`        who(tag)  a gamertag -> the one name a person goes by
 * Each owner: w l t (regular season) pf pa, pw pl (playoffs), titles (Magtus Bowl wins counted from week-23 games: the
 * profile uses champions.csv instead, see ringsOf), teams (team -> games), tags, seasons, vs (opponent -> [wins, losses]),
 * byYear ("2028" -> [wins, losses]) and meets (opponent -> every game, oldest first).
 */
export function ownerBook(games, who, madden) {
  const m = new Map()
  const get = o => {
    if (!m.has(o)) m.set(o, { owner: o, w: 0, l: 0, t: 0, pf: 0, pa: 0, pw: 0, pl: 0, titles: 0, teams: new Map(), tags: new Set(), seasons: new Set(), vs: new Map(), byYear: new Map(), meets: new Map() })
    return m.get(o)
  }
  for (const g of games) {
    if (g.madden !== madden) continue                           // this Madden only: older ones weren't tracked game by game
    if (g.how && g.how !== 'played') continue                   // owners' own games only
    for (const [meTag, themTag, team, pf, pa] of [[g.ho, g.ao, g.home, g.hs, g.as], [g.ao, g.ho, g.away, g.as, g.hs]]) {
      if (!meTag) continue
      const me = who(meTag), them = themTag ? who(themTag) : null
      const o = get(me)
      o.tags.add(meTag)
      const res = pf > pa ? 0 : pf < pa ? 1 : 2
      const yr = String(g.year)
      o.seasons.add(yr)
      o.teams.set(team, (o.teams.get(team) ?? 0) + 1)
      if (g.week > LAST_REGULAR_WEEK) {
        if (res === 0) o.pw++; else if (res === 1) o.pl++
        if (g.week === TITLE_WEEK && res === 0) o.titles++
      } else {
        if (res === 0) o.w++; else if (res === 1) o.l++; else o.t++
        o.pf += pf; o.pa += pa
        const y = o.byYear.get(yr) ?? [0, 0]
        y[res === 0 ? 0 : 1] += res === 2 ? 0 : 1
        o.byYear.set(yr, y)
      }
      if (them) {
        const v = o.vs.get(them) ?? [0, 0]
        if (res === 0) v[0]++; else if (res === 1) v[1]++
        o.vs.set(them, v)
        const list = o.meets.get(them) ?? []
        list.push({ year: g.year, week: g.week, home: g.home, away: g.away, hs: g.hs, as: g.as, team, res: res === 0 ? 'W' : res === 1 ? 'L' : 'T' })
        o.meets.set(them, list)
      }
    }
  }
  return [...m.values()]
}

/** The owners the Owners page lists. */
export const listedOwners = book => book.filter(o => o.w + o.l + o.t >= MIN_GAMES)

/** An owner's Magtus Bowl wins from champions.csv (records.json `champions`), the authority for titles: { n, bowls, team }. */
export function ringsOf(champions, owner) {
  const wins = (champions ?? []).filter(c => c.winner_owner === owner)
  return { n: wins.length, bowls: wins.map(c => c.bowl), team: wins.length ? wins[wins.length - 1].winner_team ?? null : null }
}
