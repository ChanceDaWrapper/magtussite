// The Draft page's data: the scouting file (static, built by draft_class.py) and the live draft (from the backend).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fetchJson } from '../data'
import { useAuth } from './auth'
import type { LiveDraft } from './types'

// ---------- the scouting file (app/public/data/<m27>/draftclass_<year>.json) ----------
export type Combine = { forty: number; split: number; vert: number; broad: number; bench: number | null; cone: number; shuttle: number; arm: number; hand: number; wing: number }
export type Season = { year: number; gp: number; gs: number } & Record<string, number | null>
export type Prospect = {
  id: string; rank: number; posRank: number; name: string; first: string; last: string
  pos: string; fam: string; posLabel: string; group: string | null; arch: string
  age: number; ht: number; htText: string; wt: number; grade: number; proj: string; bottom: string
  home: string; school: string; conf: string; cls: string; num: number
  /** scouting tag ids (meta.tags) */ tags: string[]
  /** trait letter grades and their 0-100 bar lengths, in the order of meta.gradeNames[fam] */ gl: string[]; gv: number[]
  combine: Combine; career: Season[]; awards: string[]
  /** most similar prospects (ids) */ comps: string[]
  /** [name, team, position] of a league player */ ceil: [string, string, string] | null; floor: [string, string, string] | null
  /** fellow prospects from his school (ids) */ mates: string[]
  /** league players he played with: [index into meta.league, years] */ pros: [number, string][]
  /** [team, score, pick number] */ fits: [string, number, number][]
  report: string; str?: string[]; con?: string[]
}
export type TeamNeed = { group: string; score: number; label: string; why: string[]; starters: [string, string][] }
export type ClassTeam = { team: string; rec: [number, number]; picks: number[]; needs: TeamNeed[] }
export type DraftClass = {
  meta: {
    key: string; madden: string; year: number; count: number; built: string
    /** the projected order: [slot, round, team] */ order: [number, number, string][]
    /** tag id -> [label, kind (plus | minus | body | meta), what it means] */ tags: Record<string, [string, string, string]>
    gradeNames: Record<string, string[]>
    /** league players named as former teammates: [name, team, position, how he was drafted] */ league: [string, string, string, string][]
  }
  prospects: Prospect[]; teams: ClassTeam[]
}
type ClassList = { classes: { key: string; madden: string; year: number; count: number; file: string; built: string }[]; current: string }

/** The current draft class. `error` when there isn't one (no class has been built yet). */
export function useDraftClass(): { cls: DraftClass | null; error: string | null } {
  const [state, set] = useState<{ cls: DraftClass | null; error: string | null }>({ cls: null, error: null })
  useEffect(() => {
    let alive = true
    fetchJson<ClassList>('draftclasses.json')
      .then(list => { const c = list.classes.find(x => x.key === list.current); if (!c) throw new Error('none'); return fetchJson<DraftClass>(c.file) })
      .then(cls => { if (alive) set({ cls, error: null }) })
      .catch(() => { if (alive) set({ cls: null, error: 'No draft class has been published yet.' }) })
    return () => { alive = false }
  }, [])
  return state
}

// ---------- the written reports (app/public/data/<m27>/draftreports_<year>.json, draft_reports.py) ----------
/** 0 Liability · 1 Shaky · 2 Solid · 3 Plus · 4 Elite */
export type TraitWord = 0 | 1 | 2 | 3 | 4
export type Report = {
  /** the scouts' board grade ("Blue-chip", "Day-two starter") and the short projection ("Rd 1") */ board: string; projShort: string
  /** 1-3: how sure the scouts are */ sure: number; consensus: string
  flags: { riser: boolean; sleeper: boolean; red: boolean }; trend: string
  /** [phase, -1 | 0 | 1, note] */ stock: [string, number, string][]
  /** combine drill key -> [word, 0-4] */ comb: Record<string, [string, number]>
  /** [label, green | yellow | red, note] */ off: [string, string, string][]
  /** [scheme, Ideal | Works | Needs a tweak | Square peg] */ schemes: [string, string][]
  roles: { y1: string; y3: string }
  /** [team, opinion, why] */ room: [string, string, string][]
  /** [quote, team, who] */ quotes: [string, string, string][]
  develop: string[]
  film: { best: { opp: string; year: number; note: string }; worst: { opp: string; year: number; note: string }; signature: string }
  /** [opponent, year] */ games: [string, number][]
  summary: string; positives: string[]; negatives: string[]; traits: { n: string; t: TraitWord; text: string }[]; bottom: string; region: string
}
export type Reports = { key: string; tiers: string[]; reports: Record<string, Report> }

/** The written reports for a class, loaded after the class itself (they're the big file). Null until they arrive, or
 *  when the class has none. */
export function useDraftReports(key: string | null): Reports | null {
  const [rep, setRep] = useState<Reports | null>(null)
  useEffect(() => {
    if (!key) return
    let alive = true
    fetchJson<ClassList>('draftclasses.json')
      .then(list => { const c = list.classes.find(x => x.key === key); if (!c) throw new Error('none'); return fetchJson<Reports>(c.file.replace('draftclass_', 'draftreports_')) })
      .then(r => { if (alive) setRep(r) })
      .catch(() => { if (alive) setRep(null) })
    return () => { alive = false }
  }, [key])
  return rep
}

