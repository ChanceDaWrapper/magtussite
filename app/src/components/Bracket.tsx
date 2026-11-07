import { Link } from 'react-router-dom'
import { useLeague } from '../lib/league'
import { Logo, slug } from './ui'

// A playoff bracket drawn as a real tree: AFC from the left, NFC from the right, the Super Bowl in the middle,
// connector lines showing who fed each game. The #1 seed's bye gets its own slot, and the wild card games are
// ordered so the lines stay true after reseeding (the #1 seed plays the lowest seed left).

export type BTeam = { seed: number | null; conf: string | null; owner?: string | null; inferred?: boolean }
export type BGame = { week: number; home: string; away: string; hs: number | null; as: number | null; how?: string | null; id?: number }
type Slot = { game?: BGame; bye?: string; tbd?: [string | null, string | null] }

const WC = 19, DIV = 20, CONF = 21, SB = 23

function won(g: BGame | undefined, team: string) {
  if (!g || g.hs === null || g.as === null) return null
  return (g.home === team ? g.hs > g.as : g.as > g.hs)
}
function winner(g: BGame | undefined) {
  if (!g || g.hs === null || g.as === null || g.hs === g.as) return null
  return g.hs > g.as ? g.home : g.away
}

/** The conference's slots, round by round: [wild card x4 (with the bye), divisional x2, championship x1]. */
function tree(conf: string, teams: Record<string, BTeam>, games: BGame[]): Slot[][] {
  const inConf = (g: BGame) => (teams[g.home]?.conf ?? teams[g.away]?.conf) === conf
  const seed = (t: string) => teams[t]?.seed ?? 99
  const wc = games.filter(g => g.week === WC && inConf(g))
  const dv = games.filter(g => g.week === DIV && inConf(g))
  const cf = games.filter(g => g.week === CONF && inConf(g))
  const wcTeams = new Set(wc.flatMap(g => [g.home, g.away]))
  const seeded = Object.entries(teams).filter(([, t]) => t.conf === conf && t.seed && t.seed <= 7).sort((a, b) => (a[1].seed ?? 9) - (b[1].seed ?? 9)).map(([n]) => n)
  const bye = dv.flatMap(g => [g.home, g.away]).find(t => !wcTeams.has(t)) ?? seeded[0] ?? null
  const fed = (t: string | null) => wc.find(g => t && (g.home === t || g.away === t))
  let wcSlots: Slot[]
  let dvSlots: Slot[]
  if (dv.length === 2 && bye) {
    const a = dv.find(g => g.home === bye || g.away === bye)!
    const b = dv.find(g => g !== a)!
    const x = a.home === bye ? a.away : a.home
    wcSlots = [{ bye }, { game: fed(x) }, { game: fed(b.home) }, { game: fed(b.away) }]
    dvSlots = [{ game: a }, { game: b }]
  } else {
    const bySeed = (low: number) => wc.find(g => Math.min(seed(g.home), seed(g.away)) === low)
    const ordered = wc.length && seeded.length ? [bySeed(4), bySeed(3), bySeed(2)] : [wc[0], wc[1], wc[2]]
    const proj = (hi: number, lo: number): Slot => ({ tbd: [seeded[hi - 1] ?? null, seeded[lo - 1] ?? null] })
    wcSlots = [{ bye: bye ?? undefined },
      ordered[0] ? { game: ordered[0] } : proj(4, 5), ordered[1] ? { game: ordered[1] } : proj(3, 6), ordered[2] ? { game: ordered[2] } : proj(2, 7)]
    dvSlots = dv.length ? [{ game: dv[0] }, dv[1] ? { game: dv[1] } : { tbd: [null, null] }] : [{ tbd: [bye, null] }, { tbd: [null, null] }]
  }
  return [wcSlots, dvSlots, [cf[0] ? { game: cf[0] } : { tbd: [null, null] }]]
}

function TeamRow({ team, score, state, info, names, abbr }: {
  team: string | null; score: number | null; state: boolean | null; info?: BTeam; names: Record<string, string>; abbr?: boolean
}) {
  const { teams: T } = useLeague()
  if (!team) return <div className="bt-row tbd"><span className="bt-seed" /><span className="bt-name muted">TBD</span></div>
  const t = T.get(team)
  const owner = info?.owner ? (names[info.owner] ?? info.owner) : null
  return (
    <div className={`bt-row ${state === true ? 'win' : state === false ? 'lose' : ''}`} style={state === true && t ? { ['--tc' as string]: t.bright } : undefined}>
      <span className="bt-seed">{info?.seed ?? ''}</span>
      <Logo team={team} size={20} />
      <span className="bt-name">
        <b title={team}>{abbr ? (t?.abbr ?? team) : team}</b>
        {owner && <small title={info?.owner ?? ''}>{info?.inferred ? '≈ ' : ''}{owner}</small>}
      </span>
      <span className="bt-pts">{score ?? ''}</span>
    </div>
  )
}

