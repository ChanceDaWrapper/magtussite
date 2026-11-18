import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import type { PhaseInfo } from '../lib/phase'

type Item = { to: string; label: string; sub: string; tag?: string }
type Menu = { label: string; items: Item[] }

/** The five menus. What's in them follows the calendar (lib/phase.ts): the offseason pages lead after the Super
 *  Bowl and before week 1, the tank-o-meter and clinch scenarios join late in the season. */
export function menus(ph: PhaseInfo | null): Menu[] {
  const late = !!ph?.late, clinch = !!ph?.clinch, off = !!ph?.offseason
  const offseasonItems: Item[] = [
    { to: '/offseason/draft', label: 'Draft', sub: 'The newest class, every pick graded' },
    { to: '/offseason/trades', label: 'Trades', sub: 'Every deal and who’s winning it' },
    { to: '/offseason/futures', label: 'Futures', sub: 'Preseason odds and how they held up' },
  ]
  const week: Menu = off
    ? { label: 'Offseason', items: [
        ...(ph?.review ? [{ to: '/review', label: 'Season review', sub: 'The champion, the races, the record book' }] : []),
        ...offseasonItems,
        { to: '/news', label: 'News', sub: 'Every week’s stories' },
        { to: '/schedule', label: 'Schedule', sub: 'Every game and the model’s lines' },
      ] }
    : { label: 'This Week', items: [
        { to: '/week', label: 'This week', sub: 'Results, All-Week Team, report cards, scorigami' },
        { to: '/news', label: 'News', sub: 'Every week’s stories and storylines' },
        { to: '/schedule', label: 'Schedule & lines', sub: 'Every game, the model’s picks, upsets' },
        ...(ph?.inSeason || ph?.name === 'playoffs' ? [{ to: '/props', label: 'Player props', sub: 'Every prop for every game' }] : []),
        ...(ph?.inSeason ? [{ to: '/gotw', label: 'Game of the Week', sub: 'The best games of every week left' }] : []),
        ...(clinch ? [{ to: '/clinch', label: 'Clinch scenarios', sub: 'Who can clinch or be eliminated', tag: 'Late' }] : []),
      ] }
  return [
    week,
    { label: 'League', items: [
      { to: '/standings', label: 'Standings', sub: 'Divisions, conferences, the playoff line' },
      { to: '/power', label: 'Power rankings', sub: 'The ranking race, offense vs defense, luck' },
      { to: '/playoffs', label: 'Playoff odds', sub: '10,000 simulated seasons' },
      ...(clinch ? [{ to: '/clinch', label: 'Clinch scenarios', sub: 'What this week can decide', tag: 'Late' }] : []),
      ...(late ? [{ to: '/tank', label: 'Tank-O-Meter', sub: 'The race for the No. 1 pick', tag: 'Late' }] : []),
      { to: '/schedule-strength/sos', label: 'Schedule strength', sub: 'Strength of schedule, the road ahead, strength of victory, luck' },
      { to: '/drives', label: 'Drives', sub: 'How every possession ends' },
      { to: '/trends', label: 'League trends', sub: 'How the league plays, season by season and Madden by Madden' },
    ] },
    { label: 'Teams', items: [
      { to: '/teams', label: 'All teams', sub: 'Every team page: roster, schedule, drives, value' },
      { to: '/rosters/units', label: 'Roster lab', sub: 'Position groups, risers and fallers, cap room, age' },
      { to: '/matchup', label: 'Matchup machine', sub: 'Any two teams: the line and the tale of the tape' },
      { to: '/owners', label: 'Owners', sub: 'Every owner’s record and head-to-heads' },
    ] },
    { label: 'Players', items: [
      { to: '/stats', label: 'Stats', sub: 'Leaders, advanced numbers and the full stat explorer' },
      { to: '/stats/advanced', label: 'Advanced stats', sub: 'The weekly boards as interactive charts' },
      { to: '/awards', label: 'Award races', sub: 'MVP, OPOY, DPOY, rookies' },
      { to: '/mvp', label: 'MVP value', sub: 'Who carries his team' },
      { to: '/compare', label: 'Compare players', sub: 'Up to three side by side' },
    ] },
    { label: 'History', items: [
      ...(!ph?.review ? [{ to: '/review', label: 'Season review', sub: 'Any season: champion, races, leaders' }] : []),
      { to: '/history/brackets', label: 'Playoff brackets', sub: 'Every saved bracket, and who owned each team' },
      { to: '/history/awards', label: 'Award winners', sub: 'Every season’s MVP, OPOY, DPOY and rookies' },
      { to: '/records', label: 'Record book', sub: 'Magtus Bowls, rings, scorigami, all-time' },
      ...(!off ? offseasonItems.map(i => ({ ...i, label: `Last offseason: ${i.label.toLowerCase()}` })) : []),
    ] },
  ]
}

export function Nav({ phase }: { phase: PhaseInfo | null }) {
  const [open, setOpen] = useState<number | null>(null)
  const { pathname } = useLocation()
  const ref = useRef<HTMLElement>(null)
  const closeTimer = useRef<number | null>(null)
  const list = menus(phase)

  useEffect(() => { setOpen(null) }, [pathname])
  useEffect(() => {
    function away(e: PointerEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null) }
    function esc(e: KeyboardEvent) { if (e.key === 'Escape') setOpen(null) }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc) }
  }, [])

  const hoverOpen = (i: number) => (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    if (closeTimer.current) window.clearTimeout(closeTimer.current)
    setOpen(i)
  }
  const hoverClose = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return
    closeTimer.current = window.setTimeout(() => setOpen(null), 140)
  }
  const isHere = (m: Menu) => m.items.some(it => pathname === it.to || (it.to !== '/' && pathname.startsWith(it.to + '/')))
    || (m.label === 'Teams' && pathname.startsWith('/teams'))
    || (m.label === 'Players' && pathname.startsWith('/players'))
    || ((m.label === 'This Week') && pathname.startsWith('/games'))

  return (
    <nav className="nav" ref={ref} aria-label="Main">
      {list.map((m, i) => (
        <div key={m.label} className={`menu ${open === i ? 'open' : ''}`} onPointerEnter={hoverOpen(i)} onPointerLeave={hoverClose}>
          <button className={`nav-top ${isHere(m) ? 'active' : ''}`} aria-expanded={open === i} aria-haspopup="true"
            onClick={() => setOpen(open === i ? null : i)}>
            {m.label}<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
          </button>
          {open === i && (
            <div className="menu-panel" role="menu">
              {m.items.map(it => (
                <NavLink key={it.to + it.label} to={it.to} end role="menuitem" className="menu-item" onClick={() => setOpen(null)}>
                  <span className="mi-label">{it.label}{it.tag && <span className="pill gold" style={{ marginLeft: 6 }}>{it.tag}</span>}</span>
                  <span className="mi-sub">{it.sub}</span>
                </NavLink>
              ))}
            </div>
          )}
        </div>
      ))}
    </nav>
  )
}
