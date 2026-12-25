import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { SeasonContext, clearCache, fetchFresh, fetchJson, seasonLabel, setSeasons, sf, type IndexFile, type League } from './lib/data'
import { ErrorBoundary } from './components/ErrorBoundary'
import { divisions, records, teamMap } from './lib/derive'
import { LeagueContext, type LeagueCtx } from './lib/league'
import { Loading, Logo, NotFound, slug } from './components/ui'
import { PlayerSearch } from './components/Search'
import { Sidebar } from './components/Nav'
import { ago, updatedAt } from './lib/format'
import { phaseInfo } from './lib/phase'
import { AuthProvider, useAuth } from './lib/live/auth'

const Home = lazy(() => import('./pages/Home'))
const Standings = lazy(() => import('./pages/Standings'))
const Power = lazy(() => import('./pages/Power'))
const Playoffs = lazy(() => import('./pages/Playoffs'))
const Awards = lazy(() => import('./pages/Awards'))
const Stats = lazy(() => import('./pages/Stats'))
const DevWatch = lazy(() => import('./pages/DevWatch'))
const AllPro = lazy(() => import('./pages/AllPro'))
const QbAwareness = lazy(() => import('./pages/QbAwareness'))
const Top100 = lazy(() => import('./pages/Top100'))
const Schedule = lazy(() => import('./pages/Schedule'))
const TeamPage = lazy(() => import('./pages/TeamPage'))
const PlayerPage = lazy(() => import('./pages/PlayerPage'))
const TradeValues = lazy(() => import('./pages/TradeValues'))
const Trades = lazy(() => import('./pages/Trades'))
const TradeBuilder = lazy(() => import('./pages/TradeBuilder'))
const Offers = lazy(() => import('./pages/Offers'))
const GamePage = lazy(() => import('./pages/GamePage'))
const Records = lazy(() => import('./pages/Records'))
const Teams = lazy(() => import('./pages/Teams'))
const Trends = lazy(() => import('./pages/Trends'))
const Rosters = lazy(() => import('./pages/Rosters'))
const MvpValue = lazy(() => import('./pages/MvpValue'))
const Drives = lazy(() => import('./pages/Drives'))
const Matchup = lazy(() => import('./pages/Matchup'))
const Compare = lazy(() => import('./pages/Compare'))
const Abilities = lazy(() => import('./pages/Abilities'))
const Owners = lazy(() => import('./pages/Owners'))
const OwnerPage = lazy(() => import('./pages/OwnerPage'))
const TradeBlock = lazy(() => import('./pages/TradeBlock'))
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
const DraftRoom = lazy(() => import('./pages/DraftRoom'))
const Admin = lazy(() => import('./pages/Admin'))
const Account = lazy(() => import('./pages/Account'))

/** Which part of the site a page belongs to: each section has its own accent color (styles/section-color.css, [data-section]),
 *  matching its column in the All pages menu. */
