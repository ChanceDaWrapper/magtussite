import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useLeague } from '../lib/league'
import { isPlayed } from '../lib/derive'
import { buildModel, decodePicks, encodePicks, pickedStandings, rollDice, simulate, type Picks, type Side } from '../lib/whatif'
import { Card, Logo, PageHead, Tabs, slug } from '../components/ui'
import { ordinal } from '../lib/format'
import type { Game, Team } from '../lib/data'

const SIMS = 4000
const pc = (p: number) => (p >= 0.995 && p < 1 ? '>99%' : p > 0 && p < 0.005 ? '<1%' : `${Math.round(p * 100)}%`)
const dpc = (d: number) => { const k = Math.round(d * 100); return k === 0 ? '' : `${k > 0 ? '+' : ''}${k}` }

export default function WhatIf() {
  const { league, teams } = useLeague()
  const [sp, setSp] = useSearchParams()
  const picks = useMemo(() => decodePicks(sp.get('p')), [sp])
  const setPicks = (p: Picks) => { const n = new URLSearchParams(sp); if (p.size) n.set('p', encodePicks(p)); else n.delete('p'); setSp(n, { replace: true }) }
  const remaining = useMemo(() => league.games.filter(g => !g.playoff && !isPlayed(g)), [league])
  const weeks = useMemo(() => [...new Set(remaining.map(g => g.week))].sort((a, b) => a - b), [remaining])
  const [week, setWeek] = useState<number | null>(null)
  const wk = week !== null && weeks.includes(week) ? week : weeks[0]
  const [conf, setConf] = useState<string>('AFC')
  const [copied, setCopied] = useState(false)

  const model = useMemo(() => buildModel(league), [league])
  const dice = useMemo(() => rollDice(model, SIMS), [model])
  const base = useMemo(() => simulate(model, new Map(), dice), [model, dice])
  // the picked run waits a frame so the click paints first
  const [now, setNow] = useState(base)
  useEffect(() => { const id = setTimeout(() => setNow(picks.size ? simulate(model, picks, dice) : base), 0); return () => clearTimeout(id) }, [model, dice, picks, base])
  const table = useMemo(() => pickedStandings(model, picks), [model, picks])
  const st = new Map(table.map(r => [r.team, r]))

  if (!weeks.length) return (
    <div><PageHead eyebrow={`${league.year} season`} title="What-If Machine" /><div className="empty">The regular season is over, so there are no games left to pick. Come back next season.</div></div>
  )

  const pick = (g: Game, s: Side) => { const p = new Map(picks); if (p.get(g.id) === s) p.delete(g.id); else p.set(g.id, s); setPicks(p) }
  const favorites = (games: Game[]) => { const p = new Map(picks); for (const g of games) p.set(g.id, (g.line?.hwp ?? 0.5) >= 0.5 ? 'h' : 'a'); setPicks(p) }
  const clear = (games: Game[] | null) => { if (!games) return setPicks(new Map()); const p = new Map(picks); for (const g of games) p.delete(g.id); setPicks(p) }
  const weekGames = remaining.filter(g => g.week === wk)
  const confTeams = league.teams.filter(t => t.conf === conf)
  const swings = league.teams.map(t => ({ t, d: now[t.name].po - base[t.name].po })).filter(x => Math.abs(x.d) >= 0.01).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 8)
  const copy = () => { navigator.clipboard?.writeText(window.location.href).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600) }).catch(() => {}) }

  return (
    <div>
      <PageHead eyebrow={`${league.year} season · ${remaining.length} games left`} title="What-If Machine"
        right={<div className="wi-actions">
          <span className="muted num">{picks.size ? `${picks.size} pick${picks.size > 1 ? 's' : ''}` : 'No picks yet'}</span>
          <button className="select" onClick={() => favorites(remaining)}>Pick every favorite</button>
          <button className="select" onClick={() => clear(null)} disabled={!picks.size}>Reset</button>
          <button className="select" onClick={copy} disabled={!picks.size}>{copied ? 'Link copied' : 'Copy link'}</button>
        </div>}>
        Pick winners for any game left on the schedule. After each pick the rest of the season is played out {SIMS.toLocaleString()} times with the model’s lines, so the odds
        below move with you. The link keeps your picks, so you can send a scenario to the group chat.
      </PageHead>

      <div className="wi-weeks" role="tablist" aria-label="Week">
        {weeks.map(w => {
          const gs = remaining.filter(g => g.week === w), n = gs.filter(g => picks.has(g.id)).length
          return <button key={w} role="tab" aria-selected={w === wk} className={`wi-week ${w === wk ? 'on' : ''} ${n === gs.length ? 'full' : n ? 'some' : ''}`} onClick={() => setWeek(w)}>
            <b>Wk {w}</b><small className="num">{n}/{gs.length}</small></button>
        })}
      </div>

      <div className="grid wi-grid">
        <Card title={`Week ${wk}`} sub="Click a team to pick it · click again to undo · the % is the model’s win chance"
          right={<div style={{ display: 'flex', gap: 6 }}><button className="linkish" onClick={() => favorites(weekGames)}>Favorites</button><button className="linkish" onClick={() => clear(weekGames)}>Clear week</button></div>}>
          <div className="wi-games">
            {weekGames.map(g => <PickRow key={g.id} g={g} teams={teams} picked={picks.get(g.id)} onPick={s => pick(g, s)} rec={n => st.get(n)} />)}
          </div>
        </Card>

        <div className="wi-side">
          <Card title="Playoff picture" sub="If the season ended with only the games played and your picks"
            right={<Tabs value={conf} onChange={setConf} options={[{ v: 'AFC', label: 'AFC' }, { v: 'NFC', label: 'NFC' }]} />}>
            <div className="wi-seeds">
              {[...table].filter(r => r.seed && teams.get(r.team)?.conf === conf).sort((a, b) => a.seed! - b.seed!).map(r => {
                const t = teams.get(r.team)!, d = now[r.team].po - base[r.team].po
                return (
                  <Link to={`/teams/${slug(r.team)}`} key={r.team} className="wi-seed" style={{ ['--tc' as string]: t.bright }}>
                    <span className="sd num">{r.seed}</span><Logo team={r.team} size={24} />
                    <span className="nm">{r.team}<small className="muted">{r.divLeader ? ' · division leader' : ' · wild card'}</small></span>
                    <span className="num muted">{r.w}-{r.l}{r.t ? `-${r.t}` : ''}</span>
                    <span className="num po">{pc(now[r.team].po)}{dpc(d) && <small className={d > 0 ? 'good' : 'bad'}> {dpc(d)}</small>}</span>
                  </Link>
                )
              })}
            </div>
          </Card>
          <Card title="Biggest swings" sub="Playoff odds with your picks vs without" className="section">
            {swings.length ? swings.map(({ t, d }) => (
              <div key={t.name} className="wi-swing">
                <Logo team={t.name} size={20} /><span>{t.name}</span>
                <span className="num muted">{pc(base[t.name].po)} → <b style={{ color: 'var(--ink)' }}>{pc(now[t.name].po)}</b></span>
                <span className={`num ${d > 0 ? 'good' : 'bad'}`}>{dpc(d)}</span>
              </div>
            )) : <div className="muted" style={{ padding: '6px 0' }}>Make a pick to see whose odds move.</div>}
          </Card>
        </div>
      </div>

      <Card title={`${conf} odds`} sub="Each team’s chances with your picks · small number = change from no picks" className="section" flush
        right={<Tabs value={conf} onChange={setConf} options={[{ v: 'AFC', label: 'AFC' }, { v: 'NFC', label: 'NFC' }]} />}>
        <div className="table-wrap">
          <table className="t wi-table">
            <thead><tr><th>Team</th><th className="r">Record</th><th className="r">Proj. wins</th><th>Playoffs</th><th className="r">Division</th><th className="r">No. 1 seed</th><th>Seed spread (1 → 7)</th></tr></thead>
            <tbody>
              {[...confTeams].sort((a, b) => now[b.name].po - now[a.name].po || now[b.name].wins - now[a.name].wins).map(t => {
                const n = now[t.name], b = base[t.name], r = st.get(t.name)!
                return (
                  <tr key={t.name}>
                    <td><Link to={`/teams/${slug(t.name)}`} className="team-tag"><Logo team={t.name} size={20} /><span>{t.name}</span></Link></td>
                    <td className="r num">{r.w}-{r.l}{r.t ? `-${r.t}` : ''}</td>
                    <td className="r num">{n.wins.toFixed(1)}</td>
                    <td><div className="wi-bar"><i style={{ width: `${n.po * 100}%`, background: t.bright }} /><b className="num">{pc(n.po)}</b>{dpc(n.po - b.po) && <small className={n.po > b.po ? 'good' : 'bad'}>{dpc(n.po - b.po)}</small>}</div></td>
                    <td className="r num">{pc(n.div)}{dpc(n.div - b.div) && <small className={n.div > b.div ? 'good' : 'bad'}> {dpc(n.div - b.div)}</small>}</td>
                    <td className="r num">{pc(n.bye)}</td>
                    <td><SeedSpread seeds={n.seeds} color={t.bright} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <p className="muted" style={{ fontSize: 13, marginTop: 10 }}>
        Ties in the standings are broken by win %, head-to-head among the tied teams, division record, conference record, then a coin flip: close to the NFL’s rules but
        not all of them, so a seed can differ from Madden’s now and then. The <Link to="/playoffs">Playoff odds</Link> page runs the full model.
      </p>
    </div>
  )
}

function PickRow({ g, teams, picked, onPick, rec }: { g: Game; teams: Map<string, Team>; picked: Side | undefined; onPick: (s: Side) => void; rec: (n: string) => { w: number; l: number; t: number } | undefined }) {
  const hwp = g.line?.hwp ?? 0.5
  const side = (name: string, s: Side, p: number) => {
    const t = teams.get(name), r = rec(name), on = picked === s, off = picked && !on
    return (
      <button className={`wi-team ${s} ${on ? 'on' : ''} ${off ? 'off' : ''}`} style={{ ['--tc' as string]: t?.color ?? 'var(--ink)' }} onClick={() => onPick(s)} aria-pressed={on}
        title={`Pick the ${name}`}>
        <Logo team={name} size={26} />
        <span className="nm"><b>{t?.abbr ?? name}</b><small className="num">{r ? `${r.w}-${r.l}${r.t ? `-${r.t}` : ''}` : ''}</small></span>
        <span className="num wp">{Math.round(p * 100)}%</span>
      </button>
    )
  }
  return (
    <div className="wi-game">
      {side(g.away, 'a', 1 - hwp)}
      <span className="at">{g.gotw ? <span title="Game of the Week">★</span> : '@'}</span>
      {side(g.home, 'h', hwp)}
    </div>
  )
}

function SeedSpread({ seeds, color }: { seeds: number[]; color: string }) {
  const max = Math.max(0.0001, ...seeds)
  return (
    <span className="wi-spread" title={seeds.map((p, i) => `${ordinal(i + 1)} seed ${pc(p)}`).join(' · ')}>
      {seeds.map((p, i) => <i key={i} style={{ height: `${Math.max(p > 0 ? 8 : 0, (p / max) * 100)}%`, background: color, opacity: p ? 0.35 + 0.65 * (p / max) : 0 }} />)}
    </span>
  )
}
