import { useMemo, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type DrivesFile, type Player, type Table, type Team } from '../lib/data'
import { useLeague } from '../lib/league'
import { buildIdentity, GROUPS, METRICS, type Side } from '../lib/identity'
import { GROUP_NAME, GROUP_SHORT, leagueStrength } from '../lib/lineup'
import { POS_GROUPS, recStr } from '../lib/derive'
import { ordinal, signed } from '../lib/format'
import { Card, Loading, PageHead, SortTable, Tabs, TeamTag, logoOf, slug, type ColDef } from '../components/ui'
import { Scatter, TipRow } from '../components/charts'

// League-wide team stats: the team page's "League ranks" and "Position strength" cards for all 32 teams,
// plus the box-score style profile (lib/identity) as sortable tables. ?team= highlights one team.

type Tab = 'ranks' | 'positions' | 'offense' | 'defense'
const TABS: { v: Tab; label: string }[] = [
  { v: 'ranks', label: 'League ranks' }, { v: 'positions', label: 'Position strength' }, { v: 'offense', label: 'Offense style' }, { v: 'defense', label: 'Defense style' },
]

/** Rank 1 green, rank n red, the middle neutral. */
export function rankTint(rank: number | null, n = 32) {
  if (!rank || n < 2) return 'transparent'
  const t = (n + 1 - 2 * rank) / (n - 1)          // +1 best .. -1 worst
  const k = Math.round(Math.abs(t) ** 1.3 * 42)
  if (k < 4) return 'transparent'
  return `color-mix(in srgb, var(${t > 0 ? '--good' : '--bad'}) ${k}%, transparent)`
}

/** Rank of each value among all (dir 1: bigger is better). Ties share the better rank. */
function ranker(vals: (number | null)[], dir: 1 | -1) {
  return (v: number | null) => (v === null || !isFinite(v) ? null : 1 + vals.filter(x => x !== null && isFinite(x) && dir * x > dir * v).length)
}

/** Style stats that aren't better or worse (how often a team passes, who it throws to): shaded by how high they are, in blue. */
const NEUTRAL = new Set(['passRate', 'tempo', 'methodical', 'qbRun', 'wrShare', 'teShare', 'rbShare', 'alpha', 'cbCov', 'sCov', 'lbCov', 'dbTkl', 'dlSacks', 'blitz'])
function levelTint(rank: number | null, n = 32) {
  if (!rank || n < 2) return 'transparent'
  const k = Math.round(((n - rank) / (n - 1)) ** 1.4 * 40)
  return k < 4 ? 'transparent' : `color-mix(in srgb, var(--s1) ${k}%, transparent)`
}

function RankCell({ v, rank, fmt, neutral }: { v: number | null; rank: number | null; fmt: (v: number) => string; neutral?: boolean }) {
  if (v === null || !isFinite(v)) return <span className="muted">—</span>
  return <span className="rk-cell" style={{ background: neutral ? levelTint(rank) : rankTint(rank) }}>{fmt(v)}<small>{rank ? ordinal(rank) : ''}</small></span>
}

