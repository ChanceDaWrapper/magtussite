import { useCallback, useEffect, useMemo, useState } from 'react'
import { sf, useFiles, useSeason } from '../lib/data'
import type { Backend, DevOverride, DevOverrideMode, DevTargets } from '../lib/live/types'
import { ago } from '../lib/format'
import { Card, Loading, TeamTag } from '../components/ui'

// Admin -> Dev traits: the commissioner's calls on the Dev Watch projections. They are saved in the database
// (dev_overrides, needs the devtrait.manage permission) and picked up by the next EA sync (devtrait/site.py), which
// regrades with them. The public Dev Watch page stays read-only.

/** The part of dev_projections.json this tab reads (the page for it is DevWatch.tsx). */
type DevFile = { tiers: string[]; overridesSkipped?: number[]; slots?: Record<string, Record<string, number>>; cols: string[]; groups: { key: string; label: string; rows: (string | number | null)[][] }[] }
type Hit = { id: number; name: string; team: string; pos: string; group: string; ovr: number | null; prev: number; proj: number; held: string | null }

const PILL = ['', 'st', 'ss', 'xf']             // the dev badges the rosters use (layout.css .pill.dev)
const TIER_NAMES = ['Normal', 'Star', 'Superstar', 'X-Factor']
const MODES: { v: DevOverrideMode; label: string; about: string }[] = [
  { v: 'pin', label: 'Pin', about: 'He ends up at exactly this trait' },
  { v: 'hold', label: 'Hold', about: 'He keeps the trait he has now' },
  { v: 'release', label: 'Release', about: 'Grade him like anyone else, even if he would be held (rookie, CPU team, injured, few games)' },
]
/** Madden never gives these groups X-Factor, so they can be pinned up to Superstar only. */
const NO_XFACTOR = new Set(['OL', 'K'])

/** The tiers the commissioner can set a per-position target for: the slider's top end, and the tier number in the projections. */
const TARGET_TIERS = [{ key: 'xfactor' as const, name: 'X-Factor', max: 20, tier: 3 }, { key: 'superstar' as const, name: 'Superstar', max: 40, tier: 2 }]

function Dev({ tier, names }: { tier: number; names: string[] }) {
  return <span className={`pill${PILL[tier] ? ` dev ${PILL[tier]}` : ''}`}>{names[tier] ?? TIER_NAMES[tier] ?? '—'}</span>
}

