import { useMemo, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type DrivesFile, type League, type OddsNow, type OddsWeek, type Player, type PowerRow, type Stats, type Table, type Team, type TeamStyleFile, type ValueRow } from '../lib/data'
import TeamAdvanced from '../components/TeamAdvanced'
import TeamIdentity from '../components/TeamIdentity'
import TeamPerformance from '../components/TeamPerformance'
import TeamSnapshot from '../components/TeamSnapshot'
import { buildIdentity } from '../lib/identity'
import { aggregate, driveRows, rates } from '../lib/drives'
import { OutcomeBar } from '../components/DriveBar'
import { divisions, playerMap, records, POS_GROUPS, recStr, standingsOrder, splitStr, type TeamRecord } from '../lib/derive'
import { useLeague } from '../lib/league'
import { CAT, fmtCat, leaders, seasonLines, statLine } from '../lib/stats'
import { money, ordinal, pct, signed } from '../lib/format'
import { Card, DevPill, Loading, Logo, Odds, PlayerTag, SortTable, Tabs, TeamTag, slug } from '../components/ui'
import { Columns, LineChart, Meter, TipRow } from '../components/charts'

type Logs = Record<string, Table>
type TabKey = 'overview' | 'season' | 'roster' | 'advanced'

// The lineup: the best OVR at each spot (we don't get the real depth chart). core = counts toward the
// position group's strength (a fullback would drag the backfield's number down).
type Slot = { pos: string; n: number; core?: boolean }
const OFFENSE: Slot[] = [{ pos: 'QB', n: 1, core: true }, { pos: 'HB', n: 1, core: true }, { pos: 'FB', n: 1 }, { pos: 'WR', n: 3, core: true }, { pos: 'TE', n: 1, core: true },
  { pos: 'LT', n: 1, core: true }, { pos: 'LG', n: 1, core: true }, { pos: 'C', n: 1, core: true }, { pos: 'RG', n: 1, core: true }, { pos: 'RT', n: 1, core: true }]
const DEFENSE: Slot[] = [{ pos: 'LEDGE', n: 1, core: true }, { pos: 'DT', n: 2, core: true }, { pos: 'REDGE', n: 1, core: true }, { pos: 'SAM', n: 1, core: true },
  { pos: 'MIKE', n: 1, core: true }, { pos: 'WILL', n: 1, core: true }, { pos: 'CB', n: 3, core: true }, { pos: 'FS', n: 1, core: true }, { pos: 'SS', n: 1, core: true }]
const SPECIAL: Slot[] = [{ pos: 'K', n: 1, core: true }, { pos: 'P', n: 1, core: true }]
const GROUP_NAME: Record<string, string> = { QB: 'Quarterback', RB: 'Backfield', WR: 'Receivers', TE: 'Tight end', OL: 'Offensive line', DL: 'Defensive line', LB: 'Linebackers', DB: 'Secondary', K: 'Specialists' }

type Starter = { pos: string; player: Player | null; core: boolean }
// Same-group stand-ins when a team has nobody listed at a spot (an OLB filling in at SAM, say).
const FILL: Record<string, string[]> = { SAM: ['WILL', 'MIKE'], WILL: ['SAM', 'MIKE'], MIKE: ['WILL', 'SAM'], LEDGE: ['REDGE', 'DT'], REDGE: ['LEDGE', 'DT'], DT: ['LEDGE', 'REDGE'],
  FS: ['SS', 'CB'], SS: ['FS', 'CB'], CB: ['FS', 'SS'], LT: ['RT', 'LG'], RT: ['LT', 'RG'], LG: ['RG', 'C'], RG: ['LG', 'C'], C: ['LG', 'RG'], WR: ['TE', 'HB'], TE: ['WR'], HB: ['FB'] }
function lineup(roster: Player[], slots: Slot[]): Starter[] {
  const out: Starter[] = []
  const used = new Set<number>()
  for (const s of slots) {
    const at = roster.filter(p => p.pos === s.pos).sort((a, b) => b.ovr - a.ovr)
    if (s.pos === 'FB' && !at.length) continue
    for (let i = 0; i < s.n; i++) if (at[i]) { out.push({ pos: s.pos, player: at[i], core: !!s.core }); used.add(at[i].id) } else out.push({ pos: s.pos, player: null, core: !!s.core })
  }
  for (const st of out) {
    if (st.player) continue
    const sub = roster.filter(p => (FILL[st.pos] ?? []).includes(p.pos) && !used.has(p.id)).sort((a, b) => b.ovr - a.ovr)[0]
    if (sub) { st.player = sub; used.add(sub.id) }
  }
  return out
}
const allSlots = [...OFFENSE, ...DEFENSE, ...SPECIAL]

/** Each team's starter average per position group, then this team's number and rank. */
function groupStrength(players: Player[], teams: Team[], team: string) {
  const byTeam = new Map<string, Player[]>()
  for (const p of players) if (p.team) (byTeam.get(p.team) ?? byTeam.set(p.team, []).get(p.team)!).push(p)
  const avg = (roster: Player[]) => {
    const st = lineup(roster, allSlots).filter(s => s.core && s.player)
    return Object.fromEntries(Object.entries(POS_GROUPS).map(([g, poss]) => {
      const xs = st.filter(s => poss.includes(s.pos)).map(s => s.player!.ovr)
      return [g, xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0]
    }))
  }
  const all = teams.map(t => ({ t: t.name, g: avg(byTeam.get(t.name) ?? []) }))
  const mine = all.find(x => x.t === team)?.g ?? {}
  return Object.keys(POS_GROUPS).map(g => {
    const vals = all.map(x => x.g[g]), v = mine[g] ?? 0
    const lg = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length)
    const best = (byTeam.get(team) ?? []).filter(p => POS_GROUPS[g].includes(p.pos)).sort((a, b) => b.ovr - a.ovr)[0]
    return { g, v, lg, rank: 1 + vals.filter(x => x > v).length, best }
  })
}

