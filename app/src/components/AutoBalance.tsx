// The trade builder's Auto-balance (pages/TradeBuilder.tsx): works out what one side could add to bring the deal inside the
// 5% band, shows it, and adds it to that side when you press Apply. The rules are the bot's own, run here by
// app/server/balance.js (suggest): a cheaper player at the position the other side is sending, then up to 5 picks. It never
// adds MC, this season's rookies, or a locked piece, and never takes anything out. Nothing is sent: Apply only changes the
// builder's own sides.
import { useId, useState } from 'react'
import type { Player } from '../lib/data'
import { fmtValue, ordinal } from '../lib/format'
import type { OfferSide } from '../lib/live/types'
import type { TradeFile } from '../lib/trades'
import { MAX_PICKS, suggest, type BalanceInput, type BalancePick, type BalancePlayer, type BalanceResult } from '../../server/balance.js'
import { MAX_PIECES } from '../../server/offers.js'

type PickRow = TradeFile['picks'][number]
type Fill = 'light' | 'mine' | 'theirs'
type Row = { key: string; title: string; sub: string; value: number | null }
/** What the button worked out, and the deal it was worked out for (the preview closes as soon as either changes). */
type Preview = { result: BalanceResult; rows: Row[]; mine: OfferSide; theirs: OfferSide; mineName: string; to: string; fill: Fill; replace: boolean }

const keyOf = (p: PickRow) => `${p.year}-${p.rnd}-${p.orig}`
const pieces = (s: OfferSide) => s.players.length + s.picks.length

/** How a pick is worded in a preview: "2027 1st-round pick", with "The X’ pick to begin with" when it isn't the holder's own (Build trade uses it too). */
export const pickLabel = (k: BalancePick | undefined, key: string, holder: string) => ({
  title: k ? `${k.year} ${ordinal(k.rnd)}-round pick` : `Pick ${key}`,
  sub: k && k.orig !== holder ? `The ${k.orig}’ pick to begin with` : '',
})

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

export function AutoBalance({ mine, theirs, setMine, setTheirs, mineName, to, rosterOf, picksOf, lockedPlayers, lockedPicks, year, ready, open, onOpen }: Props) {
  const [fill, setFill] = useState<Fill>('light')
  const [replace, setReplace] = useState(true)
  const [shown, setShown] = useState<Preview | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const hint = useId()

  // The preview is of the deal as it was when the button was pressed: change the deal or a setting and it closes.
  const preview = open && shown && shown.mine === mine && shown.theirs === theirs && shown.mineName === mineName && shown.to === to
    && shown.fill === fill && shown.replace === replace ? shown : null

  function run() {
    if (year === null) return
    const teams: [string, string] = [mineName, to]
    const players: BalancePlayer[] = teams.flatMap(t => rosterOf(t).map(p => ({
      id: String(p.id), name: p.name, team: t, pos: p.pos, group: p.group, ovr: p.ovr, value: p.tv ?? null, rookie: p.rookieYear != null && p.rookieYear >= year,
    })))
    const picks: BalancePick[] = teams.flatMap(t => picksOf(t).map(p => ({
      key: keyOf(p), year: p.year, rnd: p.rnd, orig: p.orig, owner: t, slot: p.slot, value: p.value,
    })))
    const input: BalanceInput = {
      teams, sides: { [mineName]: mine, [to]: theirs }, fill: fill === 'mine' ? mineName : fill === 'theirs' ? to : null, replace,
      players, picks, locked: [...lockedPlayers.keys(), ...lockedPicks.keys()],
    }
    let result: BalanceResult
    try { result = suggest(input) } catch (e) { setShown(null); setProblem(e instanceof Error ? e.message : String(e)); return }
    const byId = new Map(players.map(p => [p.id, p])), byKey = new Map(picks.map(k => [k.key, k]))
    const rows: Row[] = [
      ...result.players.map(id => {
        const p = byId.get(id)
        return { key: `p${id}`, title: p ? `${p.pos} ${p.name}` : `Player ${id}`, sub: p && p.ovr !== null ? `${p.ovr} OVR` : '', value: p?.value ?? null }
      }),
      ...result.picks.map(key => {
        const k = byKey.get(key)
        return { key: `k${key}`, ...pickLabel(k, key, result.fill), value: k?.value ?? null }
      }),
    ]
    setProblem(null)
    setShown({ result, rows, mine, theirs, mineName, to, fill, replace })
    onOpen()
  }

  const closeIt = () => setShown(null)
  const fillMine = !!preview && preview.result.fill === mineName
  const side = fillMine ? mine : theirs
  const have = preview ? preview.result.players.length + preview.result.picks.length : 0
  const over = !!preview && pieces(side) + have > MAX_PIECES

  function apply() {
    if (!preview || over) return
    const { players, picks } = preview.result
    const next: OfferSide = { ...side, players: [...side.players, ...players.filter(id => !side.players.includes(id))], picks: [...side.picks, ...picks.filter(k => !side.picks.includes(k))] }
    if (fillMine) setMine(next); else setTheirs(next)       // the side changes, so the preview closes by itself
  }

  const whose = (t: string) => (t === mineName ? 'you' : t)

  return (
    <div className="tbuild-ab">
      <div className="tbuild-ab-controls">
        <label className="tbuild-ab-fill">
          <span className="label">Fill</span>
          <select className="select" value={fill} onChange={e => setFill(e.target.value as Fill)} aria-label="Whose side gets the pieces">
            <option value="light">Lighter side</option>
            <option value="mine">My side ({mineName})</option>
            <option value="theirs">Their side ({to})</option>
          </select>
        </label>
        <label className="tbuild-ab-check"><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} />Replace players at the same position</label>
        <button type="button" className="btn ghost" disabled={!ready} onClick={run} aria-describedby={hint} title={ready ? undefined : 'Waiting for the season’s files'}>Auto-balance</button>
      </div>
      <p className="tbuild-ab-hint muted" id={hint}>Adds a cheaper player at the same position, then up to {MAX_PICKS} picks. Never adds MC or this season’s rookies.</p>
      {problem && <div className="toff-note bad" role="status">{problem}</div>}

      {preview && (
        <section className="tbuild-ab-preview" role="region" aria-label="Auto-balance preview" aria-live="polite">
          <h3 className="tbuild-ab-head">{have ? `Adds to what ${whose(preview.result.fill)} send` : 'Nothing to add'}</h3>
          {have > 0 && <>
            <ul className="tbuild-ab-list">
              {preview.rows.map(r => <li key={r.key}><span><b>{r.title}</b>{r.sub && <small>{r.sub}</small>}</span><span className="tcard-val num">{fmtValue(r.value)}</span></li>)}
            </ul>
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
            <button type="button" className="btn ghost" onClick={closeIt}>Back</button>
          </div>
        </section>
      )}
    </div>
  )
}
