import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useFiles, useSeason, type Game, type RecordsFile } from '../lib/data'
import { scorigamiWeek } from '../lib/look'
import { ScoreTile } from '../components/WeekParts'
import { isPlayed, nextWeek, pointsPerGame } from '../lib/derive'
import { useLeague } from '../lib/league'
import { pct } from '../lib/format'
import { Card, GameCard, Logo, PageHead } from '../components/ui'
import { Columns, TipRow } from '../components/charts'
import { Term } from '../components/Term'

function winnerProb(g: Game) {
  if (!g.line || !isPlayed(g)) return null
  const homeWon = (g.hs ?? 0) > (g.as ?? 0)
  if (g.hs === g.as) return null
  return homeWon ? g.line.hwp : 1 - g.line.hwp
}

function GameRow({ g, right }: { g: Game; right: React.ReactNode }) {
  const homeWon = (g.hs ?? 0) > (g.as ?? 0)
  const w = homeWon ? g.home : g.away, l = homeWon ? g.away : g.home
  const ws = homeWon ? g.hs : g.as, ls = homeWon ? g.as : g.hs
  return (
    <Link to={`/games/${g.id}`} className="leader-row" style={{ gap: 10 }}>
      <span className="label" style={{ width: 38 }}>{g.playoff ? g.label.split(' ')[0] : `W${g.week}`}</span>
      <Logo team={w} size={26} /><b>{w}</b><span className="display" style={{ fontSize: 17 }}>{ws}–{ls}</span>
      <span className="muted">vs</span><Logo team={l} size={22} /><span className="muted">{l}</span>
      <span style={{ marginLeft: 'auto', fontWeight: 700 }} className="num">{right}</span>
    </Link>
  )
}

/** Keyed by season so the selected week starts over (the last week of an older year, the next one of this one) when the year changes. */
export default function Schedule() {
  return <ScheduleYear key={useSeason().season} />
}

