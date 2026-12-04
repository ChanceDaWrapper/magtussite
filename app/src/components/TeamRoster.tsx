import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Player, Team } from '../lib/data'
import { money, ordinal, signed } from '../lib/format'
import { Avatar, Card, Tabs } from './ui'
import { valuate, type RosterModel, type TeamVal } from './RosterPower'

// The team page's roster tab: a strip of the numbers that matter, the depth chart as a board (every position
// group, starters by spot, the next men up), where the roster's value comes from, the age curve and the books.

export const tierOf = (ovr: number) =>
  ovr >= 90 ? 't-elite' : ovr >= 85 ? 't-star' : ovr >= 80 ? 't-starter' : ovr >= 74 ? 't-rot' : 't-depth'
// [label, color class]; never "SS" for Superstar: this chart has strong safeties on it
const DEV_ICON: Record<string, [string, string]> = { 'X-Factor': ['XF', 'xf'], Superstar: ['Super', 'ss'], Star: ['Star', 'st'] }

type Box = { key: string; title: string; group: string | null; side: 'off' | 'def' | 'st'; slots: [string[], number, string?][]; pool: string[]; depth: number }
const BOXES: Box[] = [
  { key: 'QB', title: 'Quarterback', group: 'QB', side: 'off', slots: [[['QB'], 1]], pool: ['QB'], depth: 2 },
  { key: 'RB', title: 'Backfield', group: 'RB', side: 'off', slots: [[['HB'], 1, 'HB'], [['FB'], 1, 'FB']], pool: ['HB', 'FB'], depth: 2 },
  { key: 'WR', title: 'Receivers', group: 'WR', side: 'off', slots: [[['WR'], 3]], pool: ['WR'], depth: 3 },
  { key: 'TE', title: 'Tight ends', group: 'TE', side: 'off', slots: [[['TE'], 1]], pool: ['TE'], depth: 2 },
  { key: 'OL', title: 'Offensive line', group: 'OL', side: 'off', slots: [[['LT'], 1, 'LT'], [['LG'], 1, 'LG'], [['C'], 1, 'C'], [['RG'], 1, 'RG'], [['RT'], 1, 'RT']], pool: ['LT', 'LG', 'C', 'RG', 'RT'], depth: 3 },
  { key: 'EDGE', title: 'Edge', group: 'EDGE', side: 'def', slots: [[['LEDGE'], 1, 'LE'], [['REDGE'], 1, 'RE']], pool: ['LEDGE', 'REDGE'], depth: 2 },
  { key: 'DT', title: 'Interior line', group: 'DT', side: 'def', slots: [[['DT'], 2]], pool: ['DT'], depth: 2 },
  { key: 'LB', title: 'Linebackers', group: 'LB', side: 'def', slots: [[['MIKE'], 1, 'MIKE'], [['WILL'], 1, 'WILL'], [['SAM'], 1, 'SAM']], pool: ['MIKE', 'WILL', 'SAM'], depth: 2 },
  { key: 'CB', title: 'Cornerbacks', group: 'CB', side: 'def', slots: [[['CB'], 3]], pool: ['CB'], depth: 2 },
  { key: 'S', title: 'Safeties', group: 'S', side: 'def', slots: [[['FS'], 1, 'FS'], [['SS'], 1, 'SS']], pool: ['FS', 'SS'], depth: 2 },
  { key: 'ST', title: 'Specialists', group: null, side: 'st', slots: [[['K'], 1, 'K'], [['P'], 1, 'P']], pool: ['K', 'P'], depth: 0 },
]
const GROUP_COLOR: Record<string, string> = { off: '#4c9bff', def: '#ff7a3d', st: '#b6d936' }