function sectionOf(path: string) {
  if (/^\/(draft-room|admin|account)/.test(path)) return 'week'
  if (/^\/(standings|power|playoffs|tank|schedule-strength|drives|trends|what-if)/.test(path)) return 'league'
  if (/^\/(teams|team-stats|rosters|matchup|owners|trades)/.test(path)) return 'teams'
  if (/^\/(stats|awards|mvp|compare|players|qbs)/.test(path)) return 'players'
  if (/^\/(history|records|review|draft|top-100)/.test(path)) return 'history'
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

/** The top bar's account button: your Discord picture (to your Account page), or "Sign in" when signed out.
 *  Nothing at all when the site has no sign-in set up. */
function AccountButton() {
  const { configured, loading, me, signIn } = useAuth()
  if (!configured || loading) return null
  if (!me) return <button className="btn top-signin" onClick={signIn}>Sign in</button>
  return (
    <NavLink to="/account" className="top-avatar" title={`${me.username}: your account`} aria-label="Your account">
      {me.avatar ? <img src={me.avatar} alt="" width={34} height={34} /> : <span>{me.username[0]?.toUpperCase()}</span>}
    </NavLink>
  )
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

function Shell({ index, checked }: { index: IndexFile; checked: string | null }) {
  // The picked season is remembered by its key ("m27s2"), which means the same season forever; its number on the
  // site shifts when an older Madden's seasons are added in front of it.
  const keyOf = (s: number) => index.seasons.find(x => x.season === s)?.key ?? String(s)
  const [season, setSeasonState] = useState<number>(() => {
    try {
      const saved = sessionStorage.getItem('season')
      const hit = saved !== null ? index.seasons.find(x => (x.key ?? String(x.season)) === saved) : undefined
      if (hit) return hit.season
    } catch { /* ignore */ }
    return index.current
  })
  const setSeason = (s: number) => {
    setSeasonState(s)
    try { sessionStorage.setItem('season', keyOf(s)) } catch { /* ignore */ }
  }
  // The season's league file, with "couldn't load it" told apart from "still loading" (which used to spin forever).
  const [got, setGot] = useState<{ season: number; league: League | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let alive = true
    fetchJson<League>(sf(season, 'league'))
      .then(league => { if (alive) setGot({ season, league }) })
      .catch(() => { if (alive) setGot({ season, league: null }) })
    return () => { alive = false }
  }, [season, attempt])
  const loaded = got && got.season === season ? got : null
  const ctx = useMemo<LeagueCtx | null>(() => {
    if (!loaded?.league) return null
    return { league: loaded.league, teams: teamMap(loaded.league), recs: records(loaded.league) }
  }, [loaded])
  const failed = !!loaded && !loaded.league
  const entry = index.seasons.find(s => s.season === season)
  const year = entry?.year
  const { pathname } = useLocation()
  const phase = useMemo(() => { const p = index.seasons.find(s => s.season === index.current)?.phase; return p ? phaseInfo(p) : null }, [index])
  const [navMin, setNavMinState] = useState(() => { try { return localStorage.getItem('navMin') === '1' } catch { return false } })
  const setNavMin = (v: boolean) => { setNavMinState(v); try { localStorage.setItem('navMin', v ? '1' : '0') } catch { /* ignore */ } }
  const [navOpen, setNavOpen] = useState(false)
  // On a phone the season picker says just "2028": "2028 season" doesn't fit beside the search box and Sign in.
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 560px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 560px)')
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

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
              {ctx && <LeagueContext.Provider value={ctx}><div className="search-slot"><PlayerSearch placeholder={narrow ? 'Search' : undefined} /></div></LeagueContext.Provider>}
              <select className="select" value={season} onChange={e => setSeason(Number(e.target.value))} aria-label="Season">
                {[...index.seasons].reverse().map(s => <option key={s.season} value={s.season}>{seasonLabel(s, index)}{narrow ? '' : ' season'}</option>)}
              </select>
              <ThemeToggle />
              <AccountButton />
            </div>
          </div>
        </header>
        <main className="wrap">
          {failed ? (
            <div className="crash" role="alert">
              <div className="label eyebrow">Couldn’t load</div>
              <h2 className="display">The {entry ? seasonLabel(entry, index) : ''} season didn’t load</h2>
              <p className="muted">Its data file didn’t arrive. That’s usually the connection; if it keeps happening, that season’s data may be missing.</p>
              <div className="crash-actions">
                <button className="btn" onClick={() => { setGot(null); setAttempt(a => a + 1) }}>Try again</button>
                {season !== index.current && <button className="btn ghost" onClick={() => setSeason(index.current)}>Go to the current season</button>}
              </div>
            </div>
          ) : !ctx ? <Loading what={`Loading the ${year ?? ''} season`} /> : (
            <LeagueContext.Provider value={ctx}>
              <ErrorBoundary key={`${pathname}|${season}`}>
              <Suspense fallback={<Loading />}>
                <Routes>
                  <Route path="/" element={<Home />} />
                  <Route path="/standings" element={<Standings />} />
                  <Route path="/power" element={<Power />} />
                  <Route path="/playoffs" element={<Playoffs />} />
                  <Route path="/awards" element={<Awards />} />
                  <Route path="/stats" element={<Stats />} />
                  <Route path="/dev-watch" element={<DevWatch />} />
                  <Route path="/all-pro" element={<AllPro />} />
                  <Route path="/top-100" element={<Top100 />} />
                  <Route path="/qb-awareness" element={<QbAwareness />} />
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
                  <Route path="/abilities" element={<Abilities />} />
                  <Route path="/trade-values" element={<TradeValues />} />
                  <Route path="/trades" element={<Trades />} />
                  {/* these three before /trades/:id: "new" and "offers" are pages, not trade ids (the router prefers them anyway) */}
                  <Route path="/trades/new" element={<TradeBuilder />} />
                  <Route path="/trades/block" element={<TradeBlock />} />
                  <Route path="/trades/offers" element={<Offers />} />
                  <Route path="/trades/offers/:id" element={<Offers />} />
                  <Route path="/trades/:id" element={<Trades />} />
                  <Route path="/owners" element={<Owners />} />
                  <Route path="/owners/:slug" element={<OwnerPage />} />
                  <Route path="/week" element={<Navigate to="/" replace />} />
                  <Route path="/week/:n" element={<WeekRedirect />} />
                  <Route path="/news" element={<News />} />
                  <Route path="/props" element={<Props />} />
                  <Route path="/gotw" element={<Gotw />} />
                  <Route path="/clinch" element={<Clinch />} />
                  <Route path="/tank" element={<Tank />} />
                  <Route path="/draft" element={<Drafts />} />
                  <Route path="/draft/:key" element={<Drafts />} />
                  <Route path="/draft-room" element={<DraftRoom />} />
                  <Route path="/draft-room/:tab" element={<DraftRoom />} />
                  <Route path="/admin" element={<Admin />} />
                  <Route path="/admin/:tab" element={<Admin />} />
                  <Route path="/account" element={<Account />} />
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
                  <Route path="*" element={<NotFound>That page doesn’t exist.</NotFound>} />
                </Routes>
              </Suspense>
              </ErrorBoundary>
            </LeagueContext.Provider>
          )}
        </main>
        <footer className="footer">
          {ctx && <div className="wrap"><TeamFooter teams={ctx.league.teams} /></div>}
          <div className="wrap" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <span>Magtus franchise league · {year} season{ctx ? ` · through week ${ctx.league.week}` : ''}</span>
            <span>Updated {updatedAt(index.built)}<SyncChecked at={checked} /> · odds are simulations, not promises</span>
          </div>
        </footer>
      </div>
    </SeasonContext.Provider>
  )
}

