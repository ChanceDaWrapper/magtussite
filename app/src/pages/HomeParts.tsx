import { Link } from 'react-router-dom'
import type { Game, GotwGame, OddsNowTeam, Player, PowerRow, Team } from '../lib/data'
import type { TeamRecord } from '../lib/derive'
import { recStr } from '../lib/derive'
import { ordinal, pct, signed } from '../lib/format'
import { Avatar, Logo, slug } from '../components/ui'

// The front page's building blocks: the score ticker, the Game of the Week hero, the week's scoreboard,
// matchup previews and the players-of-the-week board.

const spreadTxt = (g: Game, teams: Map<string, Team>) => {
  if (!g.line) return ''
  const sp = g.line.spread
  if (Math.abs(sp) < 0.25) return 'PK'
  const fav = sp > 0 ? g.home : g.away
  return `${teams.get(fav)?.abbr ?? fav} −${Math.round(Math.abs(sp) * 2) / 2}`
}
const played = (g: Game) => g.status !== 'upcoming' && g.hs !== null && g.as !== null

// ---------- TICKER ----------
export function Ticker({ games, label, teams }: { games: Game[]; label: string; teams: Map<string, Team> }) {
  if (!games.length) return null
  const item = (g: Game, k: string) => {
    const done = played(g)
    const aw = done && (g.as ?? 0) > (g.hs ?? 0), hw = done && (g.hs ?? 0) > (g.as ?? 0)
    return (
      <Link key={k} to={`/games/${g.id}`} className="tk-item">
        <span className={`tk-team${aw ? ' w' : ''}`}><Logo team={g.away} size={18} />{teams.get(g.away)?.abbr ?? g.away}{done && <b>{g.as}</b>}</span>
        <span className={`tk-team${hw ? ' w' : ''}`}><Logo team={g.home} size={18} />{teams.get(g.home)?.abbr ?? g.home}{done && <b>{g.hs}</b>}</span>
        <small>{done ? (g.status === 'fw' ? 'FW' : g.status === 'simmed' ? 'SIM' : 'FINAL') : spreadTxt(g, teams)}</small>
      </Link>
    )
  }
  // two copies back to back: the strip slides one copy's width, then loops seamlessly
  const dur = Math.max(30, games.length * 4.5)
  return (
    <div className="ticker" aria-label={label}>
      <span className="tk-label">{label}</span>
      <div className="tk-viewport">
        <div className="tk-track" style={{ animationDuration: `${dur}s` }}>
          {games.map(g => item(g, `a${g.id}`))}
          {games.map(g => item(g, `b${g.id}`))}
        </div>
      </div>
    </div>
  )
}

// ---------- GAME OF THE WEEK ----------
type Side = { team: Team; rec?: TeamRecord; power?: PowerRow; odds?: OddsNowTeam; stars: Player[]; offRank: number | null; defRank: number | null }

