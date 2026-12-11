import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { sf, useFiles, useSeason, type Player } from '../lib/data'
import { blockChanged, useBlock } from '../lib/block'
import { useLeague } from '../lib/league'
import { useSend } from '../lib/offers'
import { day } from '../lib/tradeview'
import { Avatar, Card, DevPill, Loading, PageHead, TeamTag } from '../components/ui'
import { SendNote } from '../components/OfferBits'
import { MAX_ASKING, MAX_NOTE, MAX_PER_TEAM, type Listing } from '../../server/block.js'

// The trade block (/trades/block): players their owners are shopping, best first. An owner lists and removes their own
// team's players here or with /tradeblock in Discord; both file the same request, and the bot decides who may (bot/trade_block.py).
// Make offer opens the trade builder with the player already on the other side. Nothing here pings anyone.

export default function TradeBlock() {
  const { current } = useSeason()
  const { teams } = useLeague()
  const block = useBlock()
  const f = useFiles<{ players: Player[] }>({ players: sf(current, 'players') })
  const [team, setTeam] = useState('')
  const [pos, setPos] = useState('')
  const { said, send } = useSend(r => { if (r.ok) { blockChanged(); block.reload() } })
  const [pick, setPick] = useState('')
  const [note, setNote] = useState('')
  const [asking, setAsking] = useState('')

  const byId = useMemo(() => new Map((f?.players ?? []).map(p => [String(p.id), p])), [f])
  const rows = useMemo(() => (block.data?.listings ?? []).flatMap(l => { const p = byId.get(l.player_id); return p ? [{ l, p }] : [] })
    .sort((a, b) => b.p.ovr - a.p.ovr || a.p.name.localeCompare(b.p.name)), [block.data, byId])
  const shown = rows.filter(r => (!team || r.l.team === team) && (!pos || r.p.pos === pos))
  const positions = [...new Set(rows.map(r => r.p.pos))].sort()
  const mine = block.data?.me
  const myTeam = mine?.team ?? null
  const listed = new Set(rows.map(r => r.l.player_id))
  const roster = useMemo(() => (myTeam ? (f?.players ?? []).filter(p => p.team === myTeam && !listed.has(String(p.id))).sort((a, b) => b.ovr - a.ovr) : []), [f, myTeam, listed.size])
  const onMine = rows.filter(r => r.l.team === myTeam).length

  const head = <PageHead eyebrow="Trades" title="Trade block">Players their owners are shopping. Pick one and hit Make offer to start a deal. Owners list their own players here or with <code>/tradeblock add</code> in Discord.</PageHead>
  if (block.loading || !f) return <div>{head}<Loading what="Loading the trade block" /></div>
  if (block.error) return <div>{head}<div className="empty">{block.error}</div></div>
  if (block.data && !block.data.connected) return <div>{head}<div className="empty">The trade block isn’t connected on this site yet.</div></div>

  const remove = (l: Listing) => { void send('block.remove', { player_id: l.player_id }) }
  return (
    <div>
      {head}
      <Card title={`${shown.length} on the block`} right={
        <span className="filters" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team"><option value="">All teams</option>{[...teams.keys()].sort().map(t => <option key={t}>{t}</option>)}</select>
          <select className="select" value={pos} onChange={e => setPos(e.target.value)} aria-label="Position"><option value="">All positions</option>{positions.map(p => <option key={p}>{p}</option>)}</select>
        </span>} flush>
        {shown.length === 0 ? <div className="empty">{rows.length ? 'Nobody matches those filters.' : 'Nobody is on the block yet.'}</div> : (
          <table className="t"><thead><tr><th>Player</th><th className="r">OVR</th><th>Dev</th><th>Team</th><th>Asking</th><th>Note</th><th /></tr></thead>
            <tbody>{shown.map(({ l, p }) => (
              <tr key={l.player_id}>
                <td><Link to={`/players/${p.id}`} className="team-tag" style={{ gap: 10 }}><Avatar player={p} size={34} /><span><b style={{ display: 'block' }}>{p.name}</b><small className="muted">{p.pos} · age {p.age}</small></span></Link></td>
                <td className="r strong">{p.ovr}</td>
                <td><DevPill dev={p.dev} /></td>
                <td><TeamTag team={l.team} owner={teams.get(l.team)?.owner} size={20} /></td>
                <td>{l.asking || <span className="muted">Open</span>}</td>
                <td style={{ maxWidth: 280 }}>{l.note || <span className="muted">—</span>}<div><small className="muted">{day(l.added_at)}</small></div></td>
                <td className="r" style={{ whiteSpace: 'nowrap' }}>
                  {myTeam && l.team !== myTeam && <Link className="btn" to={`/trades/new?add=${encodeURIComponent(l.player_id)}`}>Make offer</Link>}
                  {(mine?.honcho || l.team === myTeam) && <button type="button" className="btn ghost" disabled={said.busy} onClick={() => remove(l)}>Remove</button>}
                </td>
              </tr>))}
            </tbody></table>
        )}
      </Card>

      {myTeam && (
        <Card className="section" title={`List a ${myTeam} player`} sub={`${onMine} of ${MAX_PER_TEAM} spots used`}>
          <form className="tb-form" style={{ display: 'grid', gap: 10, maxWidth: 560 }} onSubmit={e => { e.preventDefault(); if (pick) void send('block.add', { player_id: pick, note, asking }).then(r => { if (r.ok) { setPick(''); setNote(''); setAsking('') } }) }}>
            <select className="select" value={pick} onChange={e => setPick(e.target.value)} aria-label="Player"><option value="">Pick a player…</option>
              {roster.map(p => <option key={p.id} value={p.id}>{p.name} · {p.pos} · {p.ovr}</option>)}</select>
            <input className="select" value={asking} maxLength={MAX_ASKING} onChange={e => setAsking(e.target.value)} placeholder={`What you want back (up to ${MAX_ASKING} characters)`} aria-label="Asking" />
            <input className="select" value={note} maxLength={MAX_NOTE} onChange={e => setNote(e.target.value)} placeholder={`A note for buyers (up to ${MAX_NOTE} characters)`} aria-label="Note" />
            <div><button type="submit" className="btn" disabled={!pick || said.busy}>Put on the block</button></div>
          </form>
        </Card>
      )}
      <SendNote said={said} />
    </div>
  )
}