function depthOf(roster: Player[], b: Box) {
  const used = new Set<number>()
  const starters: { spot: string; p: Player | null }[] = []
  for (const [pos, n, spot] of b.slots) {
    const at = roster.filter(p => pos.includes(p.pos) && !used.has(p.id)).sort((x, y) => y.ovr - x.ovr)
    if (spot === 'FB' && !at.length) continue
    for (let i = 0; i < n; i++) { const p = at[i] ?? null; if (p) used.add(p.id); starters.push({ spot: spot ?? pos[0], p }) }
  }
  // an empty spot takes the best unused player from the same group (a WILL filling in at SAM)
  for (const st of starters) {
    if (st.p || b.key === 'ST') continue
    const sub = roster.filter(p => b.pool.includes(p.pos) && !used.has(p.id)).sort((x, y) => y.ovr - x.ovr)[0]
    if (sub) { st.p = sub; used.add(sub.id) }
  }
  const backups = roster.filter(p => b.pool.includes(p.pos) && !used.has(p.id)).sort((x, y) => y.ovr - x.ovr)
  return { starters, backups, size: roster.filter(p => b.pool.includes(p.pos)).length }
}

function Row({ p, spot, dim }: { p: Player; spot?: string; dim?: boolean }) {
  const last = p.left !== null && p.left <= 1
  return (
    <Link to={`/players/${p.id}`} className={`dc-row${dim ? ' dim' : ''}`}>
      {spot ? <span className="dc-spot">{spot}</span> : <span className="dc-spot muted">{p.pos}</span>}
      <span className={`dc-ovr ${tierOf(p.ovr)}`}>{p.ovr}</span>
      <span className="dc-name">{p.name}{spot && spot !== p.pos && !['LE', 'RE'].includes(spot) && !(spot === 'HB' && p.pos === 'HB') ? <small className="dc-alt"> ({p.pos})</small> : null}{p.injury ? <i className="dc-inj" title={`${p.injury}${p.injuryWeeks ? ` · ${p.injuryWeeks} wk` : ''}`}>+</i> : null}</span>
      <span className="dc-meta">
        {DEV_ICON[p.dev] && <b className={`dc-dev ${DEV_ICON[p.dev][1]}`} title={p.dev}>{DEV_ICON[p.dev][0]}</b>}
        <small className={last ? 'warn' : ''} title={last ? 'Contract ends after this season' : `${p.left ?? '—'} yrs left`}>{p.age}{last ? ' · FA' : ''}</small>
      </span>
    </Link>
  )
}

function DepthBoard({ roster, val }: { roster: Player[]; val: TeamVal | null }) {
  const [side, setSide] = useState<'all' | 'off' | 'def'>('all')
  const boxes = BOXES.filter(b => side === 'all' || b.side === side || (side === 'def' && b.side === 'st'))
  return (
    <Card title="Depth chart" sub="Best OVR at each spot, then the next men up · OVR colored by tier · FA = contract ends this season · + = injured"
      right={<Tabs value={side} onChange={setSide} options={[{ v: 'all', label: 'Everyone' }, { v: 'off', label: 'Offense' }, { v: 'def', label: 'Defense' }]} />}>
      <div className="dc-board">
        {boxes.map(b => {
          const d = depthOf(roster, b)
          const g = b.group && val ? val.groups[b.group] : null
          return (
            <section key={b.key} className={`dc-box side-${b.side}`} style={{ ['--sc' as string]: GROUP_COLOR[b.side] }}>
              <header>
                <span className="dc-title">{b.title}<small>{d.size} on roster</small></span>
                {g && <span className={`dc-grade ${g.rank <= 8 ? 'good' : g.rank >= 25 ? 'bad' : ''}`} title={`Roster model: ${signed(g.pts)} pts a game vs average · ${ordinal(g.rank)} of 32`}>{ordinal(g.rank)}<small>{signed(g.pts)}</small></span>}
              </header>
              <div className="dc-list">
                {d.starters.map((s, i) => s.p ? <Row key={`s${i}`} p={s.p} spot={s.spot} /> : <div key={`s${i}`} className="dc-row empty"><span className="dc-spot">{s.spot}</span><span className="muted">Open</span></div>)}
                {b.depth > 0 && d.backups.length > 0 && <div className="dc-sep">Depth</div>}
                {d.backups.slice(0, b.depth).map(p => <Row key={p.id} p={p} dim />)}
              </div>
            </section>
          )
        })}
      </div>
    </Card>
  )
}