export function GotwHero({ g, home, away, meta, label }: { g: Game; home: Side; away: Side; meta: GotwGame | null; label: string }) {
  const hwp = g.line?.hwp ?? 0.5
  const hp = g.line?.hp, ap = g.line?.ap
  const tags = [meta?.label, meta?.div && 'Division game', meta?.rematch && 'Rematch', g.rivalry && `Rivalry: ${g.rivalry}`,
    home.power && away.power && home.power.rank <= 10 && away.power.rank <= 10 && 'Top-10 clash',
    g.line && Math.abs(g.line.spread) < 3 && 'Coin flip'].filter(Boolean) as string[]
  const team = (s: Side, at: 'home' | 'away') => (
    <Link to={`/teams/${slug(s.team.name)}`} className={`gw-team ${at}`}>
      <Logo team={s.team.name} size={104} />
      <div className="gw-city">{s.team.city}</div>
      <div className="gw-name display">{s.team.name}</div>
      <div className="gw-sub">{s.rec ? recStr(s.rec) : ''}{s.power ? ` · #${s.power.rank} power` : ''}</div>
      <div className="gw-owner">{s.team.owner || 'CPU'}</div>
    </Link>
  )
  const row = (label2: string, a: string, h: string, better?: 'a' | 'h' | null) => (
    <div className="gw-row"><b className={better === 'a' ? 'good' : ''}>{a}</b><span>{label2}</span><b className={better === 'h' ? 'good' : ''}>{h}</b></div>
  )
  const cmp = (a?: number | null, h?: number | null, low = false) => (a == null || h == null || a === h ? null : (low ? a < h : a > h) ? 'a' : 'h')
  return (
    <section className="gw card" style={{ ['--ca' as string]: away.team.color, ['--ch' as string]: home.team.color, ['--ba' as string]: away.team.bright, ['--bh' as string]: home.team.bright }}>
      <div className="gw-bg" />
      <div className="gw-top">
        <span className="gw-label">★ Game of the Week</span>
        <span className="muted">{label}</span>
        <span className="gw-tags">{tags.map(t => <span key={t} className="pill">{t}</span>)}</span>
      </div>
      <div className="gw-main">
        {team(away, 'away')}
        <div className="gw-center">
          {played(g) ? <>
            <div className="gw-score display"><span>{g.as}</span><em>–</em><span>{g.hs}</span></div>
            <div className="label">Final</div>
          </> : <>
            <div className="label">Projected</div>
            <div className="gw-score display"><span>{ap?.toFixed(0) ?? '—'}</span><em>–</em><span>{hp?.toFixed(0) ?? '—'}</span></div>
            <div className="gw-line">{g.line ? `${g.line.spread > 0 ? home.team.abbr : away.team.abbr} −${Math.round(Math.abs(g.line.spread) * 2) / 2}` : 'No line'}{meta ? ` · O/U ${meta.total.toFixed(1)}` : ''}</div>
          </>}
          <div className="gw-wp">
            <div className="gw-wpbar"><i style={{ width: `${(1 - hwp) * 100}%`, background: away.team.bright }} /><i style={{ width: `${hwp * 100}%`, background: home.team.bright }} /></div>
            <div className="gw-wptxt"><span>{pct(1 - hwp)}</span><small>win chance</small><span>{pct(hwp)}</span></div>
          </div>
          <Link to={`/games/${g.id}`} className="gw-cta">Full preview →</Link>
        </div>
        {team(home, 'home')}
      </div>
      <div className="gw-tape">
        {row('Power rating', away.power ? signed(away.power.power) : '—', home.power ? signed(home.power.power) : '—', cmp(away.power?.power, home.power?.power))}
        {row('Offense rank', away.offRank ? ordinal(away.offRank) : '—', home.offRank ? ordinal(home.offRank) : '—', cmp(away.offRank, home.offRank, true))}
        {row('Defense rank', away.defRank ? ordinal(away.defRank) : '—', home.defRank ? ordinal(home.defRank) : '—', cmp(away.defRank, home.defRank, true))}
        {row('Team OVR', String(away.team.ovr), String(home.team.ovr), cmp(away.team.ovr, home.team.ovr))}
        {(away.odds || home.odds) && row('Playoff odds', pct(away.odds?.po), pct(home.odds?.po), cmp(away.odds?.po, home.odds?.po))}
      </div>
      <div className="gw-stars">
        {[away, home].map((s, i) => (
          <div key={i} className={`gw-starcol ${i ? 'home' : 'away'}`}>
            {s.stars.map(p => (
              <Link key={p.id} to={`/players/${p.id}`} className="gw-star">
                <Avatar player={p} size={34} />
                <span><b>{p.name}</b><small>{p.pos} · {p.ovr} OVR</small></span>
              </Link>
            ))}
          </div>
        ))}
        <div className="gw-starlbl label">Players to watch</div>
      </div>
    </section>
  )
}

