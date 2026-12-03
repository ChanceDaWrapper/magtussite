import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { sf, useFiles, useSeason, type Player, type Prop, type PropsFile } from '../lib/data'
import { playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { Avatar, Card, Loading, Logo, PageHead, Tabs } from '../components/ui'
import { Meter } from '../components/charts'
import { Term } from '../components/Term'
import { pct, spreadText } from '../lib/format'

const YARD = ['Pass Yds', 'Rush Yds', 'Rec Yds']
const COUNT = ['Pass TDs', 'INTs', 'Catches']
const SCORER = ['Anytime TD', '2+ TDs', 'First TD']
type View = 'game' | 'market'

// Every prop of every game in the coming week (core/props.py), by game or by market across the league.
export default function Props() {
  const { season } = useSeason()
  const { league, teams } = useLeague()
  const f = useFiles<{ props: PropsFile | null; players: Player[] }>({ props: sf(season, 'props'), players: sf(season, 'players') })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const [view, setView] = useState<View>('game')
  const [game, setGame] = useState<number>(-1)
  const [market, setMarket] = useState('Pass Yds')
  const [q, setQ] = useState('')
  const [early, setEarly] = useState(false)
  if (!f) return <Loading />
  if (!f.props) return (
    <div><PageHead eyebrow={`${league.year} season`} title="Player props" />
      <div className="empty">No props right now: they post for the coming week while the regular season is on.</div></div>
  )
  const next = f.props.next
  const P = early && next ? next : f.props
  const weekLabel = (w: number) => league.games.find(g => g.week === w)?.label ?? `Week ${w}`
  const pickWeek = (e: boolean) => { setEarly(e); setGame(-1) }
  const match = (p: Prop) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || p.team.toLowerCase().includes(q.toLowerCase())
  const shown = P.games.map((g, i) => ({ g, i })).filter(({ i }) => game < 0 || game === i)
  const lineOf = (home: string, away: string) => league.games.find(x => x.week === P.week && x.home === home && x.away === away)?.line

  return (
    <div>
      <PageHead eyebrow={`${weekLabel(P.week)}${P === next ? ' · posted early' : ''} · ${P.games.length} games`} title="Player props"
        right={<Tabs value={view} onChange={setView} options={[{ v: 'game', label: 'By game' }, { v: 'market', label: 'By market' }]} />}>
        Every <Term k="propLine">line</Term> is the player’s median against this defense. Over / under prices come from how much his numbers swing, and the
        touchdown prices from how many the game line says his team should score.
        {next && <> {weekLabel(next.week)} is posted a week early so its Game of the Week can be bet ahead; its lines move as week {f.props.week} finishes.</>}
      </PageHead>

      <div className="controls">
        {next && <Tabs value={early ? 'next' : 'now'} onChange={v => pickWeek(v === 'next')}
          options={[{ v: 'now', label: weekLabel(f.props.week) }, { v: 'next', label: `${weekLabel(next.week)} (early)` }]} />}
        <input className="input" placeholder="Find a player or team" value={q} onChange={e => setQ(e.target.value)} style={{ width: 220 }} />
        {view === 'game' ? (
          <select className="select" value={game} onChange={e => setGame(Number(e.target.value))} aria-label="Game">
            <option value={-1}>Every game</option>
            {P.games.map((g, i) => <option key={i} value={i}>{g.away} at {g.home}{g.gotw ? ' (GOTW)' : ''}</option>)}
          </select>
        ) : (
          <Tabs value={market} onChange={setMarket} options={[...YARD, ...COUNT, ...SCORER].map(m => ({ v: m, label: m }))} />
        )}
      </div>

      {view === 'game' ? (
        <div className="grid" style={{ gap: 16 }}>
          {shown.map(({ g, i }) => {
            const line = lineOf(g.home, g.away)
            const props = g.props.filter(match)
            if (!props.length) return null
            return (
              <Card key={i} title={<span className="vs-head"><Logo team={g.away} size={28} />{g.away} <span className="muted">at</span> <Logo team={g.home} size={28} />{g.home}</span>}
                sub={line ? <>{spreadText(line.spread, g.home, g.away)} · <Term k="total">O/U</Term> {Math.round((line.hp + line.ap) * 2) / 2} · {pct(line.hwp)} {g.home}</> : undefined}
                right={g.gotw ? <span className="pill gold">Game of the Week</span> : undefined}>
                <div className="grid g2">
                  {[g.away, g.home].map(team => <TeamProps key={team} team={team} props={props.filter(p => p.team === team)} players={players} />)}
                </div>
              </Card>
            )
          })}
        </div>
      ) : (
        <MarketBoard market={market} props={P.games.flatMap(g => g.props.map(p => ({ ...p, opp: p.team === g.home ? g.away : g.home }))).filter(p => p.m === market && match(p))}
          players={players} teams={teams} />
      )}
    </div>
  )
}

function TeamProps({ team, props, players }: { team: string; props: Prop[]; players: Map<number, Player> }) {
  const lines = props.filter(p => p.line !== undefined)
  const byPlayer = new Map<number, Prop[]>()
  for (const p of lines) { if (!byPlayer.has(p.id)) byPlayer.set(p.id, []); byPlayer.get(p.id)!.push(p) }
  const scorers = props.filter(p => p.m === 'Anytime TD').sort((a, b) => (b.p ?? 0) - (a.p ?? 0))
  const firsts = props.filter(p => p.m === 'First TD')
  const two = new Map(props.filter(p => p.m === '2+ TDs').map(p => [p.id, p]))
  return (
    <div>
      <div className="label" style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}><Logo team={team} size={18} />{team}</div>
      {[...byPlayer.entries()].map(([id, ps]) => {
        const pl = players.get(id)
        return (
          <div key={id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
            <Link to={`/players/${id}`} className="team-tag" style={{ marginBottom: 4 }}><Avatar player={pl} size={26} /><span>{ps[0].name} <small className="muted">{ps[0].pos}</small></span></Link>
            {ps.map(p => (
              <div key={p.m} className="prop-row">
                <span className="ink2">{p.m}</span>
                <b className="num" style={{ textAlign: 'right' }}>{p.line?.toFixed(1)}</b>
                <span className="odds">O {p.o}</span>
                <span className="odds">U {p.u}</span>
                <span className="mu" title="What this defense allows his position vs an average defense">{p.mu ? <MatchupBar mu={p.mu} /> : <span className="muted" style={{ fontSize: 12 }}>avg {p.avg?.toFixed(1)}</span>}</span>
              </div>
            ))}
          </div>
        )
      })}
      {scorers.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <div className="label" style={{ marginBottom: 4 }}><Term k="anytime">Touchdown scorers</Term></div>
          {scorers.map(p => (
            <div key={p.id} className="prop-row sc">
              <Link to={`/players/${p.id}`} className="ink2" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</Link>
              <Meter value={p.p ?? 0} max={1} color="var(--s1)" />
              <span className="odds" title="Anytime TD">{p.o}</span>
              <span className="odds muted" title="2+ TDs">{two.get(p.id)?.o ?? ''}</span>
            </div>
          ))}
          {firsts.length > 0 && <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>First TD: {firsts.map(p => `${p.name} ${p.o}`).join(' · ')}</div>}
        </div>
      )}
    </div>
  )
}

