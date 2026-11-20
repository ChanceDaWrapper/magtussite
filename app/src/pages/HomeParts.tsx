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
type Side = { team: Team; rec?: TeamRecord; power?: PowerRow; odds?: OddsNowTeam; stars: Player[]; notes?: Record<number, { note: string; detail: string }>; offRank: number | null; defRank: number | null; ovrRank?: number | null }

export function GotwHero({ g, home, away, meta, label, kicker = '★ Game of the Week', onPage = false }: { g: Game; home: Side; away: Side; meta: GotwGame | null; label: string; kicker?: string; onPage?: boolean }) {
  const hwp = g.line?.hwp ?? 0.5
  const hp = g.line?.hp, ap = g.line?.ap
  const done = played(g)
  const tags = [meta?.label, meta?.div && 'Division game', meta?.rematch && 'Rematch', g.rivalry && `Rivalry: ${g.rivalry}`,
    home.power && away.power && home.power.rank <= 10 && away.power.rank <= 10 && 'Top-10 clash',
    g.line && Math.abs(g.line.spread) < 3 && 'Coin flip'].filter(Boolean) as string[]
  const team = (s: Side, at: 'home' | 'away') => (
    <Link to={`/teams/${slug(s.team.name)}`} className={`gw2-team ${at}`}>
      <img className="gw2-logo" src={`/${s.team.logo}`} alt="" />
      <span className="gw2-id">
        <small>{s.team.city}</small>
        <b className="display" style={{ ['--fit' as string]: (100 / (s.team.name.length * 0.54 + 0.2)).toFixed(1) }}>{s.team.name}</b>
        <em>{s.rec ? recStr(s.rec) : ''}{s.power ? ` · #${s.power.rank} power` : ''} · {s.team.owner || 'CPU'}</em>
      </span>
    </Link>
  )
  // tale of the tape: each side's bar is how far up the league it sits (1st = full), the better side lit
  const rankBar = (r: number | null | undefined) => (r ? (33 - r) / 32 : 0)
  type Row = { label: string; a: string; h: string; fa: number; fh: number }
  const rows: Row[] = [
    { label: 'Power rating', a: away.power ? signed(away.power.power) : '—', h: home.power ? signed(home.power.power) : '—', fa: rankBar(away.power?.rank), fh: rankBar(home.power?.rank) },
    { label: 'Offense', a: away.offRank ? ordinal(away.offRank) : '—', h: home.offRank ? ordinal(home.offRank) : '—', fa: rankBar(away.offRank), fh: rankBar(home.offRank) },
    { label: 'Defense', a: away.defRank ? ordinal(away.defRank) : '—', h: home.defRank ? ordinal(home.defRank) : '—', fa: rankBar(away.defRank), fh: rankBar(home.defRank) },
    { label: 'Roster OVR', a: String(away.team.ovr), h: String(home.team.ovr), fa: rankBar(away.ovrRank), fh: rankBar(home.ovrRank) },
  ]
  if (away.odds || home.odds) {
    rows.push({ label: 'Playoff odds', a: pct(away.odds?.po), h: pct(home.odds?.po), fa: away.odds?.po ?? 0, fh: home.odds?.po ?? 0 })
    rows.push({ label: 'Projected wins', a: away.odds ? away.odds.wins.toFixed(1) : '—', h: home.odds ? home.odds.wins.toFixed(1) : '—', fa: (away.odds?.wins ?? 0) / 17, fh: (home.odds?.wins ?? 0) / 17 })
  }
  // matchup keys: one team's offense against the other's defense
  const key = (o: Side, d: Side) => {
    const or = o.offRank, dr = d.defRank
    const edge = or && dr ? dr - or : 0                         // positive: the offense ranks higher than the defense
    const who = Math.abs(edge) < 3 ? 'Even' : edge > 0 ? `${o.team.abbr} offense` : `${d.team.abbr} defense`
    return (
      <div className="gw2-key" style={{ ['--kc' as string]: Math.abs(edge) < 3 ? 'var(--muted)' : edge > 0 ? o.team.bright : d.team.bright }}>
        <div className="gw2-key-h">When <b>{o.team.name}</b> have the ball</div>
        <div className="gw2-key-m">
          <span><Logo team={o.team.name} size={22} /><b>{or ? ordinal(or) : '—'}</b><small>offense</small></span>
          <i>vs</i>
          <span><Logo team={d.team.name} size={22} /><b>{dr ? ordinal(dr) : '—'}</b><small>defense</small></span>
        </div>
        <div className="gw2-key-e">Edge: <b>{who}</b></div>
      </div>
    )
  }
  return (
    <section className="gw2" style={{ ['--ca' as string]: away.team.color, ['--ch' as string]: home.team.color, ['--ba' as string]: away.team.bright, ['--bh' as string]: home.team.bright }}>
      <div className="gw2-stage">
        <img className="gw2-ghost away" src={`/${away.team.logo}`} alt="" />
        <img className="gw2-ghost home" src={`/${home.team.logo}`} alt="" />
        <div className="gw2-bar">
          <span className="gw2-label">{kicker}</span>
          <span className="gw2-when">{label}</span>
          <span className="gw2-tags">{tags.map(t => <span key={t}>{t}</span>)}</span>
        </div>
        <div className="gw2-face">
          {team(away, 'away')}
          <div className="gw2-center">
            <small>{done ? 'Final' : 'Projected'}</small>
            <div className="gw2-score display"><span>{done ? g.as : ap?.toFixed(0) ?? '—'}</span><em>–</em><span>{done ? g.hs : hp?.toFixed(0) ?? '—'}</span></div>
            {!done && <div className="gw2-line">{g.line ? `${g.line.spread > 0 ? home.team.abbr : away.team.abbr} −${Math.round(Math.abs(g.line.spread) * 2) / 2}` : 'No line'}{meta ? ` · O/U ${meta.total.toFixed(1)}` : ''}</div>}
          </div>
          {team(home, 'home')}
        </div>
        <div className="gw2-wp">
          <b>{pct(1 - hwp)}</b>
          <div className="gw2-wpbar"><i style={{ width: `${(1 - hwp) * 100}%`, background: away.team.bright }} /><i style={{ width: `${hwp * 100}%`, background: home.team.bright }} /><span>{done ? 'Pregame win chance' : 'Win chance'}</span></div>
          <b>{pct(hwp)}</b>
        </div>
      </div>
      <div className="gw2-body">
        <div className="gw2-tape">
          <div className="gw2-h"><span>Tale of the tape</span>{!onPage && <Link to={`/games/${g.id}`}>Full preview →</Link>}</div>
          {rows.map(r => {
            const aw = r.fa > r.fh, hw = r.fh > r.fa
            return (
              <div key={r.label} className="gw2-row">
                <b className={aw ? 'win' : ''}>{r.a}</b>
                <div className="gw2-track a"><i className={aw ? 'win' : ''} style={{ width: `${Math.max(3, r.fa * 100)}%`, background: away.team.bright }} /></div>
                <span>{r.label}</span>
                <div className="gw2-track h"><i className={hw ? 'win' : ''} style={{ width: `${Math.max(3, r.fh * 100)}%`, background: home.team.bright }} /></div>
                <b className={hw ? 'win' : ''}>{r.h}</b>
              </div>
            )
          })}
        </div>
        <div className="gw2-keys">
          <div className="gw2-h"><span>Matchup keys</span></div>
          {key(away, home)}
          {key(home, away)}
        </div>
      </div>
      <div className="gw2-stars">
        <div className="gw2-h"><span>Players to watch</span><small className="muted">by projected role and usage</small></div>
        <div className="gw2-starrow">
          {[away, home].flatMap(s => s.stars.map(p => (
            <Link key={p.id} to={`/players/${p.id}`} className="gw2-star" style={{ ['--sc' as string]: s.team.bright }}>
              <Avatar player={p} size={42} />
              <span title={s.notes?.[p.id]?.detail}><b>{p.name}</b><small>{p.pos} · {s.team.abbr}{s.notes?.[p.id] ? ` · ${s.notes[p.id].note}` : ''}</small>
                {s.notes?.[p.id] && <i className="gw2-why">{s.notes[p.id].detail}</i>}</span>
              <em className="display">{p.ovr}</em>
            </Link>
          )))}
        </div>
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
          <Link key={c.label} to={c.player ? `/players/${c.player.id}` : '#'} className="potw card" style={{ ['--pc' as string]: c.conf === 'AFC' ? '#ff6b6b' : '#4c9bff' }}>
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