export const TRAIT_WORDS = ['Liability', 'Shaky', 'Solid', 'Plus', 'Elite']
/** "Round 1" -> "Rd 1" */
export const projShort = (proj: string) => ({ 'Top 10': 'Top 10', 'Round 1': 'Rd 1', 'Round 2': 'Rd 2', 'Round 3': 'Rd 3', 'Rounds 4–5': 'Rd 4–5', 'Rounds 6–7': 'Rd 6–7' }[proj] ?? 'UDFA')

/** Quick lookups over a class, made once. */
export function useClassIndex(cls: DraftClass | null) {
  return useMemo(() => {
    const byId = new Map((cls?.prospects ?? []).map(p => [p.id, p]))
    const needs = new Map((cls?.teams ?? []).map(t => [t.team, t]))
    return { byId, needs }
  }, [cls])
}

// ---------- the live draft ----------
const POLL_MS = 15_000     // a safety net under the live updates: if a push is missed, the page is never more than this stale

/** One draft's live state, kept up to date. `draft` is null when it hasn't been set up (or the site has no backend):
 *  the page then shows scouting only. `offset` corrects this device's clock to the server's. */
export function useLiveDraft(key: string | null): { draft: LiveDraft | null; ready: boolean; offset: number; reload: () => void } {
  const { backend, me } = useAuth()
  const who = me?.id ?? null                           // what you may see depends on who you are: read again on sign-in/out
  const [draft, setDraft] = useState<LiveDraft | null>(null)
  const [ready, setReady] = useState(false)
  const [offset, setOffset] = useState(0)
  const seq = useRef(0)
  const reload = useCallback(() => {
    if (!backend || !key) { setReady(true); return }
    const mine = ++seq.current                       // answers can arrive out of order: only the newest one counts
    backend.draft(key).then(d => { if (mine === seq.current) { setDraft(d); setReady(true) } }).catch(() => { if (mine === seq.current) setReady(true) })
  }, [backend, key])
  useEffect(() => {
    reload()
    if (!backend || !key) return
    const stop = backend.onDraft(key, reload)
    const poll = setInterval(() => { if (!document.hidden) reload() }, POLL_MS)
    const seen = () => { if (!document.hidden) reload() }
    document.addEventListener('visibilitychange', seen)
    void backend.clockOffset().then(setOffset)
    return () => { stop(); clearInterval(poll); document.removeEventListener('visibilitychange', seen) }
  }, [backend, key, reload, who])
  return { draft, ready, offset, reload }
}

/** The time, ticking while `on` (for the countdown). Nothing is fetched: every screen counts down by itself. */
export function useNow(on: boolean, offset = 0): number {
  const [now, setNow] = useState(() => Date.now() + offset)
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => setNow(Date.now() + offset), 250)
    return () => clearInterval(t)
  }, [on, offset])
  return on ? now : Date.now() + offset
}

// ---------- watchlist ----------
const LOCAL = 'draftWatch'
const readLocal = (): string[] => { try { const v = JSON.parse(localStorage.getItem(LOCAL) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const writeLocal = (v: string[]) => { try { localStorage.setItem(LOCAL, JSON.stringify(v)) } catch { /* private window: the stars last until the tab closes */ } }

/** Starred prospects of one class. Signed out: kept in this browser. Signed in: kept on the member's account (and
 *  whatever was starred in this browser before signing in is moved onto the account once). */
export function useWatchlist(classKey: string | null): { has: (id: string) => boolean; toggle: (id: string) => void; ids: Set<string>; synced: boolean } {
  const { backend, me } = useAuth()
  const [items, setItems] = useState<string[]>(readLocal)
  const synced = !!(backend && me)
  useEffect(() => {
    if (!backend || !me) { setItems(readLocal()); return }
    let alive = true
    void (async () => {
      const local = readLocal()
      try {
        let mine = await backend.watchlist()
        const add = local.filter(i => !mine.includes(i))
        if (add.length) { await Promise.all(add.map(i => backend.setWatch(i, true))); mine = [...mine, ...add] }
        writeLocal([])
        if (alive) setItems(mine)
      } catch { /* couldn't reach the account: keep showing this browser's stars */ }
    })()
    return () => { alive = false }
  }, [backend, me])
  const ids = useMemo(() => new Set(items.filter(i => classKey && i.startsWith(`${classKey}:`)).map(i => i.slice((classKey?.length ?? 0) + 1))), [items, classKey])
  const toggle = useCallback((id: string) => {
    if (!classKey) return
    const item = `${classKey}:${id}`
    setItems(cur => {
      const on = !cur.includes(item), next = on ? [...cur, item] : cur.filter(i => i !== item)
      if (backend && me) backend.setWatch(item, on).catch(() => setItems(cur))      // put it back if the save failed
      else writeLocal(next)
      return next
    })
  }, [backend, me, classKey])
  return { has: id => ids.has(id), toggle, ids, synced }
}

/** "6.48" */
export const grade2 = (g: number) => g.toFixed(2)
/** What a grade means, in a scout's words. */
export function gradeBand(g: number): string {
  const bands: [number, string][] = [[7.0, 'Rare, day-one star'], [6.7, 'Pro Bowl-level starter early'], [6.4, 'Year-one starter'], [6.2, 'Starter within two years'],
    [6.0, 'Rotation player with upside'], [5.8, 'Backup with special-teams value'], [5.5, 'Late-round developmental'], [0, 'Priority free agent']]
  return bands.find(([min]) => g >= min)![1]
}
/** The position filters, in depth-chart order. */
export const POSITIONS = ['QB', 'RB', 'WR', 'TE', 'OT', 'IOL', 'EDGE', 'DT', 'LB', 'CB', 'S', 'K', 'P'] as const
