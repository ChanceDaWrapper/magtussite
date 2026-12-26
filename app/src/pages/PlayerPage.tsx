import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { careerRowsOf, sf, useFiles, useSeason, type CardsFile, type CareersFile, type Kind, type Player, type Stats, type Table, type ValueRow } from '../lib/data'
import { playerMap } from '../lib/derive'
import { AbilityEligibility } from '../components/AbilityEligibility'
import { useLeague } from '../lib/league'
import { useHue } from '../lib/hue'
import { CAT, COL_LABEL, KIND_LABEL, leaders, passerRating, seasonLines, v, type Cat } from '../lib/stats'
import { fmtValue, height, money, ordinal } from '../lib/format'
import { pickEquiv } from '../lib/pickequiv'
import { Avatar, Card, DevPill, Loading, Logo, PlayerTag, SeasonSwitch, Tabs, TeamTag, slug } from '../components/ui'
import { Columns, LineChart, Meter, Radar, TipRow } from '../components/charts'
import {
  ABILITY_COLOR, ARCHETYPES, ROLE, ROLE_NAME, archScore, label, pctTier, peersOf, percentile, ratingMap, sectionsFor, similar, tierColor,
  type Ratings,
} from '../lib/card'

type Logs = Record<Kind, Table>

const TILES: Record<string, string[]> = {
  QB: ['passYds', 'passTD', 'rating', 'rushYds'],
  HB: ['rushYds', 'rushTD', 'ypc', 'recYds'],
  WR: ['recYds', 'rec', 'recTD', 'scrim'],
  TE: ['recYds', 'rec', 'recTD', 'scrim'],
  DL: ['sacks', 'tkl', 'ff', 'takeaways'],
  LB: ['tkl', 'sacks', 'ints', 'pd'],
  DB: ['ints', 'pd', 'tkl', 'takeaways'],
  K: ['fgm', 'fgLong'],
}
const LOG_KINDS: Record<string, Kind[]> = {
  QB: ['passing', 'rushing'], HB: ['rushing', 'receiving'], WR: ['receiving', 'rushing'], TE: ['receiving'],
  DL: ['defense'], LB: ['defense'], DB: ['defense'], K: ['kicking'], OL: [],
}
const CHART_COL: Record<Kind, string> = { passing: 'yds', rushing: 'yds', receiving: 'yds', defense: 'tkl', kicking: 'fgm', punting: 'yds', blocking: 'dp' }
const CAREER_COLS: Record<string, [string, string][]> = {
  QB: [['pass_comp', 'Cmp'], ['pass_att', 'Att'], ['pass_yds', 'Yds'], ['pass_td', 'TD'], ['pass_int', 'Int'], ['rush_yds', 'Rush'], ['rush_td', 'Rush TD']],
  HB: [['rush_att', 'Att'], ['rush_yds', 'Yds'], ['rush_td', 'TD'], ['rec', 'Rec'], ['rec_yds', 'Rec Yds'], ['rec_td', 'Rec TD'], ['fumbles', 'Fum']],
  WR: [['rec', 'Rec'], ['rec_yds', 'Yds'], ['rec_td', 'TD'], ['rush_yds', 'Rush']],
  TE: [['rec', 'Rec'], ['rec_yds', 'Yds'], ['rec_td', 'TD']],
  DEF: [['tackles', 'Tkl'], ['sacks', 'Sk'], ['def_int', 'Int'], ['pd', 'PD'], ['ff', 'FF'], ['fr', 'FR'], ['def_td', 'TD'], ['tfl', 'TFL']],
  K: [['fgm', 'FGM'], ['fga', 'FGA'], ['fg50', '50+'], ['xpm', 'XPM']],
}
const DEV_NAME = ['Normal', 'Star', 'Superstar', 'X-Factor']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0)

function rankOf(lines: ReturnType<typeof seasonLines>, players: Map<number, Player>, cat: Cat, id: number) {
  const all = leaders(lines, players, cat, 2000)
  const i = all.findIndex(l => l.id === id)
  return i < 0 ? null : i + 1
}

/** One rating: bar to 99 with the position's average marked, the number, and his percentile at the position. */
/** One rating as a dial: a 300° arc from bottom left, over the top, to bottom right, filled to the rating
 *  (out of 99) and coloured by his percentile at the position. */
