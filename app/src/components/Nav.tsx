import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import type { PhaseInfo } from '../lib/phase'
import type { Team } from '../lib/data'
import { divisions } from '../lib/derive'
import { logoOf, slug } from './ui'

type Item = { to: string; label: string; sub: string; tag?: string }
type Menu = { label: string; color: string; items: Item[] }

/** Every page, grouped. What's in them follows the calendar (lib/phase.ts): the offseason pages lead after the
 *  Super Bowl and before week 1, the tank-o-meter and clinch scenarios join late in the season. */
export function menus(ph: PhaseInfo | null): Menu[] {
  const late = !!ph?.late, clinch = !!ph?.clinch, off = !!ph?.offseason
  const offseasonItems: Item[] = [
    { to: '/offseason/draft', label: 'Draft', sub: 'The newest class, every pick graded' },
    { to: '/offseason/trades', label: 'Trades', sub: 'Every deal and who’s winning it' },
    { to: '/offseason/futures', label: 'Futures', sub: 'Preseason odds and how they held up' },
  ]
  const week: Menu = off
    ? { label: 'Offseason', color: '#f2a516', items: [
        ...(ph?.review ? [{ to: '/review', label: 'Season review', sub: 'The champion, the races, the record book' }] : []),
        ...offseasonItems,
        { to: '/news', label: 'News', sub: 'Every week’s stories' },
        { to: '/schedule', label: 'Schedule', sub: 'Every game and the model’s lines' },
        ...(ph?.inSeason ? [{ to: '/gotw', label: 'Game of the Week', sub: 'The primetime schedule' }] : []),
      ] }
    : { label: 'This week', color: '#f2a516', items: [
        { to: '/week', label: 'Week hub', sub: 'Results, All-Week Team, report cards, scorigami' },
        { to: '/news', label: 'News', sub: 'Every week’s stories and storylines' },
        { to: '/schedule', label: 'Schedule & lines', sub: 'Every game, the model’s picks, upsets' },
        ...(ph?.inSeason || ph?.name === 'playoffs' ? [{ to: '/props', label: 'Player props', sub: 'Every prop for every game' }] : []),
        ...(ph?.inSeason ? [{ to: '/gotw', label: 'Game of the Week', sub: 'The primetime schedule' }] : []),
        ...(clinch ? [{ to: '/clinch', label: 'Clinch scenarios', sub: 'Who can clinch or be eliminated', tag: 'Late' }] : []),
      ] }
  return [
    week,
    { label: 'League', color: '#2a78d6', items: [
      { to: '/standings', label: 'Standings', sub: 'Divisions, conferences, the playoff line' },
      { to: '/power', label: 'Power rankings', sub: 'The ranking race, offense vs defense, luck' },
      { to: '/playoffs', label: 'Playoff odds', sub: '10,000 simulated seasons' },
      ...(ph?.inSeason ? [{ to: '/what-if', label: 'What-If Machine', sub: 'Pick the winners, watch the odds move', tag: 'New' }] : []),
      ...(late ? [{ to: '/tank', label: 'Tank-O-Meter', sub: 'The race for the No. 1 pick', tag: 'Late' }] : []),
      { to: '/schedule-strength/sos', label: 'Schedule strength', sub: 'The road behind and ahead' },
      { to: '/drives', label: 'Drives', sub: 'How every possession ends' },
      { to: '/trends', label: 'League trends', sub: 'How the league plays, season by season' },
    ] },
    { label: 'Teams', color: '#1baf7a', items: [
      { to: '/teams', label: 'All teams', sub: 'Every franchise, ranked and mapped' },
      { to: '/team-stats/ranks', label: 'Team stats', sub: 'League ranks, position strength, style', tag: 'New' },
      { to: '/rosters/units', label: 'Roster lab', sub: 'What every roster is worth' },
      { to: '/matchup', label: 'Matchup machine', sub: 'Any two teams head to head' },
      { to: '/owners', label: 'Owners', sub: 'Every owner’s record and rings' },
    ] },
    { label: 'Players', color: '#e87ba4', items: [
      { to: '/stats', label: 'Stats', sub: 'Leaders and the full stat explorer' },
      { to: '/qbs', label: 'QB Annual', sub: 'Every passer graded and ranked', tag: 'New' },
      { to: '/stats/advanced', label: 'Advanced stats', sub: 'The weekly boards as charts' },
      { to: '/awards', label: 'Award races', sub: 'MVP, OPOY, DPOY, rookies' },
      { to: '/mvp', label: 'MVP value', sub: 'Who carries his team' },
      { to: '/compare', label: 'Compare players', sub: 'Up to three side by side' },
    ] },
    { label: 'History', color: '#9085e9', items: [
      ...(!ph?.review ? [{ to: '/review', label: 'Season review', sub: 'Any season: champion, races, leaders' }] : []),
      { to: '/history/brackets', label: 'Playoff brackets', sub: 'Every saved bracket' },
      { to: '/history/awards', label: 'Award winners', sub: 'Every season’s winners' },
      { to: '/records', label: 'Record book', sub: 'Magtus Bowls, rings, scorigami' },
      ...(!off ? offseasonItems.map(i => ({ ...i, label: `Last ${i.label.toLowerCase()}` })) : []),
    ] },
  ]
}