function ValuePanel({ val, model }: { val: TeamVal; model: RosterModel }) {
  const max = Math.max(...model.groups.map(m => Math.abs(val.groups[m.key].pts)), 0.5)
  return (
    <Card title="Where the value is" sub={`Roster power ${signed(val.total)} pts a game · ${ordinal(val.rank)} of 32 · from the league's rating model`}>
      <div className="rv-split">
        <span>Offense <b className={val.off >= 0 ? 'good' : 'bad'}>{signed(val.off)}</b><small>{ordinal(val.offRank)}</small></span>
        <span>Defense <b className={val.def >= 0 ? 'good' : 'bad'}>{signed(val.def)}</b><small>{ordinal(val.defRank)}</small></span>
      </div>
      {model.groups.map(m => {
        const g = val.groups[m.key]
        const w = (Math.abs(g.pts) / max) * 50
        return (
          <div key={m.key} className="rv-row" title={`Key-rating average ${g.rating.toFixed(1)} · ${ordinal(g.rank)} of 32`}>
            <span className="rv-k">{m.key}</span>
            <div className="rv-track"><b /><i className={g.pts >= 0 ? 'pos' : 'neg'} style={{ width: `${w}%`, left: g.pts >= 0 ? '50%' : `${50 - w}%` }} /></div>
            <span className={`rv-v ${g.pts >= 0 ? 'good' : 'bad'}`}>{signed(g.pts)}</span>
            <span className="rv-r">{ordinal(g.rank)}</span>
          </div>
        )
      })}
    </Card>
  )
}

function AgeCurve({ roster, color }: { roster: Player[]; color: string }) {
  const [hover, setHover] = useState<Player | null>(null)
  const W = 100, H = 60
  const x = (a: number) => ((Math.min(36, Math.max(21, a)) - 21) / 15) * W
  const y = (o: number) => H - ((Math.min(99, Math.max(55, o)) - 55) / 44) * H
  const core = roster.filter(p => p.age <= 26 && p.ovr >= 80).sort((a, b) => b.ovr - a.ovr)
  const aging = roster.filter(p => p.age >= 30 && p.ovr >= 80).sort((a, b) => b.ovr - a.ovr)
  return (
    <Card title="Age curve" sub="Every player: age across, OVR up · top-left is the young core">
      <div className="ac-plot">
        <div className="ac-area">
          <span className="ac-zone" style={{ width: `${x(26)}%`, height: `${(y(80) / H) * 100}%` }} />
          <span className="ac-ref v" style={{ left: `${x(26)}%` }} />
          <span className="ac-ref h" style={{ top: `${(y(80) / H) * 100}%` }} />
          {roster.map(p => (
            <i key={p.id} className={`ac-dot${p.ovr >= 80 ? ' hi' : ''}${hover?.id === p.id ? ' on' : ''}`}
              style={{ left: `${x(p.age)}%`, top: `${(y(p.ovr) / H) * 100}%`, background: p.ovr >= 80 ? color : undefined, opacity: hover && hover.id !== p.id ? 0.35 : 1 }}
              onPointerEnter={() => setHover(p)} onPointerLeave={() => setHover(null)} />
          ))}
        </div>
        <span className="ac-ax x">21 → 36 yrs</span><span className="ac-ax y">OVR</span>
        {hover && <div className="ac-tip"><b>{hover.name}</b> {hover.pos} · {hover.age} yrs · {hover.ovr}</div>}
      </div>
      <div className="ac-lists">
        <div><span className="label">Young core · {core.length}</span>{core.slice(0, 4).map(p => <Link key={p.id} to={`/players/${p.id}`} className="ac-p"><Avatar player={p} size={22} /><span>{p.name}</span><small>{p.pos} · {p.age}</small><b className={tierOf(p.ovr)}>{p.ovr}</b></Link>)}{!core.length && <div className="muted ac-none">None under 27 rated 80+</div>}</div>
        <div><span className="label">Aging stars · {aging.length}</span>{aging.slice(0, 4).map(p => <Link key={p.id} to={`/players/${p.id}`} className="ac-p"><Avatar player={p} size={22} /><span>{p.name}</span><small>{p.pos} · {p.age}</small><b className={tierOf(p.ovr)}>{p.ovr}</b></Link>)}{!aging.length && <div className="muted ac-none">No 80+ starters over 30</div>}</div>
      </div>
    </Card>
  )
}

