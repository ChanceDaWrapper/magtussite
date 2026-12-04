import { useEffect, useRef, useState } from 'react'
import type { Team } from '../../lib/data'
import { POSITIONS, projShort, useNow, type DraftClass, type Prospect } from '../../lib/live/draft'
import { clockLeft, onTheClock, type DraftPick, type LiveDraft } from '../../lib/live/types'
import { Card, Logo } from '../ui'

// The draft as it happens: who's on the clock, the countdown, each pick as it lands, best available and the board.
// It only reads the live draft (lib/live); the picks themselves are entered on the Admin page.

const FLASH_MS = 6000      // how long "the pick is in" stays up before the next team on the clock takes over

function mmss(seconds: number) {
  const s = Math.ceil(seconds)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function LiveBoard({ cls, byId, teams, draft, offset, onOpen, watched }: {
  cls: DraftClass; byId: Map<string, Prospect>; teams: Map<string, Team>
  draft: LiveDraft; offset: number; onOpen: (id: string) => void; watched: (id: string) => boolean
}) {
  const live = draft.status === 'live'
  const now = useNow(live && draft.clockLeft === null, offset)
  const left = clockLeft(draft, now)
  const slot = onTheClock(draft)
  const team = slot ? teams.get(slot.team) : undefined
  const [pos, setPos] = useState('ALL')
  const [round, setRound] = useState(slot?.round ?? 1)
  const rounds = [...new Set(draft.slots.map(s => s.round))]

  // "The pick is in": when a new pick arrives, show it for a few seconds (not on first load, and not after an undo)
  const seen = useRef(draft.picks.length)
  const [flash, setFlash] = useState<DraftPick | null>(null)
  useEffect(() => {
    const n = draft.picks.length
    if (n > seen.current) {
      setFlash(draft.picks[n - 1])
      const t = setTimeout(() => setFlash(null), FLASH_MS)
      seen.current = n
      return () => clearTimeout(t)
    }
    seen.current = n
    setFlash(null)
  }, [draft.picks])
  useEffect(() => { if (slot) setRound(slot.round) }, [slot?.round]) // eslint-disable-line react-hooks/exhaustive-deps

  const taken = new Set(draft.picks.map(p => p.prospect))
  const available = cls.prospects.filter(p => !taken.has(p.id))
  const needs = slot ? cls.teams.find(t => t.team === slot.team)?.needs.slice(0, 3).map(n => n.group).join(' · ') : ''
  const theirs = slot ? draft.picks.filter(p => p.team === slot.team) : []
  const state = !live ? (draft.status === 'complete' ? 'Complete' : 'Not started') : draft.clockLeft !== null ? 'Clock paused' : left <= 0 ? 'Waiting on Madden' : 'Live'
  const flashP = flash ? byId.get(flash.prospect) : undefined, flashT = flash ? teams.get(flash.team) : undefined

  return (
    <div className="dr-live">
      {/* ---- the broadcast bar ---- */}
      <div className="dr-bcast">
        <div className="dr-bc-main">
          <div className="dr-bc-brand"><img src="/league-logo.png" alt="" /><div><b>Magtus</b><small>Draft</small></div></div>
          <div className="dr-bc-team" style={{ background: team ? `linear-gradient(90deg, ${team.color}, color-mix(in srgb, ${team.color} 65%, #000))` : '#222' }}>
            {slot && <div className="dr-bc-logo"><Logo team={slot.team} size={44} /></div>}
            <div className="dr-bc-otc"><b>{team ? `${team.city} ${team.name}` : draft.status === 'complete' ? 'Draft complete' : slot?.team}</b><small>{slot ? `On the clock · Rd ${slot.round} · Pk ${slot.slot}` : 'All picks in'}</small></div>
          </div>
          <div className="dr-bc-mid">
            <div className="dr-bc-title">{cls.meta.year} Magtus Draft<em>{slot ? `Round ${slot.round}` : 'Complete'}</em></div>
            <div className="dr-bc-prev">
              {slot && (theirs.length
                ? <><span className="dr-bc-tag">{team?.abbr} picks</span>{theirs.map(p => `Rd ${p.round} · Pick ${p.slot} · ${byId.get(p.prospect)?.name ?? p.prospect}`).join('  ·  ')}</>
                : <><span className="dr-bc-tag">{team?.abbr}</span>owner {team?.owner || 'CPU'} · top needs: {needs}</>)}
            </div>
          </div>
          <div className={`dr-bc-clock${live && draft.clockLeft === null && left > 0 ? ' live' : ''}${live && left <= 10 && left > 0 ? ' hurry' : ''}`}>
            <b className="num">{live && slot ? mmss(left) : '—'}</b><small>{state}</small>
          </div>
        </div>
        <div className="dr-bc-next"><span className="dr-bc-lbl">Next</span>
          {draft.slots.slice(draft.picks.length + 1, draft.picks.length + 13).map(s => <span key={s.slot} className="dr-bc-t"><Logo team={s.team} size={18} />{teams.get(s.team)?.abbr ?? s.team}</span>)}
        </div>
      </div>

      {/* ---- the set: the stage in front of a wall of team logos ---- */}
      <div className="dr-set">
        <div className="dr-wall" aria-hidden>{[...teams.values()].sort((a, b) => a.name.localeCompare(b.name)).map(t => <div key={t.name}><img src={`/${t.logo}`} alt="" /></div>)}</div>
        <div className="dr-set-body">
          <div className="dr-col">
            <div className="dr-stage" aria-live="polite">
              {flash && flashP && flashT ? (
                <button type="button" className="dr-card enter" onClick={() => onOpen(flashP.id)} style={{ background: `linear-gradient(110deg, ${flashT.color} 0%, color-mix(in srgb, ${flashT.color} 50%, #000) 75%)` }}>
                  <img className="dr-ghost" src={`/${flashT.logo}`} alt="" /><img className="dr-badge" src={`/${flashT.logo}`} alt={flashT.name} />
                  <span><span className="dr-kicker">The pick is in · Round {flash.round}, pick {flash.slot}</span><span className="dr-name display">{flashP.name}</span><span className="dr-sub">{flashP.posLabel} · {flashP.school} · to the {flashT.name}</span></span>
                  <span className="dr-card-grade">Projected<b className="num">{projShort(flashP.proj)}</b></span><span className="dr-stamp display">Selected</span>
                </button>
              ) : slot && team ? (
                <div className="dr-otc" style={{ background: `radial-gradient(ellipse at 50% 0%, color-mix(in srgb, ${team.color} 85%, #fff 5%), color-mix(in srgb, ${team.color} 40%, #05070d) 75%)` }}>
                  <img className="dr-ghost" src={`/${team.logo}`} alt="" /><img className="dr-big" src={`/${team.logo}`} alt={team.name} />
                  <div className="dr-kicker">{live ? 'On the clock' : 'Up next'} · Round {slot.round}, pick {slot.slot}</div><div className="dr-name display">{team.city} {team.name}</div>
                  <div className="dr-sub">owner {team.owner || 'CPU'} · {theirs.length ? `${theirs.length} pick${theirs.length > 1 ? 's' : ''} so far` : 'first pick of the draft'} · needs {needs}</div>
                </div>
              ) : (
                <div className="dr-otc" style={{ background: '#0d1424' }}><div className="dr-kicker">That’s a wrap</div><div className="dr-name display">Draft complete</div><div className="dr-sub">{draft.picks.length} picks</div></div>
              )}
            </div>
            <div className="dr-panel"><h3>Latest picks <span className="muted num">{draft.picks.length} of {draft.slots.length}</span></h3>
              {draft.picks.length ? draft.picks.slice(-8).reverse().map(p => { const q = byId.get(p.prospect); return (
                <button key={p.slot} type="button" className="dr-li" onClick={() => q && onOpen(q.id)}>
                  <span className="dr-pk num">{p.round}.{String(p.slot - draft.slots.filter(s => s.round < p.round).length).padStart(2, '0')} · {p.slot}</span><Logo team={p.team} size={26} />
                  <span className="dr-who"><b>{q?.name ?? p.prospect} {q && <span className="dr-pos">{q.posLabel}</span>}</b><small>{q?.school} · {p.team}</small></span><span className="dr-g num">{q ? projShort(q.proj) : ''}</span>
                </button>) }) : <p className="dr-quiet">No picks yet.</p>}
            </div>
          </div>
          <div className="dr-panel"><h3>Best available <span className="muted">by prospect grade</span></h3>
            <div className="dr-chips">{['ALL', ...POSITIONS.slice(0, 11)].map(x => <button key={x} type="button" className={`dr-chip${pos === x ? ' on' : ''}`} onClick={() => setPos(x)}>{x}</button>)}</div>
            {available.filter(p => pos === 'ALL' || p.posLabel === pos).slice(0, 10).map((p, i) => (
              <button key={p.id} type="button" className="dr-li ba" onClick={() => onOpen(p.id)}>
                <span className="dr-pk num">{i + 1}</span><span className="dr-who"><b>{watched(p.id) && <span className="dr-star">★ </span>}{p.name}</b><small>{p.school} · #{p.rank} overall</small></span><span className="dr-pos">{p.posLabel}</span><span className="dr-g num">{projShort(p.proj)}</span>
              </button>))}
          </div>
        </div>
      </div>

      {/* ---- the board ---- */}
      <Card title="Draft board" right={<div className="dr-chips">{rounds.map(r => <button key={r} type="button" className={`chip${round === r ? ' on' : ''}`} onClick={() => setRound(r)}>Rd {r}</button>)}</div>}>
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Pick</th><th>Team</th><th>Owner</th><th>Player</th><th>Pos</th><th>School</th><th style={{ textAlign: 'right' }}>Grade</th></tr></thead>
            <tbody>
              {draft.slots.filter(s => s.round === round).map(s => {
                const p = draft.picks.find(x => x.slot === s.slot), q = p ? byId.get(p.prospect) : undefined, on = slot?.slot === s.slot
                return (
                  <tr key={s.slot} className={on ? 'dr-otc-row' : undefined} onClick={() => q && onOpen(q.id)} style={q ? { cursor: 'pointer' } : undefined}>
                    <td className="num">{s.slot}</td><td><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Logo team={s.team} size={22} />{s.team}</span></td>
                    <td className="muted">{teams.get(s.team)?.owner || 'CPU'}</td>
                    <td>{q ? <b>{q.name}</b> : p ? p.prospect : on ? <span className="dr-on">{live ? 'On the clock' : 'Up next'}</span> : <span className="muted">—</span>}</td>
                    <td>{q && <span className="pill">{q.posLabel}</span>}</td><td className="muted">{q?.school}</td><td className="num" style={{ textAlign: 'right' }}>{q ? projShort(q.proj) : ''}</td>
                  </tr>)
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