function Box({ slot, teams, names, abbr, big }: { slot: Slot; teams: Record<string, BTeam>; names: Record<string, string>; abbr?: boolean; big?: boolean }) {
  if (slot.bye) {
    return (
      <div className="bt-box bye">
        <TeamRow team={slot.bye} score={null} state={null} info={teams[slot.bye]} names={names} abbr={abbr} />
        <div className="bt-byelabel">First-round bye</div>
      </div>
    )
  }
  if (slot.tbd || !slot.game) {
    const [a, b] = slot.tbd ?? [null, null]
    return (
      <div className="bt-box pending">
        <TeamRow team={b} score={null} state={null} info={b ? teams[b] : undefined} names={names} abbr={abbr} />
        <TeamRow team={a} score={null} state={null} info={a ? teams[a] : undefined} names={names} abbr={abbr} />
      </div>
    )
  }
  const g = slot.game
  const body = (
    <>
      <TeamRow team={g.away} score={g.as} state={won(g, g.away)} info={teams[g.away]} names={names} abbr={abbr} />
      <TeamRow team={g.home} score={g.hs} state={won(g, g.home)} info={teams[g.home]} names={names} abbr={abbr} />
      {g.how && g.how !== 'played' && g.how !== 'final' && <div className="bt-how">{g.how === 'fw' ? 'force win' : g.how}</div>}
    </>
  )
  return g.id ? <Link to={`/games/${g.id}`} className={`bt-box ${big ? 'big' : ''}`}>{body}</Link> : <div className={`bt-box ${big ? 'big' : ''}`}>{body}</div>
}

const ROUND_NAMES = ['Wild card', 'Divisional', 'Championship']

export function Bracket({ teams, games, names = {}, projected }: { teams: Record<string, BTeam>; games: BGame[]; names?: Record<string, string>; projected?: boolean }) {
  const { teams: T } = useLeague()
  const afc = tree('AFC', teams, games)
  const nfc = tree('NFC', teams, games)
  const sb = games.find(g => g.week === SB)
  const champ = winner(sb)
  const ct = champ ? T.get(champ) : undefined
  const finalists: [string | null, string | null] = [winner(afc[2][0].game), winner(nfc[2][0].game)]
  const col = (slots: Slot[], r: number, side: 'l' | 'r') => (
    <div className={`bt-col r${r} ${side}`}>
      <div className="label bt-round">{ROUND_NAMES[r]}</div>
      <div className="bt-slots">
        {Array.from({ length: Math.ceil(slots.length / 2) }, (_, i) => slots.slice(i * 2, i * 2 + 2)).map((pair, i) => (
          <div key={i} className={`bt-pair ${pair.length === 2 ? 'two' : 'one'}`}>
            {pair.map((s, j) => <Box key={j} slot={s} teams={teams} names={names} abbr />)}
          </div>
        ))}
      </div>
    </div>
  )
  return (
    <div className="bt">
      {projected && <div className="bt-proj">If the season ended today · seeds as they stand</div>}
      <div className="bt-grid">
        <div className="bt-conf l"><div className="bt-confname">AFC</div><div className="bt-cols">{col(afc[0], 0, 'l')}{col(afc[1], 1, 'l')}{col(afc[2], 2, 'l')}</div></div>
        <div className="bt-center">
          <div className="label bt-round" style={{ color: 'var(--accent-ink)' }}>Super Bowl</div>
          <Box slot={sb ? { game: sb } : { tbd: [finalists[1], finalists[0]] }} teams={teams} names={names} big />
          {champ && (
            <Link to={`/teams/${slug(champ)}`} className="bt-champ" style={{ background: ct ? `linear-gradient(160deg, color-mix(in srgb, ${ct.color} 85%, #000), color-mix(in srgb, ${ct.color} 45%, #05070f))` : undefined }}>
              <span className="bt-trophy" aria-hidden>🏆</span>
              <Logo team={champ} size={54} />
              <span className="label" style={{ color: 'rgba(255,255,255,.8)' }}>Champions</span>
              <b className="display" style={{ fontSize: 22, color: '#fff' }}>{champ}</b>
              {teams[champ]?.owner && <small style={{ color: 'rgba(255,255,255,.8)' }}>{names[teams[champ].owner!] ?? teams[champ].owner}</small>}
            </Link>
          )}
        </div>
        <div className="bt-conf r"><div className="bt-confname">NFC</div><div className="bt-cols">{col(nfc[2], 2, 'r')}{col(nfc[1], 1, 'r')}{col(nfc[0], 0, 'r')}</div></div>
      </div>
    </div>
  )
}
