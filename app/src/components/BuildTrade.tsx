// The trade builder's Build trade (pages/TradeBuilder.tsx): starting from the player(s) already in the deal, picks the players
// each side should add so the deal is a 1-for-1, 2-for-1 or 1-for-2 as close to even as it can get, then lets Balance fill the
// rest with picks. The rules are the bot's own, run here by app/server/build.js (build). "Try another" shows the next-best
// option. It never adds MC, this season's rookies, or a locked piece, and never takes anything out. Nothing is sent: Apply only
// changes the builder's own sides.
import { useId, useState } from 'react'
import type { Player } from '../lib/data'
import { fmtValue } from '../lib/format'
import { pickLabel } from './AutoBalance'
import type { OfferSide } from '../lib/live/types'
import type { TradeFile } from '../lib/trades'
import type { BalancePick, BalancePlayer } from '../../server/balance.js'
import { build, type BuildInput, type BuildResult, type BuildShape } from '../../server/build.js'
import { MAX_PIECES } from '../../server/offers.js'

type PickRow = TradeFile['picks'][number]
type Row = { key: string; title: string; sub: string; value: number | null }
/** What the button worked out, and the deal it was worked out for (the preview closes as soon as either changes). */
type Preview = { result: BuildResult; skip: number; rows: Record<string, Row[]>; mine: OfferSide; theirs: OfferSide; mineName: string; to: string; shape: BuildShape }

const keyOf = (p: PickRow) => `${p.year}-${p.rnd}-${p.orig}`
const pieces = (s: OfferSide) => s.players.length + s.picks.length

type Props = {
  mine: OfferSide; theirs: OfferSide; setMine: (s: OfferSide) => void; setTheirs: (s: OfferSide) => void
  /** The two teams: the signed-in owner's, and the one they are trading with. */
  mineName: string; to: string
  /** Each team's players and picks as the builder lists them (picks already moved to whoever an approved trade gave them to). */
  rosterOf: (team: string) => Player[]; picksOf: (team: string) => PickRow[]
  /** Locked player ids and pick keys (in a trade the committee approved that hasn't been made in Madden yet). */
  lockedPlayers: Map<string, string>; lockedPicks: Map<string, string>
  /** This season's year: players drafted in it are never offered. */
  year: number | null
  /** The files and the locks have loaded. */
  ready: boolean
  /** Whether this is the panel the builder lets show a preview (only one of Auto-balance and Build trade at a time), and the way to claim it. */
  open: boolean; onOpen: () => void
}