// ---------- SCOREBOARD ----------
export function Scoreboard({ games, title, teams, recs, gotwId }: { games: Game[]; title: string; teams: Map<string, Team>; recs: Map<string, TeamRecord>; gotwId: number | null }) {
  return (
    <section className="card sb flush">
      <div className="card-head"><div><h2>{title}</h2><div className="sub">{games.some(played) ? 'Final scores' : 'Our line · win chance'}</div></div><Link to="/schedule" className="label">Schedule →</Link></div>
      <div className="sb-list">
        {games.map(g => {
          const done = played(g)
          const fav = g.line ? (g.line.hwp >= 0.5 ? 'home' : 'away') : null
          const side = (t: string, s: number | null, at: 'home' | 'away') => {
            const win = done && s !== null && s > (at === 'home' ? (g.as ?? 0) : (g.hs ?? 0))
            return (
              <div className={`sb-team${win ? ' w' : ''}${done && !win ? ' l' : ''}`}>
                <Logo team={t} size={20} /><b>{teams.get(t)?.abbr ?? t}</b><small>{recStr(recs.get(t))}</small>
                <span className="sb-v">{done ? s : g.line ? (fav === at ? pct(at === 'home' ? g.line.hwp : 1 - g.line.hwp) : '') : ''}</span>
              </div>
            )
          }
          return (
            <Link key={g.id} to={`/games/${g.id}`} className={`sb-game${g.id === gotwId ? ' gotw' : ''}`}>
              {side(g.away, g.as, 'away')}
              {side(g.home, g.hs, 'home')}
              <span className="sb-meta">{g.id === gotwId ? '★ ' : ''}{done ? (g.status === 'fw' ? 'Force win' : g.status === 'simmed' ? 'Simmed' : 'Final') : spreadTxt(g, teams)}</span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

// ---------- PREVIEWS ----------
export function Preview({ g, hook, teams, recs, power }: { g: Game; hook: string; teams: Map<string, Team>; recs: Map<string, TeamRecord>; power: Map<string, PowerRow> }) {
  const a = teams.get(g.away)!, h = teams.get(g.home)!
  const hwp = g.line?.hwp ?? 0.5
  // a preview: who's playing and who's favored, never a score (not even a projected one)
  const t = (x: Team, wp: number | null) => (
    <div className="pv-team">
      <Logo team={x.name} size={40} />
      <div><b>{x.name}</b><small>{recStr(recs.get(x.name))}{power.get(x.name) ? ` · #${power.get(x.name)!.rank} power` : ''}</small></div>
      <span className={`pv-wp${wp !== null && wp >= 0.5 ? ' fav' : ''}`}>{wp === null ? '' : pct(wp)}</span>
    </div>
  )
  return (
    <Link to={`/games/${g.id}`} className="pv card" style={{ ['--ca' as string]: a.color, ['--ch' as string]: h.color }}>
      <div className="pv-hook">{hook}</div>
      {t(a, g.line ? 1 - hwp : null)}
      {t(h, g.line ? hwp : null)}
      {g.line && (
        <div className="pv-foot">
          <div className="gw-wpbar"><i style={{ width: `${(1 - hwp) * 100}%`, background: a.bright }} /><i style={{ width: `${hwp * 100}%`, background: h.bright }} /></div>
          <small>{spreadTxt(g, teams)} · {pct(Math.max(hwp, 1 - hwp))} {hwp >= 0.5 ? h.abbr : a.abbr}</small>
        </div>
      )}
    </Link>
  )
}

// ---------- PLAYERS OF THE WEEK ----------
export type Potw = { label: string; conf: string; side: 'Offense' | 'Defense'; player?: Player; name: string; team: string; pos: string; line: string; big: string; result?: string; runnersUp?: string[] }
export function PotwBoard({ cards, title, sub, link }: { cards: Potw[]; title: string; sub: string; link?: string }) {
  if (!cards.length) return null
  return (
    <div className="section">
      <div className="card-head"><div><h2 className="display" style={{ fontSize: 26 }}>{title}</h2><div className="sub muted">{sub}</div></div>{link && <Link to={link} className="label">Week hub →</Link>}</div>
      <div className="potw-grid">
        {cards.map(c => (
          <Link key={c.label} to={c.player ? `/players/${c.player.id}` : '#'} className="potw card">
            <div className="potw-lbl"><span className={`pill ${c.conf === 'AFC' ? 'afc' : 'nfc'}`}>{c.conf}</span>{c.side}</div>
            <div className="potw-body">
              <Avatar player={c.player} size={64} />
              <div style={{ minWidth: 0 }}>
                <b className="potw-name">{c.name}</b>
                <small className="muted"><Logo team={c.team} size={14} /> {c.pos} · {c.team}</small>
              </div>
              <span className="display potw-big">{c.big}</span>
            </div>
            <div className="potw-line">{c.line}{c.result && <small className="potw-res">{c.result}</small>}</div>
            {c.runnersUp && c.runnersUp.length > 0 && <div className="potw-next muted">Next: {c.runnersUp.join(', ')}</div>}
          </Link>
        ))}
      </div>
    </div>
  )
}
