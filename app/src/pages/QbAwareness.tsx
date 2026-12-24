import { useMemo, useState } from 'react'
import { sf, useFiles, useSeason, type Player } from '../lib/data'
import { playerMap } from '../lib/derive'
import { money } from '../lib/format'
import { useLeague } from '../lib/league'
import { Card, Loading, PageHead, PlayerTag, SortTable, Tabs, TeamTag, type ColDef } from '../components/ui'

/** build_data.py -> qb_awareness_site.py: the QB awareness adjustments, picked by Side Scripts' season/qb_awareness.py. */
type Qb = {
  id: number; uid: string | null; name: string; team: string | null; ovr: number; age: number
  awr: number; newAwr: number; change: number; pick: 'up' | 'down' | null
  games: number; att: number; comp: number; yds: number; tds: number; ints: number
  ypa: number; tdPct: number; intPct: number; rating: number
  production: number; expected: number; overUnder: number; capHit: number; yearsLeft: number
}
type QbFile = { params: { n: number; amount: number; downMinOvr: number; awrFloor: number; minAtt: number }; qbs: Qb[] }

type Show = 'picks' | 'all'
const signedN = (x: number) => (x > 0 ? `+${x}` : x < 0 ? `−${Math.abs(x)}` : '0')

export default function QbAwareness() {
  const { season, current } = useSeason()
  const { league, teams } = useLeague()
  const f = useFiles<{ qa: QbFile; players: Player[] }>({ qa: sf(season, 'qb_awareness'), players: sf(season, 'players') })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const [show, setShow] = useState<Show>('picks')

  if (!f) return <Loading />
  const d = f.qa
  if (!d) {
    return (
      <div>
        <PageHead eyebrow={`${league.year} season`} title="QB awareness" seasons />
        <Card><div className="empty">{season === current ? 'No QB awareness picks yet: they start once games are played.' : 'No QB awareness picks were saved for this season.'}</div></Card>
      </div>
    )
  }

  const { params: P, qbs } = d
  const rows = show === 'picks' ? qbs.filter(q => q.pick) : qbs
  const cols: ColDef<Qb>[] = [
    { key: 'name', label: 'Quarterback', desc: false, value: r => r.name,
      render: r => { const p = players.get(r.id)
        return p ? <PlayerTag player={p} size={30} sub={`${r.ovr} OVR · age ${r.age}`} /> : <span><b>{r.name}</b> <small className="muted">{r.ovr} OVR</small></span> } },
    { key: 'team', label: 'Team', desc: false, value: r => r.team ?? '', render: r => r.team ? <TeamTag team={teams.get(r.team) ?? r.team} abbr size={20} owner={teams.get(r.team)?.owner} /> : <span className="muted">—</span> },
    { key: 'awr', label: 'Awareness', title: 'Current awareness, then where the suggestion leaves it', align: 'r',
      value: r => r.change || null,
      render: r => (
        <span className="num">{r.awr}{r.change !== 0 && <> → <b className={r.change > 0 ? 'good' : 'bad'}>{r.newAwr}</b> <small className={r.change > 0 ? 'good' : 'bad'}>({signedN(r.change)})</small></>}</span>) },
    { key: 'over', label: 'Over/under', title: 'Production minus what his overall predicts: positive = playing above his rating', align: 'r', strong: true,
      value: r => r.overUnder, render: r => <span className={`num ${r.overUnder > 0 ? 'good' : r.overUnder < 0 ? 'bad' : ''}`}>{r.overUnder > 0 ? '+' : r.overUnder < 0 ? '−' : ''}{Math.abs(r.overUnder).toFixed(2)}</span> },
    { key: 'prod', label: 'Production', title: 'Average z-score of passer rating, TD%, INT% (inverted) and Y/A across the qualified QBs', align: 'r', value: r => r.production, render: r => r.production.toFixed(2) },
    { key: 'exp', label: 'Expected', title: 'The production his overall predicts (league-wide fit)', align: 'r', value: r => r.expected, render: r => r.expected.toFixed(2) },
    { key: 'rating', label: 'Rating', title: 'Passer rating', align: 'r', value: r => r.rating },
    { key: 'ypa', label: 'Y/A', align: 'r', value: r => r.ypa, render: r => r.ypa.toFixed(1) },
    { key: 'td', label: 'TD%', align: 'r', value: r => r.tdPct, render: r => r.tdPct.toFixed(1) },
    { key: 'int', label: 'INT%', align: 'r', value: r => r.intPct, render: r => r.intPct.toFixed(1) },
    { key: 'line', label: 'TD / INT', align: 'r', value: r => r.tds - r.ints, render: r => `${r.tds} / ${r.ints}` },
    { key: 'att', label: 'Att', align: 'r', value: r => r.att },
    { key: 'g', label: 'G', align: 'r', value: r => r.games },
    { key: 'cap', label: 'Cap hit', align: 'r', value: r => r.capHit, render: r => money(r.capHit) },
    { key: 'yrs', label: 'Yrs left', align: 'r', value: r => r.yearsLeft },
  ]
  const ups = qbs.filter(q => q.pick === 'up').length, downs = qbs.filter(q => q.pick === 'down').length

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · suggestions, not decisions`} title="QB awareness" seasons>
        How each quarterback has played against his overall. Production (passer rating, TD%, INT% and yards per attempt) is fit against
        OVR league-wide; a QB far above the line is carrying his team on a cheap rating and would get +{P.amount} awareness so his contract
        asks catch up, and a QB far below it would lose awareness (only {P.downMinOvr}+ OVR, never under {P.awrFloor}). It updates with each
        sync during the season and settles once the season ends.
      </PageHead>

      {!qbs.length ? (
        <Card><div className="empty">No quarterback has {P.minAtt} attempts yet: the picks start once a few have.</div></Card>
      ) : (
        <>
          <div className="stat-tiles">
            <div className="tile"><span className="label">Up {signedN(P.amount)}</span><div className="v num good">{ups}</div><div className="d">outplaying their overall</div></div>
            <div className="tile"><span className="label">Down</span><div className="v num bad">{downs}</div><div className="d">underplaying their overall</div></div>
            <div className="tile"><span className="label">Qualified</span><div className="v num">{qbs.length}</div><div className="d">QBs with {P.minAtt}+ attempts</div></div>
          </div>
          <div className="section">
            <div className="controls">
              <Tabs<Show> value={show} onChange={setShow} options={[{ v: 'picks', label: 'Picks' }, { v: 'all', label: `All ${qbs.length} QBs` }]} />
            </div>
            <Card flush title={show === 'picks' ? 'Suggested awareness changes' : 'Every qualified quarterback'}
              sub={`${ups} up · ${downs} down · top and bottom ${P.n} by production vs. overall`}>
              <SortTable key={show} rows={rows} rowKey={r => r.id} cols={cols} initial={show === 'picks' ? 'awr' : 'over'} />
              {!rows.length && <div className="empty">No picks yet.</div>}
            </Card>
            <p className="muted" style={{ fontSize: 13 }}>These are suggestions for the commissioner: nothing changes in the game until it’s entered by hand.</p>
          </div>
        </>
      )}
    </div>
  )
}
