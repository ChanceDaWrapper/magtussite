import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { sf, useFiles, useSeason, type NewsWeek, type Player, type Story } from '../lib/data'
import { playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { teamWash } from '../lib/look'
import { Avatar, Card, Loading, Logo, PageHead, slug } from '../components/ui'

// Every week's stories: the lead, the featured three, every other headline, the storylines and the week's graphics.
export default function News() {
  const { season } = useSeason()
  const { league } = useLeague()
  const f = useFiles<{ news: NewsWeek[] | null; players: Player[] }>({ news: sf(season, 'news'), players: sf(season, 'players') })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const [params, setParams] = useSearchParams()
  const [zoom, setZoom] = useState<{ src: string; title: string } | null>(null)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(null)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  if (!f) return <Loading />
  const weeks = [...(f.news ?? [])].sort((a, b) => b.week - a.week)
  if (!weeks.length) return (
    <div>
      <PageHead eyebrow={`${league.year} season`} title="News" />
      <div className="empty">No stories for the {league.year} season{season !== league.season ? '' : ' yet'}. The newsroom writes up every week the owners play, starting with the current season.</div>
    </div>
  )
  const w = Number(params.get('w')) || weeks[0].week
  const wk = weeks.find(x => x.week === w) ?? weeks[0]
  const real = wk.stories.filter(s => !s.fw && s.body)
  const lead = real[0]
  const featured = real.slice(1, 4)
  const rest = wk.stories.filter(s => s !== lead && !featured.includes(s))

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · the newsroom`} title={`Week ${wk.week} news`}>
        {wk.written ? 'Some stories written by the commissioner’s desk; the rest from the box scores.' : 'Written from the league data: the box scores, the lines, the standings, the playoff race and league history. The biggest stories lead.'}{' '}
        <Link to={`/schedule?w=${wk.week}`} style={{ fontWeight: 700 }}>Week {wk.week} scores →</Link>
      </PageHead>

      <div className="jump">
        {weeks.map(x => <a key={x.week} href={`?w=${x.week}`} onClick={e => { e.preventDefault(); setParams({ w: String(x.week) }) }}
          style={x.week === wk.week ? { background: 'var(--surface-3)', color: 'var(--ink)' } : undefined}>Wk {x.week}</a>)}
      </div>

      {lead && <Lead s={lead} players={players} />}

      {featured.length > 0 && (
        <div className="grid g3 section">
          {featured.map(s => <StoryCard key={s.gameId} s={s} players={players} />)}
        </div>
      )}

      <div className="grid g-main section">
        <Card title="Around the league" sub={`Every other week ${wk.week} game`}>
          {rest.map(s => {
            const homeWon = s.hs >= s.as
            return (
              <Link key={s.gameId} to={`/games/${s.gameId}`} className="headline-row">
                <Logo team={homeWon ? s.home : s.away} size={26} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <b style={{ display: 'block' }}>{s.head}</b>
                  {s.dek ? <div className="muted" style={{ fontSize: 13 }}>{s.dek}</div>
                    : s.body && <div className="muted" style={{ fontSize: 13 }}>{s.body.slice(0, 140)}{s.body.length > 140 ? '…' : ''}</div>}
                </div>
                <span className="num muted nowrap">{s.away} {s.as}, {s.home} {s.hs}</span>
              </Link>
            )
          })}
        </Card>
        <Card title="Storylines" sub="Read between the lines">
          {wk.storylines.map((x, i) => {
            const p = x.player ? players.get(x.player) : undefined
            return (
              <div key={i} className="storyline">
                <span className="bar" style={{ background: x.color }} />
                <div style={{ minWidth: 0 }}>
                  <div className="kick-s" style={{ color: 'var(--ink-2)' }}>{x.kind}</div>
                  <b style={{ display: 'block' }}>{x.head}</b>
                  <div className="muted" style={{ fontSize: 13 }}>{x.sub}</div>
                </div>
                {p ? <Link to={`/players/${p.id}`}><Avatar player={p} size={40} /></Link> : x.team ? <Link to={`/teams/${slug(x.team)}`}><Logo team={x.team} size={36} /></Link> : null}
              </div>
            )
          })}
          {!wk.storylines.length && <div className="empty">No storylines this week.</div>}
        </Card>
      </div>

      {wk.images.length > 0 && (
        <div className="section">
          <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>The week in graphics</h2><span className="sub muted">Tap one to see it full size</span></div>
          <div className="gallery">
            {wk.images.map(im => (
              <button key={im.src} onClick={() => setZoom(im)}>
                <img src={`/${im.src}`} alt={im.title} loading="lazy" />
                <span>{im.title}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {zoom && (
        <div className="lightbox" onClick={() => setZoom(null)} role="dialog" aria-label={zoom.title}>
          <div><img src={`/${zoom.src}`} alt={zoom.title} /><div className="cap">{zoom.title}</div></div>
        </div>
      )}
    </div>
  )
}

function winner(s: Story) {
  return s.hs >= s.as ? s.home : s.away
}

function Lead({ s, players }: { s: Story; players: Map<number, Player> }) {
  const { teams } = useLeague()
  const t = teams.get(winner(s))
  const star = s.star ? players.get(s.star) : undefined
  return (
    <Link to={`/games/${s.gameId}`} className="news-lead fade-in" style={{ background: teamWash(t) }}>
      <img className="ghost-logo" src={`/logos/${slug(winner(s))}.png`} alt="" />
      <div style={{ position: 'relative' }}>
        {s.kick && <span className="kick-b">{s.kick}</span>}
        <h2>{s.head}</h2>
        {s.dek && <div className="news-dek">{s.dek}</div>}
        {(s.paras?.length ? s.paras : [s.body ?? '']).map((t, i) => <p key={i} style={{ marginTop: i ? 10 : 0 }}>{t}</p>)}
        <div className="scoreline">
          <Logo team={s.away} size={30} /> {s.away} {s.as}
          <span style={{ opacity: .6 }}>·</span>
          <Logo team={s.home} size={30} /> {s.home} {s.hs}
        </div>
      </div>
      {star?.img && <img className="portrait" src={star.img} alt={star.name} referrerPolicy="no-referrer" onError={e => { e.currentTarget.style.display = 'none' }} />}
    </Link>
  )
}

function StoryCard({ s, players }: { s: Story; players: Map<number, Player> }) {
  const { teams } = useLeague()
  const t = teams.get(winner(s))
  const star = s.star ? players.get(s.star) : undefined
  return (
    <Link to={`/games/${s.gameId}`} className="story fade-in">
      <div className="band" style={{ background: teamWash(t, 90) }} />
      <div className="in">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {s.kick && <span className="kick-s">{s.kick}</span>}
          <span className="muted num" style={{ marginLeft: 'auto', fontSize: 12.5 }}>{s.away} {s.as}, {s.home} {s.hs}</span>
        </div>
        <h3>{s.head}</h3>
        {s.dek && <div className="muted" style={{ fontSize: 12.5, marginBottom: 6 }}>{s.dek}</div>}
        {(s.paras?.length ? s.paras.slice(0, 2) : [s.body ?? '']).map((t, i) => <p key={i} style={{ marginTop: i ? 8 : 0 }}>{t}</p>)}
        {(s.paras?.length ?? 0) > 2 && <div className="label" style={{ marginTop: 10, color: 'var(--accent-ink)' }}>Full story →</div>}
        {star && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 }}>
            <Avatar player={star} size={30} /><small className="muted"><b style={{ color: 'var(--ink)' }}>{star.name}</b> · {star.pos} · {star.team}</small>
          </div>
        )}
      </div>
    </Link>
  )
}
