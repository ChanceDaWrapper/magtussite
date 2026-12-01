import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type DrivesFile, type GotwFile, type Kind, type League, type NewsWeek, type OddsNow, type OddsWeek, type Player, type PowerRow, type PropsFile, type RecordsFile, type Table } from '../lib/data'
import GamePreview from '../components/GamePreview'
import type { RosterModel } from '../components/RosterPower'
import type { UsageFile } from '../lib/usage'
import { aggregate, driveRows, OUTCOMES, rates } from '../lib/drives'
import { OutcomeBar } from '../components/DriveBar'
import { isPlayed, playerMap, recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { COL_LABEL, passerRating, type Row } from '../lib/stats'
import { pct } from '../lib/format'
import { Card, Loading, Logo, PlayerTag, TeamTag, slug } from '../components/ui'
import SeriesCard from '../components/SeriesCard'
import OddsImpact from '../components/OddsImpact'
import { gameOwners } from '../lib/series'

type Logs = Record<Kind, Table>

const BOX: { kind: Kind; title: string; cols: string[]; sortBy: string }[] = [
  { kind: 'passing', title: 'Passing', cols: ['cmp', 'att', 'yds', 'td', 'int', 'sk'], sortBy: 'att' },
  { kind: 'rushing', title: 'Rushing', cols: ['att', 'yds', 'td', 'lng', 'btk'], sortBy: 'yds' },
  { kind: 'receiving', title: 'Receiving', cols: ['rec', 'yds', 'td', 'lng', 'yac'], sortBy: 'yds' },
  { kind: 'defense', title: 'Defense', cols: ['tkl', 'sk', 'int', 'pd', 'ff', 'fr'], sortBy: 'tkl' },
  { kind: 'kicking', title: 'Kicking', cols: ['fgm', 'fga', 'lng', 'xpm', 'xpa'], sortBy: 'fga' },
]

function hexDist(a: string, b: string) {
  const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
  try { const x = p(a), y = p(b); return x.reduce((s, v, i) => s + Math.abs(v - y[i]), 0) } catch { return 999 }
}

export default function GamePage() {
  const { id } = useParams()
  const { season } = useSeason()
  const { league, teams, recs } = useLeague()
  const g = league.games.find(x => String(x.id) === id)
  const upcoming = !!g && !isPlayed(g)
  const f = useFiles<{ logs: Logs | null; players: Player[]; records: RecordsFile; drives: DrivesFile | null; news: NewsWeek[] | null
    power: PowerRow[] | null; odds: OddsNow | null; gotw: GotwFile | null; props: PropsFile | null; model: RosterModel | null; prevLeague: League | null; usage: UsageFile | null; hist: OddsWeek[] | null }>({
    hist: upcoming ? null : sf(season, 'odds_history'),
    news: upcoming ? null : sf(season, 'news'),
    logs: upcoming ? null : sf(season, 'gamelogs'), players: sf(season, 'players'), records: 'records.json', drives: upcoming ? null : sf(season, 'drives'),
    // a preview reads the latest power, odds, Game of the Week slate, props and roster model: every upload refreshes it
    power: upcoming ? sf(season, 'power') : null, odds: upcoming ? sf(season, 'odds') : null, gotw: upcoming ? sf(season, 'gotw') : null,
    props: upcoming ? sf(season, 'props') : null, model: upcoming ? 'roster_model.json' : null, usage: upcoming ? sf(season, 'usage') : null,
    prevLeague: upcoming && season > 0 ? sf(season - 1, 'league') : null })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  if (!g) return <div className="empty">Game not found.</div>
  if (!f) return <Loading />

  const played = isPlayed(g)
  const H = teams.get(g.home)!, A = teams.get(g.away)!
  let hc = H.bright, ac = A.bright
  if (hexDist(hc, ac) < 160) { ac = 'var(--s1)'; hc = 'var(--s2)' }

  const box = (kind: Kind, team: string) => {
    const t = f.logs?.[kind]
    if (!t) return [] as Row[]
    return t.rows.filter(r => r[1] === g.week && r[2] === team).map(r => Object.fromEntries(t.cols.map((c, i) => [c, r[i]])) as Row)
  }
  const sum = (kind: Kind, team: string, col: string) => box(kind, team).reduce((a, r) => a + Number(r[col] ?? 0), 0)
  const compare = played ? [
    ['Total yards', (t: string) => sum('passing', t, 'yds') + sum('rushing', t, 'yds')],
    ['Passing yards', (t: string) => sum('passing', t, 'yds')],
    ['Rushing yards', (t: string) => sum('rushing', t, 'yds')],
    ['Touchdowns', (t: string) => sum('passing', t, 'td') + sum('rushing', t, 'td') + sum('defense', t, 'td')],
    ['Turnovers', (t: string) => sum('passing', t, 'int') + sum('rushing', t, 'fum')],
    ['Sacks', (t: string) => sum('defense', t, 'sk')],
  ] as [string, (t: string) => number][] : []
  const hasBox = played && box('passing', g.home).length + box('passing', g.away).length > 0

  // The owners as this game was played (the record book), else the teams' owners now.
  const [ho, ao] = gameOwners(f.records?.games ?? [], league.year, g.week, g.home, g.away, [H.ownerTag || H.owner || null, A.ownerTag || A.owner || null])

  const homeWon = (g.hs ?? 0) > (g.as ?? 0)
  const exp = g.line
  const side = (team: typeof H, score: number | null, won: boolean, color: string) => (
    <Link to={`/teams/${slug(team.name)}`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, opacity: played && !won ? 0.6 : 1 }}>
      <Logo team={team.name} size={92} />
      <b style={{ fontSize: 18 }}>{team.city} {team.name}</b>
      <small className="muted">{recStr(recs.get(team.name))} · {team.owner || 'CPU'}</small>
      <div className="display" style={{ fontSize: 64, color: played ? 'var(--ink)' : 'var(--muted)', borderBottom: `4px solid ${color}`, paddingBottom: 2 }}>{played ? score : '–'}</div>
    </Link>
  )

  if (!played) return (
    <div>
      <GamePreview g={g} league={league} teams={teams} recs={recs} players={f.players ?? []} power={f.power} odds={f.odds} gotw={f.gotw}
        props={f.props} records={f.records} model={f.model} prevLeague={f.prevLeague} usage={f.usage} />
      <OddsImpact g={g} league={league} teams={teams} />
      <div className="section">
        <SeriesCard records={f.records} a={ao} b={ho} />
      </div>
    </div>
  )

  return (
    <div>
      <section className="hero fade-in">
        <div className="label eyebrow" style={{ textAlign: 'center' }}>{league.year} · {g.label}{g.rivalry ? ` · ${g.rivalry}` : ''}{g.gotw ? ' · Game of the Week' : ''}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 16, marginTop: 14 }}>
          {side(A, g.as, !homeWon, ac)}
          <div style={{ textAlign: 'center' }}>
            <div className="display muted" style={{ fontSize: 26 }}>{played ? (g.status === 'final' ? 'FINAL' : g.status === 'simmed' ? 'SIMMED' : 'FORCE WIN') : 'AT'}</div>
          </div>
          {side(H, g.hs, homeWon, hc)}
        </div>
        {exp && (
          <div style={{ marginTop: 22, maxWidth: 560, marginInline: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }} className="label"><span>{g.away} {pct(1 - exp.hwp)}</span><span>Pregame win chance</span><span>{pct(exp.hwp)} {g.home}</span></div>
            <div style={{ display: 'flex', height: 10, borderRadius: 999, overflow: 'hidden', marginTop: 6, gap: 2 }}>
              <div style={{ width: `${(1 - exp.hwp) * 100}%`, background: ac }} /><div style={{ flex: 1, background: hc }} />
            </div>
            <div className="muted" style={{ textAlign: 'center', marginTop: 8, fontSize: 13 }}>
              Model line: {Math.abs(exp.spread) < 0.25 ? 'pick’em' : `${exp.spread > 0 ? g.home : g.away} by ${Math.round(Math.abs(exp.spread) * 2) / 2}`} · projected {g.away} {Math.round(exp.ap)}, {g.home} {Math.round(exp.hp)}
              {played && exp && ((homeWon && exp.hwp < 0.4) || (!homeWon && exp.hwp > 0.6)) && <span className="pill out" style={{ marginLeft: 8 }}>Upset</span>}
            </div>
          </div>
        )}
      </section>

      <OddsImpact g={g} league={league} teams={teams} hist={f.hist} />

      {(() => {
        const st = f.news?.find(w => w.week === g.week)?.stories.find(x => x.gameId === g.id)
        if (!st) return null
        return (
          <Card title={st.head} sub={st.dek || undefined} right={st.kick ? <span className="pill gold">{st.kick}</span> : undefined} className="section">
            <div className="story-full">{(st.paras?.length ? st.paras : [st.body ?? '']).map((t, i) => <p key={i}>{t}</p>)}</div>
            <Link to={`/news?w=${g.week}`} className="label">Week {g.week} news →</Link>
          </Card>
        )
      })()}

      {compare.length > 0 && hasBox && (
        <Card title="Team stats">
          {compare.map(([label, fn]) => {
            const a = fn(g.away), h = fn(g.home), tot = a + h || 1
            return (
              <div key={label} style={{ padding: '6px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }} className="num"><span>{a}</span><span className="label">{label}</span><span>{h}</span></div>
                <div style={{ display: 'flex', height: 8, gap: 2, marginTop: 4 }}>
                  <div style={{ width: `${(a / tot) * 100}%`, background: ac, borderRadius: '999px 0 0 999px' }} />
                  <div style={{ flex: 1, background: hc, borderRadius: '0 999px 999px 0' }} />
                </div>
              </div>
            )
          })}
        </Card>
      )}

      {played && (() => {
        const rows = driveRows(f.drives).filter(r => r.week === g.week && (r.team === g.home || r.team === g.away))
        if (rows.length < 2) return null
        const agg = aggregate(rows, 'off')
        return (
          <div className="section">
            <Card title="Drive by drive" sub="How each team’s possessions ended">
              <div className="legend" style={{ marginTop: 0, marginBottom: 12 }}>
                {OUTCOMES.map(o => <span key={o.key} className="item"><span className="sw" style={{ background: o.color, height: 10, width: 10, borderRadius: 3 }} />{o.label}</span>)}
              </div>
              {[g.away, g.home].map(t => {
                const a = agg.get(t), r = rates(a)
                return (
                  <div key={t} style={{ display: 'grid', gridTemplateColumns: '130px 1fr 220px', gap: 12, alignItems: 'center', padding: '6px 0' }}>
                    <TeamTag team={t} size={22} />
                    <OutcomeBar r={r} height={26} />
                    <span className="muted num" style={{ fontSize: 13, textAlign: 'right' }}>
                      <b style={{ color: 'var(--ink)' }}>{a?.drives ?? 0}</b> drives · <b style={{ color: 'var(--ink)' }}>{r.ppd.toFixed(2)}</b> pts · {r.ypd.toFixed(0)} yds / drive
                    </span>
                  </div>
                )
              })}
            </Card>
          </div>
        )
      })()}

      {hasBox ? (
        <div className="grid g2 section">
          {[g.away, g.home].map(team => (
            <div key={team} className="grid" style={{ alignContent: 'start' }}>
              <h2 style={{ display: 'flex', gap: 10, alignItems: 'center', fontFamily: 'Anton', fontSize: 24, textTransform: 'uppercase' }}><Logo team={team} size={30} />{team}</h2>
              {BOX.map(b => {
                const rows = box(b.kind, team).sort((x, y) => Number(y[b.sortBy] ?? 0) - Number(x[b.sortBy] ?? 0)).filter(r => b.cols.some(c => Number(r[c] ?? 0)))
                if (!rows.length) return null
                return (
                  <Card key={b.kind} title={b.title} flush>
                    <div className="table-wrap">
                      <table className="t">
                        <thead><tr><th>Player</th>{b.cols.map(c => <th key={c} className="r">{COL_LABEL[c] ?? c}</th>)}{b.kind === 'passing' && <th className="r">Rtg</th>}</tr></thead>
                        <tbody>
                          {rows.slice(0, b.kind === 'defense' ? 8 : 6).map(r => (
                            <tr key={String(r.id)}>
                              <td><PlayerTag player={players.get(Number(r.id))} size={26} /></td>
                              {b.cols.map(c => <td key={c} className="r">{String(r[c] ?? 0)}</td>)}
                              {b.kind === 'passing' && <td className="r">{passerRating(r).toFixed(1)}</td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Card>
                )
              })}
            </div>
          ))}
        </div>
      ) : played ? <div className="empty">No box score was exported for this game.</div> : null}

      <div className="section">
        <SeriesCard records={f.records} a={ao} b={ho} />
      </div>
    </div>
  )
}
