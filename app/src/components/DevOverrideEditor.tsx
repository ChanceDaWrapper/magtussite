import { useState } from 'react'
import type { Backend, DevOverride, DevOverrideMode } from '../lib/live/types'
import { MODES, NO_XFACTOR, PILL, TIER_NAMES, maxTierFor } from '../lib/devOverrides'
import { Card } from './ui'

// The commissioner's call on one player's dev trait: Pin / Hold / Release, a tier (capped at Superstar for OL and K),
// a note, Save, and Remove once a call is saved. Shared by Admin -> Dev traits and the Dev Watch page, so both save
// through the same backend calls (dev_overrides, needs devtrait.manage; picked up by the next EA sync).

export type EditablePlayer = { id: number; name: string; pos: string; team: string; group: string; prev: number; proj: number; held: string | null }

export function Dev({ tier, names }: { tier: number; names: string[] }) {
  return <span className={`pill${PILL[tier] ? ` dev ${PILL[tier]}` : ''}`}>{names[tier] ?? TIER_NAMES[tier] ?? '—'}</span>
}

export default function DevOverrideEditor({ backend, season, player, current, names, canRemove = true, onDone, onClose, say }: {
  backend: Backend
  /** EA's season index (league.json "idx"), the key the overrides are stored under. */
  season: number
  player: EditablePlayer
  /** The call already saved for him, if any. */
  current?: DevOverride
  names: string[]
  /** Show a Remove button when a call is saved. */
  canRemove?: boolean
  /** Called after a save or remove went through, with the message to show. */
  onDone: (msg: string) => void
  onClose: () => void
  say: (msg: string, bad?: boolean) => void
}) {
  const maxTier = maxTierFor(player.group)
  const [mode, setMode] = useState<DevOverrideMode>(current?.mode ?? 'pin')
  const [tier, setTier] = useState(Math.min(current?.tier ?? player.prev, maxTier))
  const [note, setNote] = useState(current?.note ?? '')
  const [busy, setBusy] = useState(false)
  const tierOk = mode !== 'pin' || tier <= maxTier
  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try { await work(); onDone(done) }
    catch (e) { say(e instanceof Error ? e.message : String(e), true) }
    finally { setBusy(false) }
  }

  return (
    <Card title={<>{player.name} <small className="muted">{player.pos} · {player.team}</small></>}
      sub={<>Now <Dev tier={player.prev} names={names} /> · projected <Dev tier={player.proj} names={names} />{player.held && <small className="muted"> (held: {player.held})</small>}</>}>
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
          onClick={() => run(() => backend.devOverrideSet(season, player.id, mode, mode === 'pin' ? tier : null, note), `Saved. ${player.name} is ${mode === 'pin' ? `pinned to ${TIER_NAMES[tier]}` : mode === 'hold' ? 'held' : 'released'} from the next sync.`)}>Save</button>
        {canRemove && current && (
          <button type="button" className="btn ghost dr-danger" disabled={busy}
            onClick={() => run(() => backend.devOverrideDelete(season, player.id), 'Override removed.')}>Remove</button>)}
        <button type="button" className="btn ghost" onClick={onClose}>Close</button>
      </div>
      <p className="muted" style={{ maxWidth: '78ch', margin: 0 }}>
        {MODES.find(m => m.v === mode)?.about}. Applies at the next sync.{NO_XFACTOR.has(player.group) && ' Offensive linemen and kickers never get X-Factor.'}
      </p>
    </Card>
  )
}