const rankTone = (r: number | null) => (!r ? 'var(--muted)' : r <= 8 ? 'var(--good)' : r >= 25 ? 'var(--bad)' : 'var(--ink-2)')
const spreadStr = (sp: number) => (sp > 0 ? `−${Math.round(sp * 2) / 2}` : sp < 0 ? `+${Math.round(-sp * 2) / 2}` : 'PK')

function Kpi({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return <div className="kpi"><div className="label">{label}</div><div className="v">{value}</div>{sub && <div className="d">{sub}</div>}</div>
}

function Form({ last5 }: { last5: string[] }) {
  if (!last5.length) return null
  return <span className="form-pips">{last5.map((r, i) => <i key={i} className={r === 'W' ? 'w' : r === 'L' ? 'l' : 't'} title={r}>{r}</i>)}</span>
}

export default function TeamPage() {
  const { slug: s } = useParams()
  const [sp, setSp] = useSearchParams()
  const { season } = useSeason()
  const { league, recs } = useLeague()
  const team = league.teams.find(t => slug(t.name) === s)
  const f = useFiles<{ power: PowerRow[]; odds: OddsNow | null; hist: OddsWeek[] | null; players: Player[]; stats: Stats; logs: Logs; drives: DrivesFile | null; value: ValueRow[] | null; style: TeamStyleFile | null }>({
    power: sf(season, 'power'), odds: sf(season, 'odds'), hist: sf(season, 'odds_history'), players: sf(season, 'players'),
    stats: sf(season, 'stats'), logs: sf(season, 'gamelogs'), drives: sf(season, 'drives'), value: sf(season, 'value'),
    style: sf(season, 'teams'),
  })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  // Before a season's first game, the analytics panels show last season instead.
  const preRec = team ? recs.get(team.name) : undefined
  const prevSeason = preRec && preRec.gp === 0 && season > 0 ? season - 1 : null
  const pf = useFiles<{ league: League | null; logs: Logs | null; players: Player[] | null; drives: DrivesFile | null; power: PowerRow[] | null; style: TeamStyleFile | null }>(
    prevSeason === null ? { league: null, logs: null, players: null, drives: null, power: null, style: null } : {
      league: sf(prevSeason, 'league'), logs: sf(prevSeason, 'gamelogs'), players: sf(prevSeason, 'players'),
      drives: sf(prevSeason, 'drives'), power: sf(prevSeason, 'power'), style: sf(prevSeason, 'teams'),
    })
  const prev = useMemo(() => {
    if (prevSeason === null || !pf?.league || !team) return null
    const recs2 = records(pf.league)
    const t2 = pf.league.teams.find(t => t.name === team.name)
    const r2 = recs2.get(team.name)
    if (!t2 || !r2 || !r2.gp) return null
    return { year: pf.league.year, league: pf.league, team: t2, rec: r2, recs: recs2, drives: pf.drives, power: pf.power ?? [], style: pf.style,
      identity: pf.logs && pf.players ? buildIdentity(pf.logs, pf.players, pf.drives, pf.league.teams.map(t => t.name)) : null }
  }, [pf, prevSeason, team])
  const identity = useMemo(() => (f?.logs && f.players ? buildIdentity(f.logs, f.players, f.drives, league.teams.map(t => t.name)) : null), [f, league.teams])
  const strength = useMemo(() => (team && f?.players ? groupStrength(f.players, league.teams, team.name) : []), [f, team, league.teams])

  // Team totals per week, added up from the players' game logs.
  const weekly = useMemo(() => {
    const out = new Map<number, Record<string, number>>()
    if (!f?.logs || !team) return out
    const add = (kind: string, map: Record<string, string>) => {
      const t = f.logs[kind]
      if (!t) return
      const ci = Object.fromEntries(t.cols.map((c, i) => [c, i]))
      for (const r of t.rows) {
        if (r[ci.team] !== team.name) continue
        const w = r[ci.week] as number
        if (!out.has(w)) out.set(w, {})
        const o = out.get(w)!
        for (const [col, name] of Object.entries(map)) o[name] = (o[name] ?? 0) + Number(r[ci[col]] ?? 0)
      }
    }
    add('passing', { yds: 'passYds', td: 'passTd', int: 'ints', sk: 'sacked' })
    add('rushing', { yds: 'rushYds', td: 'rushTd', fum: 'fum' })
    return out
  }, [f, team])

  if (!team) return <div className="empty">No team called “{s}”.</div>
  if (!f) return <Loading />

  const rec = recs.get(team.name)!
  const played = rec.gp > 0
  const tab: TabKey = (['overview', 'season', 'roster', 'advanced'] as const).find(t => t === sp.get('tab') && (t !== 'advanced' || played || !!prev)) ?? 'overview'
  const setTab = (t: TabKey) => setSp(t === 'overview' ? {} : { tab: t }, { replace: true })

  const powerWeeks = [...new Set((f.power ?? []).map(r => r.week))].sort((a, b) => a - b)
  const myPower = powerWeeks.map(w => f.power.find(r => r.week === w && r.team === team.name) ?? null)
  const nowPower = myPower.at(-1)
  const live = f.odds && !f.odds.done ? f.odds.teams[team.name] : null
  const hist = f.hist ?? []
  const div = divisions(league.teams).find(([d]) => d === team.div)?.[1] ?? []
  const divOrder = standingsOrder(div, recs)
  const divPlace = divOrder.findIndex(t => t.name === team.name) + 1
  const roster = (f.players ?? []).filter(p => p.team === team.name)
  const mine = (pl: Player | undefined, id: number) => (pl?.team ?? null) === team.name || lines.get(id)?.passing?.team === team.name
  const gp = rec.gp || 1
  const ovrRank = 1 + league.teams.filter(t => t.ovr > team.ovr).length
  const sched = [...rec.games, ...rec.upcoming.map(g => ({ upcoming: g }))]
  const next = rec.upcoming[0]
  const lastGame = rec.games.at(-1)

  // ---------- HERO ----------
  const nextBox = next ? (() => {
    const home = next.home === team.name, opp = home ? next.away : next.home
    const wp = next.line ? (home ? next.line.hwp : 1 - next.line.hwp) : null
    const spr = next.line ? (home ? next.line.spread : -next.line.spread) : null
    return (
      <div className="th-next">
        <div className="label">Next up · {next.label}</div>
        <Link to={`/teams/${slug(opp)}`} className="th-opp"><span className="muted">{home ? 'vs' : 'at'}</span><Logo team={opp} size={34} /><b>{opp}</b></Link>
        <div className="d">{wp !== null ? `${pct(wp)} to win` : 'No line yet'}{spr !== null ? ` · ${spreadStr(spr)}` : ''}</div>
      </div>
    )
  })() : lastGame ? (
    <div className="th-next">
      <div className="label">Last game · {lastGame.label}</div>
      <Link to={`/games/${lastGame.id}`} className="th-opp"><span className="muted">{lastGame.home ? 'vs' : 'at'}</span><Logo team={lastGame.opp} size={34} /><b>{lastGame.opp}</b></Link>
      <div className="d"><b>{lastGame.res} {lastGame.pf}–{lastGame.pa}</b></div>
    </div>
  ) : null

  const hero = (
    <section className="hero team-hero th fade-in" style={{ background: `linear-gradient(120deg, ${team.color} 0%, ${team.color} 35%, ${team.color2} 100%)` }}>
      <img className="big-logo" src={`/${team.logo}`} alt="" />
      <div className="th-top">
        <div className="th-id">
          <Logo team={team.name} size={78} />
          <div style={{ minWidth: 0 }}>
            <div className="label">{team.div} · {team.owner ? `Owner ${team.owner}` : 'CPU team'}</div>
            <h1 className="display">{team.city} {team.name}</h1>
            <div className="th-line">
              <b>{recStr(rec)}</b><span>{ordinal(divPlace)} in the {team.div}</span>
              {played && rec.streak && rec.streak !== '-' && <span>Streak {rec.streak}</span>}
              <Form last5={rec.last5} />
            </div>
          </div>
        </div>
        {nextBox}
      </div>
      <div className="th-kpis">
        <Kpi label="Power rank" value={`#${nowPower?.rank ?? '—'}`} sub={nowPower ? `${signed(nowPower.power)} pts vs avg` : ''} />
        <Kpi label="Playoff odds" value={live ? pct(live.po, live.lock.playoffs) : f.odds?.done ? (team.seed && team.seed <= 7 ? `#${team.seed} seed` : 'Missed') : '—'} sub={live ? `${pct(live.sb)} to win it all` : 'Season over'} />
        {played
          ? <Kpi label="Points / game" value={(rec.pf / gp).toFixed(1)} sub={`${(rec.pa / gp).toFixed(1)} allowed · ${signed((rec.pf - rec.pa) / gp)}`} />
          : <Kpi label="Projected wins" value={live ? live.wins.toFixed(1) : '—'} sub={live ? `${pct(live.div, live.lock.division)} to win the division` : ''} />}
        <Kpi label="Team OVR" value={team.ovr} sub={`${ordinal(ovrRank)} of ${league.teams.length}`} />
        <Kpi label="Turnovers" value={signed(team.toDiff ?? 0, 0)} sub="takeaways − giveaways" />
        <Kpi label="Cap room" value={money(team.capAvail)} sub={`${money(team.capSpent)} spent`} />
      </div>
    </section>
  )

  const tabs: { v: TabKey; label: string }[] = [{ v: 'overview', label: 'Overview' }, { v: 'season', label: 'Season' }, { v: 'roster', label: `Roster · ${roster.length}` }]
  if (played || prev) tabs.push({ v: 'advanced', label: played ? 'Advanced' : `Advanced · ${prev!.year}` })

  return (
    <div>
      {hero}
      <div className="team-tabs">
        <Tabs value={tab} onChange={setTab} options={tabs} />
        <span className="muted rivals">Rivals {div.filter(t => t.name !== team.name).map(t => <Link key={t.name} to={`/teams/${slug(t.name)}${tab === 'overview' ? '' : `?tab=${tab}`}`}><Logo team={t.name} size={22} /></Link>)}</span>
      </div>

      {tab === 'overview' && (
        <div className="tp-stack">
          {played && <TeamSnapshot team={team} teams={league.teams} rec={rec} recs={recs} live={live} next={next} drives={f.drives}
            seed={f.odds?.done ? (team.seed && team.seed <= 7 ? `#${team.seed} seed` : 'Missed playoffs') : null} />}
          {!played && prev && <TeamSnapshot team={prev.team} teams={prev.league.teams} rec={prev.rec} recs={prev.recs} live={live} next={next} drives={prev.drives} seed={null} label={String(prev.year)} />}
          <SeasonStrip team={team} rec={rec} sched={sched} />
          <div className="grid g3 tp-row">
            <DivisionCard team={team} divOrder={divOrder} recs={recs} odds={f.odds} />
            {live ? <Outlook live={live} color={team.bright} /> : <PowerTrend weeks={powerWeeks} rows={myPower} color={team.bright} name={team.name} />}
            <LeadersCard lines={lines} players={players} roster={roster} mine={mine} />
          </div>
          <div className="grid g2 tp-row">
            <StrengthCard rows={strength} color={team.bright} />
            {played ? <RanksCard team={team} teams={league.teams} recs={recs} /> : <CapCard team={team} roster={roster} />}
          </div>
          <LineupCard roster={roster} />
        </div>
      )}

      {tab === 'season' && (
        <div className="tp-stack">
          {played && <TeamPerformance team={team} rec={rec} recs={recs} drives={f.drives} />}
          {!played && prev && <TeamPerformance team={prev.team} rec={prev.rec} recs={prev.recs} drives={prev.drives} title={`${prev.year} performance`} />}
          <div className="grid g3 tp-row">
            {played && <SplitsCard rec={rec} />}
            {myPower.filter(Boolean).length > 1 && <PowerTrend weeks={powerWeeks} rows={myPower} color={team.bright} name={team.name} />}
            {hist.length > 1 && (
              <Card title="Playoff odds by week">
                <LineChart height={200} x={hist.map(h => (h.week === 0 ? 'PRE' : `W${h.week}`))} yDomain={[0, 1]} yTicks={[0, 0.5, 1]} yFmt={v => `${Math.round(v * 100)}%`} tipFmt={v => pct(v)} area
                  series={[{ id: team.name, label: 'Make playoffs', color: team.bright, values: hist.map(h => h.teams[team.name]?.po ?? null) },
                    { id: 'div', label: 'Win division', color: 'var(--s4)', values: hist.map(h => h.teams[team.name]?.div ?? null) }]} />
                <div className="legend"><span className="item"><span className="sw" style={{ background: team.bright }} />Make playoffs</span><span className="item"><span className="sw" style={{ background: 'var(--s4)' }} />Win division</span></div>
              </Card>
            )}
          </div>
          <ScheduleCard team={team} sched={sched} />
        </div>
      )}

      {tab === 'roster' && (
        <div className="tp-stack">
          <div className="grid g3 tp-row">
            <ProfileCard roster={roster} />
            <CapCard team={team} roster={roster} />
            <StrengthCard rows={strength} color={team.bright} compact />
          </div>
          <RosterCard roster={roster} lines={lines} />
        </div>
      )}

      {tab === 'advanced' && played && (
        <div className="tp-stack">
          {identity && <TeamIdentity team={team} id={identity} teams={league.teams} />}
          <TeamAdvanced team={team} teams={league.teams} power={f.power ?? []} style={f.style} drives={f.drives} recs={recs} />
          <DrivesCard team={team} teams={league.teams} drives={f.drives} />
          <div className="grid g2 tp-row">
            <CarryCard team={team} value={f.value} players={players} />
            <OffenseByWeek weekly={weekly} />
          </div>
        </div>
      )}
      {tab === 'advanced' && !played && prev && (
        <div className="tp-stack">
          <div className="callout">No games yet this season, so this is the {prev.year} {team.name}: last season’s identity, ratings and drives.</div>
          {prev.identity && <TeamIdentity team={prev.team} id={prev.identity} teams={prev.league.teams} title={`Team identity · ${prev.year}`} />}
          <TeamAdvanced team={prev.team} teams={prev.league.teams} power={prev.power} style={prev.style} drives={prev.drives} recs={prev.recs} />
          <DrivesCard team={prev.team} teams={prev.league.teams} drives={prev.drives} />
        </div>
      )}
    </div>
  )
}

// ---------- OVERVIEW ----------
type SchedItem = TeamRecord['games'][number] | { upcoming: TeamRecord['upcoming'][number] }

function SeasonStrip({ team, rec, sched }: { team: Team; rec: TeamRecord; sched: SchedItem[] }) {
  if (!sched.length) return null
  const played = rec.games.length
  const sub = played
    ? `${rec.pf} scored · ${rec.pa} allowed · ${signed(rec.pf - rec.pa, 0)} · home ${splitStr(rec.home)} · away ${splitStr(rec.away)}`
    : 'Every game, with our pregame win chance and line'
  return (
    <Card title="The season" sub={sub}>
      <div className="gstrip">
        {sched.map(x => {
          if ('upcoming' in x) {
            const g = x.upcoming, home = g.home === team.name, opp = home ? g.away : g.home
            const wp = g.line ? (home ? g.line.hwp : 1 - g.line.hwp) : null
            const spr = g.line ? (home ? g.line.spread : -g.line.spread) : null
            const tone = wp === null ? undefined : wp >= 0.6 ? 'fav' : wp <= 0.4 ? 'dog' : undefined
            return (
              <Link key={g.id} to={`/teams/${slug(opp)}`} className={`gtile up ${tone ?? ''}`} title={`${g.label} · ${home ? 'vs' : 'at'} ${opp}`}>
                <span className="wk">{g.playoff ? g.label.slice(0, 3) : `W${g.week}`}</span>
                <span className="opp"><small>{home ? 'vs' : '@'}</small><Logo team={opp} size={24} /></span>
                <b>{wp !== null ? pct(wp) : '—'}</b>
                <small>{spr !== null ? spreadStr(spr) : ''}</small>
              </Link>
            )
          }
          const g = x
          return (
            <Link key={g.id} to={`/games/${g.id}`} className={`gtile ${g.res === 'W' ? 'w' : g.res === 'L' ? 'l' : 't'}`} title={`${g.label} · ${g.home ? 'vs' : 'at'} ${g.opp}`}>
              <span className="wk">{g.playoff ? g.label.slice(0, 3) : `W${g.week}`}</span>
              <span className="opp"><small>{g.home ? 'vs' : '@'}</small><Logo team={g.opp} size={24} /></span>
              <b>{g.res} {g.pf}–{g.pa}</b>
              <small>{g.status !== 'final' ? (g.status === 'simmed' ? 'simmed' : 'force win') : g.winProb !== undefined ? `${pct(g.winProb)} pre` : ''}</small>
            </Link>
          )
        })}
      </div>
    </Card>
  )
}

function DivisionCard({ team, divOrder, recs, odds }: { team: Team; divOrder: Team[]; recs: Map<string, TeamRecord>; odds: OddsNow | null }) {
  const live = odds && !odds.done
  return (
    <Card title={`${team.div}`} sub="Division race" flush>
      <table className="t tight">
        <thead><tr><th>Team</th><th className="r">W-L</th><th className="r">Div</th><th className="r">Diff</th>{live && <th className="r">Div %</th>}</tr></thead>
        <tbody>
          {divOrder.map(t => {
            const r = recs.get(t.name)!
            const o = live ? odds!.teams[t.name] : null
            return (
              <tr key={t.name} className={t.name === team.name ? 'me' : undefined}>
                <td><TeamTag team={t} size={20} /></td><td className="r strong">{recStr(r)}</td><td className="r">{splitStr(r.div)}</td>
                <td className="r" style={{ color: r.pf - r.pa > 0 ? 'var(--good)' : r.pf - r.pa < 0 ? 'var(--bad)' : undefined }}>{r.gp ? signed(r.pf - r.pa, 0) : '—'}</td>
                {o && <td className="r"><Odds p={o.div} lock={o.lock.division} /></td>}
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="h2h">
        <div className="label">Head to head</div>
        {divOrder.filter(t => t.name !== team.name).map(t => {
          const r = recs.get(team.name)!
          const gs = r.games.filter(g => g.opp === t.name)
          const up = r.upcoming.filter(g => g.home === t.name || g.away === t.name)
          return (
            <div key={t.name} className="h2h-row">
              <TeamTag team={t} size={18} abbr />
              <span className="h2h-games">
                {gs.map(g => <Link key={g.id} to={`/games/${g.id}`} className={`h2h-g ${g.res === 'W' ? 'w' : g.res === 'L' ? 'l' : ''}`}>{g.res} {g.pf}–{g.pa}</Link>)}
                {up.map(g => <span key={g.id} className="h2h-g up">{g.label}</span>)}
                {!gs.length && !up.length && <span className="muted">—</span>}
              </span>
            </div>
          )
        })}
      </div>
    </Card>
  )
}

function Outlook({ live, color }: { live: NonNullable<OddsNow['teams'][string]>; color: string }) {
  const dist = Object.entries(live.winDist ?? {}).map(([w, p]) => ({ w: Number(w), p })).sort((a, b) => a.w - b.w)
  const top = dist.reduce((a, b) => (b.p > a.p ? b : a), { w: 0, p: 0 })
  return (
    <Card title="Outlook" sub={`${live.wins.toFixed(1)} projected wins · most likely ${top.w}`}>
      <div className="mini-stats">
        <div><div className="label">Playoffs</div><b>{pct(live.po, live.lock.playoffs)}</b></div>
        <div><div className="label">Division</div><b>{pct(live.div, live.lock.division)}</b></div>
        <div><div className="label">Bye</div><b>{pct(live.bye)}</b></div>
        <div><div className="label">Conf</div><b>{pct(live.conf)}</b></div>
        <div><div className="label">Title</div><b>{pct(live.sb)}</b></div>
      </div>
      {dist.length > 1 && (
        <Columns height={168} yFmt={v => `${Math.round(v * 100)}%`}
          cols={dist.map(d => ({ key: String(d.w), label: String(d.w), value: d.p, color: d.w === top.w ? color : 'var(--axis)' }))}
          tip={c => <><div className="tip-title">{c.key} wins</div><TipRow label="Chance" value={pct(c.value)} bold /></>} />
      )}
    </Card>
  )
}

function PowerTrend({ weeks, rows, color, name }: { weeks: number[]; rows: (PowerRow | null)[]; color: string; name: string }) {
  if (rows.filter(Boolean).length < 2) return <Card title="Power rank"><div className="empty">Not enough weeks yet.</div></Card>
  return (
    <Card title="Power rank by week" sub={`Now #${rows.at(-1)?.rank ?? '—'} · best #${Math.min(...rows.filter(Boolean).map(r => r!.rank))}`}>
      <LineChart height={200} x={weeks.map(w => (w === 0 ? 'PRE' : `W${w}`))} invert yDomain={[1, 32]} yTicks={[1, 8, 16, 24, 32]} yFmt={v => `#${v}`}
        series={[{ id: name, label: name, color, values: rows.map(r => r?.rank ?? null) }]} curve="monotone" />
    </Card>
  )
}

function LeadersCard({ lines, players, roster, mine }: { lines: ReturnType<typeof seasonLines>; players: Map<number, Player>; roster: Player[]; mine: (p: Player | undefined, id: number) => boolean }) {
  const cats: [string, string][] = [['passYds', 'Passing'], ['rushYds', 'Rushing'], ['recYds', 'Receiving'], ['tkl', 'Tackles'], ['sacks', 'Sacks'], ['ints', 'Picks']]
  const rows = cats.map(([k, short]) => ({ cat: CAT[k], short, top: leaders(lines, players, CAT[k], 1, mine)[0] })).filter(r => r.top)
  if (!rows.length) {
    const best = [...roster].sort((a, b) => b.ovr - a.ovr).slice(0, 7)
    return (
      <Card title="Best players" sub="Top of the roster by OVR">
        {best.map(p => (
          <div className="mini-row" key={p.id}>
            <PlayerTag player={p} size={28} sub={`${p.pos} · ${p.age} yrs${p.yrs === 0 ? ' · rookie' : ''}`} />
            <DevPill dev={p.dev} /><span className="v">{p.ovr}</span>
          </div>
        ))}
      </Card>
    )
  }
  return (
    <Card title="Team leaders">
      {rows.map(({ cat, short, top }) => (
        <div className="mini-row" key={cat.label}>
          <span className="cat label">{short}</span>
          <PlayerTag player={top!.player} size={26} sub={statLine(top!.player, top!.line)} />
          <span className="v">{fmtCat(cat, top!.value)}</span>
        </div>
      ))}
    </Card>
  )
}

function StrengthCard({ rows, compact }: { rows: ReturnType<typeof groupStrength>; color?: string; compact?: boolean }) {
  const lo = 55, hi = 95
  const x = (v: number) => `${Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * 100}%`
  return (
    <Card className={compact ? 'str-compact' : ''} title="Position strength" sub={compact ? 'Starter OVR · league rank' : 'Average OVR of the projected starters · tick = league average'}>
      <div className="strength">
        {rows.map(r => (
          <div className="str-row" key={r.g} title={`${GROUP_NAME[r.g]}: ${r.v.toFixed(1)} vs league ${r.lg.toFixed(1)}`}>
            <span className="ink2">{compact ? r.g : GROUP_NAME[r.g]}</span>
            <div className="pbar"><i style={{ width: x(r.v), background: r.rank <= 8 ? 'var(--good)' : r.rank >= 25 ? 'var(--bad)' : 'var(--ink-2)' }} /><b style={{ left: x(r.lg) }} /></div>
            <b className="num">{r.v ? r.v.toFixed(0) : '—'}</b>
            <span className="num rk" style={{ color: rankTone(r.v ? r.rank : null) }}>{r.v ? ordinal(r.rank) : ''}</span>
            {!compact && <span className="best">{r.best ? <Link to={`/players/${r.best.id}`}>{r.best.last || r.best.name} <small className="muted">{r.best.ovr}</small></Link> : ''}</span>}
          </div>
        ))}
      </div>
    </Card>
  )
}

function RanksCard({ team, teams, recs }: { team: Team; teams: Team[]; recs: Map<string, TeamRecord> }) {
  const per = (t: Team, k: 'pf' | 'pa') => { const r = recs.get(t.name)!; return r.gp ? r[k] / r.gp : 0 }
  const rk = (get: (t: Team) => number, low = false) => {
    const v = get(team)
    return 1 + teams.filter(t => (low ? get(t) < v : get(t) > v)).length
  }
  const rows: [string, number, string][] = [
    ['Scoring offense', rk(t => per(t, 'pf')), `${per(team, 'pf').toFixed(1)} ppg`],
    ['Total offense', team.offYdsRank, team.offYds ? `${Math.round(team.offYds)} yds` : ''],
    ['Passing', team.offPassRank, team.offPass ? `${Math.round(team.offPass)} yds` : ''],
    ['Rushing', team.offRushRank, team.offRush ? `${Math.round(team.offRush)} yds` : ''],
    ['Scoring defense', rk(t => per(t, 'pa'), true), `${per(team, 'pa').toFixed(1)} ppg`],
    ['Total defense', team.defYdsRank, team.defYds ? `${Math.round(team.defYds)} yds` : ''],
    ['Pass defense', team.defPassRank, team.defPass ? `${Math.round(team.defPass)} yds` : ''],
    ['Run defense', team.defRushRank, team.defRush ? `${Math.round(team.defRush)} yds` : ''],
    ['Turnover margin', rk(t => t.toDiff ?? 0), signed(team.toDiff ?? 0, 0)],
  ]
  return (
    <Card title="League ranks" sub="Of 32 · yardage is the season total">
      <div className="strength">
        {rows.map(([label, r, v]) => (
          <div className="str-row ranks" key={label}>
            <span className="ink2">{label}</span>
            <Meter value={r ? 33 - r : 0} max={32} color={rankTone(r)} />
            <b className="num" style={{ color: rankTone(r) }}>{r ? ordinal(r) : '—'}</b>
            <span className="num muted">{v}</span>
          </div>
        ))}
      </div>
    </Card>
  )
}

function LineupCard({ roster }: { roster: Player[] }) {
  const unit = (title: string, slots: Slot[]) => {
    const st = lineup(roster, slots)
    const avg = st.filter(s => s.player).reduce((a, s) => a + s.player!.ovr, 0) / Math.max(1, st.filter(s => s.player).length)
    return (
      <div className="lu-unit">
        <div className="lu-head"><span className="label">{title}</span><span className="muted num">avg {avg.toFixed(1)}</span></div>
        {st.map((s, i) => (
          <div key={`${s.pos}${i}`} className="lu-row">
            <span className="pos">{s.pos}</span>
            {s.player ? <>
              <Link to={`/players/${s.player.id}`} className="nm">{s.player.name}{s.player.pos !== s.pos && <small className="muted"> ({s.player.pos})</small>}{s.player.injury ? <span className="inj" title={`${s.player.injury}${s.player.injuryWeeks ? ` · ${s.player.injuryWeeks} wk` : ''}`}>+</span> : null}</Link>
              <span className="dev-slot"><DevPill dev={s.player.dev} /></span>
              <span className="age muted num">{s.player.age}</span>
              <b className="ovr num">{s.player.ovr}</b>
            </> : <span className="muted">Empty</span>}
          </div>
        ))}
      </div>
    )
  }
  const starters = new Set([...lineup(roster, OFFENSE), ...lineup(roster, DEFENSE), ...lineup(roster, SPECIAL)].flatMap(s => (s.player ? [s.player.id] : [])))
  const bench = roster.filter(p => !starters.has(p.id)).sort((a, b) => b.ovr - a.ovr).slice(0, 9)
  return (
    <Card title="Projected lineup" sub="Best OVR at each spot · age · + injured">
      <div className="lineup">
        {unit('Offense', OFFENSE)}
        {unit('Defense', DEFENSE)}
        <div>
          {unit('Special teams', SPECIAL)}
          <div className="lu-unit" style={{ marginTop: 14 }}>
            <div className="lu-head"><span className="label">Best of the bench</span><span className="muted num">{roster.length - starters.size} reserves</span></div>
            {bench.map(p => (
              <div key={p.id} className="lu-row">
                <span className="pos">{p.pos}</span>
                <Link to={`/players/${p.id}`} className="nm">{p.name}{p.injury ? <span className="inj" title={p.injury}>+</span> : null}</Link>
                <span className="dev-slot"><DevPill dev={p.dev} /></span>
                <span className="age muted num">{p.age}</span>
                <b className="ovr num">{p.ovr}</b>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  )
}

// ---------- SEASON ----------
function SplitsCard({ rec }: { rec: TeamRecord }) {
  const close = rec.games.filter(g => Math.abs(g.pf - g.pa) <= 8)
  const fav = rec.games.filter(g => g.winProb !== undefined && g.winProb >= 0.5)
  const dog = rec.games.filter(g => g.winProb !== undefined && g.winProb < 0.5)
  const wl = (gs: typeof rec.games) => `${gs.filter(g => g.res === 'W').length}-${gs.filter(g => g.res === 'L').length}`
  const items: [string, string][] = [
    ['Home', splitStr(rec.home)], ['Away', splitStr(rec.away)], ['Division', splitStr(rec.div)], ['Conference', splitStr(rec.conf)],
    ['One-score', wl(close)], ['As favorite', wl(fav)], ['As underdog', wl(dog)],
    ['Best win', (() => { const g = [...rec.games].filter(g => g.res === 'W').sort((a, b) => (a.winProb ?? 1) - (b.winProb ?? 1))[0]; return g ? `${g.opp} ${g.pf}–${g.pa}` : '—' })()],
  ]
  return (
    <Card title="Splits">
      <div className="splits">
        {items.map(([k, v]) => <div key={k}><div className="label">{k}</div><b>{v}</b></div>)}
      </div>
    </Card>
  )
}

function ScheduleCard({ team, sched }: { team: Team; sched: SchedItem[] }) {
  return (
    <Card title="Schedule" flush>
      <div className="table-wrap">
        <table className="t">
          <thead><tr><th>Week</th><th>Opponent</th><th>Result</th><th className="r">Score</th><th className="r">Pregame</th><th className="r">Line</th></tr></thead>
          <tbody>
            {sched.map(x => {
              if ('upcoming' in x) {
                const g = x.upcoming
                const home = g.home === team.name
                const opp = home ? g.away : g.home
                const wp = g.line ? (home ? g.line.hwp : 1 - g.line.hwp) : null
                const spr = g.line ? (home ? g.line.spread : -g.line.spread) : null
                return (
                  <tr key={g.id}><td>{g.label}</td><td><span className="muted" style={{ marginRight: 6 }}>{home ? 'vs' : 'at'}</span><TeamTag team={opp} /></td>
                    <td className="muted">Upcoming</td><td className="r muted">{g.line ? `${Math.round(home ? g.line.hp : g.line.ap)}–${Math.round(home ? g.line.ap : g.line.hp)} proj` : ''}</td>
                    <td className="r">{wp !== null ? pct(wp) : '—'}</td><td className="r">{spr === null ? '—' : spreadStr(spr)}</td></tr>
                )
              }
              return (
                <tr key={x.id}><td><Link to={`/games/${x.id}`}>{x.label}</Link></td><td><span className="muted" style={{ marginRight: 6 }}>{x.home ? 'vs' : 'at'}</span><TeamTag team={x.opp} /></td>
                  <td><span className={`pill ${x.res === 'W' ? 'in' : x.res === 'L' ? 'out' : ''}`}>{x.res}</span>{x.status !== 'final' && <small className="muted" style={{ marginLeft: 6 }}>{x.status === 'simmed' ? 'simmed' : 'force win'}</small>}</td>
                  <td className="r strong"><Link to={`/games/${x.id}`}>{x.pf}–{x.pa}</Link></td>
                  <td className="r">{x.winProb !== undefined ? pct(x.winProb) : '—'}</td>
                  <td className="r">{x.spreadFor === undefined ? '—' : spreadStr(x.spreadFor)}</td></tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

// ---------- ROSTER ----------
function ProfileCard({ roster }: { roster: Player[] }) {
  const n = roster.length || 1
  const age = roster.reduce((a, p) => a + p.age, 0) / n
  const ovr = roster.reduce((a, p) => a + p.ovr, 0) / n
  const dev = (d: string) => roster.filter(p => p.dev === d).length
  const hurt = roster.filter(p => p.injury).sort((a, b) => b.ovr - a.ovr)
  const rookies = roster.filter(p => p.yrs === 0).length
  const expiring = roster.filter(p => p.left === 0 || p.left === 1).length
  return (
    <Card title="Roster profile">
      <div className="mini-stats three">
        <div><div className="label">Avg OVR</div><b>{ovr.toFixed(1)}</b></div>
        <div><div className="label">Avg age</div><b>{age.toFixed(1)}</b></div>
        <div><div className="label">Rookies</div><b>{rookies}</b></div>
        <div><div className="label">X-Factor</div><b>{dev('X-Factor')}</b></div>
        <div><div className="label">Superstar</div><b>{dev('Superstar')}</b></div>
        <div><div className="label">Star</div><b>{dev('Star')}</b></div>
      </div>
      <div className="label" style={{ margin: '12px 0 4px' }}>Injuries</div>
      {hurt.length ? hurt.slice(0, 4).map(p => (
        <div className="mini-row" key={p.id}><PlayerTag player={p} size={24} sub={`${p.pos} · ${p.injury}${p.injuryWeeks ? ` · ${p.injuryWeeks} wk` : ''}`} /><span className="v">{p.ovr}</span></div>
      )) : <div className="muted" style={{ fontSize: 13 }}>Nobody hurt.</div>}
      <div className="label" style={{ margin: '12px 0 4px' }}>Deals ending soon · {expiring}</div>
      {roster.filter(p => p.left === 0 || p.left === 1).sort((a, b) => b.ovr - a.ovr).slice(0, 4).map(p => (
        <div className="mini-row" key={p.id}><PlayerTag player={p} size={24} sub={`${p.pos} · ${p.age} yrs · ${money(p.capHit)} cap hit`} /><span className="v">{p.ovr}</span></div>
      ))}
    </Card>
  )
}

function CapCard({ team, roster }: { team: Team; roster: Player[] }) {
  const total = team.capRoom || 1
  const top = [...roster].filter(p => p.capHit).sort((a, b) => (b.capHit ?? 0) - (a.capHit ?? 0)).slice(0, 5)
  return (
    <Card title="Cap sheet" sub={`${money(team.capSpent)} of ${money(team.capRoom)} spent`}>
      <div className="cap-bar"><i style={{ width: `${Math.min(100, (team.capSpent / total) * 100)}%` }} /></div>
      <div className="cap-legend"><span><b>{money(team.capAvail)}</b> room</span><span className="muted">{Math.round((team.capSpent / total) * 100)}% used</span></div>
      <div className="label" style={{ margin: '12px 0 2px' }}>Biggest cap hits</div>
      {top.map(p => (
        <div className="mini-row" key={p.id}>
          <PlayerTag player={p} size={24} sub={`${p.pos} · ${p.left ?? '—'} yr${p.left === 1 ? '' : 's'} left`} />
          <span className="v sm">{money(p.capHit)}</span>
        </div>
      ))}
    </Card>
  )
}

function RosterCard({ roster, lines }: { roster: Player[]; lines: ReturnType<typeof seasonLines> }) {
  const [sp, setSp] = useSearchParams()
  const pos = sp.get('pos') ?? 'All'
  const setPos = (p: string) => { const n = new URLSearchParams(sp); if (p === 'All') n.delete('pos'); else n.set('pos', p); setSp(n, { replace: true }) }
  const shown = pos === 'All' ? roster : roster.filter(p => (POS_GROUPS[pos] ?? []).includes(p.pos))
  return (
    <Card title="Roster" sub={`${shown.length} players`} right={<Tabs value={pos} onChange={setPos} options={['All', ...Object.keys(POS_GROUPS)].map(p => ({ v: p, label: p }))} />} flush>
      <SortTable rows={shown} rowKey={p => p.id} initial="ovr" limit={60} cols={[
        { key: 'name', label: 'Player', value: p => p.name, desc: false, render: p => <PlayerTag player={p} size={28} sub={`#${p.num ?? ''} · ${p.pos}${p.injury ? ` · ${p.injury}` : ''}`} /> },
        { key: 'pos', label: 'Pos', value: p => p.pos, desc: false },
        { key: 'ovr', label: 'OVR', align: 'r', strong: true, value: p => p.ovr },
        { key: 'dev', label: 'Dev', value: p => ['Normal', 'Star', 'Superstar', 'X-Factor'].indexOf(p.dev), render: p => <DevPill dev={p.dev} /> },
        { key: 'age', label: 'Age', align: 'r', value: p => p.age },
        { key: 'yrs', label: 'Exp', align: 'r', value: p => p.yrs, render: p => (p.yrs === 0 ? <span className="pill gold">Rookie</span> : p.yrs) },
        { key: 'sal', label: 'Contract', align: 'r', value: p => p.salary ?? 0, render: p => <span title={p.years ? `${money(p.salary)} total over ${p.years} yrs` : undefined}>{money(p.salary)}{p.years ? <small className="muted"> /{p.years}y</small> : null}</span> },
        { key: 'cap', label: 'Cap hit', align: 'r', value: p => p.capHit ?? 0, render: p => money(p.capHit) },
        { key: 'left', label: 'Left', align: 'r', value: p => p.left ?? 0 },
        { key: 'line', label: 'Season', render: p => <span className="muted" style={{ fontSize: 12.5 }}>{lines.has(p.id) ? statLine(p, lines.get(p.id)) : ''}</span> },
      ]} />
    </Card>
  )
}

// ---------- ADVANCED ----------
function DrivesCard({ team, teams, drives }: { team: Team; teams: Team[]; drives: DrivesFile | null }) {
  const rows = driveRows(drives)
  if (!rows.length) return null
  const off = aggregate(rows, 'off'), def = aggregate(rows, 'def')
  const rankOf = (m: typeof off, key: 'ppd' | 'td' | 'to' | 'score', low: boolean) => {
    const vals = teams.map(t => ({ t: t.name, v: rates(m.get(t.name))[key] })).sort((a, b) => (low ? a.v - b.v : b.v - a.v))
    return vals.findIndex(x => x.t === team.name) + 1
  }
  const o = rates(off.get(team.name)), d = rates(def.get(team.name))
  const stat = (label: string, v: string, rk: number) => (
    <div><div className="label">{label}</div><b className="num" style={{ fontSize: 20 }}>{v}</b> <small style={{ color: rankTone(rk), fontWeight: 700 }}>{ordinal(rk)}</small></div>
  )
  return (
    <Card title="Drives" sub="How possessions end, on offense and against the defense" right={<Link to="/drives" className="label">League drives →</Link>}>
      <div className="grid g2">
        <div>
          <div className="label" style={{ marginBottom: 6 }}>Offense</div>
          <OutcomeBar r={o} height={22} />
          <div className="drive-stats">
            {stat('Pts / drive', o.ppd.toFixed(2), rankOf(off, 'ppd', false))}{stat('TD %', pct(o.td), rankOf(off, 'td', false))}
            {stat('Score %', pct(o.score), rankOf(off, 'score', false))}{stat('Turnover %', pct(o.to), rankOf(off, 'to', true))}
          </div>
        </div>
        <div>
          <div className="label" style={{ marginBottom: 6 }}>Defense (what opponents did)</div>
          <OutcomeBar r={d} height={22} />
          <div className="drive-stats">
            {stat('Pts / drive', d.ppd.toFixed(2), rankOf(def, 'ppd', true))}{stat('TD %', pct(d.td), rankOf(def, 'td', true))}
            {stat('Score %', pct(d.score), rankOf(def, 'score', true))}{stat('Takeaway %', pct(d.to), rankOf(def, 'to', false))}
          </div>
        </div>
      </div>
    </Card>
  )
}

function CarryCard({ team, value, players }: { team: Team; value: ValueRow[] | null; players: Map<number, Player> }) {
  const vals = (value ?? []).filter(v => v.team === team.name).sort((a, b) => b.value - a.value).slice(0, 6)
  if (!vals.length) return null
  const max = Math.max(...vals.map(v => v.value), 1)
  return (
    <Card title="Who carries the offense" sub="Value over a replacement starter · share of the offense" right={<Link to="/mvp" className="label">MVP value →</Link>}>
      {vals.map(v => (
        <div key={v.id} className="carry-row">
          <PlayerTag player={players.get(v.id)} size={28} />
          <Meter value={Math.max(0, v.value)} max={max} color={team.bright} height={8} />
          <span className="num"><b>{v.value.toFixed(0)}</b> <small className="muted">· {(v.share * 100).toFixed(0)}%</small></span>
        </div>
      ))}
    </Card>
  )
}

function OffenseByWeek({ weekly }: { weekly: Map<number, Record<string, number>> }) {
  const weeks = [...weekly.keys()].sort((a, b) => a - b)
  if (weeks.length < 2) return null
  return (
    <Card title="Offense by week" sub="Passing and rushing yards from the box scores">
      <LineChart height={220} x={weeks.map(w => `W${w}`)} curve="monotone"
        series={[{ id: 'p', label: 'Passing yards', color: 'var(--s1)', values: weeks.map(w => weekly.get(w)?.passYds ?? 0) },
          { id: 'r', label: 'Rushing yards', color: 'var(--s2)', values: weeks.map(w => weekly.get(w)?.rushYds ?? 0) }]} />
      <div className="legend"><span className="item"><span className="sw" style={{ background: 'var(--s1)' }} />Passing yards</span><span className="item"><span className="sw" style={{ background: 'var(--s2)' }} />Rushing yards</span></div>
    </Card>
  )
}
