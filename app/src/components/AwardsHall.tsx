import { useMemo, useState } from 'react'
import type { AwardWin, Champion, Team } from '../lib/data'
import { Logo, logoOf } from './ui'

// The award winners' hall: every season's hardware as a season plaque (champion's colors across the top), one
// color per award, a winner who swept two awards in a season shown once with both badges. Picking one award turns
// the wall into that award's timeline.

export const AWARD_META: Record<string, { name: string; color: string }> = {
  MVP: { name: 'Most Valuable Player', color: '#f2b705' },
  OPOY: { name: 'Offensive Player of the Year', color: '#ff7a3d' },
  DPOY: { name: 'Defensive Player of the Year', color: '#3d8bff' },
  OROY: { name: 'Offensive Rookie of the Year', color: '#2fc98f' },
  DROY: { name: 'Defensive Rookie of the Year', color: '#a68bff' },
}
const ORDER = ['MVP', 'OPOY', 'DPOY', 'OROY', 'DROY']
const POS_COLOR: Record<string, string> = { QB: '#f2b705', RB: '#2fc98f', HB: '#2fc98f', WR: '#3d8bff', TE: '#5ec8e5', EDGE: '#ff7a3d', DT: '#e8573d', LB: '#a68bff', CB: '#ff5f8f', S: '#f27bb0' }
const posGroup = (p: string) => (['LEDGE', 'REDGE', 'DE', 'EDGE'].includes(p) ? 'EDGE' : ['MIKE', 'WILL', 'SAM', 'LB', 'OLB', 'MLB'].includes(p) ? 'LB' : ['FS', 'SS', 'S'].includes(p) ? 'S' : p === 'HB' ? 'RB' : p)

export function roman(n: number) {
  const m: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  let out = ''
  for (const [v, s] of m) while (n >= v) { out += s; n -= v }
  return out
}
const edition = (m: string | null | undefined) => Number(m?.match(/\d+/)?.[0] ?? 0)

function Badge({ k, big }: { k: string; big?: boolean }) {
  const c = AWARD_META[k]?.color ?? '#888'
  return <span className={`aw-badge${big ? ' big' : ''}`} style={{ ['--ac' as string]: c }} title={AWARD_META[k]?.name}>{k}</span>
}

function Plaque({ n, wins, champ, teams, show, old }: { n: number; wins: AwardWin[]; champ?: Champion; teams: Map<string, Team>; show: string[]; old: boolean }) {
  // one row per player: a winner of two awards in one season appears once with both badges
  const rows: { player: string; pos: string; awards: string[]; line: string }[] = []
  for (const k of ORDER) for (const w of wins.filter(x => x.award === k && show.includes(k))) {
    const r = rows.find(x => x.player === w.player)
    if (r) r.awards.push(k); else rows.push({ player: w.player, pos: w.pos, awards: [k], line: w.line })
  }
  const t = champ?.winner_team ? teams.get(champ.winner_team) : undefined
  const madden = champ?.madden ?? wins[0]?.madden, year = champ?.year ?? wins[0]?.year
  return (
    <article className={`aw-plaque${old ? ' old' : ''}`} style={{ ['--tc' as string]: t?.color ?? '#4a4f63', ['--tc2' as string]: t?.bright ?? '#8a90a8' }}>
      <header className="aw-ph">
        <span className="aw-roman display">{roman(n)}</span>
        <div className="aw-pt">
          <b>Season {roman(n)}</b>
          <small>{[madden, year].filter(Boolean).join(' · ') || 'Year not recorded'}</small>
        </div>
        {champ && (
          <div className="aw-champ" title={`Magtus Bowl ${roman(n)}: ${champ.winner_score}-${champ.loser_score}`}>
            {champ.winner_team && <Logo team={champ.winner_team} size={30} />}
            <span><small>Champion</small><b>{champ.winner_owner}</b></span>
          </div>
        )}
        {champ?.winner_team && <img className="aw-ghost" src={logoOf(champ.winner_team)} alt="" />}
      </header>
      <div className="aw-rows">
        {rows.map(r => (
          <div key={r.player} className="aw-row" style={{ ['--ac' as string]: AWARD_META[r.awards[0]].color }}>
            <div className="aw-badges">{r.awards.map(k => <Badge key={k} k={k} />)}</div>
            <div className="aw-who">
              <span className="aw-name">{r.player}<em style={{ ['--pc' as string]: POS_COLOR[posGroup(r.pos)] ?? '#8a90a8' }}>{r.pos}</em>{r.awards.length > 1 && <i className="aw-sweep">Double</i>}</span>
              <span className="aw-line">{r.line}</span>
            </div>
          </div>
        ))}
        {!rows.length && <div className="aw-empty">No awards recorded for this season{show.length < ORDER.length ? ' in this category' : ''}.</div>}
      </div>
      {champ?.mvp && show.length === ORDER.length && <footer className="aw-foot"><span>Super Bowl MVP</span><b>{champ.mvp}</b><small>{champ.mvp_position}</small></footer>}
    </article>
  )
}

