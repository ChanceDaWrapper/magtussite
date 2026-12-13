// The pieces of a trade card that the trade pages share: the two teams across the top, the scale, and each side's pieces.
// Used by pages/Trades.tsx (a trade the bot made), pages/Offers.tsx (an offer) and pages/TradeBuilder.tsx (the deal being built).
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { mcPick } from '../../server/trades.js'
import { playerHref } from '../lib/data'
import { fmtValue, ordinal } from '../lib/format'
import { num } from '../lib/tradeview'
import type { Filled, FilledSide, Piece } from '../lib/trades'
import { Avatar, DevPill, Logo, OwnerLink, slug } from './ui'

export function HeroTeam({ side, city, owner, won, b }: { side: FilledSide; city?: string; owner?: string; won: boolean; b?: boolean }) {
  return (
    <div className={`tcard-team ${b ? 'b' : ''}`}>
      <Link to={`/teams/${slug(side.team)}`} aria-label={side.team}><Logo team={side.team} size={92} /></Link>
      <div className="tcard-team-id">
        <div className="label">{city ?? ' '}</div>
        <h1 className="display"><Link to={`/teams/${slug(side.team)}`}>{side.team}</Link></h1>
        <div className="tcard-owner">{owner ? <OwnerLink name={owner} /> : (side.owner ? '' : 'No owner')}{side.accepted !== null && <span className={`pill ${side.accepted ? 'in' : ''}`}>{side.accepted ? 'Accepted' : 'Not accepted yet'}</span>}</div>
        {won && <span className="pill gold">Ahead on value</span>}
      </div>
    </div>
  )
}

/** The two sides on one bar: how much each sends, and which way it leans. */
export function Scale({ f, colors }: { f: Filled; colors: [string, string] }) {
  const total = f.a.value + f.b.value, share = total > 0 ? (f.a.value / total) * 100 : 50
  return (
    <section className="card tcard-scale fade-in">
      <div className="tcard-scale-top">
        <div><span className="label">{f.a.team} send</span><b className="display">{fmtValue(f.a.value)}</b></div>
        <div className="tcard-verdict"><span className="label">Value</span><b>{f.verdict}</b></div>
        <div className="r"><span className="label">{f.b.team} send</span><b className="display">{fmtValue(f.b.value)}</b></div>
      </div>
      <div className="tcard-bar" role="img" aria-label={`${f.a.team} send ${fmtValue(f.a.value)}, ${f.b.team} send ${fmtValue(f.b.value)}`}>
        <i style={{ width: `${share}%`, background: colors[0] }} /><i style={{ width: `${100 - share}%`, background: colors[1] }} />
        <span className="tcard-half" />
      </div>
      <div className="tcard-scale-sub muted">
        {f.winner ? <>The {f.winner} get more than they give. A gap inside 5% counts as even.</> : total > 0 ? <>Within 5% of each other.</> : <>Nothing on the table has a value yet.</>}
      </div>
    </section>
  )
}

export function SideCard({ side, to, draftYear, frozen }: { side: FilledSide; to: string; draftYear: number | null; frozen: boolean }) {
  return (
    <section className="card tcard-side fade-in">
      <div className="tcard-side-h">
        <Logo team={side.team} size={34} />
        <div><h2 className="display">{side.team} send</h2><div className="label">to the {to}</div></div>
        <b className="display tcard-total">{fmtValue(side.value)}</b>
      </div>
      {side.pieces.length === 0 && <div className="empty">Nothing yet.</div>}
      {side.pieces.map(p => <PieceRow key={p.kind === 'player' ? `p${p.id}` : p.kind === 'pick' ? `k${p.key}` : 'mc'} p={p} team={side.team} draftYear={draftYear} frozen={frozen} />)}
      {side.unvalued > 0 && <div className="tcard-note muted">{side.unvalued} piece{side.unvalued === 1 ? ' has' : 's have'} no value yet, so {side.unvalued === 1 ? 'it isn’t' : 'they aren’t'} in the total.</div>}
    </section>
  )
}

function PieceRow({ p, team, draftYear, frozen }: { p: Piece; team: string; draftYear: number | null; frozen: boolean }) {
  let badge: ReactNode, title: ReactNode, sub: ReactNode, warn: string | null = null
  if (p.kind === 'player') {
    badge = <Avatar player={p.player} size={46} />
    title = <>{p.player ? <Link to={playerHref(p.player)}>{p.name}</Link> : p.name}{p.player && <DevPill dev={p.player.dev} />}</>
    sub = [p.pos, p.ovr !== null ? `${p.ovr} OVR` : null, !frozen && p.player ? `${p.player.age} yrs old` : null].filter(Boolean).join(' · ')
    if (p.moved) warn = p.player ? `Not on the ${team} roster now` : 'Not on a roster now'
  } else if (p.kind === 'pick') {
    badge = <span className="tcard-badge pick">{p.rnd ? `R${p.rnd}` : '?'}</span>
    title = p.year && p.rnd ? `${p.year} ${ordinal(p.rnd)}-round pick` : `Pick ${p.key}`
    const own = p.orig.toLowerCase() === team.toLowerCase()
    sub = [own ? 'Their own pick' : p.orig ? `The ${p.orig}’ pick to begin with` : null,
      p.slot && (draftYear === null || p.year === draftYear || frozen) ? `projected #${p.slot} in the round` : p.slot ? 'counted as a mid-round pick this far out' : null].filter(Boolean).join(' · ')
    if (p.missing) warn = 'Not on the site’s pick list'
  } else {
    badge = <span className="tcard-badge mc">MC</span>
    title = `${num(p.amount)} MC`
    const pick = mcPick(p.amount)
    sub = [pick && `≈ ${pick}`, p.value === null ? 'Approved before MC was given a trade value' : 'Counted at the league’s MC trade values (400 MC is a top 10 pick)'].filter(Boolean).join(' · ')
  }
  return (
    <div className={`tcard-piece ${warn ? 'warn' : ''}`}>
      {badge}
      <div className="tcard-piece-id"><b>{title}</b><small>{warn ? <span className="tcard-bad">{warn}</span> : sub}</small></div>
      <span className="tcard-val num">{fmtValue(p.value)}</span>
    </div>
  )
}
