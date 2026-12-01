import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { SeasonContext, fetchJson, sf, useFiles, type IndexFile, type League } from './lib/data'
import { divisions, records, teamMap } from './lib/derive'
import { LeagueContext, type LeagueCtx } from './lib/league'
import { Loading, Logo, slug } from './components/ui'
import { PlayerSearch } from './components/Search'
import { Sidebar } from './components/Nav'
import { updatedAt } from './lib/format'
import { phaseInfo } from './lib/phase'

const Home = lazy(() => import('./pages/Home'))
const Standings = lazy(() => import('./pages/Standings'))
const Power = lazy(() => import('./pages/Power'))
const Playoffs = lazy(() => import('./pages/Playoffs'))
const Awards = lazy(() => import('./pages/Awards'))
const Stats = lazy(() => import('./pages/Stats'))
const Schedule = lazy(() => import('./pages/Schedule'))
const TeamPage = lazy(() => import('./pages/TeamPage'))
const PlayerPage = lazy(() => import('./pages/PlayerPage'))
const GamePage = lazy(() => import('./pages/GamePage'))
const Records = lazy(() => import('./pages/Records'))
const Teams = lazy(() => import('./pages/Teams'))
const Trends = lazy(() => import('./pages/Trends'))
const Rosters = lazy(() => import('./pages/Rosters'))
const MvpValue = lazy(() => import('./pages/MvpValue'))
const Drives = lazy(() => import('./pages/Drives'))
const Matchup = lazy(() => import('./pages/Matchup'))
const Compare = lazy(() => import('./pages/Compare'))
const Owners = lazy(() => import('./pages/Owners'))
const News = lazy(() => import('./pages/News'))
const Props = lazy(() => import('./pages/Props'))
const Gotw = lazy(() => import('./pages/Gotw'))
const Clinch = lazy(() => import('./pages/Clinch'))
const Tank = lazy(() => import('./pages/Tank'))
const Offseason = lazy(() => import('./pages/Offseason'))
const Review = lazy(() => import('./pages/Review'))
const History = lazy(() => import('./pages/History'))
const Advanced = lazy(() => import('./pages/Advanced'))
const ScheduleStrength = lazy(() => import('./pages/ScheduleStrength'))
const TeamStats = lazy(() => import('./pages/TeamStats'))
const WhatIf = lazy(() => import('./pages/WhatIf'))
const QbAnnual = lazy(() => import('./pages/QbAnnual'))
const QbProfile = lazy(() => import('./pages/QbProfile'))
const Drafts = lazy(() => import('./pages/Drafts'))

/** Which part of the site a page belongs to: each section has its own accent color (styles.css, [data-section]),
 *  matching its column in the All pages menu. */
function sectionOf(path: string) {
  if (/^\/(standings|power|playoffs|tank|schedule-strength|drives|trends|what-if)/.test(path)) return 'league'
  if (/^\/(teams|team-stats|rosters|matchup|owners)/.test(path)) return 'teams'
  if (/^\/(stats|awards|mvp|compare|players|qbs)/.test(path)) return 'players'
  if (/^\/(history|records|review|draft)/.test(path)) return 'history'
  return 'week'
}

/** Old week-hub links (/week/7) go to that week on the Scores page. */
function WeekRedirect() {
  const { n } = useParams()
  return <Navigate to={`/schedule?w=${n ?? ''}`} replace />
}

/** Every team's logo, a division per column (AFC then NFC), for one-click jumps from the footer. */
function TeamFooter({ teams }: { teams: League['teams'] }) {
  return (
    <nav className="footer-teams" aria-label="Teams">
      {divisions(teams).sort(([a], [b]) => a.localeCompare(b)).map(([div, ts]) => (
        <div key={div} className="ft-div">
          <span className="ft-name">{div}</span>
          <div className="ft-logos">
            {[...ts].sort((a, b) => a.name.localeCompare(b.name)).map(t => (
              <Link key={t.name} to={`/teams/${slug(t.name)}`} title={`${t.city} ${t.name}`} aria-label={`${t.city} ${t.name}`}><Logo team={t.name} size={30} /></Link>
            ))}
          </div>
        </div>
      ))}
    </nav>
  )
}

function ScrollTop() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo(0, 0); document.documentElement.dataset.section = sectionOf(pathname) }, [pathname])
  return null
}

function ThemeToggle() {
  const [theme, setTheme] = useState<string | null>(() => document.documentElement.dataset.theme ?? null)
  const dark = theme ? theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches
  function flip() {
    const next = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try { localStorage.setItem('theme', next) } catch { /* private mode */ }
    setTheme(next)
  }
  return (
    <button className="icon-btn" onClick={flip} title={dark ? 'Light mode' : 'Dark mode'} aria-label="Toggle theme">
      {dark ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>
      )}
    </button>
  )
}

