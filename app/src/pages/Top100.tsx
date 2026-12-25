import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { playerHref, sf, useFiles, useSeason, type Player } from '../lib/data'
import { POS_GROUPS } from '../lib/derive'
import { useLeague } from '../lib/league'
import { useAuth } from '../lib/live/auth'
import { teamWash } from '../lib/look'
import { matchTop100, posSide, rankTier, TIERS, type Top100File, type Top100Row } from '../lib/top100'
import { tierOf } from '../components/TeamRoster'
import { Card, Loading, Logo, PageHead } from '../components/ui'

/** The league's end-of-year Top 100 (top100.json, typed in by hand), with each player's headshot, position and OVR
 *  from the season's data: the top ten as large team-colored cards, the rest compact. A signed-in owner's players are
 *  ringed. */
export default function Top100() {
  const { season } = useSeason()
  const { league } = useLeague()
  const { me } = useAuth()
  const f = useFiles<{ top: Top100File; players: Player[] }>({ top: sf(season, 'top100'), players: sf(season, 'players') })
  const all = useMemo(() => matchTop100(f?.top?.players ?? [], f?.players ?? [], league.teams), [f, league])
  const [team, setTeam] = useState('')
  const [pos, setPos] = useState('')

  if (!f) return <Loading />
  if (!f.top) {
    return (
      <div>
        <PageHead eyebrow={`${league.year} season`} title="Top 100" seasons />
        <Card><div className="empty">No Top 100 for this season yet.</div></Card>
      </div>
    )
  }

  const rows = all.filter(r => (!team || r.club?.name === team)
    && (!pos || (!!r.player && (POS_GROUPS[pos] ?? [pos]).includes(r.player.pos))))
  const filtered = !!(team || pos)
  // a grid per tier under its own header; with a filter on, no headers: the top ten still large, the rest together
  const groups = (filtered ? [TIERS[0], { tier: 'rest', label: '', from: 11, to: 100 }] : TIERS)
    .map(t => ({ ...t, rows: rows.filter(r => r.rank >= t.from && r.rank <= t.to) }))
    .filter(g => g.rows.length)

  return (
    <div>
      <PageHead eyebrow={`${league.year} season`} title="Top 100" seasons>
        The league’s end-of-year list of its 100 best players.
      </PageHead>
      <div className="controls">
        <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team">
          <option value="">All teams</option>{league.teams.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
        </select>
        <select className="select" value={pos} onChange={e => setPos(e.target.value)} aria-label="Position">
          <option value="">All positions</option>{Object.keys(POS_GROUPS).map(p => <option key={p}>{p}</option>)}
        </select>
      </div>
      {groups.length ? (
        <section className="section top100 fade-in">
          <h2>{f.top.title}</h2>
          {groups.map(g => (
            <Fragment key={g.tier}>
              {!filtered && <h3 className={`top100-tier top100-${g.tier}`}>{g.label}</h3>}
              <ol className={g.from === 1 ? 'top100-feature' : 'top100-grid'}>
                {g.rows.map(r => (
                  <li key={r.rank}><PickCard r={r} big={g.from === 1} mine={!!me?.team && r.club?.name === me.team} /></li>
                ))}
              </ol>
            </Fragment>
          ))}
        </section>
      ) : <Card><div className="empty">No players match.</div></Card>}
    </div>
  )
}

/** The player's headshot with his team's logo on its corner. With no picture (or one that fails to load) the logo
 *  takes its place. */
function Face({ r, big }: { r: Top100Row; big: boolean }) {
  const { club, player: p } = r
  const src = p?.img
  // the address that failed, not a yes/no: this card may later show another player
  const [failed, setFailed] = useState('')
  const size = big ? 64 : 36
  // the logo sits on a white disc, so a navy one still shows on a dark card
  const logo = (px: number) => club ? <Logo team={club.name} size={px} /> : <b className="top100-abbr">{r.team}</b>
  if (!src || src === failed) return <span className="top100-face top100-plate">{logo(big ? 44 : 24)}</span>
  return (
    <span className="top100-face">
      <img className="top100-shot" src={src} width={size} height={size} alt="" loading="lazy" referrerPolicy="no-referrer"
        onError={() => setFailed(src)} />
      <span className="top100-badge top100-plate">{logo(big ? 20 : 14)}</span>
    </span>
  )
}

/** One line of the list as a card, linked to the player when the season's data has him. */
function PickCard({ r, big, mine }: { r: Top100Row; big: boolean; mine: boolean }) {
  const { club, player: p } = r
  const cls = `top100-card top100-${rankTier(r.rank)}${r.rank === 1 ? ' top100-first' : ''}${mine ? ' top100-mine' : ''}`
  // a large card is washed in the team's colors; a small one takes them as a tint and a side bar (pages.css)
  const style = big ? { background: teamWash(club, 315), ['--tint' as string]: club?.bright }
    : { ['--tc' as string]: club?.color, ['--tcb' as string]: club?.bright, ['--tc2' as string]: club?.color2 }
  const face = <Face r={r} big={big} />
  const chip = p && <span className={`pill top100-pos top100-${posSide(p.pos)}`}>{p.pos}</span>
  const ovr = p && <span className={`dc-ovr ${tierOf(p.ovr)}`} title={`${p.ovr} OVR`}>{p.ovr}</span>
  const body = big ? (
    <>
      <span className="top100-top"><span className="top100-rank">{r.rank}</span>{face}</span>
      <b className="top100-name">{r.name}</b>
      <span className="top100-foot">
        <span className="top100-meta">{chip}<span className="top100-team">{club?.abbr ?? r.team}</span></span>
        {ovr && <span className="top100-ovr"><small>OVR</small>{ovr}</span>}
      </span>
    </>
  ) : (
    <>
      <span className="top100-rank">{r.rank}</span>
      {face}
      <span className="top100-who">
        <b className="top100-name">{r.name}</b>
        <span className="top100-line">{chip}{ovr}</span>
      </span>
    </>
  )
  const title = `${r.name} · ${club?.name ?? r.team}`
  return p
    ? <Link to={playerHref(p)} className={cls} style={style} title={title}>{body}</Link>
    : <div className={cls} style={style} title={title}>{body}</div>
}