export default function TeamStats() {
  const { season } = useSeason()
  const { league } = useLeague()
  const tab = (useParams().tab ?? 'ranks') as Tab
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const hl = league.teams.find(t => slug(t.name) === sp.get('team'))?.name ?? null
  const needPlayers = tab !== 'ranks'
  const needLogs = tab === 'offense' || tab === 'defense'
  const f = useFiles<{ players: Player[] | null; logs: Record<string, Table> | null; drives: DrivesFile | null }>({
    players: needPlayers ? sf(season, 'players') : null, logs: needLogs ? sf(season, 'gamelogs') : null, drives: needLogs ? sf(season, 'drives') : null,
  })
  const pickTeam = (name: string) => { const n = new URLSearchParams(sp); if (name) n.set('team', slug(name)); else n.delete('team'); setSp(n, { replace: true }) }
  const qs = hl ? `?team=${slug(hl)}` : ''
  return (
    <div>
      <PageHead eyebrow={`${league.year} season · all 32 teams`} title="Team stats"
        right={<div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="select" value={hl ?? ''} onChange={e => pickTeam(e.target.value)} aria-label="Highlight a team">
            <option value="">Highlight a team</option>
            {[...league.teams].sort((a, b) => a.name.localeCompare(b.name)).map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
          </select>
          <Tabs value={tab} onChange={t => nav(`/team-stats/${t}${qs}`)} options={TABS} />
        </div>}>
        Every team side by side. Green cells rank near the top of the league, red near the bottom. Click a column to sort, or a team to open its page.
      </PageHead>
      {hl && <div className="ts-back"><Link to={`/teams/${slug(hl)}`}>← Back to the {hl}</Link></div>}
      {!f ? <Loading /> : <>
        {tab === 'ranks' && <Ranks hl={hl} onPick={pickTeam} />}
        {tab === 'positions' && (f.players ? <Positions players={f.players} hl={hl} /> : <div className="empty">No rosters for this season.</div>)}
        {(tab === 'offense' || tab === 'defense') && (f.logs && f.players
          ? <Style side={tab === 'offense' ? 'off' : 'def'} logs={f.logs} players={f.players} drives={f.drives} hl={hl} />
          : <div className="empty">No game logs for this season yet.</div>)}
      </>}
    </div>
  )
}

const teamCol = (hl: string | null, recs: ReturnType<typeof useLeague>['recs']): ColDef<{ team: Team }> => ({
  key: 'team', label: 'Team', value: r => r.team.name, desc: false,
  render: r => <span className={r.team.name === hl ? 'ts-hl-name' : ''}><TeamTag team={r.team} size={22} sub={recStr(recs.get(r.team.name))} /></span>,
})

// ---------- LEAGUE RANKS ----------
function Ranks({ hl, onPick }: { hl: string | null; onPick: (t: string) => void }) {
  const { league, recs } = useLeague()
  const nav = useNavigate()
  const played = league.teams.some(t => (recs.get(t.name)?.gp ?? 0) > 0)
  const rows = useMemo(() => league.teams.map(t => {
    const r = recs.get(t.name)!, gp = Math.max(1, r.gp)
    return { team: t, gp: r.gp, ppg: r.pf / gp, papg: r.pa / gp, margin: (r.pf - r.pa) / gp, off: t.offYds / gp, pass: t.offPass / gp, rush: t.offRush / gp,
      def: t.defYds / gp, dpass: t.defPass / gp, drush: t.defRush / gp, to: t.toDiff ?? 0 }
  }), [league, recs])
  if (!played) return <div className="empty">League ranks start after week 1. The Position strength tab already works.</div>
  type R = typeof rows[number]
  const col = (key: keyof R & string, label: string, dir: 1 | -1, fmt: (v: number) => string, title: string): ColDef<R> => {
    const rk = ranker(rows.map(r => r[key] as number), dir)
    return { key, label, title, align: 'r', value: r => r[key] as number, desc: dir === 1, render: r => <RankCell v={r[key] as number} rank={rk(r[key] as number)} fmt={fmt} /> }
  }
  const f1 = (v: number) => v.toFixed(1), f0 = (v: number) => Math.round(v).toString()
  const cols: ColDef<R>[] = [
    teamCol(hl, recs) as ColDef<R>,
    col('ppg', 'PPG', 1, f1, 'Points scored per game'),
    col('papg', 'Opp PPG', -1, f1, 'Points allowed per game'),
    col('margin', 'Margin', 1, v => signed(v, 1), 'Point margin per game'),
    col('off', 'Yds/G', 1, f0, 'Total offense per game'),
    col('pass', 'Pass/G', 1, f0, 'Passing yards per game'),
    col('rush', 'Rush/G', 1, f0, 'Rushing yards per game'),
    col('def', 'Opp Yds/G', -1, f0, 'Total yards allowed per game'),
    col('dpass', 'Opp Pass/G', -1, f0, 'Passing yards allowed per game'),
    col('drush', 'Opp Rush/G', -1, f0, 'Rushing yards allowed per game'),
    col('to', 'TO +/-', 1, v => signed(v, 0), 'Turnover margin, season total'),
  ]
  return (
    <>
      <Card title="Offense vs defense" sub="Points scored and allowed per game · top right is where you want to be · click a team to highlight it">
        <Scatter height={400} xLabel="Points scored per game" yLabel="Points allowed per game (fewer is higher)"
          xFmt={v => v.toFixed(0)} yFmt={v => (-v).toFixed(0)} quadrants={['Complete teams', 'Defense carries', 'Struggling', 'Shootouts']} highlight={hl}
          points={rows.map(r => ({ id: r.team.name, x: r.ppg, y: -r.papg, color: r.team.bright, logo: logoOf(r.team.name), label: r.team.name }))}
          onPick={id => (id === hl ? nav(`/teams/${slug(id)}`) : onPick(id))}
          tip={p => { const r = rows.find(x => x.team.name === p.id)!; return <><div className="tip-title">{r.team.name}</div><TipRow label="Scored / game" value={r.ppg.toFixed(1)} /><TipRow label="Allowed / game" value={r.papg.toFixed(1)} /><TipRow label="Margin" value={signed(r.margin, 1)} bold /></> }} />
      </Card>
      <Card title="Every team, every rank" sub="Per game unless noted · the small number is the league rank" flush className="section">
        <SortTable rows={rows} cols={cols} rowKey={r => r.team.name} initial="margin" rank rowClass={r => (r.team.name === hl ? 'ts-hl' : '')} />
      </Card>
    </>
  )
}

// ---------- POSITION STRENGTH ----------
function Positions({ players, hl }: { players: Player[]; hl: string | null }) {
  const { league, recs } = useLeague()
  const groups = Object.keys(POS_GROUPS)
  const rows = useMemo(() => {
    const ls = leagueStrength(players, league.teams)
    return ls.map(x => ({ team: league.teams.find(t => t.name === x.team)!, g: x.g, best: x.best, all: groups.reduce((a, k) => a + x.g[k], 0) / groups.length }))
  }, [players, league.teams])
  type R = typeof rows[number]
  const avg = (k: string) => rows.reduce((a, r) => a + r.g[k], 0) / rows.length
  const cols: ColDef<R>[] = [
    teamCol(hl, recs) as ColDef<R>,
    (() => { const rk = ranker(rows.map(r => r.all), 1); return { key: 'all', label: 'Overall', title: 'Average of the nine position groups', align: 'r', value: (r: R) => r.all, render: (r: R) => <RankCell v={r.all} rank={rk(r.all)} fmt={v => v.toFixed(1)} /> } as ColDef<R> })(),
    ...groups.map(k => {
      const rk = ranker(rows.map(r => r.g[k] || null), 1)
      return { key: k, label: GROUP_SHORT[k], title: `${GROUP_NAME[k]}: average OVR of the starters (league average ${avg(k).toFixed(1)})`, align: 'r', value: (r: R) => r.g[k] || null,
        render: (r: R) => <span title={r.best[k] ? `Best: ${r.best[k]!.name} (${r.best[k]!.ovr})` : undefined}><RankCell v={r.g[k] || null} rank={rk(r.g[k] || null)} fmt={v => v.toFixed(0)} /></span> } as ColDef<R>
    }),
  ]
  const me = hl ? rows.find(r => r.team.name === hl) : null
  return (
    <>
      {me && <HighlightStrength row={me} rows={rows} />}
      <Card title="Position strength, all 32 teams" sub="Average OVR of each team's projected starters · hover a cell for the group's best player" flush className={me ? 'section' : ''}>
        <SortTable rows={rows} cols={cols} rowKey={r => r.team.name} initial="all" rank rowClass={r => (r.team.name === hl ? 'ts-hl' : '')} />
      </Card>
    </>
  )
}

function HighlightStrength({ row, rows }: { row: { team: Team; g: Record<string, number>; best: Record<string, Player | null> }; rows: { g: Record<string, number> }[] }) {
  const groups = Object.keys(POS_GROUPS)
  return (
    <Card title={`${row.team.name} by position`} sub="Where they rank at each group, best player in brackets">
      <div className="ts-strip">
        {groups.map(k => {
          const v = row.g[k], rank = 1 + rows.filter(r => r.g[k] > v).length, b = row.best[k]
          return (
            <div key={k} className="ts-pos" style={{ background: rankTint(rank) }}>
              <span className="label">{GROUP_NAME[k]}</span>
              <b className="num">{v ? v.toFixed(0) : '—'}</b>
              <span className="num rk">{ordinal(rank)}</span>
              {b && <Link to={`/players/${b.id}`} className="muted">{b.last || b.name} {b.ovr}</Link>}
            </div>
          )
        })}
      </div>
    </Card>
  )
}

// ---------- STYLE (box-score identity) ----------
function Style({ side, logs, players, drives, hl }: { side: Side; logs: Record<string, Table>; players: Player[]; drives: DrivesFile | null; hl: string | null }) {
  const { league, recs } = useLeague()
  const id = useMemo(() => buildIdentity(logs, players, drives, league.teams.map(t => t.name)), [logs, players, drives, league.teams])
  const metrics = METRICS.filter(m => m.side === side)
  const rows = league.teams.map(t => ({ team: t }))
  type R = typeof rows[number]
  const groupColor = Object.fromEntries(GROUPS.map(g => [g.key, g.color]))
  const short = (fmt: (v: number) => string) => (v: number) => fmt(v).replace(/ (air yds|YAC|plays|yds)\/?.*$/, '').replace(' yds', '')
  const cols: ColDef<R>[] = [
    teamCol(hl, recs) as ColDef<R>,
    ...metrics.map(m => ({
      key: m.key, title: m.note, align: 'r' as const,
      label: <span className="ts-mh"><i style={{ background: groupColor[m.group] }} />{m.label}</span>,
      value: (r: R) => id.standing(r.team.name, m.key).v,
      desc: m.dir === 1,
      render: (r: R) => {
        const s = id.standing(r.team.name, m.key)
        // identity ranks "longest wedge" first; for neutral stats that's just "highest"
        const rank = NEUTRAL.has(m.key) && m.dir === -1 && s.rank ? s.n + 1 - s.rank : s.rank
        return <RankCell v={s.v} rank={rank} fmt={short(m.fmt)} neutral={NEUTRAL.has(m.key)} />
      },
    })),
  ]
  const legend: ReactNode = GROUPS.filter(g => g.side === side).map(g => <span key={g.key} className="ts-leg"><i style={{ background: g.color }} />{g.label}</span>)
  return (
    <Card title={side === 'off' ? 'How every offense plays' : 'How every defense plays'}
      sub={<>Added up from the box scores · green and red mark stats where more (or less) helps a team win; blue marks pure style, darker = more · hover a header for what it measures<div className="ts-legend">{legend}</div></>} flush>
      <SortTable rows={rows} cols={cols} rowKey={r => r.team.name} initial={metrics[0].key} rank rowClass={r => (r.team.name === hl ? 'ts-hl' : '')} />
    </Card>
  )
}