function Books({ team, roster }: { team: Team; roster: Player[] }) {
  const total = team.capRoom || 1
  const buckets = [1, 2, 3, 4, 5].map(y => ({ y, ps: roster.filter(p => p.capHit && (y === 5 ? (p.left ?? 0) >= 5 : (p.left ?? 0) === y || (y === 1 && (p.left ?? 0) <= 1))) }))
  const sum = (ps: Player[]) => ps.reduce((a, p) => a + (p.capHit ?? 0), 0)
  const maxB = Math.max(...buckets.map(b => sum(b.ps)), 1)
  const priced = roster.filter(p => (p.capHit ?? 0) > 0 && p.ovr >= 70)
  const value = (p: Player) => (p.ovr - 65) / Math.max(0.5, (p.capHit ?? 0) / 1e6)
  const bargains = [...priced].sort((a, b) => value(b) - value(a)).slice(0, 3)
  const top = [...roster].filter(p => p.capHit).sort((a, b) => (b.capHit ?? 0) - (a.capHit ?? 0)).slice(0, 4)
  return (
    <Card title="The books" sub={`${money(team.capSpent)} of ${money(team.capRoom)} committed`}>
      <div className="bk-cap">
        <div className="cap-bar"><i style={{ width: `${Math.min(100, (team.capSpent / total) * 100)}%` }} /></div>
        <div className="cap-legend"><span><b className={team.capAvail < 0 ? 'bad' : ''}>{money(team.capAvail)}</b> room</span><span className="muted">{Math.round((team.capSpent / total) * 100)}% used</span></div>
      </div>
      <div className="label" style={{ marginTop: 10 }}>Cap hits by years left on the deal</div>
      <div className="bk-years">
        {buckets.map(b => (
          <div key={b.y} title={b.ps.map(p => p.name).join(', ')}>
            <div className="bk-col"><i style={{ height: `${(sum(b.ps) / maxB) * 100}%` }} /></div>
            <b>{money(sum(b.ps))}</b>
            <small>{b.y === 5 ? '5+ yrs' : `${b.y} yr${b.y === 1 ? '' : 's'}`} · {b.ps.length}</small>
          </div>
        ))}
      </div>
      <div className="bk-two">
        <div><span className="label">Biggest hits</span>{top.map(p => <Link key={p.id} to={`/players/${p.id}`} className="bk-p"><span>{p.name}<small>{p.pos} · {p.left ?? '—'}y</small></span><b>{money(p.capHit)}</b></Link>)}</div>
        <div><span className="label">Best bargains</span>{bargains.map(p => <Link key={p.id} to={`/players/${p.id}`} className="bk-p"><span>{p.name}<small>{p.pos} · {p.ovr} OVR</small></span><b className="good">{money(p.capHit)}</b></Link>)}</div>
      </div>
    </Card>
  )
}