function MatchupBar({ mu }: { mu: number }) {
  const d = Math.max(-0.4, Math.min(0.4, mu - 1))
  const w = Math.abs(d) / 0.4 * 50
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ position: 'relative', flex: 1, height: 6, borderRadius: 3, background: 'var(--surface-3)' }}>
        <span style={{ position: 'absolute', top: 0, bottom: 0, left: d >= 0 ? '50%' : `${50 - w}%`, width: `${w}%`, borderRadius: 3, background: d >= 0 ? 'var(--win)' : 'var(--loss)' }} />
        <span style={{ position: 'absolute', left: '50%', top: -2, bottom: -2, width: 1, background: 'var(--axis)' }} />
      </span>
      <span className="num muted" style={{ fontSize: 12, width: 32 }}>{mu.toFixed(2)}</span>
    </span>
  )
}

function MarketBoard({ market, props, players, teams }: { market: string; props: (Prop & { opp: string })[]; players: Map<number, Player>; teams: Map<string, { abbr: string }> }) {
  const scorer = SCORER.includes(market)
  const rows = [...props].sort((a, b) => scorer ? (b.p ?? 0) - (a.p ?? 0) : (b.line ?? 0) - (a.line ?? 0))
  const max = Math.max(...rows.map(r => (scorer ? r.p ?? 0 : r.line ?? 0)), 1e-6)
  return (
    <Card title={market} sub={scorer ? 'Every price, most likely first' : 'Every line, highest first. The bar is the line; the matchup says how kind this defense is to his position.'}>
      {rows.map(p => (
        <div key={`${p.id}${p.m}`} className="prop-row mk">
          <Link to={`/players/${p.id}`} className="team-tag"><Avatar player={players.get(p.id)} size={26} /><span>{p.name} <small className="muted">{teams.get(p.team)?.abbr} vs {teams.get(p.opp)?.abbr}</small></span></Link>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Meter value={scorer ? p.p ?? 0 : p.line ?? 0} max={max} color="var(--s1)" /><b className="num">{scorer ? pct(p.p) : p.line?.toFixed(1)}</b></span>
          <span className="odds">{scorer ? p.o : `O ${p.o}`}</span>
          <span className="odds">{scorer ? '' : `U ${p.u}`}</span>
          <span className="mu">{p.mu ? <MatchupBar mu={p.mu} /> : null}</span>
        </div>
      ))}
      {!rows.length && <div className="empty">Nothing matches.</div>}
    </Card>
  )
}
