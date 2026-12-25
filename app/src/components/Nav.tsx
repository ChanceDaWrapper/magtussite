import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import type { PhaseInfo } from '../lib/phase'
import type { Team } from '../lib/data'
import { divisions } from '../lib/derive'
import { logoOf, slug } from './ui'
import { useAuth } from '../lib/live/auth'
import { useOffers } from '../lib/offers'
import { useHoncho } from '../lib/block'

/** `match`: a path prefix that also lights the item up (its other tabs, or its detail pages); `not`: paths under it that
 *  belong to another item. `badge`: a count shown on the item (offers waiting on you). */
type Item = { to: string; label: string; sub: string; tag?: string; match?: string; not?: string[]; badge?: number }
type Menu = { label: string; color: string; items: Item[] }

/** Every page, grouped. What's in them follows the calendar (lib/phase.ts): the offseason pages lead after the
 *  Super Bowl and before week 1, the tank-o-meter and clinch scenarios join late in the season. */
export function menus(ph: PhaseInfo | null, offers?: { waiting: number } | null): Menu[] {
  const late = !!ph?.late, clinch = !!ph?.clinch, off = !!ph?.offseason
  const draftRoom: Item = { to: '/draft-room', label: 'Draft room', sub: 'Scouting, and the live board on draft night', match: '/draft-room/' }
  const offseasonItems: Item[] = [
    { to: '/draft', label: 'Draft', sub: 'Every class, graded then and now', match: '/draft/' },
    { to: '/offseason/trades', label: 'Trades', sub: 'Every deal and who’s winning it' },
    { to: '/offseason/futures', label: 'Futures', sub: 'Preseason odds and how they held up' },
  ]
  const week: Menu = off
    ? { label: 'Offseason', color: '#f2a516', items: [
        ...(ph?.review ? [{ to: '/review', label: 'Season review', sub: 'The champion, the races, the record book' }] : []),
        draftRoom,
        ...offseasonItems,
        { to: '/news', label: 'News', sub: 'Every week’s stories' },
        { to: '/schedule', label: 'Schedule', sub: 'Every game and the model’s lines' },
        ...(ph?.inSeason ? [{ to: '/gotw', label: 'Game of the Week', sub: 'The primetime schedule' }] : []),
      ] }
    : { label: 'This week', color: '#f2a516', items: [
        { to: '/news', label: 'News', sub: 'Every week’s stories and storylines' },
        { to: '/schedule', label: 'Scores & schedule', sub: 'Every game, the model’s lines, upsets, scorigami', match: '/games/' },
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
      ...(ph?.inSeason ? [{ to: '/what-if', label: 'What-If Machine', sub: 'Pick the winners, watch the odds move' }] : []),
      ...(late ? [{ to: '/tank', label: 'Tank-O-Meter', sub: 'The race for the No. 1 pick', tag: 'Late' }] : []),
      { to: '/schedule-strength/sos', label: 'Schedule strength', sub: 'The road behind and ahead', match: '/schedule-strength/' },
      { to: '/drives', label: 'Drives', sub: 'How every possession ends' },
      { to: '/trends', label: 'League trends', sub: 'How the league plays, season by season' },
      ...(!off ? [draftRoom] : []),
    ] },
    { label: 'Teams', color: '#1baf7a', items: [
      { to: '/teams', label: 'All teams', sub: 'Every franchise, ranked and mapped' },
      { to: '/team-stats/ranks', label: 'Team stats', sub: 'League ranks, position strength, style', match: '/team-stats/' },
      { to: '/rosters/units', label: 'Roster lab', sub: 'What every roster is worth', match: '/rosters/' },
      { to: '/matchup', label: 'Matchup machine', sub: 'Any two teams head to head' },
      { to: '/owners', label: 'Owners', sub: 'Every owner’s record and rings' },
      { to: '/trades', label: 'Trade cards', sub: 'Every trade made in Discord and the committee’s vote', match: '/trades/', not: ['/trades/new', '/trades/offers', '/trades/block'] },
      { to: '/trades/block', label: 'Trade block', sub: 'Players owners are shopping' },
      // for owners (a member with a team): build a trade, and the offers you're in
      ...(offers ? [
        { to: '/trades/new', label: 'Make a trade', sub: 'Build an offer for another owner' },
        { to: '/trades/offers', label: 'My offers', sub: 'Offers waiting on you and on them', match: '/trades/offers/', badge: offers.waiting },
      ] : []),
    ] },
    { label: 'Players', color: '#e87ba4', items: [
      { to: '/stats', label: 'Stats', sub: 'Leaders and the full stat explorer', match: '/players/' },
      { to: '/qbs', label: 'QB Annual', sub: 'Every passer graded and ranked', match: '/qbs/' },
      { to: '/stats/advanced', label: 'Advanced stats', sub: 'The weekly boards as charts' },
      { to: '/awards', label: 'Award races', sub: 'MVP, OPOY, DPOY, rookies' },
      { to: '/mvp', label: 'MVP value', sub: 'Who carries his team' },
      { to: '/compare', label: 'Compare players', sub: 'Up to three side by side' },
      { to: '/abilities', label: 'Abilities', sub: 'Who qualifies for each ability' },
      { to: '/trade-values', label: 'Trade values', sub: 'Every player’s worth, sortable' },
    ] },
    { label: 'Season’s end', color: '#9085e9', items: [
      ...(!ph?.review ? [{ to: '/review', label: 'Season review', sub: 'Any season: champion, races, leaders' }] : []),
      { to: '/all-pro', label: 'All-Pro', sub: 'First and second team at every position' },
      { to: '/top-100', label: 'Top 100', sub: 'The league’s 100 best players, ranked' },
      { to: '/dev-watch', label: 'Dev Watch', sub: 'Suggested dev trait rises and drops' },
      { to: '/qb-awareness', label: 'QB awareness', sub: 'Who’s playing above or below his rating' },
      { to: '/history/brackets', label: 'Playoff brackets', sub: 'Every saved bracket' },
      { to: '/history/awards', label: 'Award winners', sub: 'Every season’s winners' },
      { to: '/records', label: 'Record book', sub: 'Magtus Bowls, rings, scorigami' },
      ...(!off ? [{ ...offseasonItems[0], label: 'Draft history' },
        ...offseasonItems.slice(1).map(i => ({ ...i, label: `Last ${i.label.toLowerCase()}` }))] : []),
    ] },
  ]
}