export function RosterGlance({ team, teams, roster, all, val }: { team: Team; teams: Team[]; roster: Player[]; all: Player[]; val: TeamVal | null }) {
  const leagueStarterAvg = useMemo(() => {
    const by = new Map<string, Player[]>()
    for (const p of all) if (p.team) (by.get(p.team) ?? by.set(p.team, []).get(p.team)!).push(p)
    return teams.map(t => {
      const ro = by.get(t.name) ?? []
      const st = BOXES.filter(b => b.side !== 'st').flatMap(b => depthOf(ro, b).starters.map(s => s.p).filter((p): p is Player => !!p))
      return { t: t.name, ovr: st.reduce((a, p) => a + p.ovr, 0) / Math.max(1, st.length), age: st.reduce((a, p) => a + p.age, 0) / Math.max(1, st.length) }
    })
  }, [all, teams])
  const me = leagueStarterAvg.find(x => x.t === team.name)
  const ovrRank = me ? 1 + leagueStarterAvg.filter(x => x.ovr > me.ovr).length : null
  const ageRank = me ? 1 + leagueStarterAvg.filter(x => x.age < me.age).length : null
  const dev = (d: string) => roster.filter(p => p.dev === d).length
  const hurt = roster.filter(p => p.injury).length
  const expiring = roster.filter(p => p.left !== null && p.left <= 1).length
  const rookies = roster.filter(p => p.yrs === 0).length
  const used = team.capSpent / (team.capRoom || 1)
  const tiles: { k: string; v: string; d: string; tone?: string }[] = [
    ...(val ? [{ k: 'Roster power', v: signed(val.total), d: `${ordinal(val.rank)} of 32 · pts a game`, tone: val.rank <= 8 ? 'good' : val.rank >= 25 ? 'bad' : '' }] : []),
    { k: 'Starter OVR', v: me ? me.ovr.toFixed(1) : '—', d: ovrRank ? `${ordinal(ovrRank)} of 32` : '', tone: ovrRank && ovrRank <= 8 ? 'good' : ovrRank && ovrRank >= 25 ? 'bad' : '' },
    { k: 'Starter age', v: me ? me.age.toFixed(1) : '—', d: ageRank ? `${ordinal(ageRank)} youngest` : '' },
    { k: 'Rookies', v: String(rookies), d: `${roster.length} on the roster` },
    { k: 'Expiring', v: String(expiring), d: 'deals end this season', tone: expiring >= 12 ? 'bad' : '' },
    { k: 'Injured', v: String(hurt), d: hurt ? roster.filter(p => p.injury).sort((a, b) => b.ovr - a.ovr)[0].name : 'Fully healthy', tone: hurt ? 'bad' : 'good' },
  ]
  return (
    <div className="rg">
      {tiles.map(t => <div key={t.k} className="rg-tile"><span className="label">{t.k}</span><b className={`display ${t.tone ?? ''}`}>{t.v}</b><small>{t.d}</small></div>)}
      <div className="rg-tile wide">
        <span className="label">Dev traits</span>
        <div className="rg-dev">
          <span className="dc-dev xf">XF</span><b>{dev('X-Factor')}</b>
          <span className="dc-dev ss">Super</span><b>{dev('Superstar')}</b>
          <span className="dc-dev st">Star</span><b>{dev('Star')}</b>
        </div>
        <div className="rg-cap"><i style={{ width: `${Math.min(100, used * 100)}%` }} /></div>
        <small>{Math.round(used * 100)}% of the cap used · {money(team.capAvail)} room</small>
      </div>
    </div>
  )
}

export default function TeamRoster({ team, teams, roster, all, model, table }: { team: Team; teams: Team[]; roster: Player[]; all: Player[]; model: RosterModel | null; table: React.ReactNode }) {
  const vals = useMemo(() => (model ? valuate(all, model) : null), [all, model])
  const val = vals?.get(team.name) ?? null
  return (
    <div className="tp-stack">
      <RosterGlance team={team} teams={teams} roster={roster} all={all} val={val} />
      <DepthBoard roster={roster} val={val} />
      <div className="grid g3 tp-row">
        {val && model ? <ValuePanel val={val} model={model} /> : null}
        <AgeCurve roster={roster} color={team.bright} />
        <Books team={team} roster={roster} />
      </div>
      {table}
    </div>
  )
}
