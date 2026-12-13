import { useMemo, useState } from 'react'
import { sf, useFiles, useSeason, type Player } from '../lib/data'
import { POS_GROUPS } from '../lib/derive'
import { useLeague } from '../lib/league'
import { fmtValue } from '../lib/format'
import { pickEquiv } from '../lib/pickequiv'
import { Card, Loading, PageHead, PlayerTag, SortTable, TeamTag, type ColDef } from '../components/ui'

const DEV_RANK: Record<string, number> = { Normal: 0, Star: 1, Superstar: 2, 'X-Factor': 3 }

/** Every rostered player's trade value (trade_values.py via build_data: players.json "tv"), searchable and sortable. */
export default function TradeValues() {
  const { season } = useSeason()
  const { league } = useLeague()
  const f = useFiles<{ players: Player[] }>({ players: sf(season, 'players') })
  const [team, setTeam] = useState('')
  const [pos, setPos] = useState('')
  const [q, setQ] = useState('')

  const valued = useMemo(() => (f?.players ?? []).filter(p => p.team && p.tv != null), [f])
  const rank = useMemo(() => new Map([...valued].sort((a, b) => b.tv! - a.tv!).map((p, i) => [p.id, i + 1])), [valued])
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase()
    return valued.filter(p => (!team || p.team === team) && (!pos || (POS_GROUPS[pos] ?? [pos]).includes(p.pos)) && (!s || p.name.toLowerCase().includes(s)))
  }, [valued, team, pos, q])
  if (!f) return <Loading />

  const showThp = !pos || pos === 'QB'
  const cols: ColDef<Player>[] = [
    { key: 'name', label: 'Player', value: p => p.name, desc: false, render: p => <PlayerTag player={p} size={30} sub={`${p.pos} · ${p.ovr} OVR`} /> },
    { key: 'team', label: 'Team', value: p => p.team ?? '', desc: false, render: p => <TeamTag team={p.team!} abbr size={20} /> },
    { key: 'pos', label: 'Pos', value: p => p.pos, desc: false, align: 'c' },
    { key: 'ovr', label: 'OVR', value: p => p.ovr, align: 'r' },
    { key: 'age', label: 'Age', value: p => p.age, align: 'r', desc: false },
    { key: 'dev', label: 'Dev', value: p => DEV_RANK[p.dev] ?? 0, render: p => p.dev, align: 'c' },
    { key: 'left', label: 'Yrs left', value: p => p.left ?? 0, align: 'r' },
    ...(showThp ? [{ key: 'thp', label: 'THP', title: 'Throw power (QBs)', align: 'r' as const,
      value: (p: Player) => p.pos === 'QB' ? (p.ratings?.throwPower ?? 0) : -1, render: (p: Player) => p.pos === 'QB' ? (p.ratings?.throwPower ?? '—') : '' }] : []),
    { key: 'tv', label: 'Value', value: p => p.tv!, align: 'r', strong: true,
      render: p => <>{fmtValue(p.tv)} <small className="muted">#{rank.get(p.id)} · {pickEquiv(p.tv)}</small></> },
  ]

  return (
    <div>
      <PageHead eyebrow={`${league.year} season`} title="Trade values" seasons>
        What every rostered player is worth in a trade, on the trade builder’s pick chart (the No. 1 pick is 3,000), so a side’s
        players and picks add up. A player’s value starts from his OVR on the league’s calculator chart and moves with position,
        age, years left, cap hit, rank at his position, dev trait and speed. QBs get a bigger position boost, extra for X-Factor and
        Superstar, and throw power counts; QBs under 67 OVR are valued on throw power and speed alone. Under 80 OVR, standout
        physicals and youth count as extra OVR, a young age adds less, and the lowest values are cut. The result is placed on the
        pick chart at the pick it matches on the calculator’s own chart.
      </PageHead>
      <div className="controls">
        <select className="select" value={team} onChange={e => setTeam(e.target.value)} aria-label="Team">
          <option value="">All teams</option>{league.teams.map(t => <option key={t.name} value={t.name}>{t.name}</option>)}
        </select>
        <select className="select" value={pos} onChange={e => setPos(e.target.value)} aria-label="Position">
          <option value="">All positions</option>{Object.keys(POS_GROUPS).map(p => <option key={p}>{p}</option>)}
        </select>
        <input className="input" type="search" placeholder="Search players" value={q} onChange={e => setQ(e.target.value)} aria-label="Search players" />
      </div>
      <Card flush>
        {valued.length
          ? <SortTable key={`${team}|${pos}`} rows={rows} rowKey={p => p.id} cols={cols} initial="tv" limit={100} rank />
          : <div className="empty">Trade values arrive with the next data build.</div>}
        {valued.length > 0 && !rows.length && <div className="empty">No players match.</div>}
      </Card>
    </div>
  )
}