/** The pages people open most, one click away, by where the season is. */
function quick(ph: PhaseInfo | null): { to: string; label: string; end?: boolean }[] {
  const off = !!ph?.offseason
  return [
    { to: '/', label: 'Home', end: true },
    ...(off ? [{ to: '/offseason/draft', label: 'Draft' }, { to: '/offseason/trades', label: 'Trades' }]
      : [{ to: '/week', label: 'This week' }, { to: '/schedule', label: 'Scores' }]),
    { to: '/standings', label: 'Standings' },
    { to: '/power', label: 'Power' },
    { to: '/playoffs', label: 'Odds' },
    { to: '/teams', label: 'Teams' },
    { to: '/stats', label: 'Stats' },
    { to: '/news', label: 'News' },
  ]
}

export function Nav({ phase, teams }: { phase: PhaseInfo | null; teams?: Team[] }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const { pathname } = useLocation()
  const go = useNavigate()
  const ref = useRef<HTMLElement>(null)
  const list = menus(phase)

  useEffect(() => { setOpen(false); setQ('') }, [pathname])
  useEffect(() => {
    function away(e: PointerEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    function key(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key) }
  }, [])

  const filter = (it: Item) => !q || `${it.label} ${it.sub}`.toLowerCase().includes(q.toLowerCase())
  const divs = teams ? divisions(teams) : []
  const teamHit = (t: Team) => !q || `${t.city} ${t.name} ${t.abbr}`.toLowerCase().includes(q.toLowerCase())

  return (
    <nav className={`nav2${open ? ' open' : ''}`} ref={ref} aria-label="Main">
      <div className="nav2-bar">
        <div className="nav2-links">
          {quick(phase).map(l => <NavLink key={l.to} to={l.to} end={l.end} className="nav2-link">{l.label}</NavLink>)}
        </div>
        <button className="nav2-all" aria-expanded={open} onClick={() => setOpen(!open)}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d={open ? 'M3 3l8 8M11 3l-8 8' : 'M2 3.5h10M2 7h10M2 10.5h10'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          {open ? 'Close' : 'All pages'}
        </button>
      </div>
      {open && (
        <div className="mega" role="dialog" aria-label="Every page">
          <div className="mega-top">
            <input className="mega-find" autoFocus placeholder="Jump to a page or team… (Enter opens the first match)" value={q} onChange={e => setQ(e.target.value)}
              onKeyDown={e => {
                if (e.key !== 'Enter' || !q) return
                const page = list.flatMap(m => m.items).find(filter), team = teams?.find(teamHit)
                if (page) go(page.to); else if (team) go(`/teams/${slug(team.name)}`)
              }} />
            <span className="muted">Esc to close</span>
          </div>
          <div className="mega-cols">
            {list.map(m => {
              const items = m.items.filter(filter)
              if (!items.length) return null
              return (
                <div key={m.label} className="mega-col" style={{ ['--mc' as string]: m.color }}>
                  <div className="mega-h">{m.label}</div>
                  {items.map(it => (
                    <NavLink key={it.to + it.label} to={it.to} end className="mega-item">
                      <b>{it.label}{it.tag && <span className="pill gold" style={{ marginLeft: 6 }}>{it.tag}</span>}</b>
                      <small>{it.sub}</small>
                    </NavLink>
                  ))}
                </div>
              )
            })}
          </div>
          {divs.length > 0 && (
            <div className="mega-teams">
              {divs.map(([d, ts]) => {
                const hits = ts.filter(teamHit)
                if (!hits.length) return null
                return (
                  <div key={d} className="mega-div">
                    <div className="mega-dh">{d}</div>
                    <div className="mega-tl">
                      {hits.map(t => (
                        <NavLink key={t.name} to={`/teams/${slug(t.name)}`} className="mega-team" title={`${t.city} ${t.name}`}>
                          <img src={logoOf(t.name)} alt="" width={26} height={26} /><span>{t.abbr}</span>
                        </NavLink>
                      ))}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </nav>
  )
}