export default function DevTraits({ backend, say }: { backend: Backend; say: (msg: string, bad?: boolean) => void }) {
  const { current, index } = useSeason()
  // Overrides are stored under EA's season index (league.json "idx"), which is what the sync grades: the site's own
  // season number counts every Madden's seasons, so the two part ways after a new Madden starts.
  const idx = index?.seasons.find(s => s.season === current)?.idx ?? current
  const f = useFiles<{ dev: DevFile }>({ dev: sf(current, 'dev_projections') })
  const [list, setList] = useState<DevOverride[] | null>(null)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<Hit | null>(null)
  const [mode, setMode] = useState<DevOverrideMode>('pin')
  const [tier, setTier] = useState(0)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadErr, setLoadErr] = useState<string | null>(null)
  const [saved, setSaved] = useState<DevTargets | null | undefined>(undefined)       // undefined = not loaded yet
  const [draft, setDraft] = useState<Required<DevTargets> | null>(null)

  const load = useCallback(() => { setLoadErr(null); backend.devOverrides(idx).then(setList).catch(e => setLoadErr(e instanceof Error ? e.message : String(e))) }, [backend, idx])
  useEffect(load, [load])
  const loadTargets = useCallback(() => { backend.devTargets(idx).then(setSaved).catch(e => setLoadErr(e instanceof Error ? e.message : String(e))) }, [backend, idx])
  useEffect(loadTargets, [loadTargets])
  useEffect(() => { setDraft(null) }, [saved])

  // Slider values: what's being edited, else the saved targets, else the counts the engine used on the last build.
  const base = useMemo<Required<DevTargets>>(() => {
    const groups = f?.dev?.groups.map(g => g.key) ?? []
    const from = (tier: 'xfactor' | 'superstar') => Object.fromEntries(groups.map(g => [g, saved?.[tier]?.[g] ?? f?.dev?.slots?.[tier]?.[g] ?? 0]))
    return { xfactor: from('xfactor'), superstar: from('superstar') }
  }, [f, saved])
  const values = draft ?? base
  const projected = useMemo(() => Object.fromEntries(TARGET_TIERS.map(t => [t.key, Object.fromEntries((f?.dev?.groups ?? []).map(g => {
    const pi = f!.dev.cols.indexOf('proj')
    return [g.key, g.rows.filter(r => r[pi] === t.tier).length]
  }))])), [f])

  const players = useMemo<Hit[]>(() => {
    if (!f?.dev) return []
    const c = Object.fromEntries(f.dev.cols.map((n, i) => [n, i]))
    return f.dev.groups.flatMap(g => g.rows.filter(r => r[c.id] != null).map(r => ({
      id: r[c.id] as number, name: String(r[c.name]), team: String(r[c.team]), pos: String(r[c.pos]), group: g.key, ovr: r[c.ovr] as number | null,
      prev: r[c.prev] as number, proj: r[c.proj] as number, held: (r[c.held] as string | null) ?? null })))
  }, [f])
  const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players])
  const hits = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t.length < 2 ? [] : players.filter(p => p.name.toLowerCase().includes(t)).slice(0, 12)
  }, [players, q])

  const maxTier = sel && NO_XFACTOR.has(sel.group) ? 2 : 3
  const pick = (p: Hit) => {
    const have = list?.find(o => o.playerId === p.id)
    setSel(p); setMode(have?.mode ?? 'pin'); setTier(Math.min(have?.tier ?? p.prev, NO_XFACTOR.has(p.group) ? 2 : 3)); setNote(have?.note ?? '')
  }
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try { await work(); say(done); load() }
    catch (e) { say(e instanceof Error ? e.message : String(e), true) }
    finally { setBusy(false) }
  }

  if (loadErr) {
    const missing = /dev_(overrides|targets)/.test(loadErr) && /schema cache|does not exist/.test(loadErr)
    return (
      <Card title="Dev trait overrides">
        <div className="empty">
          {missing
            ? <>The overrides table isn’t in the database yet. Run the updated <code>supabase/schema.sql</code> in the Supabase SQL editor, then reload this page.</>
            : <>Couldn’t load the overrides: {loadErr}</>}
          <div style={{ marginTop: 10 }}><button className="chip" onClick={load}>Try again</button></div>
        </div>
      </Card>
    )
  }
  if (!f || !list || saved === undefined) return <Loading />
  if (!f.dev) return <Card title="Dev trait overrides"><div className="empty">There are no dev trait projections yet: they start once games are played, and are only kept for the current season.</div></Card>
  const names = f.dev.tiers
  const tierOk = mode !== 'pin' || tier <= maxTier

  return (
    <div className="grid" style={{ gap: 16 }}>
      <Card title="Dev targets" sub={saved ? 'Custom targets saved' : 'Using the engine’s defaults'}>
        <p className="muted" style={{ maxWidth: '78ch' }}>
          How many X-Factors and Superstars each position group should end up with. <b>Changes apply at the next sync</b>, and the engine moves a player at most one
          trait per season, so a group can fall short of its target for a while. Offensive linemen and kickers never get X-Factor.
        </p>
        <div className="dr-row" style={{ alignItems: 'flex-start', gap: 28 }}>
          {TARGET_TIERS.map(t => {
            const total = Object.values(values[t.key]).reduce((a, b) => a + b, 0)
            return (
              <div key={t.key} style={{ minWidth: 300, flex: '1 1 300px' }}>
                <h4 style={{ margin: '6px 0' }}>{t.name} <small className="muted">League target: {total}</small></h4>
                {f.dev.groups.map(g => {
                  const fixed = t.key === 'xfactor' && NO_XFACTOR.has(g.key)
                  const v = fixed ? 0 : values[t.key][g.key] ?? 0
                  const set = (n: number) => setDraft({ ...values, [t.key]: { ...values[t.key], [g.key]: Math.max(0, Math.min(t.max, Math.round(n) || 0)) } })
                  return (
                    <div key={g.key} className="dr-row" style={{ flexWrap: 'nowrap', margin: '3px 0' }}>
                      <span style={{ width: 112 }}>{g.label}</span>
                      <input type="range" min={0} max={t.max} value={v} disabled={fixed || busy} aria-label={`${t.name} target for ${g.label}`} onChange={e => set(Number(e.target.value))} style={{ flex: 1, minWidth: 80 }} />
                      <input className="input" type="number" min={0} max={t.max} value={v} disabled={fixed || busy} aria-label={`${t.name} count for ${g.label}`} onChange={e => set(Number(e.target.value))} style={{ width: 60 }} />
                      <small className="muted" style={{ width: 84, textAlign: 'right' }} title="Projected at the last build">now {projected[t.key]?.[g.key] ?? 0}</small>
                    </div>)
                })}
              </div>)
          })}
        </div>
        <div className="dr-row" style={{ marginTop: 12 }}>
          <button type="button" className="btn" disabled={busy || !draft}
            onClick={() => run(async () => { await backend.devTargetsSet(idx, { xfactor: { ...values.xfactor, OL: 0, K: 0 }, superstar: values.superstar }); loadTargets() }, 'Targets saved. They apply from the next sync.')}>Save</button>
          <button type="button" className="btn ghost" disabled={busy || (!saved && !draft)}
            onClick={() => run(async () => { await backend.devTargetsClear(idx); setDraft(null); loadTargets() }, 'Targets reset to the engine’s defaults from the next sync.')}>Reset to engine defaults</button>
          {draft && <button type="button" className="btn ghost" onClick={() => setDraft(null)}>Discard changes</button>}
        </div>
      </Card>

      <Card title="Dev trait overrides" sub={`Season index ${idx} · ${list.length} saved`}>
        <p className="muted" style={{ maxWidth: '78ch' }}>
          Your calls on the Dev Watch projections. <b>Changes apply at the next sync</b> (the EA import, which also runs by itself every two hours): the public
          Dev Watch page keeps showing the last build until then. Offensive linemen and kickers can only reach Superstar, because the game never gives them X-Factor.
        </p>
        <div className="dr-row" style={{ margin: '10px 0' }}>
          <input className="input" value={q} onChange={e => setQ(e.target.value)} placeholder="Search a player by name" aria-label="Search players" style={{ width: 300, maxWidth: '100%' }} />
        </div>
        {q.trim().length >= 2 && !hits.length && <p className="muted">Nobody matches. Only players in the current projections can be changed.</p>}
        {hits.length > 0 && (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Player</th><th>Team</th><th>Pos</th><th className="r">OVR</th><th>Dev trait now → projected</th><th /></tr></thead>
              <tbody>{hits.map(p => (
                <tr key={p.id}>
                  <td><b>{p.name}</b>{list.some(o => o.playerId === p.id) && <> <span className="pill gold">override</span></>}</td>
                  <td><TeamTag team={p.team} abbr size={20} /></td><td>{p.pos}</td><td className="num r">{p.ovr ?? '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}><Dev tier={p.prev} names={names} /> → <Dev tier={p.proj} names={names} />{p.held && <small className="muted"> held: {p.held}</small>}</td>
                  <td style={{ textAlign: 'right' }}><button type="button" className="btn ghost" onClick={() => pick(p)}>{sel?.id === p.id ? 'Selected' : 'Choose'}</button></td>
                </tr>))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {sel && (
        <Card title={<>{sel.name} <small className="muted">{sel.pos} · {sel.team}</small></>} sub={<>Now <Dev tier={sel.prev} names={names} /> · projected <Dev tier={sel.proj} names={names} />{sel.held && <small className="muted"> (held: {sel.held})</small>}</>}>
          <div className="dr-row" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
            {MODES.map(m => (
              <label key={m.v} className={`chip${mode === m.v ? ' on' : ''}`} style={{ cursor: 'pointer', paddingLeft: 9 }} title={m.about}>
                <input type="radio" name="dev-mode" checked={mode === m.v} onChange={() => setMode(m.v)} /> {m.label}
              </label>))}
            {mode === 'pin' && (
              <select className="select" value={tier} onChange={e => setTier(Number(e.target.value))} aria-label="Dev trait to pin">
                {TIER_NAMES.slice(0, maxTier + 1).map((n, i) => <option key={n} value={i}>{n}</option>)}
              </select>)}
            <input className="input" value={note} onChange={e => setNote(e.target.value)} placeholder="Note (optional)" aria-label="Note" style={{ width: 260, maxWidth: '100%' }} />
            <button type="button" className="btn" disabled={busy || !tierOk}
              onClick={() => run(() => backend.devOverrideSet(idx, sel.id, mode, mode === 'pin' ? tier : null, note), `Saved. ${sel.name} is ${mode === 'pin' ? `pinned to ${TIER_NAMES[tier]}` : mode === 'hold' ? 'held' : 'released'} from the next sync.`)}>Save</button>
            <button type="button" className="btn ghost" onClick={() => setSel(null)}>Close</button>
          </div>
          <p className="muted" style={{ maxWidth: '78ch', margin: 0 }}>{MODES.find(m => m.v === mode)?.about}. Applies at the next sync.</p>
        </Card>
      )}

      <Card flush title="Active overrides" sub={list.length ? 'Applied the next time the site rebuilds' : undefined}>
        {!list.length ? <div className="empty">No overrides saved for this season.</div> : (
          <div className="table-wrap">
            <table className="t">
              <thead><tr><th>Player</th><th>Call</th><th>Note</th><th>Saved</th><th /></tr></thead>
              <tbody>{list.map(o => {
                const p = byId.get(o.playerId)
                return (
                  <tr key={o.playerId}>
                    <td>{p ? <><b>{p.name}</b> <small className="muted">{p.pos} · {p.team}</small></> : <span className="muted">Player #{o.playerId} (not in the current projections)</span>}</td>
                    <td>{o.mode === 'pin' ? <>Pin to <Dev tier={o.tier ?? 0} names={names} /></> : o.mode === 'hold' ? 'Hold' : 'Release'}</td>
                    <td className="muted">{o.note ?? '—'}{f.dev.overridesSkipped?.includes(o.playerId) && <> <span className="pill out" title="The engine matches players by portrait id, and this player shares his with another rostered player, so it can’t tell them apart.">skipped at the last build</span></>}</td>
                    <td className="muted">{ago(Date.parse(o.updatedAt))}</td>
                    <td style={{ textAlign: 'right' }}><button type="button" className="btn ghost dr-danger" disabled={busy} onClick={() => run(() => backend.devOverrideDelete(idx, o.playerId), 'Override removed.')}>Remove</button></td>
                  </tr>)
              })}</tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