function ScheduleYear() {
  const { league } = useLeague()
  const weeks = useMemo(() => [...new Set(league.games.map(g => g.week))].sort((a, b) => a - b), [league])
  const [sp] = useSearchParams()
  const [week, setWeek] = useState<number>(() => (sp.get('w') && weeks.includes(Number(sp.get('w'))) ? Number(sp.get('w')) : nextWeek(league) ?? weeks[weeks.length - 1]))
  const f = useFiles<{ records: RecordsFile }>({ records: 'records.json' })
  const verdicts = useMemo(() => (f?.records ? scorigamiWeek(f.records.games, league.year, week) : []), [f, week, league.year])
  const games = league.games.filter(g => g.week === week)
  const label = games[0]?.label ?? (week === undefined ? 'No games yet' : `Week ${week}`)   // a new season with only its preseason: no weeks
  const played = league.games.filter(g => isPlayed(g) && g.status === 'final')

  const upsets = played.map(g => ({ g, p: winnerProb(g) })).filter((x): x is { g: Game; p: number } => x.p !== null).sort((a, b) => a.p - b.p).slice(0, 8)
  const close = [...played].sort((a, b) => Math.abs((a.hs ?? 0) - (a.as ?? 0)) - Math.abs((b.hs ?? 0) - (b.as ?? 0)) || ((b.hs ?? 0) + (b.as ?? 0)) - ((a.hs ?? 0) + (a.as ?? 0))).slice(0, 8)
  const blowouts = [...played].sort((a, b) => Math.abs((b.hs ?? 0) - (b.as ?? 0)) - Math.abs((a.hs ?? 0) - (a.as ?? 0))).slice(0, 8)
  const shootouts = [...played].sort((a, b) => ((b.hs ?? 0) + (b.as ?? 0)) - ((a.hs ?? 0) + (a.as ?? 0))).slice(0, 8)

  // How the model's favorites did, week by week.
  const byWeek = weeks.filter(w => w <= 18).map(w => {
    const gs = league.games.filter(g => g.week === w && isPlayed(g) && g.line && g.hs !== g.as)
    const right = gs.filter(g => ((g.hs ?? 0) > (g.as ?? 0)) === (g.line!.spread > 0)).length
    return { w, right, n: gs.length }
  }).filter(x => x.n)
  const totRight = byWeek.reduce((a, b) => a + b.right, 0), totN = byWeek.reduce((a, b) => a + b.n, 0)
  const { ppg } = pointsPerGame(league)

  return (
    <div>
      <PageHead eyebrow={`${league.year} season`} title="Schedule & scores" seasons>
        Every game with the model’s pregame line. Click a game for the box score.
      </PageHead>
      <div className="controls" style={{ overflowX: 'auto', flexWrap: 'nowrap', paddingBottom: 4 }}>
        <div className="tabs" style={{ flexWrap: 'nowrap' }}>
          {weeks.map(w => {
            const lab = league.games.find(g => g.week === w)?.label ?? `Week ${w}`
            return <button key={w} className={w === week ? 'on' : ''} onClick={() => setWeek(w)}>{w > 18 ? lab.replace('Divisional', 'Div').replace('Conference', 'Conf').replace(' Round', '') : w}</button>
          })}
        </div>
      </div>
      <h2 className="display" style={{ fontSize: 26, marginBottom: 12 }}>{label}</h2>
      <div className="scores">{games.map(g => <GameCard key={g.id} g={g} />)}</div>

      {verdicts.length > 0 && (
        <section id="scorigami" className="section">
          <Card title={<><Term k="scorigami">Scorigami</Term> watch</>} sub={`Every ${label.toLowerCase().startsWith('week') ? label.toLowerCase() : label} final checked against all ${f!.records.games.length.toLocaleString()} saved games, every Madden`}>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
              {verdicts.map(v => <ScoreTile key={`${v.g.home}${v.g.away}`} v={v} />)}
            </div>
          </Card>
        </section>
      )}
      <div className="grid g4 section" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
        <div className="card"><div className="label">Games played</div><div className="display" style={{ fontSize: 34 }}>{played.length}</div><div className="muted">played to the end</div></div>
        <div className="card"><div className="label">Points per game</div><div className="display" style={{ fontSize: 34 }}>{ppg.toFixed(1)}</div><div className="muted">both teams combined</div></div>
        <div className="card"><div className="label">Model favorites</div><div className="display" style={{ fontSize: 34 }}>{totRight}-{totN - totRight}</div><div className="muted">{pct(totN ? totRight / totN : 0)} picked right</div></div>
        <div className="card"><div className="label">Upsets</div><div className="display" style={{ fontSize: 34 }}>{played.filter(g => (winnerProb(g) ?? 1) < 0.35).length}</div><div className="muted">winner had under a 35% chance</div></div>
      </div>

      {byWeek.length > 1 && (
        <div className="section">
          <Card title="Model picks by week" sub={<>Share of games the model’s favorite (<Term k="spread">spread</Term>) won</>}>
            <Columns height={200} yFmt={v => `${Math.round(v * 100)}%`}
              cols={byWeek.map(x => ({ key: String(x.w), label: `W${x.w}`, value: x.right / x.n, color: 'var(--s1)' }))}
              tip={c => { const x = byWeek.find(b => String(b.w) === c.key)!; return <><div className="tip-title">Week {x.w}</div><TipRow label="Favorites won" value={`${x.right} of ${x.n}`} bold /></> }} />
          </Card>
        </div>
      )}

      <div className="grid g2 section">
        <Card title="Biggest upsets" sub="Lowest pregame win chance that still won">
          {upsets.map(({ g, p }) => <GameRow key={g.id} g={g} right={pct(p)} />)}
        </Card>
        <Card title="Nail-biters" sub="Closest finishes">
          {close.map(g => <GameRow key={g.id} g={g} right={`by ${Math.abs((g.hs ?? 0) - (g.as ?? 0))}`} />)}
        </Card>
        <Card title="Blowouts" sub="Biggest margins">
          {blowouts.map(g => <GameRow key={g.id} g={g} right={`+${Math.abs((g.hs ?? 0) - (g.as ?? 0))}`} />)}
        </Card>
        <Card title="Shootouts" sub="Most combined points">
          {shootouts.map(g => <GameRow key={g.id} g={g} right={`${(g.hs ?? 0) + (g.as ?? 0)} pts`} />)}
        </Card>
      </div>
    </div>
  )
}
