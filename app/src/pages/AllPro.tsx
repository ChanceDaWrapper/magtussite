import { useMemo, useState } from 'react'
import { sf, useFiles, useSeason, type Player } from '../lib/data'
import { playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { Card, Loading, PageHead, PlayerTag, Tabs, TeamTag } from '../components/ui'

/** build_data.py -> allpro_site.py: the first and second All-Pro teams, picked by Side Scripts' season/allpro.py. */
type Pick = { id: number; uid: string | null; name: string; team: string | null; pos: string; score: number; line: string }
type Spot = { spot: string; slots: number; first: Pick[]; second: Pick[] }
type AllProFile = { sides: { side: string; spots: Spot[] }[]; labels: string[]; note: string }

type Which = 'first' | 'second'

export default function AllPro() {
  const { season, current } = useSeason()
  const { league, teams } = useLeague()
  const f = useFiles<{ ap: AllProFile; players: Player[] }>({ ap: sf(season, 'allpro'), players: sf(season, 'players') })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const [which, setWhich] = useState<Which>('first')

  if (!f) return <Loading />
  const d = f.ap
  if (!d) {
    return (
      <div>
        <PageHead eyebrow={`${league.year} season`} title="All-Pro" seasons />
        <Card><div className="empty">{season === current ? 'No All-Pro teams yet: they start once games are played.' : 'No All-Pro teams were saved for this season.'}</div></Card>
      </div>
    )
  }

  const label = which === 'first' ? d.labels[0] : d.labels[1]
  return (
    <div>
      <PageHead eyebrow={`${league.year} season`} title="All-Pro teams" seasons>
        A first and second team at every position, scored from the season’s stats in one shared currency.
      </PageHead>
      <div style={{ margin: '0 0 16px' }}>
        <Tabs<Which> value={which} onChange={setWhich} options={[{ v: 'first', label: d.labels[0] }, { v: 'second', label: d.labels[1] }]} />
      </div>
      <div className="grid g2">
        {d.sides.map(side => (
          <Card flush key={side.side} title={`${side.side}: ${label}`}>
            <table className="t">
              <thead><tr><th>Pos</th><th>Player</th><th>Team</th></tr></thead>
              <tbody>
                {side.spots.flatMap(sp => sp[which].map(pk => {
                  const p = players.get(pk.id)
                  const team = pk.team ? teams.get(pk.team) : undefined
                  return (
                    <tr key={`${sp.spot}-${pk.id}`}>
                      <td><b>{sp.spot}</b></td>
                      <td>{p ? <PlayerTag player={p} size={30} sub={pk.line} /> : <span><b>{pk.name}</b><br /><small className="muted">{pk.line}</small></span>}</td>
                      <td>{pk.team ? <TeamTag team={team ?? pk.team} abbr size={20} owner={team?.owner} /> : <span className="muted">—</span>}</td>
                    </tr>
                  )
                }))}
              </tbody>
            </table>
          </Card>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 13, marginTop: 14 }}>{d.note}</p>
    </div>
  )
}
