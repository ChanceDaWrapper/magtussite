import { useState } from 'react'
import { sf, useFiles, useSeason, type GotwFile, type GotwGame } from '../lib/data'
import { recStr } from '../lib/derive'
import { useLeague } from '../lib/league'
import { Card, Loading, Logo, PageHead, TeamTag } from '../components/ui'
import { Term } from '../components/Term'
import Primetime from '../components/Primetime'
import { pct, spreadText } from '../lib/format'

// The Game of the Week slate for the rest of the season (site_extras.gotw_payload): the pick per week (the game set
// in Madden, else the best GOTW score, never the same team two weeks running) and every other game ranked.
export default function Gotw() {
  const { season } = useSeason()
  const { league, recs, teams } = useLeague()
  const f = useFiles<{ gotw: GotwFile | null }>({ gotw: sf(season, 'gotw') })
  const [open, setOpen] = useState<number | null>(null)
  const [team, setTeam] = useState('')
  if (!f) return <Loading />
  if (!f.gotw) return (
    <div><PageHead eyebrow={`${league.year} season`} title="Game of the Week" />
      <div className="empty">No games left to plan. The slate comes back with the next schedule.</div></div>
  )
  const G = f.gotw
  const wash = (h: string, a: string) => {
    const th = teams.get(h), ta = teams.get(a)
    return `linear-gradient(100deg, color-mix(in srgb, ${ta?.color ?? '#222'} 85%, #000) 0%, #0b0e16 50%, color-mix(in srgb, ${th?.color ?? '#222'} 85%, #000) 100%)`
  }
  const featured = Object.entries(G.featured).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · ${G.weeks.length} weeks left`} title="Game of the Week slate"
        right={
          <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team">
            <option value="">Every team</option>
            {[...teams.keys()].sort().map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        }>
        The best matchups left, ranked by the <Term k="gotwScore">GOTW score</Term>, with our pick for every week that isn’t set in Madden yet. Our picks don’t put a team in the spotlight two weeks in a row; games set in Madden are the league’s call.
      </PageHead>

      <Primetime gotw={G} teams={teams} games={league.games} year={league.year} />

      <div className="grid" style={{ gap: 16 }}>
        {G.weeks.map(w => {
          const pick = w.pick !== null ? w.games[w.pick] : null
          const rest = w.games.filter(g => g !== pick)
          const list = team ? w.games.filter(g => g.home === team || g.away === team) : rest.slice(0, open === w.week ? rest.length : 2)
          const set = w.games.find(g => g.set)
          return (
            <Card key={w.week} title={`Week ${w.week}`} sub={set ? <>Set in Madden: <b>{set.away} at {set.home}</b></> : pick ? <>Our pick: <b>{pick.away} at {pick.home}</b> · not set in Madden yet</> : 'Not set yet'}
              right={!team && rest.length > 2 ? <button className="select" style={{ cursor: 'pointer' }} onClick={() => setOpen(open === w.week ? null : w.week)}>{open === w.week ? 'Top games only' : `All ${w.games.length} games`}</button> : undefined}>
              {pick && !team && (
                <div className="gotw-hero fade-in" style={{ background: wash(pick.home, pick.away) }}>
                  <div className="t"><Logo team={pick.away} size={64} /><b>{pick.away}</b><span className="muted">{recStr(recs.get(pick.away))} · {G.projWins[pick.away]?.toFixed(1)} proj. wins</span></div>
                  <div className="mid">
                    <span className="pill gold">{w.label ?? (w.posted ? 'Set in Madden' : 'Our pick')}</span>
                    <div className="display" style={{ fontSize: 28, marginTop: 8 }}>{spreadText(pick.spread, pick.home, pick.away)}</div>
                    <div className="muted" style={{ fontSize: 13 }}>O/U {Math.round(pick.total * 2) / 2}{pick.div ? ' · division game' : ''}{pick.rematch ? ' · playoff rematch' : ''}</div>
                    <WinBar g={pick} />
                  </div>
                  <div className="t"><Logo team={pick.home} size={64} /><b>{pick.home}</b><span className="muted">{recStr(recs.get(pick.home))} · {G.projWins[pick.home]?.toFixed(1)} proj. wins</span></div>
                </div>
              )}
              <div style={{ marginTop: pick && !team ? 12 : 0 }}>
                {list.map(g => <GameRow key={g.home} g={g} rank={w.games.indexOf(g) + 1} best={w.games[0].score} pick={g === pick} />)}
              </div>
            </Card>
          )
        })}
      </div>

      <Card title="Who gets the spotlight" sub="Times each team is our pick from here on" className="section">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {featured.map(([t, ws]) => <span key={t} className="chip" title={`Weeks ${ws.join(', ')}`}><Logo team={t} size={20} />{t} · {ws.length}</span>)}
        </div>
      </Card>
    </div>
  )
}

function WinBar({ g }: { g: GotwGame }) {
  const { teams } = useLeague()
  return (
    <div style={{ marginTop: 10, minWidth: 160 }}>
      <div className="wp-bar">
        <i style={{ width: `${(1 - g.hwp) * 100}%`, background: teams.get(g.away)?.bright ?? 'var(--s2)' }} />
        <i style={{ width: `${g.hwp * 100}%`, background: teams.get(g.home)?.bright ?? 'var(--s1)' }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginTop: 3 }}><span>{pct(1 - g.hwp)}</span><span>{pct(g.hwp)}</span></div>
    </div>
  )
}

function GameRow({ g, rank, best, pick }: { g: GotwGame; rank: number; best: number; pick: boolean }) {
  const { recs } = useLeague()
  const w = Math.max(2, (g.score / (best || 1)) * 100)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '24px minmax(0, 1fr) minmax(80px, 160px) 90px', gap: 10, alignItems: 'center', padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
      <span className="label">{rank}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, flexWrap: 'wrap' }}>
        <TeamTag team={g.away} size={20} sub={recStr(recs.get(g.away))} /><span className="muted">at</span><TeamTag team={g.home} size={20} sub={recStr(recs.get(g.home))} />
        {pick && <span className="pill gold">Pick</span>}{g.set && <span className="pill in">Set</span>}{g.div && <span className="pill">Div</span>}
      </span>
      <span title="GOTW score" style={{ height: 8, borderRadius: 4, background: 'var(--surface-3)', overflow: 'hidden' }}><span style={{ display: 'block', height: '100%', width: `${w}%`, background: pick ? 'var(--accent)' : 'var(--s1)', borderRadius: 4 }} /></span>
      <span className="num muted" style={{ textAlign: 'right', fontSize: 13 }}>{spreadText(g.spread, g.home, g.away)}</span>
    </div>
  )
}
