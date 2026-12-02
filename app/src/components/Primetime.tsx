import { Link } from 'react-router-dom'
import type { GotwFile, Team, Game } from '../lib/data'
import { Logo } from './ui'

// Each week's Game of the Week (set in Madden, else the best GOTW score) as a primetime board: one tile per week, each team's
// colors meeting in the middle, special billings (kickoff, rematches, holidays) as a ribbon. Doubleheaders split
// the tile in two.

const BILLING_ICON: Record<string, string> = { 'Halloween night': '🎃', 'Thanksgiving doubleheader': '🦃', 'Christmas day': '🎄', 'Season kickoff': '🏈', 'Playoff rematch': '🔁' }

type Pick = { week: number; home: string; away: string; label: string | null; game?: Game }

export default function Primetime({ gotw, teams, games, year }: { gotw: GotwFile; teams: Map<string, Team>; games: Game[]; year: number }) {
  const byWeek = new Map<number, Pick[]>()
  for (const w of gotw.weeks) {
    const idx = w.picks?.length ? w.picks : []
    for (const i of idx) {
      const g = w.games[i]
      const game = games.find(x => x.week === w.week && x.home === g.home && x.away === g.away)
      ;(byWeek.get(w.week) ?? byWeek.set(w.week, []).get(w.week)!).push({ week: w.week, home: g.home, away: g.away, label: g.label ?? null, game })
    }
  }
  // weeks already played drop out of gotw.json: their picks are the games flagged in the schedule
  for (const g of games.filter(x => x.gotw && !x.playoff)) if (!byWeek.has(g.week)) byWeek.set(g.week, [{ week: g.week, home: g.home, away: g.away, label: null, game: g }])
  const weeks = [...byWeek.keys()].sort((a, b) => a - b)
  if (!weeks.length) return null
  const side = (name: string, at: 'away' | 'home', compact: boolean) => {
    const t = teams.get(name)
    return (
      <span className={`pt-side ${at}`}>
        <Logo team={name} size={compact ? 22 : 44} />
        <span className="pt-names">{!compact && <small>{t?.city}</small>}<b className={name.length > 9 ? "long" : undefined}>{name}</b></span>
      </span>
    )
  }
  const matchup = (p: Pick, compact: boolean) => {
    const a = teams.get(p.away), h = teams.get(p.home)
    const done = p.game && p.game.status !== 'upcoming' && p.game.hs !== null
    const body = (
      <>
        <span className="pt-wash" style={{ background: `linear-gradient(100deg, color-mix(in srgb, ${a?.color ?? '#333'} 92%, #000) 0%, color-mix(in srgb, ${a?.color ?? '#333'} 70%, #000) 46%, color-mix(in srgb, ${h?.color ?? '#333'} 70%, #000) 54%, color-mix(in srgb, ${h?.color ?? '#333'} 92%, #000) 100%)` }} />
        <img className="pt-ghost away" src={`/${a?.logo}`} alt="" />
        <img className="pt-ghost home" src={`/${h?.logo}`} alt="" />
        {side(p.away, 'away', compact)}
        <span className="pt-at">{done ? <b>{p.game!.as}–{p.game!.hs}</b> : '@'}</span>
        {side(p.home, 'home', compact)}
      </>
    )
    return p.game ? <Link key={p.home} to={`/games/${p.game.id}`} className={`pt-match${compact ? ' compact' : ''}`}>{body}</Link>
      : <div key={p.home} className={`pt-match${compact ? ' compact' : ''}`}>{body}</div>
  }
  return (
    <section className="pt">
      <div className="pt-head">
        <div className="pt-kicker">★ Under the lights · {year} ★</div>
        <h2 className="pt-title display">Primetime schedule</h2>
        <div className="pt-sub">Game of the Week · weeks {weeks[0]}–{weeks.at(-1)}</div>
      </div>
      <div className="pt-grid">
        {weeks.map(w => {
          const ps = byWeek.get(w)!
          const label = ps.find(p => p.label)?.label ?? null
          return (
            <div key={w} className={`pt-tile${label ? ' billed' : ''}${ps.length > 1 ? ' double' : ''}`}>
              <div className="pt-week"><small>Week</small><b className="display">{w}</b></div>
              <div className="pt-body">
                {label && <span className="pt-ribbon">{BILLING_ICON[label] ? `${BILLING_ICON[label]} ` : ''}{label}</span>}
                {ps.map(p => matchup(p, ps.length > 1))}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
