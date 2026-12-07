import { useEffect, useMemo, useState } from 'react'
import type { Backend, Circulation, Member, TeamLink } from '../lib/live/types'
import { ago } from '../lib/format'
import { Meter } from '../components/charts'
import { Card, Loading, Logo } from '../components/ui'
import { mc, WalletCard } from '../components/Wallet'

// Admin -> MC: how much MC the whole server holds and who holds it, with any member's wallet one click away.
// Read-only, like everything about MC on the site. Needs the mc.view permission (app/functions/api/wallet.js checks).
export default function Economy({ backend }: { backend: Backend }) {
  const [data, setData] = useState<Circulation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [links, setLinks] = useState<TeamLink[]>([])
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [all, setAll] = useState(false)

  useEffect(() => {
    let alive = true
    backend.circulation().then(d => { if (alive) setData(d) }).catch(e => { if (alive) setError(e instanceof Error ? e.message : String(e)) })
    // names for the Discord ids: whoever has signed in, then the league's own list of owners
    backend.members().then(m => { if (alive) setMembers(m) }).catch(() => {})
    backend.teamLinks().then(l => { if (alive) setLinks(l) }).catch(() => {})
    return () => { alive = false }
  }, [backend])

  const who = useMemo(() => {
    const m = new Map<string, { name: string; team: string | null; avatar: string | null }>()
    for (const l of links) m.set(l.discordId, { name: l.ownerName ?? l.member ?? `${l.team} owner`, team: l.team, avatar: null })
    for (const x of members) if (x.discordId) m.set(x.discordId, { name: x.username, team: x.team ?? m.get(x.discordId)?.team ?? null, avatar: x.avatar })
    return m
  }, [members, links])

  if (error) return <Card title="MC in circulation"><p className="muted">{error}</p></Card>
  if (!data) return <Loading what="Counting the MC" />

  const sym = data.symbol
  const holding = data.members.filter(m => m.total > 0)
  const top = holding[0], top5 = holding.slice(0, 5).reduce((a, m) => a + m.total, 0)
  const median = holding.length ? [...holding].sort((a, b) => a.total - b.total)[Math.floor(holding.length / 2)].total : 0
  const name = (id: string) => who.get(id)?.name ?? `Discord ${id.slice(0, 4)}…${id.slice(-4)}`
  const s = q.trim().toLowerCase()
  const rows = data.members.filter(m => !s || `${name(m.id)} ${who.get(m.id)?.team ?? ''} ${m.id}`.toLowerCase().includes(s))
  const shown = all || s ? rows : rows.slice(0, 40)

  return (
    <div className="grid" style={{ gap: 16 }}>
      <Card title="MC in circulation" sub={data.live ? `Live from UnbelievaBoat · counted ${ago(data.at * 1000)}` : 'From the bot’s own notes: only wallets the bot has paid or charged, cash only'}>
        <div className="stat-tiles" style={{ marginTop: 0 }}>
          <div className="tile"><span className="label">In circulation</span><div className="v num">{mc(data.total, sym)}</div><div className="d">across {data.holders} member{data.holders === 1 ? '' : 's'}</div></div>
          <div className="tile"><span className="label">Typical wallet</span><div className="v num">{mc(median, sym)}</div><div className="d">the median of those holding any · average {mc(data.holders ? data.total / data.holders : 0, sym)}</div></div>
          <div className="tile"><span className="label">Biggest wallet</span><div className="v num">{top ? mc(top.total, sym) : '—'}</div><div className="d">{top ? `${name(top.id)} · ${(100 * top.total / (data.total || 1)).toFixed(1)}% of it all` : 'nobody holds any'}</div></div>
          <div className="tile"><span className="label">Top five hold</span><div className="v num">{data.total ? `${(100 * top5 / data.total).toFixed(0)}%` : '—'}</div><div className="d">{mc(top5, sym)}</div></div>
        </div>
        {data.unlimited > 0 && <p className="muted" style={{ margin: '14px 0 0' }}>{data.unlimited} member{data.unlimited === 1 ? ' has' : 's have'} an unlimited balance in UnbelievaBoat (usually an admin) and {data.unlimited === 1 ? 'is' : 'are'} left out of every number here.</p>}
        {!data.live && <p className="muted" style={{ margin: '14px 0 0' }}>To count every wallet, including bank balances and MC the bot never touched, connect UnbelievaBoat: <code>UNBELIEVABOAT_TOKEN</code> and <code>DISCORD_GUILD_ID</code> in <code>docs/LIVE-SETUP.md</code>.</p>}
      </Card>

      <Card flush title="Every wallet" sub="Click a member to open their wallet and its history"
        right={<input className="input" type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a member or team" aria-label="Find a member" />}>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th className="c">#</th><th>Member</th><th>Team</th><th className="r">Cash</th><th className="r">Bank</th><th className="r">Total</th><th className="r">Share</th></tr></thead>
            <tbody>
              {shown.map(m => {
                const w = who.get(m.id)
                return (
                  <tr key={m.id} className={`wal-pick${open === m.id ? ' on' : ''}`} onClick={() => setOpen(open === m.id ? null : m.id)} title={`Discord id ${m.id}`}>
                    <td className="c num muted">{m.rank}</td>
                    <td><span className="dr-row">{w?.avatar ? <img className="dr-avatar" src={w.avatar} alt="" /> : <span className="dr-avatar">{name(m.id)[0]?.toUpperCase()}</span>}<b>{name(m.id)}</b></span></td>
                    <td>{w?.team ? <span className="dr-row"><Logo team={w.team} size={20} />{w.team}</span> : <span className="muted">—</span>}</td>
                    <td className="r num">{Math.round(m.cash).toLocaleString('en-US')}</td>
                    <td className="r num muted">{m.bank ? Math.round(m.bank).toLocaleString('en-US') : '—'}</td>
                    <td className="r num"><b>{Math.round(m.total).toLocaleString('en-US')}</b></td>
                    <td className="r"><span className="wal-share"><span className="num">{data.total ? `${(100 * m.total / data.total).toFixed(1)}%` : '—'}</span><Meter value={m.total} max={top?.total || 1} color="var(--accent)" /></span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {!rows.length && <div className="empty">Nobody matches.</div>}
        {rows.length > shown.length && <div style={{ padding: '10px 18px 16px' }}><button type="button" className="btn ghost" onClick={() => setAll(true)}>Show all {rows.length}</button></div>}
      </Card>

      {open && <WalletCard discordId={open} title={`${name(open)}’s wallet`} />}
    </div>
  )
}