/** The foot of the sidebar: sign in with Discord, or who you are (with the Admin link for those who have one).
 *  Shows nothing at all when the site has no sign-in set up (lib/live/backend.ts). */
function Account() {
  const { configured, loading, me, teamLoading, admin, signIn, signOut } = useAuth()
  const honcho = useHoncho()
  if (!configured || loading) return null
  if (!me) return (
    <div className="sn-acct">
      <button className="sn-signin" onClick={signIn} title="Sign in with Discord">
        <span>Sign in with Discord</span>
      </button>
    </div>
  )
  return (
    <div className="sn-acct">
      <Link to="/account" className="sn-me" title="Your account">
        {me.avatar ? <img className="sn-avatar" src={me.avatar} alt="" width={32} height={32} /> : <span className="sn-avatar">{me.username[0]?.toUpperCase()}</span>}
        <div className="sn-who"><b title={me.username}>{me.username}</b><small>{teamLoading ? '…' : me.team ?? (me.role === 'admin' ? 'Admin' : 'Member')}</small></div>
      </Link>
      <div className="sn-acct-links">{(admin || honcho) && <Link to="/admin">Admin</Link>}<button onClick={signOut}>Sign out</button></div>
    </div>
  )
}

/** What each group shows on the slim rail. */
const RAIL: Record<string, string> = { 'This week': 'WK', Offseason: 'OFF', League: 'LG', Teams: 'TM', Players: 'PL', 'Season’s end': 'END', 'Teams by division': 'DIV' }

const isOn = (it: Item, path: string) => path === it.to || (!!it.match && path.startsWith(it.match) && !it.not?.some(n => path === n || path.startsWith(`${n}/`)))

function load(key: string): string[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}
function save(key: string, v: string[]) { try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* ignore */ } }