export function BuildTrade({ mine, theirs, setMine, setTheirs, mineName, to, rosterOf, picksOf, lockedPlayers, lockedPicks, year, ready, open, onOpen }: Props) {
  const [shape, setShape] = useState<BuildShape>('auto')
  const [shown, setShown] = useState<Preview | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const hint = useId()

  // The preview is of the deal as it was when the button was pressed: change the deal or the shape and it closes.
  const preview = open && shown && shown.mine === mine && shown.theirs === theirs && shown.mineName === mineName && shown.to === to && shown.shape === shape ? shown : null

  function run(skip: number) {
    if (year === null) return
    const teams: [string, string] = [mineName, to]
    const players: BalancePlayer[] = teams.flatMap(t => rosterOf(t).map(p => ({
      id: String(p.id), name: p.name, team: t, pos: p.pos, group: p.group, ovr: p.ovr, value: p.tv ?? null, rookie: p.rookieYear != null && p.rookieYear >= year,
    })))
    const picks: BalancePick[] = teams.flatMap(t => picksOf(t).map(p => ({
      key: keyOf(p), year: p.year, rnd: p.rnd, orig: p.orig, owner: t, slot: p.slot, value: p.value,
    })))
    const input: BuildInput = {
      teams, sides: { [mineName]: mine, [to]: theirs }, shape, skip,
      players, picks, locked: [...lockedPlayers.keys(), ...lockedPicks.keys()],
    }
    let result: BuildResult
    try { result = build(input) } catch (e) { setShown(null); setProblem(e instanceof Error ? e.message : String(e)); return }
    const byId = new Map(players.map(p => [p.id, p])), byKey = new Map(picks.map(k => [k.key, k]))
    const rows: Record<string, Row[]> = {}
    for (const t of teams) {
      const add = result.add[t]
      rows[t] = [
        ...(add?.players ?? []).map(id => {
          const p = byId.get(id)
          return { key: `p${id}`, title: p ? `${p.pos} ${p.name}` : `Player ${id}`, sub: p && p.ovr !== null ? `${p.ovr} OVR` : '', value: p?.value ?? null }
        }),
        ...(add?.picks ?? []).map(key => {
          const k = byKey.get(key)
          return { key: `k${key}`, ...pickLabel(k, key, t), value: k?.value ?? null }
        }),
      ]
    }
    setProblem(null)
    setShown({ result, skip, rows, mine, theirs, mineName, to, shape })
    onOpen()
  }

  const closeIt = () => setShown(null)
  const addMine = preview?.result.add[mineName], addTheirs = preview?.result.add[to]
  const countMine = (addMine?.players.length ?? 0) + (addMine?.picks.length ?? 0), countTheirs = (addTheirs?.players.length ?? 0) + (addTheirs?.picks.length ?? 0)
  const have = countMine + countTheirs
  const over = !!preview && (pieces(mine) + countMine > MAX_PIECES || pieces(theirs) + countTheirs > MAX_PIECES)

  function apply() {
    if (!preview || over) return
    const merge = (side: OfferSide, add: { players: string[]; picks: string[] } | undefined): OfferSide => ({
      ...side,
      players: [...side.players, ...(add?.players ?? []).filter(id => !side.players.includes(id))],
      picks: [...side.picks, ...(add?.picks ?? []).filter(k => !side.picks.includes(k))],
    })
    setMine(merge(mine, addMine)); setTheirs(merge(theirs, addTheirs))       // the sides change, so the preview closes by itself
  }

  const whose = (t: string) => (t === mineName ? 'you' : t)

  return (
    <div className="tbuild-ab">
      <div className="tbuild-ab-controls">
        <label className="tbuild-ab-fill">
          <span className="label">Shape</span>
          <select className="select" value={shape} onChange={e => setShape(e.target.value as BuildShape)} aria-label="How many players each side sends">
            <option value="auto">Auto</option>
            <option value="2for1">You send 2, get 1</option>
            <option value="1for2">You send 1, get 2</option>
          </select>
        </label>
        <button type="button" className="btn ghost" disabled={!ready} onClick={() => run(0)} aria-describedby={hint} title={ready ? undefined : 'Waiting for the season’s files'}>Build trade</button>
      </div>
      <p className="tbuild-ab-hint muted" id={hint}>Starts from the player(s) in the deal and finds the closest 1-for-1, 2-for-1 or 1-for-2, then evens it with picks. Never adds MC or this season’s rookies.</p>
      {problem && <div className="toff-note bad" role="status">{problem}</div>}

      {preview && (
        <section className="tbuild-ab-preview" role="region" aria-label="Build trade preview" aria-live="polite">
          <h3 className="tbuild-ab-head">{have ? `Option ${preview.result.index + 1} of ${preview.result.count}` : 'Nothing to add'}</h3>
          {have > 0 && <>
            {[mineName, to].map(t => (preview.rows[t]?.length ?? 0) > 0 && (
              <div key={t}>
                <h3 className="tbuild-ab-head">{`Adds to what ${whose(t)} send`}</h3>
                <ul className="tbuild-ab-list">
                  {preview.rows[t].map(r => <li key={r.key}><span><b>{r.title}</b>{r.sub && <small>{r.sub}</small>}</span><span className="tcard-val num">{fmtValue(r.value)}</span></li>)}
                </ul>
              </div>
            ))}
            <div className="tbuild-ab-totals">
              {[mineName, to].map(t => {
                const before = preview.result.before[t], after = preview.result.after[t]
                return <div key={t}><span className="label">{t === mineName ? 'You send' : `${t} send`}</span><b className="num">{before === after ? fmtValue(after) : `${fmtValue(before)} → ${fmtValue(after)}`}</b></div>
              })}
            </div>
          </>}
          <p className={`tbuild-ab-note ${preview.result.even ? 'ok' : ''}`}><b>{preview.result.note}</b></p>
          {over && <p className="tbuild-ab-note"><span className="bad">That would be more than {MAX_PIECES} pieces on one side.</span></p>}
          <div className="tbuild-ab-actions">
            {have > 0 && <button type="button" className="btn" disabled={over} onClick={apply}>Apply</button>}
            {preview.result.count > 1 && <button type="button" className="btn ghost" onClick={() => run(preview.skip + 1)}>Try another</button>}
            <button type="button" className="btn ghost" onClick={closeIt}>Close</button>
          </div>
        </section>
      )}
    </div>
  )
}