const SYNC_LATE = 5 * 60 * 60 * 1000   // the sync checks EA every two hours; two missed checks and it's probably stuck

/** When the EA sync last looked at the league (it only rebuilds when something changed, so "Updated" alone can't
    tell a quiet league from a sync that stopped). Nothing is shown until a check has been recorded. */
function SyncChecked({ at }: { at: string | null }) {
  const t = at ? Date.parse(at) : NaN
  if (isNaN(t)) return null
  const late = Date.now() - t > SYNC_LATE
  return <> · <span className={late ? 'sync-late' : undefined} title={late ? 'The sync checks EA every two hours. It may have stopped.' : 'The sync checks EA every two hours and only rebuilds when something changed.'}>{late ? 'Last checked EA' : 'Checked EA'} {ago(t)}</span></>
}

const CHECK_EVERY = 5 * 60 * 1000      // how often an open tab asks whether new league data has been published

export default function App() {
  const [index, setIndex] = useState<IndexFile | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [fresh, setFresh] = useState<IndexFile | null>(null)      // newer data that's waiting to be shown
  const [checked, setChecked] = useState<{ at: string | null }>({ at: null })   // a new object each time, so "… ago" re-renders
  const readChecked = () => { fetchFresh<{ checked: string | null }>('checked.json').then(c => setChecked({ at: c?.checked ?? null })).catch(() => setChecked(c => ({ at: c.at }))) }
  const [attempt, setAttempt] = useState(0)
  const use = (ix: IndexFile) => { setSeasons(ix); setIndex(ix); setFresh(null); setErr(null) }
  useEffect(() => { fetchFresh<IndexFile>('index.json').then(use).catch(e => setErr(String(e?.message ?? e))); readChecked() }, [attempt])

  // A tab left open would otherwise show the data it loaded forever. Every few minutes, and whenever the tab comes
  // back into view, ask for the index again. New data is swapped in straight away if nobody was looking (the tab
  // was in the background); if someone is reading, a small bar offers it instead of yanking the page.
  useEffect(() => {
    if (!index) return
    let alive = true
    const check = (silent: boolean) => fetchFresh<IndexFile>('index.json').then(ix => {
      if (!alive || ix.built === index.built) return
      if (silent) { clearCache(); use(ix) } else setFresh(ix)
    }).catch(() => { /* offline or mid-deploy: try again next time */ })
    const timer = setInterval(() => { check(document.hidden); readChecked() }, CHECK_EVERY)
    const seen = () => { if (!document.hidden) { check(true); readChecked() } }
    document.addEventListener('visibilitychange', seen)
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', seen) }
  }, [index])

  if (err && !index) return (
    <div className="crash" role="alert" style={{ margin: '12vh auto', maxWidth: 560 }}>
      <div className="label eyebrow">Couldn’t load</div>
      <h2 className="display">The league data didn’t load</h2>
      <p className="muted">Check your connection and try again.</p>
      <div className="crash-actions"><button className="btn" onClick={() => { setErr(null); setAttempt(a => a + 1) }}>Try again</button></div>
      <details><summary>What broke</summary><pre>{err}</pre></details>
    </div>
  )
  if (!index) return <Loading what="Loading the league" />
  return (
    <ErrorBoundary whole>
      <BrowserRouter>
        <ScrollTop />
        {/* who is signed in sits above the shell, so new league data (which remounts the shell) never signs anyone out */}
        <AuthProvider>
          {/* keyed by the build: new data remounts the pages so every one of them reads the new files */}
          <Shell key={index.built} index={index} checked={checked.at} />
        </AuthProvider>
        {fresh && (
          <div className="fresh-bar" role="status">
            <span>New league data is in.</span>
            <button className="btn" onClick={() => { clearCache(); use(fresh) }}>Show it</button>
            <button className="btn ghost" onClick={() => setFresh(null)} aria-label="Dismiss">Later</button>
          </div>
        )}
      </BrowserRouter>
    </ErrorBoundary>
  )
}
