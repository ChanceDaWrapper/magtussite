import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { sf, useFiles, useSeason, type AwardsFile, type Player, type Stats } from '../lib/data'
import { playerMap } from '../lib/derive'
import { useLeague } from '../lib/league'
import { seasonLines, statLine } from '../lib/stats'
import { american, pct } from '../lib/format'
import { Avatar, Card, DevPill, Loading, Logo, PageHead, Tabs } from '../components/ui'
import { LineChart, Meter } from '../components/charts'

const PALETTE = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s7)']
const TITLES: Record<string, string> = {
  MVP: 'Most Valuable Player', OPOY: 'Offensive Player of the Year', DPOY: 'Defensive Player of the Year',
  OROY: 'Offensive Rookie of the Year', DROY: 'Defensive Rookie of the Year',
}

export default function Awards() {
  const { season } = useSeason()
  const { league } = useLeague()
  const f = useFiles<{ awards: AwardsFile | null; players: Player[]; stats: Stats }>({
    awards: sf(season, 'awards'), players: sf(season, 'players'), stats: sf(season, 'stats'),
  })
  const players = useMemo(() => playerMap(f?.players ?? []), [f])
  const lines = useMemo(() => seasonLines(f?.stats ?? null), [f])
  const keys = useMemo(() => {
    const now = f?.awards?.now?.races.map(r => r.key)
    const hist = f?.awards?.history.at(-1)?.races
    return now ?? (hist ? Object.keys(hist) : [])
  }, [f])
  const [key, setKey] = useState<string>('MVP')
  if (!f) return <Loading />
  if (!keys.length) return (
    <div><PageHead title="Award races" /><div className="empty">No award odds saved for this season.</div></div>
  )
  const k = keys.includes(key) ? key : keys[0]
  const hist = f.awards?.history ?? []
  const nowRace = f.awards?.now?.races.find(r => r.key === k)
  const lastHist = hist.at(-1)?.races[k] ?? {}
  const odds = nowRace ? nowRace.odds : Object.entries(lastHist).map(([id, p]) => ({ id, p })).sort((a, b) => b.p - a.p).slice(0, 15)
  const top = odds.slice(0, 6)
  const maxP = odds[0]?.p ?? 1

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · through week ${league.week}`} title="Award races"
        right={<Tabs value={k} onChange={setKey} options={keys.map(x => ({ v: x, label: x }))} />}>
        {f.awards?.now?.note ?? 'Odds from simulating the rest of the season and a league-style vote.'}
      </PageHead>

      <div className="grid g-main">
        <Card title={TITLES[k] ?? k} sub="Chance to win · futures price" right={k === 'MVP' ? <Link to="/mvp" className="label">Why: the MVP case →</Link> : undefined}>
          {odds.slice(0, 12).map((o, i) => {
            const p = players.get(Number(o.id))
            return (
              <Link to={`/players/${o.id}`} key={o.id} style={{ display: 'grid', gridTemplateColumns: '22px 52px minmax(0,1fr) 120px 56px', gap: 12, alignItems: 'center', padding: '9px 0', borderBottom: '1px solid var(--border)' }}>
                <span className="display muted" style={{ fontSize: 18, textAlign: 'center' }}>{i + 1}</span>
                <Avatar player={p} size={i < 3 ? 52 : 42} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}><b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p?.name ?? o.id}</b><DevPill dev={p?.dev ?? ''} /></div>
                  <div className="muted" style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                    {p?.team && <Logo team={p.team} size={14} />}{p?.pos} · {statLine(p, lines.get(Number(o.id)))}
                  </div>
                </div>
                <Meter value={o.p} max={maxP} color={i < 6 ? PALETTE[i] : 'var(--axis)'} height={8} />
                <div style={{ textAlign: 'right' }}><div className="display" style={{ fontSize: 20 }}>{pct(o.p)}</div><small className="muted">{american(o.p)}</small></div>
              </Link>
            )
          })}
        </Card>
        <Card title="How the race moved" sub="Each week's odds · today's top six">
          {hist.length > 1 ? (
            <>
              <LineChart height={360} x={hist.map(h => `W${h.week}`)} yDomain={[0, Math.min(1, Math.max(0.2, ...hist.flatMap(h => top.map(t => h.races[k]?.[t.id] ?? 0))) * 1.08)]}
                yFmt={v => `${Math.round(v * 100)}%`} tipFmt={v => pct(v)} curve="monotone"
                series={top.map((t, i) => ({ id: t.id, label: players.get(Number(t.id))?.name ?? t.id, color: PALETTE[i], values: hist.map(h => h.races[k]?.[t.id] ?? 0) }))} />
              <div className="legend">{top.map((t, i) => <span key={t.id} className="item"><span className="sw" style={{ background: PALETTE[i] }} />{players.get(Number(t.id))?.name ?? t.id}</span>)}</div>
            </>
          ) : <div className="empty">The race history starts after a few weeks of odds.</div>}
        </Card>
      </div>

      {nowRace && (
        <div className="section grid g3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          {f.awards!.now!.races.filter(r => r.key !== k).map(r => {
            const lead = r.odds[0]
            const p = lead ? players.get(Number(lead.id)) : undefined
            return (
              <button key={r.key} className="card" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => setKey(r.key)}>
                <div className="label">{r.key} favorite</div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 8 }}>
                  <Avatar player={p} size={40} />
                  <div style={{ minWidth: 0 }}><b>{p?.name}</b><div className="muted" style={{ fontSize: 12.5 }}>{p?.team}</div></div>
                  <span className="display" style={{ marginLeft: 'auto', fontSize: 22 }}>{pct(lead?.p)}</span>
                </div>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