function Shell({ index }: { index: IndexFile }) {
  const [season, setSeasonState] = useState<number>(() => {
    try {
      const s = Number(sessionStorage.getItem('season'))
      if (index.seasons.some(x => x.season === s) && sessionStorage.getItem('season') !== null) return s
    } catch { /* ignore */ }
    return index.current
  })
  const setSeason = (s: number) => {
    setSeasonState(s)
    try { sessionStorage.setItem('season', String(s)) } catch { /* ignore */ }
  }
  const files = useFiles<{ league: League }>({ league: sf(season, 'league') })
  const ctx = useMemo<LeagueCtx | null>(() => {
    if (!files?.league) return null
    return { league: files.league, teams: teamMap(files.league), recs: records(files.league) }
  }, [files])
  const year = index.seasons.find(s => s.season === season)?.year
  const phase = useMemo(() => { const p = index.seasons.find(s => s.season === index.current)?.phase; return p ? phaseInfo(p) : null }, [index])
  const [navMin, setNavMinState] = useState(() => { try { return localStorage.getItem('navMin') === '1' } catch { return false } })
  const setNavMin = (v: boolean) => { setNavMinState(v); try { localStorage.setItem('navMin', v ? '1' : '0') } catch { /* ignore */ } }
  const [navOpen, setNavOpen] = useState(false)

  return (
    <SeasonContext.Provider value={{ season, current: index.current, index, setSeason }}>
      <div className={`shell${navMin ? ' nav-min' : ''}${navOpen ? ' nav-open' : ''}`}>
        <Sidebar phase={phase} teams={ctx?.league.teams} min={navMin} setMin={setNavMin} open={navOpen} setOpen={setNavOpen} />
        <header className="topbar">
          <div className="wrap">
            <button className="icon-btn sn-menu" onClick={() => setNavOpen(true)} aria-label="Open the menu">
              <svg width="16" height="16" viewBox="0 0 14 14" aria-hidden><path d="M2 3.5h10M2 7h10M2 10.5h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            </button>
            <NavLink to="/" className="brand sn-brand">
              <img className="brand-logo" src="/league-logo.png" alt="Magtus League" width={36} height={36} />
              <div className="brand-name">MAGTUS</div>
            </NavLink>
            <div className="top-tools">
              {ctx && <LeagueContext.Provider value={ctx}><div className="search-slot"><PlayerSearch /></div></LeagueContext.Provider>}
              <select className="select" value={season} onChange={e => setSeason(Number(e.target.value))} aria-label="Season">
                {[...index.seasons].reverse().map(s => <option key={s.season} value={s.season}>{s.year} season</option>)}
              </select>
              <ThemeToggle />
            </div>
          </div>
        </header>
        <main className="wrap">
          {!ctx ? <Loading what={`Loading the ${year ?? ''} season`} /> : (
            <LeagueContext.Provider value={ctx}>
              <Suspense fallback={<Loading />}>
                <Routes>
                  <Route path="/" element={<Home />} />
                  <Route path="/standings" element={<Standings />} />
                  <Route path="/power" element={<Power />} />
                  <Route path="/playoffs" element={<Playoffs />} />
                  <Route path="/awards" element={<Awards />} />
                  <Route path="/stats" element={<Stats />} />
                  <Route path="/schedule" element={<Schedule />} />
                  <Route path="/teams" element={<Teams />} />
                  <Route path="/trends" element={<Trends />} />
                  <Route path="/teams/:slug" element={<TeamPage />} />
                  <Route path="/rosters" element={<Navigate to="/rosters/units" replace />} />
                  <Route path="/rosters/:tab" element={<Rosters />} />
                  <Route path="/players/:id" element={<PlayerPage />} />
                  <Route path="/games/:id" element={<GamePage />} />
                  <Route path="/records" element={<Records />} />
                  <Route path="/mvp" element={<MvpValue />} />
                  <Route path="/drives" element={<Drives />} />
                  <Route path="/matchup" element={<Matchup />} />
                  <Route path="/compare" element={<Compare />} />
                  <Route path="/owners" element={<Owners />} />
                  <Route path="/week" element={<Navigate to="/" replace />} />
                  <Route path="/week/:n" element={<WeekRedirect />} />
                  <Route path="/news" element={<News />} />
                  <Route path="/props" element={<Props />} />
                  <Route path="/gotw" element={<Gotw />} />
                  <Route path="/clinch" element={<Clinch />} />
                  <Route path="/tank" element={<Tank />} />
                  <Route path="/draft" element={<Drafts />} />
                  <Route path="/draft/:key" element={<Drafts />} />
                  <Route path="/offseason" element={<Navigate to="/offseason/trades" replace />} />
                  <Route path="/offseason/draft" element={<Navigate to="/draft" replace />} />
                  <Route path="/offseason/:tab" element={<Offseason />} />
                  <Route path="/review" element={<Review />} />
                  <Route path="/history" element={<Navigate to="/history/brackets" replace />} />
                  <Route path="/history/:tab" element={<History />} />
                  <Route path="/stats/advanced" element={<Advanced />} />
                  <Route path="/schedule-strength" element={<Navigate to="/schedule-strength/sos" replace />} />
                  <Route path="/schedule-strength/:tab" element={<ScheduleStrength />} />
                  <Route path="/team-stats" element={<Navigate to="/team-stats/ranks" replace />} />
                  <Route path="/team-stats/:tab" element={<TeamStats />} />
                  <Route path="/what-if" element={<WhatIf />} />
                  <Route path="/qbs" element={<QbAnnual />} />
                  <Route path="/qbs/:id" element={<QbProfile />} />
                  <Route path="*" element={<div className="empty">That page doesn’t exist.</div>} />
                </Routes>
              </Suspense>
            </LeagueContext.Provider>
          )}
        </main>
        <footer className="footer">
          {ctx && <div className="wrap"><TeamFooter teams={ctx.league.teams} /></div>}
          <div className="wrap" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <span>Magtus franchise league · {year} season{ctx ? ` · through week ${ctx.league.week}` : ''}</span>
            <span>Updated {updatedAt(index.built)} · odds are simulations, not promises</span>
          </div>
        </footer>
      </div>
    </SeasonContext.Provider>
  )
}

export default function App() {
  const [index, setIndex] = useState<IndexFile | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { fetchJson<IndexFile>('index.json').then(setIndex).catch(e => setErr(String(e))) }, [])
  if (err) return <div className="empty">Couldn’t load the league data ({err}).</div>
  if (!index) return <Loading what="Loading the league" />
  return (
    <BrowserRouter>
      <ScrollTop />
      <Shell index={index} />
    </BrowserRouter>
  )
}