const Chevron = ({ dir }: { dir: 'left' | 'right' | 'down' }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden style={{ transform: dir === 'right' ? 'rotate(180deg)' : dir === 'down' ? 'rotate(-90deg)' : undefined }}>
    <path d="M8.5 3L4.5 7l4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

/** The side navigation: every page grouped, the teams by division, a filter box. On wide screens it sits on the left
 *  and can be shrunk to a slim rail (`min`); on phones it's a drawer the top bar's menu button opens (`open`). */
export function Sidebar({ phase, teams, min, setMin, open, setOpen }: {
  phase: PhaseInfo | null; teams?: Team[]
  min: boolean; setMin: (v: boolean) => void
  open: boolean; setOpen: (v: boolean) => void
}) {
  const [q, setQ] = useState('')
  const [folded, setFolded] = useState<string[]>(() => load('navFolded'))
  const { pathname } = useLocation()
  const go = useNavigate()
  const scroller = useRef<HTMLDivElement>(null)
  // Owners get "Make a trade" and "My offers" under Teams; the badge counts offers waiting on them.
  const { me } = useAuth()
  const offers = useOffers()
  const list = menus(phase, me?.team ? { waiting: offers.data?.offers.filter(o => o.status === 'live' && o.myTurn).length ?? 0 } : null)

  useEffect(() => { setOpen(false); setQ('') }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [open, setOpen])

  const fold = (label: string, to?: boolean) => {
    const shut = to ?? !folded.includes(label)
    const next = shut ? [...new Set([...folded, label])] : folded.filter(f => f !== label)
    setFolded(next); save('navFolded', next)
  }
  /** From the slim rail: open the full sidebar on that group. */
  const jump = (label: string) => {
    setMin(false); fold(label, false)
    requestAnimationFrame(() => scroller.current?.querySelector(`[data-group="${label}"]`)?.scrollIntoView({ block: 'start' }))
  }

  const ql = q.toLowerCase()
  const hit = (it: Item) => !q || `${it.label} ${it.sub}`.toLowerCase().includes(ql)
  const teamHit = (t: Team) => !q || `${t.city} ${t.name} ${t.abbr}`.toLowerCase().includes(ql)
  const divs = teams ? divisions(teams) : []
  const groups = [...list.map(m => ({ label: m.label, color: m.color })), ...(divs.length ? [{ label: 'Teams by division', color: '#1baf7a' }] : [])]

  return (
    <>
      <div className="sn-scrim" onClick={() => setOpen(false)} aria-hidden />
      <aside className="sn" aria-label="Main">
        <div className="sn-head">
          <Link to="/" className="brand" title="Home">
            <img className="brand-logo" src="/league-logo.png" alt="Magtus League" width={38} height={38} />
            <span className="brand-name">MAGTUS</span>
          </Link>
          <button className="sn-toggle sn-desk" onClick={() => setMin(!min)} title={min ? 'Open the menu' : 'Shrink the menu'} aria-label={min ? 'Open the menu' : 'Shrink the menu'} aria-expanded={!min}>
            <Chevron dir={min ? 'right' : 'left'} />
          </button>
          <button className="sn-toggle sn-phone" onClick={() => setOpen(false)} aria-label="Close the menu">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div className="sn-rail">
          <NavLink to="/" end className="sn-rail-btn" title="Home">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /></svg>
          </NavLink>
          {groups.map(g => {
            const on = list.find(m => m.label === g.label)?.items.some(it => isOn(it, pathname)) || (g.label === 'Teams by division' && pathname.startsWith('/teams/'))
            return (
              <button key={g.label} className={`sn-rail-btn${on ? ' on' : ''}`} style={{ ['--mc' as string]: g.color }} title={g.label} onClick={() => jump(g.label)}>
                {RAIL[g.label] ?? g.label.slice(0, 2)}
              </button>
            )
          })}
        </div>

        <div className="sn-full" ref={scroller}>
          <input className="sn-find" placeholder="Find a page or team…" value={q} onChange={e => setQ(e.target.value)} aria-label="Find a page or team"
            onKeyDown={e => {
              if (e.key === 'Escape') { setQ(''); return }
              if (e.key !== 'Enter' || !q) return
              const page = list.flatMap(m => m.items).find(hit), team = teams?.find(teamHit)
              if (page) go(page.to); else if (team) go(`/teams/${slug(team.name)}`)
            }} />
          {!q && <NavLink to="/" end className="sn-item sn-home">Home</NavLink>}

          {list.map(m => {
            const items = m.items.filter(hit)
            if (!items.length) return null
            const shut = !q && folded.includes(m.label)
            return (
              <section key={m.label} className="sn-group" data-group={m.label} style={{ ['--mc' as string]: m.color }}>
                <button className="sn-h" onClick={() => fold(m.label)} aria-expanded={!shut}>
                  <span>{m.label}</span><Chevron dir={shut ? 'right' : 'down'} />
                </button>
                {!shut && items.map(it => (
                  <Link key={it.to + it.label} to={it.to} title={it.sub} className={`sn-item${isOn(it, pathname) ? ' active' : ''}`}>
                    {it.label}{it.tag && <span className="sn-tag">{it.tag}</span>}{!!it.badge && <span className="sn-badge" title={`${it.badge} waiting on you`}>{it.badge}</span>}
                  </Link>
                ))}
              </section>
            )
          })}

          {divs.length > 0 && (() => {
            const shut = !q && folded.includes('Teams by division')
            const shown = divs.map(([d, ts]) => [d, ts.filter(teamHit)] as const).filter(([, ts]) => ts.length)
            if (!shown.length) return null
            return (
              <section className="sn-group" data-group="Teams by division" style={{ ['--mc' as string]: '#1baf7a' }}>
                <button className="sn-h" onClick={() => fold('Teams by division')} aria-expanded={!shut}>
                  <span>Teams by division</span><Chevron dir={shut ? 'right' : 'down'} />
                </button>
                {!shut && shown.map(([d, ts]) => (
                  <div key={d} className="sn-div">
                    <span className="sn-dh">{d}</span>
                    <div className="sn-tl">
                      {ts.map(t => (
                        <NavLink key={t.name} to={`/teams/${slug(t.name)}`} className="sn-team" title={`${t.city} ${t.name}`}>
                          <img src={logoOf(t.name)} alt={t.abbr} width={24} height={24} loading="lazy" />
                        </NavLink>
                      ))}
                    </div>
                  </div>
                ))}
              </section>
            )
          })()}
          {q && !list.some(m => m.items.some(hit)) && !teams?.some(teamHit) && <div className="sn-none">Nothing matches “{q}”.</div>}
        </div>
        <Account />
      </aside>
    </>
  )
}
