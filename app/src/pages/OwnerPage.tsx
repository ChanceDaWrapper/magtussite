import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useFiles, type RecordsFile } from '../lib/data'
import { useLeague } from '../lib/league'
import { askSite, useTrades } from '../lib/trades'
import { day } from '../lib/tradeview'
import { Card, Loading, Logo, NotFound, OwnerLink, PageHead, TeamTag } from '../components/ui'
import { Columns, TipRow } from '../components/charts'
import { roman } from './History'
import { ownerBook, ownerSlug, ringsOf, type Meet } from '../../server/owners.js'

// An owner's profile (/owners/:slug): who they run now, their record, titles, season by season, how they do against every
// other owner (with links to the games that are on the site), the trades they've been in and how often they play their
// games. Only neutral numbers: the bot's quiet streaks never reach a page like this (they are for the Admin page).
// The maths is the Owners page's, from app/server/owners.js. Titles come from champions.csv, the one authority.

type Activity = { teams: Record<string, { played: number; cpu: number; out: number }> }
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export default function OwnerPage() {
  const { slug } = useParams()
  const { league } = useLeague()
  const f = useFiles<{ records: RecordsFile }>({ records: 'records.json' })
  const trades = useTrades()
  const [activity, setActivity] = useState<Activity | null>(null)
  useEffect(() => { askSite<Activity>('/api/owner-activity').then(setActivity).catch(() => setActivity(null)) }, [])

  const records = f?.records
  const names = records?.owners ?? {}
  const who = (tag: string) => names[tag] ?? tag
  const games = records?.games ?? []
  const madden = league.madden ?? [...new Set(games.map(g => g.madden))].sort((a, b) => Number(b.match(/\d+/)?.[0] ?? 0) - Number(a.match(/\d+/)?.[0] ?? 0))[0] ?? ''
  const book = useMemo(() => ownerBook(games, who, madden), [records, madden])
  const known = useMemo(() => new Set([...book.map(o => o.owner), ...league.teams.filter(t => t.owner).map(t => who(t.ownerTag || t.owner!)),
    ...(records?.champions ?? []).flatMap(c => (c.winner_owner ? [c.winner_owner] : []))]), [book, league, records])
  if (!records) return <Loading />
  const name = [...known].find(n => ownerSlug(n) === slug)
  if (!name) return <NotFound>There’s no owner called “{slug}”.</NotFound>

  const o = book.find(x => x.owner === name)
  const mine = league.teams.find(t => t.owner && same(who(t.ownerTag || t.owner), name))
  const rings = records.champions ? ringsOf(records.champions, name) : null
  const titles = rings ? rings.n : o?.titles ?? 0
  const years = o ? [...o.byYear.entries()].sort((a, b) => a[0].localeCompare(b[0])) : []
  const played = activity?.teams[mine?.name ?? '']
  const myTrades = (trades.data ?? []).filter(t => mine && t.teams.includes(mine.name))
  const gameFor = (m: Meet) => league.games.find(g => g.home === m.home && g.away === m.away && g.week === m.week && league.year === m.year)

  return (
    <div>
      <PageHead eyebrow={<Link to="/owners">Owners</Link>} title={name}>
        {mine ? <>Runs the <TeamTag team={mine} /> {mine.owner && !same(mine.owner, name) ? <small className="muted">({mine.owner})</small> : null}</> : 'Not running a team right now.'}
      </PageHead>

      <div className="grid g-4 section" style={{ gap: 12 }}>
        <Card title="Regular season"><b className="display">{o ? `${o.w}-${o.l}${o.t ? `-${o.t}` : ''}` : '—'}</b><div className="muted">{madden}, games they played</div></Card>
        <Card title="Playoffs"><b className="display">{o ? `${o.pw}-${o.pl}` : '—'}</b><div className="muted">{madden}</div></Card>
        <Card title="Magtus Bowl titles"><b className="display">{titles}</b>
          <div className="muted">{rings && rings.bowls.length ? rings.bowls.map(roman).join(' · ') : rings ? 'None yet' : 'Counted from title games'}</div></Card>
        <Card title="Games played"><b className="display">{played ? `${played.played}` : '—'}</b>
          <div className="muted">{played ? `${played.cpu} went to the sim · ${played.out} while out · this season` : 'This season’s count isn’t available'}</div></Card>
      </div>

      {years.length > 0 && (
        <Card className="section" title="Record by season" sub="Wins minus losses, regular season">
          <Columns height={200} cols={years.map(([y, r]) => ({ key: y, label: y.split(' ')[0].slice(2), value: r[0] - r[1], color: r[0] >= r[1] ? 'var(--win)' : 'var(--loss)' }))}
            yFmt={v => (v > 0 ? `+${v}` : String(v))}
            tip={c => { const r = o!.byYear.get(c.key)!; return <><div className="tip-title">{c.key}</div><TipRow label="Record" value={`${r[0]}-${r[1]}`} bold /></> }} />
        </Card>
      )}

      <Card className="section" title="Head to head" sub="Against every owner they’ve played" flush>
        {!o || o.vs.size === 0 ? <div className="empty">No games between owners are on record for {madden} yet.</div> : (
          <table className="t"><thead><tr><th>Owner</th><th className="r">Record</th><th>Games</th></tr></thead>
            <tbody>{[...o.vs.entries()].sort((a, b) => (b[1][0] + b[1][1]) - (a[1][0] + a[1][1]) || a[0].localeCompare(b[0])).map(([them, r]) => {
              const theirs = league.teams.find(t => t.owner && same(who(t.ownerTag || t.owner), them))
              return (
                <tr key={them}>
                  <td>{theirs ? <TeamTag team={theirs} size={18} owner={them} /> : <OwnerLink name={them} />}</td>
                  <td className={`r strong ${r[0] > r[1] ? 'good' : r[0] < r[1] ? 'bad' : ''}`}>{r[0]}-{r[1]}</td>
                  <td>{(o.meets.get(them) ?? []).map((m, i) => {
                    const g = gameFor(m)
                    const text = `${m.res} ${m.team === m.home ? `${m.hs}-${m.as}` : `${m.as}-${m.hs}`} · ${m.year} Wk ${m.week}`
                    return <span key={i} style={{ marginRight: 10, whiteSpace: 'nowrap' }}>{g ? <Link to={`/games/${g.id}`}>{text}</Link> : <span className="muted">{text}</span>}</span>
                  })}</td>
                </tr>)
            })}</tbody></table>
        )}
      </Card>

      <Card className="section" title="Trades" sub={mine ? `Trades the ${mine.name} have been in` : undefined} flush>
        {trades.loading ? <Loading /> : trades.error ? <div className="empty">Trades aren’t available here.</div> : myTrades.length === 0 ? <div className="empty">No trades to show yet.</div> : (
          <table className="t"><tbody>{myTrades.map(t => (
            <tr key={t.id}>
              <td><Link to={`/trades/${t.id}`}>{t.id}</Link></td>
              <td>{t.teams.map(x => <span key={x} style={{ marginRight: 8 }}><Logo team={x} size={18} /> {x}</span>)}</td>
              <td><span className="pill">{t.status}</span>{t.viaOffer ? <small className="muted"> · from an offer</small> : ''}</td>
              <td className="muted">{day(t.at.updated ?? t.at.created)}</td>
            </tr>))}</tbody></table>
        )}
      </Card>
    </div>
  )
}