const DIAL_R = 40, DIAL_C = 2 * Math.PI * DIAL_R, DIAL_ARC = (DIAL_C * 300) / 360
function RatingDial({ k, x, avg, q }: { k: string; x: number; avg: number; q: number }) {
  const p = Math.max(1, Math.round(q * 100)), c = pctTier(q)
  return (
    <div className="dial" title={`${label(k)}: ${x} · position average ${avg.toFixed(0)} · better than ${p}% at his position`}>
      <div className="dial-ring">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r={DIAL_R} className="dial-track" strokeDasharray={`${DIAL_ARC} ${DIAL_C}`} transform="rotate(120 50 50)" />
          <circle cx="50" cy="50" r={DIAL_R} stroke={c} strokeDasharray={`${Math.max(0.5, (DIAL_ARC * Math.min(99, x)) / 99)} ${DIAL_C}`} transform="rotate(120 50 50)" />
        </svg>
        <b className="num">{x}</b>
      </div>
      <span className="dial-l">{label(k)}</span>
      <span className="dial-q" style={{ color: c }}>{ordinal(p)}</span>
    </div>
  )
}

export default function PlayerPage() {
  // /players/P000123 is a person (permanent id: the same player in any season); /players/555223330 is a rosterId,
  // which only means someone within the season that's picked.
  const { id } = useParams()
  const urlUid = id && /^P\d+$/.test(id) ? id : null
  const nav = useNavigate()
  const { season, setSeason, index } = useSeason()
  const { teams, league } = useLeague()
  const f = useFiles<{ players: Player[]; stats: Stats; logs: Logs; careers: CareersFile | null; value: ValueRow[] | null; cards: CardsFile | null }>({
    players: sf(season, 'players'), stats: sf(season, 'stats'), logs: sf(season, 'gamelogs'), careers: 'careers.json', value: sf(season, 'value'),
    cards: sf(season, 'cards'),
  })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const pid = urlUid ? (f?.players.find(q => q.uid === urlUid)?.id ?? NaN) : Number(id)
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  const ratings = useMemo(() => ratingMap(f?.cards ?? null), [f])
  const [kindPick, setKindPick] = useState<Kind | null>(null)
  const [view, setView] = useState<'pos' | 'all'>('pos')
  const [maddenPick, setMaddenPick] = useState<string | null>(null)
  const hueTeam = (() => { const q = playerMap(f?.players ?? []).get(pid); return q?.team ? teams.get(q.team) : undefined })()
  useHue(hueTeam?.bright, hueTeam?.color2)
  if (!f) return <Loading />
  const p = players.get(pid)
  const uid = p?.uid ?? urlUid
  const careerRows = careerRowsOf(f.careers?.careers, uid, uid ? undefined : pid)
  // his seasons on the site: matched on Madden and year together (two Maddens can share a calendar year)
  const playedSeasons = (index?.seasons ?? []).filter(s => careerRows.some(r => Number(r.year) === s.year && (!s.madden || !r.madden || r.madden === s.madden))).map(s => s.season)
  // Switching years follows the person: the page moves to his permanent id, which finds him in the new season.
  const pickYear = (s: number) => { if (uid && uid !== id) nav(`/players/${uid}`, { replace: true }); setSeason(s) }
  if (!p) return (
    <div className="empty">
      That player isn’t on a roster this season.
      {playedSeasons.length > 0 && <div style={{ margin: '12px 0 4px' }}><div className="label" style={{ marginBottom: 6 }}>He played in</div><div style={{ display: 'flex', justifyContent: 'center' }}><SeasonSwitch only={playedSeasons} min={1} onPick={pickYear} /></div></div>}
      <div style={{ marginTop: 8 }}><Link to="/stats">Back to stats</Link></div>
    </div>
  )

  const team = p.team ? teams.get(p.team) : undefined
  const color = team?.bright ?? 'var(--s1)'
  const line = lines.get(pid) ?? {}
  const tiles = (TILES[p.group] ?? []).map(k => CAT[k]).filter(() => Object.keys(line).length > 0)   // none before his first stat
  const kinds = (LOG_KINDS[p.group] ?? (['passing', 'rushing', 'receiving', 'defense'] as Kind[])).filter(k => line[k])
  const allKinds = (Object.keys(KIND_LABEL) as Kind[]).filter(k => k !== 'blocking' && line[k])   // blocking has season totals, no game log
  const kind = kindPick && allKinds.includes(kindPick) ? kindPick : kinds[0] ?? allKinds[0]
  const logT = kind ? f.logs?.[kind] : undefined
  const logCols = logT?.cols ?? []
  const myLogs = logT ? logT.rows.filter(r => r[0] === pid).map(r => Object.fromEntries(logCols.map((c, i) => [c, r[i]]))) : []
  const statCols = logCols.filter(c => !['id', 'week', 'team', 'opp'].includes(c))
  const chartCol = kind ? CHART_COL[kind] : 'yds'
  const careerKey = ['QB', 'HB', 'WR', 'TE', 'K'].includes(p.group) ? p.group : 'DEF'

  // ---- the card ----
  const role = ROLE[p.pos] ?? p.pos
  const me: Ratings = ratings.get(pid) ?? p.ratings ?? {}
  const info = f.cards?.info[String(pid)]
  const peers = peersOf(role, f.players, ratings)
  const peerVals = (k: string) => peers.map(q => ratings.get(q.id)![k] ?? 0)
  const stat = (k: string) => { const vals = peerVals(k); return { avg: mean(vals), q: percentile(me[k] ?? 0, vals), top: mean([...vals].sort((a, b) => b - a).slice(0, Math.max(1, Math.round(vals.length * 0.1)))) } }
  const sections = sectionsFor(role).map(s => ({ ...s, keys: s.keys.filter(k => me[k] !== undefined) })).filter(s => s.keys.length)
  const ovrRank = [...peers].sort((a, b) => b.ovr - a.ovr).findIndex(q => q.id === pid) + 1
  const archs = (ARCHETYPES[role] ?? []).map(a => {
    const score = archScore(me, a)
    const all = peers.map(q => archScore(ratings.get(q.id)!, a)).sort((x, y) => y - x)
    return { ...a, score, rank: all.findIndex(x => x <= score) + 1, of: all.length }
  }).sort((a, b) => b.score - a.score)
  const radarAxes = sections.filter(s => s.title !== 'Durability & mind').map(s => s.title)
  const sectionAvg = (r: Ratings, keys: string[]) => mean(keys.map(k => r[k] ?? 0))
  const radarKeys = sections.filter(s => s.title !== 'Durability & mind').map(s => s.keys)
  if (radarAxes.length < 4 && me.aware !== undefined) { radarAxes.push('Awareness'); radarKeys.push(['aware']) }
  const topPeers = [...peers].sort((a, b) => b.ovr - a.ovr).slice(0, Math.max(1, Math.round(peers.length * 0.1)))
  const radar = radarAxes.length >= 3 ? [
    { id: 'me', label: p.name, color, values: radarKeys.map(ks => sectionAvg(me, ks)), fill: true },
    { id: 'top', label: `Top 10% of ${ROLE_NAME[role] ?? role}`, color: 'var(--accent, #f2c84b)', values: radarKeys.map(ks => mean(topPeers.map(q => sectionAvg(ratings.get(q.id)!, ks)))) },
    { id: 'avg', label: 'Position average', color: 'var(--muted)', values: radarKeys.map(ks => mean(peers.map(q => sectionAvg(ratings.get(q.id)!, ks)))), dash: true },
  ] : []
  const sims = similar(p, role, peers, ratings)
  const history = info?.history ?? []
  const allRatings = Object.entries(me).filter(([, x]) => x !== null).sort((a, b) => b[1] - a[1])
  const tvRank = p.tv != null ? f.players.filter(q => (q.tv ?? -Infinity) > p.tv!).length + 1 : null
  const tradeRank = info?.trade ? (Object.values(f.cards?.info ?? {}).filter(i => (i.trade ?? 0) > info.trade!).length + 1) : null
  const perYear = p.salary && p.years ? p.salary / p.years : null
  const born = info?.born && info.born[0] ? `${info.born[1] ? MONTHS[info.born[1] - 1] + ' ' : ''}${info.born[2] ?? ''}${info.born[2] ? ', ' : ''}${info.born[0]}` : null

  // ---- what makes this player this player: his standout ratings, the soft spot, a fingerprint of all of them ----
  const keyRatings = sections.filter(x => x.title !== 'Durability & mind').flatMap(x => x.keys)
  const fingerprint = keyRatings.map(k => ({ k, v: me[k] ?? 0, q: stat(k).q }))
  const sig = [...fingerprint].sort((a, b) => b.q - a.q || b.v - a.v)
  const weak = fingerprint.length > 3 ? [...fingerprint].sort((a, b) => a.q - b.q || a.v - b.v)[0] : null
  const tier = p.ovr >= 95 ? { name: 'Legend', color: '#ffd34d' } : p.ovr >= 90 ? { name: 'Elite', color: '#ffb84d' } : p.ovr >= 85 ? { name: 'Star', color: '#7fd1ff' }
    : p.ovr >= 80 ? { name: 'Starter', color: '#7be0a8' } : p.ovr >= 74 ? { name: 'Rotation', color: '#c9cbd6' } : { name: 'Depth', color: '#9aa0b4' }
  const devKey = p.dev === 'X-Factor' ? 'xf' : p.dev === 'Superstar' ? 'ss' : p.dev === 'Star' ? 'st' : 'no'
  const tagline = [
    archs[0] ? `${archs[0].name} ${(ROLE_NAME[role] ?? role).replace(/s$/, '').toLowerCase()}` : (ROLE_NAME[role] ?? p.pos),
    sig[0] && sig[0].q >= 0.75 ? `elite ${label(sig[0].k).toLowerCase()}` : sig[0] ? `best trait: ${label(sig[0].k).toLowerCase()}` : null,
    p.yrs === 0 ? 'rookie season' : p.age >= 31 ? `veteran at ${p.age}` : p.age <= 23 ? `only ${p.age}` : null,
  ].filter(Boolean).join(' · ')

  return (
    <div>
      <section className={`pp-hero fade-in dev-${devKey}`} style={{ ['--tc' as string]: team?.color ?? '#333', ['--tc2' as string]: team?.color2 ?? '#111', ['--tb' as string]: color, ['--tier' as string]: tier.color }}>
        {p.team && <img className="pp-ghost" src={`/${team?.logo}`} alt="" />}
        <span className="pp-num display" aria-hidden>{p.num ?? ''}</span>
        <div className="pp-top">
          <div className="pp-portrait"><Avatar player={p} size={148} /><span className="pp-pos display">{p.pos}</span></div>
          <div className="pp-id">
            <div className="pp-eyebrow">
              {p.team ? <Link to={`/teams/${slug(p.team)}`}><Logo team={p.team} size={20} />{team?.city} {p.team}</Link> : <span>Free agent</span>}
              <span>#{p.num ?? '—'}</span><span>{ROLE_NAME[role] ?? p.pos}</span>
            </div>
            <h1 className="display"><small>{p.first}</small>{p.last}</h1>
            <div className="pp-tagline">{tagline}</div>
            <div className="pp-pills">
              <DevPill dev={p.dev} />
              {archs[0] && <span className="pill pp-pill">{archs[0].name}</span>}
              {p.yrs === 0 && <span className="pill gold">Rookie</span>}
              {(p.injury || p.injuryWeeks) && <span className="pill out">Injured{p.injuryWeeks ? ` · ${p.injuryWeeks} wk` : ''}</span>}
              {info?.ir && <span className="pill out">On IR</span>}
              {info?.block && <span className="pill gold">On the trade block</span>}
            </div>
            <div className="player-facts">
              <span><b>{p.age}</b> age</span>
              <span><b>{height(p.ht)}</b> {p.wt} lb</span>
              <span><b>{p.yrs === 0 ? 'Rookie' : p.yrs}</b>{p.yrs ? ' yrs pro' : ''}</span>
              {p.college && <span><b>{p.college}</b> college</span>}
              {perYear && <span><b>{money(perYear)}</b> / yr</span>}
            </div>
          </div>
          <div className="pp-shield">
            {p.team && <img className="pp-mark" src={`/${team?.logo}`} alt="" />}
            <div className="pp-tier">{tier.name}</div>
            <div className="n display">{p.ovr}</div>
            <div className="l">Overall</div>
            {ovrRank > 0 && <div className="s">{ordinal(ovrRank)} of {peers.length} {ROLE_NAME[role] ?? role}</div>}
            {info?.scheme && info.scheme !== p.ovr && <div className="s">{info.scheme} in scheme</div>}
            {p.tv != null && <Link to="/trade-values" className="s pp-tv" title="The league's trade value (No. 1 pick = 3,000)"><b>{fmtValue(p.tv)}</b> trade value{tvRank ? ` · ${ordinal(tvRank)}` : ''}{` · ${pickEquiv(p.tv)}`}</Link>}
          </div>
        </div>
        {sig.length > 0 && (
          <div className="pp-sig">
            <div className="pp-sig-col">
              <span className="pp-sig-h">Signature traits</span>
              <div className="pp-sig-row">
                {sig.slice(0, 3).map(x => <span key={x.k} className="pp-trait" style={{ ['--pt' as string]: pctTier(x.q) }} title={`Better than ${Math.round(x.q * 100)}% of ${ROLE_NAME[role] ?? role}`}><b>{x.v}</b><span>{label(x.k)}<small>{ordinal(Math.max(1, Math.round(x.q * 100)))} pct</small></span></span>)}
                {weak && <span className="pp-trait weak" style={{ ['--pt' as string]: pctTier(weak.q) }} title="His lowest rating that matters at the position"><b>{weak.v}</b><span>{label(weak.k)}<small>Softest spot · {ordinal(Math.max(1, Math.round(weak.q * 100)))} pct</small></span></span>}
              </div>
            </div>
          </div>
        )}
        {tiles.length > 0 && (
          <div className="stat-tiles pp-tiles">
            {tiles.map(cat => {
              const val = cat.get(line)
              const rk = val ? rankOf(lines, players, cat, pid) : null
              return (
                <div className="tile" key={cat.key}>
                  <div className="label">{cat.label}</div>
                  <div className="v">{cat.fmt ? cat.fmt(val) : Math.round(val).toLocaleString()}</div>
                  <div className="d">{rk ? `${ordinal(rk)} in the league` : 'Not ranked'}</div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {Object.keys(me).length > 0 && (
        <div className="grid g-main">
          <Card title={view === 'pos' ? `What matters for ${ROLE_NAME[role] ?? role}` : 'Every rating'}
            sub={view === 'pos' ? `Dial fills to the rating · colour and small number = his percentile among the league’s ${peers.length} ${ROLE_NAME[role] ?? role}` : 'Highest first, against his position'}
            right={<Tabs value={view} onChange={setView} options={[{ v: 'pos', label: 'Position' }, { v: 'all', label: 'All' }]} />}>
            {view === 'pos' ? (
              <div className="card-sections">
                {sections.map(s => {
                  const avgQ = mean(s.keys.map(k => stat(k).q))
                  return (
                    <div key={s.title}>
                      <div className="card-section-head"><span className="label">{s.title}</span><span className="label" style={{ color: pctTier(avgQ) }}>{ordinal(Math.max(1, Math.round(avgQ * 100)))} pct</span></div>
                      <div className="dial-grid">{s.keys.map(k => { const st = stat(k); return <RatingDial key={k} k={k} x={me[k]} avg={st.avg} q={st.q} /> })}</div>
                    </div>
                  )
                })}
                <div className="dial-legend">{([['90th+', 0.95], ['70th', 0.75], ['50th', 0.55], ['40th', 0.45], ['under 40th', 0.2]] as [string, number][]).map(([l, q]) => <span key={l}><i style={{ background: pctTier(q) }} />{l}</span>)}</div>
              </div>
            ) : (
              <div className="dial-grid all">
                {allRatings.map(([k, x]) => { const st = stat(k); return <RatingDial key={k} k={k} x={x} avg={st.avg} q={st.q} /> })}
              </div>
            )}
          </Card>
          <div className="grid" style={{ alignContent: 'start' }}>
            {radar.length > 0 && (
              <Card title="Profile" sub="Average of each group of ratings">
                <Radar axes={radarAxes} series={radar} />
              </Card>
            )}
            {archs.length > 0 && (
              <Card title="Archetype fit" sub={`Built from his ratings, ranked among the league’s ${ROLE_NAME[role] ?? role}`}>
                {archs.map((a, i) => (
                  <div className="rating-row" key={a.name} style={{ gridTemplateColumns: '110px 1fr 34px 64px' }}>
                    <span className={i === 0 ? 'strong' : 'ink2'}>{a.name}</span>
                    <Meter value={a.score} max={99} color={i === 0 ? color : 'var(--s1)'} />
                    <span className="v">{a.score.toFixed(0)}</span>
                    <small className="muted" style={{ textAlign: 'right' }}>{ordinal(a.rank)} of {a.of}</small>
                  </div>
                ))}
              </Card>
            )}
          </div>
        </div>
      )}

      {(info?.abilities.length ?? 0) > 0 && (
        <div className="section">
          <Card title="Abilities" sub={`${p.dev} abilities and what unlocks them`}>
            <div className="ability-grid">
              {info!.abilities.map(([title, rank, at]) => {
                const a = f.cards!.abilities[title]
                const live = !at || p.ovr >= at
                return (
                  <div key={title} className="ability" style={{ borderTopColor: ABILITY_COLOR[rank] ?? 'var(--border)', opacity: live ? 1 : 0.62 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                      <b>{title}</b>
                      <span className="label" style={{ color: ABILITY_COLOR[rank] }}>{rank}</span>
                    </div>
                    <small className="muted">{live ? (at ? `Unlocked (needs ${at} OVR)` : 'Unlocked') : `Unlocks at ${at} OVR (${at! - p.ovr} to go)`}{a?.passive ? ' · passive' : ''}</small>
                    {a?.desc && <p>{a.desc}</p>}
                    {a?.on && <div className="ab-line"><span className="good">▲</span> {a.on}</div>}
                    {a?.off && <div className="ab-line"><span className="bad">▼</span> {a.off}</div>}
                  </div>
                )
              })}
            </div>
          </Card>
        </div>
      )}

      <div className="grid g3 section">
        <Card title="Contract">
          <dl className="kv">
            <dt>Total value</dt><dd>{p.salary ? `${money(p.salary)} over ${p.years ?? '—'} yrs` : '—'}</dd>
            <dt>Average / yr</dt><dd>{money(perYear)}</dd>
            <dt>Signing bonus</dt><dd>{money(info?.bonus)}</dd>
            <dt>Cap hit</dt><dd>{money(p.capHit)}</dd>
            <dt>Years left</dt><dd>{p.left ?? '—'}{p.left === 0 || p.left === 1 ? <small className="muted"> · contract year</small> : null}</dd>
            <dt>If cut</dt><dd>{info?.cutSave || info?.cutPen ? <>saves {money(info?.cutSave)} <small className="muted">· {money(info?.cutPen)} dead</small></> : '—'}</dd>
            <dt>Trade value</dt><dd>{p.tv != null ? <>{fmtValue(p.tv)} {tvRank && <small className="muted">· {ordinal(tvRank)} in the league</small>} <small className="muted">· {pickEquiv(p.tv)}</small></> : '—'}</dd>
            <dt>Madden trade value</dt><dd>{info?.trade ? <>{info.trade.toLocaleString()} {tradeRank && <small className="muted">· {ordinal(tradeRank)} in the league</small>}</> : '—'}</dd>
          </dl>
        </Card>
        <Card title="Bio">
          <dl className="kv">
            <dt>Born</dt><dd>{born ?? '—'} <small className="muted">(age {p.age})</small></dd>
            <dt>Hometown</dt><dd>{info?.home ?? '—'}</dd>
            <dt>College</dt><dd>{p.college ?? '—'}</dd>
            <dt>Height / weight</dt><dd>{height(p.ht)} · {p.wt} lb</dd>
            <dt>Drafted</dt><dd>{p.draft[0] && p.draft[0] < 8 ? `Round ${p.draft[0]}, pick ${p.draft[1]}${p.rookieYear ? ` (${p.rookieYear})` : ''}` : 'Undrafted'}</dd>
            <dt>Experience</dt><dd>{p.yrs === 0 ? 'Rookie' : `${p.yrs} years`}</dd>
            {info?.legacy ? <><dt>Legacy score</dt><dd>{info.legacy.toLocaleString()}</dd></> : null}
          </dl>
        </Card>
        <Card title="Scouting grades" sub="The game’s grades out of 100">
          {info && Object.keys(info.grades).length ? Object.entries(info.grades).map(([k, x]) => (
            <div className="rating-row" key={k}>
              <span className="ink2" style={{ textTransform: 'capitalize' }}>{k}</span>
              <Meter value={x} max={100} color={tierColor(x)} />
              <span className="v">{x}</span>
            </div>
          )) : <div className="muted">No grades in the export.</div>}
          {me.injury !== undefined && <div className="muted" style={{ fontSize: 12.5, marginTop: 10 }}>Durability: injury {me.injury}, toughness {me.tough ?? '—'}, stamina {me.stamina ?? '—'}.</div>}
        </Card>
      </div>

      <div className="grid g2 section">
        <Card title="OVR by season" sub={history.length > 1 ? `${history[0][0]}–${history[history.length - 1][0]} in this league` : 'His first saved season'}>
          {history.length > 1 ? (
            <>
              <LineChart height={200} x={history.map(h => String(h[0]))} yDomain={[Math.max(40, Math.min(...history.map(h => h[1] ?? 99)) - 5), 99]}
                series={[{ id: 'ovr', label: 'OVR', color, values: history.map(h => h[1]) }]} />
              <div className="muted" style={{ fontSize: 12.5, display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 6 }}>
                {history.map(h => <span key={h[0]}>{h[0]}: <b style={{ color: 'var(--ink)' }}>{h[1]}</b> {DEV_NAME[h[2] ?? 0]}{h[3] && h[3] !== p.team ? ` · ${h[3]}` : ''}</span>)}
              </div>
            </>
          ) : <div className="empty">OVR history starts once he’s been in the league a season.</div>}
        </Card>
        <Card title="Most similar" sub={`The ${ROLE_NAME[role] ?? role} whose ratings are closest to his`}>
          {sims.length ? sims.map(s => (
            <div className="leader-row" key={s.q.id}>
              <PlayerTag player={s.q} size={32} sub={`${s.q.pos} · ${s.q.team ?? 'FA'} · ${s.q.ovr} OVR`} />
              <span className="v" title="Ratings similarity">{Math.round(s.sim * 100)}%</span>
            </div>
          )) : <div className="muted">—</div>}
          <div style={{ marginTop: 10 }}><Link className="label" to={`/compare?ids=${[pid, ...sims.slice(0, 2).map(s => s.q.id)].join(',')}`}>Compare them →</Link></div>
        </Card>
      </div>

      <div className="grid g-main section">
        <Card title="Game log" sub={kind ? `${KIND_LABEL[kind]} · ${COL_LABEL[chartCol] ?? chartCol} by week` : ''}
          right={<div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <SeasonSwitch only={playedSeasons} onPick={pickYear} />
            {allKinds.length > 1 && <Tabs value={kind} onChange={k => setKindPick(k)} options={allKinds.map(k => ({ v: k, label: KIND_LABEL[k] }))} />}
          </div>}>
          {myLogs.length ? (
            <>
              <Columns height={200} cols={myLogs.map(r => ({ key: String(r.week), label: `W${r.week}`, value: Number(r[chartCol] ?? 0), color }))}
                tip={c => {
                  const r = myLogs.find(x => String(x.week) === c.key)!
                  return <><div className="tip-title">Week {r.week} · vs {String(r.opp ?? '')}</div>{statCols.slice(0, 6).map(sc => <TipRow key={sc} label={COL_LABEL[sc] ?? sc} value={String(r[sc])} bold={sc === chartCol} />)}</>
                }} />
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table className="t">
                  <thead><tr><th>Week</th><th>Opp</th>{statCols.map(c => <th key={c} className="r">{COL_LABEL[c] ?? c}</th>)}{kind === 'passing' && <th className="r">Rating</th>}</tr></thead>
                  <tbody>
                    {myLogs.map(r => (
                      <tr key={String(r.week)}>
                        <td>W{String(r.week)}</td><td>{r.opp ? <TeamTag team={String(r.opp)} abbr size={18} /> : '—'}</td>
                        {statCols.map(c => <td key={c} className="r">{String(r[c] ?? 0)}</td>)}
                        {kind === 'passing' && <td className="r">{passerRating(r).toFixed(1)}</td>}
                      </tr>
                    ))}
                    {kind && line[kind] && (
                      <tr style={{ fontWeight: 700 }}>
                        <td>Total</td><td>{v(line[kind], 'g')} G</td>
                        {statCols.map(c => <td key={c} className="r">{String(line[kind]?.[c] ?? 0)}</td>)}
                        {kind === 'passing' && <td className="r">{passerRating(line.passing).toFixed(1)}</td>}
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          ) : <div className="empty">No game-by-game stats for this player this season.</div>}
        </Card>
        {(() => {
          const val = f.value?.find(x => x.id === pid)
          const vpeers = (f.value ?? []).filter(x => x.group === val?.group && x.g >= 3).sort((a, b) => b.value - a.value)
          const rk = val ? vpeers.findIndex(x => x.id === pid) + 1 : 0
          return (
            <Card title="Value to his team" right={<Link to={`/compare?ids=${pid}`} className="label">Compare →</Link>}>
              {val ? (
                <dl className="kv">
                  <dt>Value over replacement</dt><dd>{val.value.toFixed(0)} <small className="muted">({rk ? `${ordinal(rk)} among ${val.group}s` : '—'})</small></dd>
                  <dt>Share of team offense</dt><dd>{(val.share * 100).toFixed(1)}%</dd>
                  <dt>Production</dt><dd>{val.prod.toFixed(0)} <small className="muted">vs {val.repl.toFixed(0)} replacement</small></dd>
                </dl>
              ) : <div className="muted" style={{ fontSize: 13.5 }}>Value is measured for QBs, backs, receivers and tight ends with stats this season.</div>}
            </Card>
          )
        })()}
      </div>

      {careerRows.length > 0 && (() => {
        // Which Madden each season was (older builds had no column: the league's current one)
        const maddenOf = (r: Record<string, unknown>) => String(r.madden ?? league.madden ?? '')
        const maddens = [...new Set(careerRows.map(maddenOf))].filter(Boolean).sort((a, b) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, '')))
        const pick = maddenPick && (maddenPick === 'all' || maddens.includes(maddenPick)) ? maddenPick : (maddens.includes(league.madden ?? '') ? league.madden! : maddens.at(-1) ?? 'all')
        const shown = pick === 'all' ? careerRows : careerRows.filter(r => maddenOf(r) === pick)
        const cols = CAREER_COLS[careerKey]
        const total = (c: string) => shown.reduce((a, r) => a + Number(r[c] ?? 0), 0)
        return (
          <div className="section">
            <Card title="Career in the league" flush
              sub={pick === 'all' ? 'Every season in every Madden the league has played, regular season' : `${pick} seasons with this franchise league, regular season`}
              right={maddens.length ? <Tabs value={pick} onChange={setMaddenPick} options={[...maddens.map(m => ({ v: m, label: m })), { v: 'all', label: 'All' }]} /> : undefined}>
              <div className="table-wrap">
                <table className="t">
                  <thead><tr><th>Year</th>{pick === 'all' && <th>Madden</th>}<th>Team</th><th className="r">G</th>{cols.map(([, l]) => <th key={l} className="r">{l}</th>)}</tr></thead>
                  <tbody>
                    {shown.map(r => (
                      <tr key={`${maddenOf(r)}-${String(r.year)}-${String(r.team)}`}><td>{String(r.year)}</td>{pick === 'all' && <td className="muted">{maddenOf(r)}</td>}<td>{r.team ? <TeamTag team={String(r.team)} size={18} /> : '—'}</td><td className="r">{String(r.games ?? '')}</td>
                        {cols.map(([c]) => <td key={c} className="r">{Number(r[c] ?? 0).toLocaleString()}</td>)}</tr>
                    ))}
                    {shown.length > 1 && (
                      <tr style={{ fontWeight: 700 }}><td>Total</td>{pick === 'all' && <td className="muted">{new Set(shown.map(maddenOf)).size} Madden{new Set(shown.map(maddenOf)).size > 1 ? 's' : ''}</td>}<td className="muted">{shown.length} seasons</td>
                        <td className="r">{total('games')}</td>{cols.map(([c]) => <td key={c} className="r">{total(c).toLocaleString()}</td>)}</tr>
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )
      })()}

      <div className="section"><AbilityEligibility season={season} id={p.id} pos={p.pos} dev={p.dev} /></div>
    </div>
  )
}
