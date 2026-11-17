import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type DrivesFile, type OddsNow, type OddsWeek, type Player, type PowerRow, type Stats, type Table, type TeamStyleFile, type ValueRow } from '../lib/data'
import TeamAdvanced from '../components/TeamAdvanced'
import { aggregate, driveRows, rates } from '../lib/drives'
import { OutcomeBar } from '../components/DriveBar'
import { divisions, playerMap, POS_GROUPS, recStr, standingsOrder, splitStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { CAT, fmtCat, leaders, seasonLines, statLine } from '../lib/stats'
import { money, ordinal, pct, signed } from '../lib/format'
import { Card, DevPill, Loading, Logo, Odds, PlayerTag, SortTable, Tabs, TeamTag, slug } from '../components/ui'
import { Columns, LineChart, Meter, TipRow } from '../components/charts'

type Logs = Record<string, Table>

export default function TeamPage() {
  const { slug: s } = useParams()
  const nav = useNavigate()
  const { season } = useSeason()
  const { league, recs } = useLeague()
  const team = league.teams.find(t => slug(t.name) === s)
  const f = useFiles<{ power: PowerRow[]; odds: OddsNow | null; hist: OddsWeek[] | null; players: Player[]; stats: Stats; logs: Logs; drives: DrivesFile | null; value: ValueRow[] | null; style: TeamStyleFile | null }>({
    power: sf(season, 'power'), odds: sf(season, 'odds'), hist: sf(season, 'odds_history'), players: sf(season, 'players'),
    stats: sf(season, 'stats'), logs: sf(season, 'gamelogs'), drives: sf(season, 'drives'), value: sf(season, 'value'),
    style: sf(season, 'teams'),
  })
  const [posTab, setPosTab] = useState('All')
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])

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
    add('defense', { sk: 'sacks', int: 'defInt', fr: 'fr' })
    return out
  }, [f, team])

  if (!team) return <div className="empty">No team called “{s}”.</div>
  if (!f) return <Loading />

  const rec = recs.get(team.name)!
  const powerWeeks = [...new Set((f.power ?? []).map(r => r.week))].sort((a, b) => a - b)
  const myPower = powerWeeks.map(w => f.power.find(r => r.week === w && r.team === team.name) ?? null)
  const nowPower = myPower.at(-1)
  const live = f.odds && !f.odds.done ? f.odds.teams[team.name] : null
  const hist = f.hist ?? []
  const div = divisions(league.teams).find(([d]) => d === team.div)?.[1] ?? []
  const divOrder = standingsOrder(div, recs)
  const divPlace = divOrder.findIndex(t => t.name === team.name) + 1
  const roster = (f.players ?? []).filter(p => p.team === team.name)
  const rosterShown = posTab === 'All' ? roster : roster.filter(p => (POS_GROUPS[posTab] ?? []).includes(p.pos))
  const mine = (pl: Player | undefined, id: number) => (pl?.team ?? null) === team.name || lines.get(id)?.passing?.team === team.name
  const gp = rec.gp || 1
  const textOn = '#fff'

  const sched = [...rec.games, ...rec.upcoming.map(g => ({ upcoming: g }))]
  const weeksPlayed = [...weekly.keys()].sort((a, b) => a - b)

  return (
    <div>
      <section className="hero team-hero fade-in" style={{ background: `linear-gradient(125deg, ${team.color} 0%, ${team.color2} 100%)`, color: textOn }}>
        <img className="big-logo" src={`/${team.logo}`} alt="" />
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, position: 'relative' }}>
          <Logo team={team.name} size={86} />
          <div>
            <div className="label">{team.div} · {team.owner ? `Owner ${team.owner}` : 'CPU team'}</div>
            <h1 className="display" style={{ fontSize: 'clamp(36px, 6vw, 64px)' }}>{team.city} {team.name}</h1>
          </div>
        </div>
        <div className="stat-tiles" style={{ position: 'relative' }}>
          <div className="tile"><div className="label">Record</div><div className="v">{recStr(rec)}</div><div className="d">{ordinal(divPlace)} in the {team.div}</div></div>
          <div className="tile"><div className="label">Power rank</div><div className="v">#{nowPower?.rank ?? '—'}</div><div className="d">{nowPower ? `${signed(nowPower.power)} pts vs avg` : ''}</div></div>
          <div className="tile"><div className="label">Playoff odds</div><div className="v">{live ? pct(live.po, live.lock.playoffs) : '—'}</div><div className="d">{live ? `${pct(live.sb)} to win it all` : 'Season over'}</div></div>
          <div className="tile"><div className="label">Points / game</div><div className="v">{(rec.pf / gp).toFixed(1)}</div><div className="d">{(rec.pa / gp).toFixed(1)} allowed</div></div>
          <div className="tile"><div className="label">Team OVR</div><div className="v">{team.ovr}</div><div className="d">Turnover diff {signed(team.toDiff ?? 0, 0)}</div></div>
        </div>
      </section>

      <div className="grid g-main">
        <Card title="Game by game" sub="Final margin · hover for the score and the pregame line">
          <Columns height={240} yFmt={v => signed(v, 0)} onPick={c => nav(`/games/${c.key}`)}
            cols={rec.games.map(g => ({ key: String(g.id), label: g.playoff ? g.label.slice(0, 3) : `W${g.week}`, value: g.pf - g.pa, color: g.res === 'W' ? 'var(--win)' : g.res === 'L' ? 'var(--loss)' : 'var(--axis)' }))}
            tip={c => {
              const g = rec.games.find(x => String(x.id) === c.key)!
              return <><div className="tip-title">{g.label} · {g.home ? 'vs' : 'at'} {g.opp}</div>
                <TipRow label={`${g.res} ${g.pf}–${g.pa}`} bold />
                {g.winProb !== undefined && <TipRow label="Pregame win chance" value={pct(g.winProb)} />}
                {g.spreadFor !== undefined && <TipRow label="Line" value={g.spreadFor > 0 ? `−${Math.round(g.spreadFor * 2) / 2}` : `+${Math.round(-g.spreadFor * 2) / 2}`} />}</>
            }} />
          <div className="legend"><span className="item"><span className="sw" style={{ background: 'var(--win)' }} />Win</span><span className="item"><span className="sw" style={{ background: 'var(--loss)' }} />Loss</span></div>
        </Card>
        <Card title={`${team.div} race`} flush>
          <table className="t">
            <thead><tr><th>Team</th><th className="r">W-L</th><th className="r">Div</th>{f.odds && !f.odds.done && <th className="r">Div odds</th>}</tr></thead>
            <tbody>
              {divOrder.map(t => {
                const r = recs.get(t.name)!
                const o = f.odds && !f.odds.done ? f.odds.teams[t.name] : null
                return (
                  <tr key={t.name} style={t.name === team.name ? { background: 'var(--surface-2)' } : undefined}>
                    <td><TeamTag team={t} /></td><td className="r strong">{recStr(r)}</td><td className="r">{splitStr(r.div)}</td>
                    {o && <td className="r"><Odds p={o.div} lock={o.lock.division} /></td>}
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div style={{ padding: 18 }}>
            <div className="label" style={{ marginBottom: 8 }}>League ranks (yards)</div>
            {[['Offense', team.offYdsRank], ['Passing offense', team.offPassRank], ['Rushing offense', team.offRushRank], ['Defense', team.defYdsRank], ['Pass defense', team.defPassRank], ['Run defense', team.defRushRank]].map(([label, r]) => (
              <div key={String(label)} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 36px', gap: 10, alignItems: 'center', padding: '3px 0', fontSize: 13 }}>
                <span className="ink2">{label}</span><Meter value={33 - Number(r || 32)} max={32} color={team.bright} /><b className="num" style={{ textAlign: 'right' }}>{r ? ordinal(Number(r)) : '—'}</b>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid g2 section">
        {myPower.some(Boolean) && (
          <Card title="Power rank by week">
            <LineChart height={220} x={powerWeeks.map(w => (w === 0 ? 'PRE' : `W${w}`))} invert yDomain={[1, 32]} yTicks={[1, 8, 16, 24, 32]} yFmt={v => `#${v}`}
              series={[{ id: team.name, label: team.name, color: team.bright, values: myPower.map(r => r?.rank ?? null) }]} curve="monotone" />
          </Card>
        )}
        {hist.length > 1 && (
          <Card title="Playoff odds by week">
            <LineChart height={220} x={hist.map(h => (h.week === 0 ? 'PRE' : `W${h.week}`))} yDomain={[0, 1]} yTicks={[0, 0.5, 1]} yFmt={v => `${Math.round(v * 100)}%`} tipFmt={v => pct(v)} area
              series={[{ id: team.name, label: 'Make playoffs', color: team.bright, values: hist.map(h => h.teams[team.name]?.po ?? null) },
                { id: 'div', label: 'Win division', color: 'var(--s4)', values: hist.map(h => h.teams[team.name]?.div ?? null) }]} />
            <div className="legend"><span className="item"><span className="sw" style={{ background: team.bright }} />Make playoffs</span><span className="item"><span className="sw" style={{ background: 'var(--s4)' }} />Win division</span></div>
          </Card>
        )}
      </div>

      <TeamAdvanced team={team} teams={league.teams} power={f.power ?? []} style={f.style} drives={f.drives} recs={recs} />

      {weeksPlayed.length > 1 && (
        <div className="section">
          <Card title="Offense by week" sub="Passing and rushing yards from the box scores">
            <LineChart height={240} x={weeksPlayed.map(w => `W${w}`)} curve="monotone"
              series={[{ id: 'p', label: 'Passing yards', color: 'var(--s1)', values: weeksPlayed.map(w => weekly.get(w)?.passYds ?? 0) },
                { id: 'r', label: 'Rushing yards', color: 'var(--s2)', values: weeksPlayed.map(w => weekly.get(w)?.rushYds ?? 0) }]} />
            <div className="legend"><span className="item"><span className="sw" style={{ background: 'var(--s1)' }} />Passing yards</span><span className="item"><span className="sw" style={{ background: 'var(--s2)' }} />Rushing yards</span></div>
          </Card>
        </div>
      )}

      {(() => {
        const rows = driveRows(f.drives)
        if (!rows.length) return null
        const off = aggregate(rows, 'off'), def = aggregate(rows, 'def')
        const rankOf = (m: typeof off, key: 'ppd' | 'td' | 'to' | 'score', low: boolean) => {
          const vals = league.teams.map(t => ({ t: t.name, v: rates(m.get(t.name))[key] })).sort((a, b) => (low ? a.v - b.v : b.v - a.v))
          return vals.findIndex(x => x.t === team.name) + 1
        }
        const o = rates(off.get(team.name)), d = rates(def.get(team.name))
        const stat = (label: string, v: string, rk: number) => (
          <div><div className="label">{label}</div><div className="display" style={{ fontSize: 24 }}>{v}</div><small className="muted">{ordinal(rk)} of 32</small></div>
        )
        return (
          <div className="section">
            <Card title="Drives" sub="How possessions end, on offense and against the defense" right={<Link to="/drives" className="label">League drives →</Link>}>
              <div className="grid g2">
                <div>
                  <div className="label" style={{ marginBottom: 6 }}>Offense</div>
                  <OutcomeBar r={o} height={26} />
                  <div className="grid" style={{ marginTop: 12, gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
                    {stat('Pts / drive', o.ppd.toFixed(2), rankOf(off, 'ppd', false))}{stat('TD %', pct(o.td), rankOf(off, 'td', false))}
                    {stat('Score %', pct(o.score), rankOf(off, 'score', false))}{stat('Turnover %', pct(o.to), rankOf(off, 'to', true))}
                  </div>
                </div>
                <div>
                  <div className="label" style={{ marginBottom: 6 }}>Defense (what opponents did)</div>
                  <OutcomeBar r={d} height={26} />
                  <div className="grid" style={{ marginTop: 12, gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
                    {stat('Pts / drive', d.ppd.toFixed(2), rankOf(def, 'ppd', true))}{stat('TD %', pct(d.td), rankOf(def, 'td', true))}
                    {stat('Score %', pct(d.score), rankOf(def, 'score', true))}{stat('Takeaway %', pct(d.to), rankOf(def, 'to', false))}
                  </div>
                </div>
              </div>
            </Card>
          </div>
        )
      })()}

      {(() => {
        const vals = (f.value ?? []).filter(v => v.team === team.name).sort((a, b) => b.value - a.value).slice(0, 6)
        if (!vals.length) return null
        const max = Math.max(...vals.map(v => v.value), 1)
        return (
          <div className="section">
            <Card title="Who carries the offense" sub="Value over a replacement starter, and share of everything the offense produced" right={<Link to="/mvp" className="label">MVP value →</Link>}>
              {vals.map(v => (
                <div key={v.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(160px, 240px) 1fr 110px', gap: 12, alignItems: 'center', padding: '6px 0' }}>
                  <PlayerTag player={players.get(v.id)} size={32} />
                  <Meter value={Math.max(0, v.value)} max={max} color={team.bright} height={10} />
                  <span className="num" style={{ textAlign: 'right' }}><b>{v.value.toFixed(0)}</b> <small className="muted">· {(v.share * 100).toFixed(0)}%</small></span>
                </div>
              ))}
            </Card>
          </div>
        )
      })()}

      <div className="section">
        <h2>Team leaders</h2>
        <div className="grid g3">
          {['passYds', 'rushYds', 'recYds', 'tkl', 'sacks', 'ints'].map(k => {
            const cat = CAT[k]
            const top = leaders(lines, players, cat, 3, mine)
            return (
              <Card key={k} title={cat.label}>
                {top.length ? top.map((l, i) => (
                  <div className="leader-row" key={l.id}><PlayerTag player={l.player} size={i === 0 ? 40 : 30} sub={statLine(l.player, l.line)} /><span className="v">{fmtCat(cat, l.value)}</span></div>
                )) : <div className="muted">—</div>}
              </Card>
            )
          })}
        </div>
      </div>

      <div className="section">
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
                    const sp = g.line ? (home ? g.line.spread : -g.line.spread) : null
                    return (
                      <tr key={g.id}><td>{g.label}</td><td><span className="muted" style={{ marginRight: 6 }}>{home ? 'vs' : 'at'}</span><TeamTag team={opp} /></td>
                        <td className="muted">Upcoming</td><td className="r muted">{g.line ? `${Math.round(home ? g.line.hp : g.line.ap)}–${Math.round(home ? g.line.ap : g.line.hp)} proj` : ''}</td>
                        <td className="r">{wp !== null ? pct(wp) : '—'}</td><td className="r">{sp === null ? '—' : sp > 0 ? `−${Math.round(sp * 2) / 2}` : `+${Math.round(-sp * 2) / 2}`}</td></tr>
                    )
                  }
                  return (
                    <tr key={x.id}><td><Link to={`/games/${x.id}`}>{x.label}</Link></td><td><span className="muted" style={{ marginRight: 6 }}>{x.home ? 'vs' : 'at'}</span><TeamTag team={x.opp} /></td>
                      <td><span className={`pill ${x.res === 'W' ? 'in' : x.res === 'L' ? 'out' : ''}`}>{x.res}</span>{x.status !== 'final' && <small className="muted" style={{ marginLeft: 6 }}>{x.status === 'simmed' ? 'simmed' : 'force win'}</small>}</td>
                      <td className="r strong"><Link to={`/games/${x.id}`}>{x.pf}–{x.pa}</Link></td>
                      <td className="r">{x.winProb !== undefined ? pct(x.winProb) : '—'}</td>
                      <td className="r">{x.spreadFor === undefined ? '—' : x.spreadFor > 0 ? `−${Math.round(x.spreadFor * 2) / 2}` : `+${Math.round(-x.spreadFor * 2) / 2}`}</td></tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <div className="section">
        <Card title="Roster" sub={`${roster.length} players · avg OVR ${roster.length ? (roster.reduce((a, p) => a + p.ovr, 0) / roster.length).toFixed(1) : '—'}`}
          right={<Tabs value={posTab} onChange={setPosTab} options={['All', ...Object.keys(POS_GROUPS)].map(p => ({ v: p, label: p }))} />} flush>
          <SortTable rows={rosterShown} rowKey={p => p.id} initial="ovr" limit={30} cols={[
            { key: 'name', label: 'Player', value: p => p.name, desc: false, render: p => <PlayerTag player={p} size={30} sub={`#${p.num ?? ''} · ${p.pos}`} /> },
            { key: 'pos', label: 'Pos', value: p => p.pos, desc: false },
            { key: 'ovr', label: 'OVR', align: 'r', strong: true, value: p => p.ovr },
            { key: 'dev', label: 'Dev', value: p => ['Normal', 'Star', 'Superstar', 'X-Factor'].indexOf(p.dev), render: p => <DevPill dev={p.dev} /> },
            { key: 'age', label: 'Age', align: 'r', value: p => p.age },
            { key: 'yrs', label: 'Exp', align: 'r', value: p => p.yrs, render: p => (p.yrs === 0 ? <span className="pill gold">Rookie</span> : p.yrs) },
            { key: 'sal', label: 'Contract', align: 'r', value: p => p.salary ?? 0, render: p => <span title={p.years ? `${money(p.salary)} total over ${p.years} yrs` : undefined}>{money(p.salary)}{p.years ? <small className="muted"> /{p.years}y</small> : null}</span> },
            { key: 'left', label: 'Yrs left', align: 'r', value: p => p.left ?? 0 },
            { key: 'line', label: 'Season', render: p => <span className="muted" style={{ fontSize: 12.5 }}>{lines.has(p.id) ? statLine(p, lines.get(p.id)) : ''}</span> },
          ]} />
        </Card>
      </div>
      <div className="muted" style={{ marginTop: 14, fontSize: 13 }}>
        Division rivals: {div.filter(t => t.name !== team.name).map(t => <Link key={t.name} to={`/teams/${slug(t.name)}`} style={{ marginRight: 10 }}>{t.name}</Link>)}
      </div>
    </div>
  )
}