function Timeline({ award, seasons, byS, champs }: { award: string; seasons: number[]; byS: Map<number, AwardWin[]>; champs: Champion[] }) {
  const c = AWARD_META[award].color
  return (
    <div className="aw-tl" style={{ ['--ac' as string]: c }}>
      {seasons.map(n => {
        const ws = (byS.get(n) ?? []).filter(w => w.award === award)
        const ch = champs.find(x => x.bowl === n)
        return (
          <div key={n} className={`aw-tl-row${ws.length ? '' : ' none'}`}>
            <span className="aw-tl-n display">{roman(n)}</span>
            <span className="aw-tl-dot" />
            <div className="aw-tl-body">
              {ws.length ? ws.map((w, i) => (
                <div key={i}>
                  <b>{w.player}</b> <em style={{ ['--pc' as string]: POS_COLOR[posGroup(w.pos)] ?? '#8a90a8' }}>{w.pos}</em>
                  <div className="aw-line">{w.line}</div>
                </div>
              )) : <span className="muted">Not recorded</span>}
            </div>
            <span className="aw-tl-meta">{[ch?.madden ?? ws[0]?.madden, ch?.year ?? ws[0]?.year].filter(Boolean).join(' · ')}</span>
          </div>
        )
      })}
    </div>
  )
}

export default function AwardsHall({ awards, champs, teams }: { awards: AwardWin[]; champs: Champion[]; teams: Map<string, Team> }) {
  const [award, setAward] = useState('all')
  const top = Math.max(0, ...awards.map(a => a.season), ...champs.map(c => c.bowl))
  const seasons = Array.from({ length: top }, (_, i) => top - i)
  const byS = useMemo(() => {
    const m = new Map<number, AwardWin[]>()
    for (const a of awards) (m.get(a.season) ?? m.set(a.season, []).get(a.season)!).push(a)
    return m
  }, [awards])
  const byPlayer = useMemo(() => {
    const m = new Map<string, AwardWin[]>()
    for (const a of awards) (m.get(a.player) ?? m.set(a.player, []).get(a.player)!).push(a)
    return [...m.entries()].filter(([, v]) => v.length > 1).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
  }, [awards])
  const mvpPos = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of awards.filter(x => x.award === 'MVP')) { const p = posGroup(a.pos); m.set(p, (m.get(p) ?? 0) + 1) }
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [awards])
  const doubles = useMemo(() => [...byS.entries()].flatMap(([n, ws]) => {
    const c = new Map<string, string[]>()
    for (const w of ws) c.set(w.player, [...(c.get(w.player) ?? []), w.award])
    return [...c.entries()].filter(([, ks]) => ks.length > 1).map(([p, ks]) => ({ n, p, ks }))
  }), [byS])
  if (!awards.length) return <div className="empty">No award history saved yet (Side Scripts/Data/league_records/awards.csv).</div>

  const now = champs.map(c => c.madden).concat(awards.map(a => a.madden)).filter(Boolean).sort((a, b) => edition(b) - edition(a))[0] ?? null
  const eraOf = (n: number) => champs.find(c => c.bowl === n)?.madden ?? byS.get(n)?.[0]?.madden ?? null
  const show = award === 'all' ? ORDER : [award]
  const mvpTotal = mvpPos.reduce((a, [, v]) => a + v, 0)
  const most = byPlayer[0]?.[1].length ?? 0
  const mostList = byPlayer.filter(([, w]) => w.length === most)

  return (
    <>
      <div className="aw-stats">
        <div className="aw-stat"><span className="label">Seasons on record</span><b className="display">{new Set(awards.map(a => a.season)).size}<small> / {seasons.length}</small></b>
          <div className="aw-meter"><i style={{ width: `${(new Set(awards.map(a => a.season)).size / Math.max(1, seasons.length)) * 100}%` }} /></div></div>
        <div className="aw-stat"><span className="label">Most decorated</span><b className="display">{mostList.length > 1 ? `${mostList.length} players · ${most} each` : `${mostList[0]?.[0]} · ${most}`}</b>
          <div className="aw-chips">{mostList.slice(0, 8).map(([n, ws]) => <span key={n} className="aw-chip">{n}<span>{ws.map(w => <i key={w.season + w.award} style={{ background: AWARD_META[w.award]?.color }} />)}</span></span>)}{mostList.length > 8 && <span className="aw-chip more">+{mostList.length - 8}</span>}</div></div>
        <div className="aw-stat"><span className="label">MVPs by position</span><b className="display">{mvpPos[0]?.[1]} {mvpPos[0]?.[0]}s<small> of {mvpTotal}</small></b>
          <div className="aw-stack">{mvpPos.map(([p, v]) => <i key={p} style={{ flex: v, background: POS_COLOR[p] ?? '#8a90a8' }} title={`${v} ${p}`}><span>{p} {v}</span></i>)}</div></div>
        <div className="aw-stat"><span className="label">Double winners</span><b className="display">{doubles.length}</b>
          <div className="aw-dbl">{doubles.slice(0, 3).map(d => <span key={d.n + d.p}><b>{d.p}</b> {d.ks.map(k => <Badge key={k} k={k} />)} <small>{roman(d.n)}</small></span>)}</div></div>
      </div>

      <div className="aw-filter">
        <button className={award === 'all' ? 'on' : ''} onClick={() => setAward('all')}>Every award</button>
        {ORDER.map(k => (
          <button key={k} className={award === k ? 'on' : ''} style={{ ['--ac' as string]: AWARD_META[k].color }} onClick={() => setAward(k)}>
            <i />{k}<small>{AWARD_META[k].name.replace(' of the Year', '').replace('Most Valuable Player', 'Most valuable')}</small>
          </button>
        ))}
      </div>

      {award !== 'all' ? (
        <Timeline award={award} seasons={seasons} byS={byS} champs={champs} />
      ) : [true, false].map(isNow => {
        const ss = seasons.filter(n => (eraOf(n) === now) === isNow)
        if (!ss.length) return null
        return (
          <div key={String(isNow)} className={isNow ? '' : 'section'}>
            <div className="era-head">
              <span className={`pill ${isNow ? 'era-now' : 'era-old'}`}>{isNow ? now : 'Earlier Maddens'}</span>
              <span className="muted">{isNow ? 'Tracked in full: every game, stat and bracket' : 'Archive: the champion and the Discord award posts are all that was kept'}</span>
            </div>
            <div className="aw-wall">
              {ss.map(n => <Plaque key={n} n={n} wins={byS.get(n) ?? []} champ={champs.find(c => c.bowl === n)} teams={teams} show={show} old={!isNow} />)}
            </div>
          </div>
        )
      })}

      {byPlayer.length > 0 && (
        <div className="section">
          <div className="card-head"><h2 className="display" style={{ fontSize: 26 }}>Repeat winners</h2><span className="sub muted">Everyone with more than one award</span></div>
          <div className="aw-repeat">
            {byPlayer.map(([name, ws]) => (
              <div key={name} className="aw-rep">
                <b>{name}</b>
                <span className="aw-rep-b">{ws.sort((a, b) => a.season - b.season).map(w => <span key={w.season + w.award}><Badge k={w.award} /><small>{roman(w.season)}</small></span>)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
