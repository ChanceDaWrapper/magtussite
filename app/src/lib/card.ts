import type { CardsFile, Player } from './data'

// The player page's card: which ratings matter at each position (grouped the way a scout reads them),
// archetype fits built from those ratings (the export leaves Madden's own archetype scores empty), and
// where a player sits against everyone in the league at his position.

export const LABEL: Record<string, string> = {
  accel: 'Acceleration', agility: 'Agility', aware: 'Awareness', conf: 'Confidence', injury: 'Injury', jump: 'Jumping',
  speed: 'Speed', stamina: 'Stamina', strength: 'Strength', tough: 'Toughness', impactBlock: 'Impact block',
  leadBlock: 'Lead block', longSnap: 'Long snap', passBlockFinesse: 'Pass block finesse', passBlockPower: 'Pass block power',
  passBlock: 'Pass block', runBlockFinesse: 'Run block finesse', runBlockPower: 'Run block power', runBlock: 'Run block',
  breakSack: 'Break sack', throwAccDeep: 'Deep accuracy', throwAccMid: 'Medium accuracy', throwAcc: 'Throw accuracy',
  throwAccShort: 'Short accuracy', throwOnRun: 'Throw on the run', throwPower: 'Throw power', throwUnderPressure: 'Throw under pressure',
  playAction: 'Play action', bCV: 'Ball carrier vision', breakTackle: 'Break tackle', catch: 'Catching', carry: 'Carrying',
  cIT: 'Catch in traffic', jukeMove: 'Juke move', kickRet: 'Kick return', spinMove: 'Spin move', stiffArm: 'Stiff arm',
  truck: 'Trucking', changeOfDirection: 'Change of direction', release: 'Release', routeRunDeep: 'Deep routes',
  routeRunMed: 'Medium routes', routeRunShort: 'Short routes', specCatch: 'Spectacular catch', finesseMoves: 'Finesse moves',
  hitPower: 'Hit power', blockShed: 'Block shedding', manCover: 'Man coverage', playRec: 'Play recognition',
  powerMoves: 'Power moves', press: 'Press', pursuit: 'Pursuit', tackle: 'Tackling', zoneCover: 'Zone coverage',
  kickAcc: 'Kick accuracy', kickPower: 'Kick power',
}
export const label = (k: string) => LABEL[k] ?? k.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase())

/** The detailed role a position plays (the groups ratings are compared within). */
export const ROLE: Record<string, string> = {
  QB: 'QB', HB: 'HB', FB: 'FB', WR: 'WR', TE: 'TE', LT: 'OT', RT: 'OT', LG: 'OG', RG: 'OG', C: 'C',
  LEDGE: 'EDGE', REDGE: 'EDGE', LE: 'EDGE', RE: 'EDGE', DT: 'DT', MIKE: 'LB', WILL: 'LB', SAM: 'LB', LOLB: 'LB', MLB: 'LB', ROLB: 'LB',
  CB: 'CB', FS: 'S', SS: 'S', K: 'K', P: 'P',
}
export const ROLE_NAME: Record<string, string> = {
  QB: 'quarterbacks', HB: 'running backs', FB: 'fullbacks', WR: 'receivers', TE: 'tight ends', OT: 'tackles', OG: 'guards',
  C: 'centers', EDGE: 'edge rushers', DT: 'defensive tackles', LB: 'linebackers', CB: 'cornerbacks', S: 'safeties', K: 'kickers', P: 'punters',
}

type Section = { title: string; keys: string[] }
const BODY: Section = { title: 'Durability & mind', keys: ['aware', 'injury', 'stamina', 'tough'] }
const OL: Section[] = [
  { title: 'Pass blocking', keys: ['passBlock', 'passBlockPower', 'passBlockFinesse'] },
  { title: 'Run blocking', keys: ['runBlock', 'runBlockPower', 'runBlockFinesse', 'impactBlock', 'leadBlock'] },
  { title: 'Body', keys: ['strength', 'agility', 'accel', 'speed'] },
]
const DL: Section[] = [
  { title: 'Pass rush', keys: ['powerMoves', 'finesseMoves', 'blockShed'] },
  { title: 'Run defense', keys: ['tackle', 'pursuit', 'playRec', 'hitPower'] },
  { title: 'Athleticism', keys: ['speed', 'accel', 'agility', 'strength'] },
]
const DB = (zoneFirst: boolean): Section[] => [
  { title: 'Coverage', keys: zoneFirst ? ['zoneCover', 'manCover', 'press', 'playRec'] : ['manCover', 'zoneCover', 'press', 'playRec'] },
  { title: 'Athleticism', keys: ['speed', 'accel', 'agility', 'changeOfDirection', 'jump'] },
  { title: 'Ball skills & tackling', keys: ['catch', 'specCatch', 'tackle', 'hitPower', 'pursuit'] },
]
export const SECTIONS: Record<string, Section[]> = {
  QB: [
    { title: 'Accuracy', keys: ['throwAccShort', 'throwAccMid', 'throwAccDeep', 'throwOnRun', 'throwUnderPressure'] },
    { title: 'Arm & mind', keys: ['throwPower', 'playAction', 'breakSack'] },
    { title: 'Mobility', keys: ['speed', 'accel', 'agility', 'bCV'] },
  ],
  HB: [
    { title: 'Speed', keys: ['speed', 'accel', 'agility', 'changeOfDirection'] },
    { title: 'Ball carrier', keys: ['bCV', 'carry', 'breakTackle', 'truck', 'stiffArm', 'jukeMove', 'spinMove'] },
    { title: 'Receiving & blocking', keys: ['catch', 'routeRunShort', 'passBlock'] },
  ],
  FB: [
    { title: 'Blocking', keys: ['leadBlock', 'impactBlock', 'runBlock', 'passBlock', 'strength'] },
    { title: 'Ball carrier', keys: ['carry', 'truck', 'breakTackle', 'catch'] },
    { title: 'Athleticism', keys: ['speed', 'accel', 'agility'] },
  ],
  WR: [
    { title: 'Speed', keys: ['speed', 'accel', 'agility', 'changeOfDirection', 'jump'] },
    { title: 'Hands', keys: ['catch', 'cIT', 'specCatch'] },
    { title: 'Route running', keys: ['release', 'routeRunShort', 'routeRunMed', 'routeRunDeep'] },
    { title: 'After the catch', keys: ['bCV', 'breakTackle', 'jukeMove', 'spinMove'] },
  ],
  TE: [
    { title: 'Receiving', keys: ['catch', 'cIT', 'specCatch', 'release', 'routeRunShort', 'routeRunMed', 'routeRunDeep'] },
    { title: 'Blocking', keys: ['runBlock', 'passBlock', 'impactBlock', 'leadBlock', 'strength'] },
    { title: 'Athleticism', keys: ['speed', 'accel', 'agility', 'jump', 'breakTackle'] },
  ],
  OT: OL, OG: OL, C: OL, EDGE: DL, DT: DL,
  LB: [
    { title: 'Run defense', keys: ['tackle', 'hitPower', 'pursuit', 'playRec', 'blockShed'] },
    { title: 'Coverage', keys: ['zoneCover', 'manCover'] },
    { title: 'Pass rush', keys: ['powerMoves', 'finesseMoves'] },
    { title: 'Athleticism', keys: ['speed', 'accel', 'agility', 'changeOfDirection', 'strength'] },
  ],
  CB: DB(false), S: DB(true),
  K: [{ title: 'Kicking', keys: ['kickPower', 'kickAcc'] }],
  P: [{ title: 'Punting', keys: ['kickPower', 'kickAcc'] }],
}
export const sectionsFor = (role: string) => [...(SECTIONS[role] ?? []), BODY]

type Arch = { name: string; w: Record<string, number> }
const OL_ARCH: Arch[] = [
  { name: 'Pass protector', w: { passBlock: .35, passBlockFinesse: .35, passBlockPower: .3 } },
  { name: 'Power', w: { runBlockPower: .3, passBlockPower: .3, strength: .4 } },
  { name: 'Agile', w: { runBlockFinesse: .3, passBlockFinesse: .3, agility: .2, accel: .2 } },
]
const DL_ARCH: Arch[] = [
  { name: 'Speed rusher', w: { finesseMoves: .4, accel: .3, speed: .3 } },
  { name: 'Power rusher', w: { powerMoves: .4, strength: .35, blockShed: .25 } },
  { name: 'Run stopper', w: { blockShed: .35, tackle: .25, strength: .2, playRec: .2 } },
]
export const ARCHETYPES: Record<string, Arch[]> = {
  QB: [
    { name: 'Strong arm', w: { throwPower: .4, throwAccDeep: .3, throwAccMid: .2, aware: .1 } },
    { name: 'Field general', w: { aware: .3, throwAccShort: .25, throwAccMid: .25, playAction: .2 } },
    { name: 'Improviser', w: { throwOnRun: .3, throwUnderPressure: .3, breakSack: .2, agility: .2 } },
    { name: 'Scrambler', w: { speed: .35, accel: .2, agility: .15, throwOnRun: .3 } },
  ],
  HB: [
    { name: 'Power back', w: { truck: .3, breakTackle: .25, stiffArm: .2, carry: .15, strength: .1 } },
    { name: 'Elusive back', w: { jukeMove: .3, spinMove: .2, agility: .2, changeOfDirection: .15, accel: .15 } },
    { name: 'Receiving back', w: { catch: .3, routeRunShort: .3, cIT: .15, speed: .15, jukeMove: .1 } },
  ],
  FB: [
    { name: 'Blocking', w: { leadBlock: .4, impactBlock: .3, runBlock: .3 } },
    { name: 'Utility', w: { catch: .3, leadBlock: .3, carry: .2, routeRunShort: .2 } },
    { name: 'Power', w: { truck: .4, breakTackle: .3, carry: .3 } },
  ],
  WR: [
    { name: 'Deep threat', w: { speed: .35, routeRunDeep: .3, specCatch: .2, release: .15 } },
    { name: 'Route runner', w: { routeRunShort: .3, routeRunMed: .3, changeOfDirection: .2, catch: .2 } },
    { name: 'Slot', w: { agility: .25, changeOfDirection: .25, routeRunShort: .25, cIT: .25 } },
    { name: 'Physical', w: { cIT: .3, specCatch: .25, jump: .2, release: .25 } },
  ],
  TE: [
    { name: 'Vertical threat', w: { speed: .3, routeRunDeep: .25, specCatch: .25, catch: .2 } },
    { name: 'Possession', w: { catch: .3, cIT: .3, routeRunShort: .2, routeRunMed: .2 } },
    { name: 'Blocking', w: { runBlock: .4, passBlock: .3, impactBlock: .3 } },
  ],
  OT: OL_ARCH, OG: OL_ARCH, C: OL_ARCH, EDGE: DL_ARCH, DT: DL_ARCH,
  LB: [
    { name: 'Field general', w: { playRec: .35, aware: .3, tackle: .2, zoneCover: .15 } },
    { name: 'Pass coverage', w: { zoneCover: .35, manCover: .3, speed: .2, playRec: .15 } },
    { name: 'Run stopper', w: { tackle: .3, blockShed: .25, hitPower: .25, pursuit: .2 } },
    { name: 'Pass rusher', w: { finesseMoves: .35, powerMoves: .35, accel: .3 } },
  ],
  CB: [
    { name: 'Man to man', w: { manCover: .4, press: .3, speed: .3 } },
    { name: 'Zone', w: { zoneCover: .45, playRec: .35, aware: .2 } },
    { name: 'Slot', w: { manCover: .25, zoneCover: .25, agility: .25, changeOfDirection: .25 } },
  ],
  S: [
    { name: 'Zone', w: { zoneCover: .45, playRec: .35, speed: .2 } },
    { name: 'Hybrid', w: { zoneCover: .3, manCover: .3, tackle: .2, speed: .2 } },
    { name: 'Run support', w: { tackle: .35, hitPower: .3, pursuit: .2, blockShed: .15 } },
  ],
  K: [{ name: 'Power', w: { kickPower: .7, kickAcc: .3 } }, { name: 'Accurate', w: { kickAcc: .7, kickPower: .3 } }],
  P: [{ name: 'Power', w: { kickPower: .7, kickAcc: .3 } }, { name: 'Accurate', w: { kickAcc: .7, kickPower: .3 } }],
}

export type Ratings = Record<string, number>

/** id -> ratings by name, for every player in the file. */
export function ratingMap(cards: CardsFile | null): Map<number, Ratings> {
  const out = new Map<number, Ratings>()
  if (!cards) return out
  for (const [id, row] of Object.entries(cards.rows)) {
    const r: Ratings = {}
    cards.cols.forEach((c, i) => { const x = row[i]; if (x !== null && x !== undefined) r[c] = x })
    out.set(Number(id), r)
  }
  return out
}

export const archScore = (r: Ratings, a: Arch) => Object.entries(a.w).reduce((s, [k, w]) => s + (r[k] ?? 0) * w, 0)

/** The players a rating is compared against: everyone on a roster at the same role. */
export function peersOf(role: string, players: Player[], ratings: Map<number, Ratings>) {
  return players.filter(p => p.team && ROLE[p.pos] === role && ratings.has(p.id))
}

/** Share of `values` this one beats (0-1), ties counting half. */
export function percentile(x: number, values: number[]) {
  if (!values.length) return 0
  let below = 0, same = 0
  for (const v of values) { if (v < x) below++; else if (v === x) same++ }
  return (below + same / 2) / values.length
}

/** The most alike players at the same role: distance over that role's section ratings. */
export function similar(p: Player, role: string, peers: Player[], ratings: Map<number, Ratings>, n = 5) {
  const keys = (SECTIONS[role] ?? []).flatMap(s => s.keys)
  const me = ratings.get(p.id)
  if (!me || !keys.length) return []
  return peers.filter(q => q.id !== p.id).map(q => {
    const r = ratings.get(q.id)!
    const d = Math.sqrt(keys.reduce((s, k) => s + ((me[k] ?? 0) - (r[k] ?? 0)) ** 2, 0) / keys.length)
    return { q, d, sim: Math.max(0, 1 - d / 25) }
  }).sort((a, b) => a.d - b.d).slice(0, n)
}

export const tierColor = (x: number) => (x >= 90 ? 'var(--s3)' : x >= 80 ? 'var(--s1)' : x >= 70 ? 'var(--s4)' : 'var(--s8)')
/** Percentile tiers: blue elite (90th+), green strong (70th+), yellow above the middle (50th+), orange (40th+), red below. */
export const pctTier = (q: number) => (q >= 0.9 ? 'var(--pt-elite)' : q >= 0.7 ? 'var(--pt-strong)' : q >= 0.5 ? 'var(--pt-mid)' : q >= 0.4 ? 'var(--pt-low)' : 'var(--pt-weak)')
export const pctColor = (q: number) => (q >= 0.9 ? 'var(--s3)' : q >= 0.7 ? 'var(--s1)' : q >= 0.4 ? 'var(--muted)' : 'var(--s8)')
export const ABILITY_COLOR: Record<string, string> = { Bronze: '#c98a52', Silver: '#b8c2cc', Gold: '#f2c84b', Platinum: '#8fd3ff', 'X-Factor': '#ff5a5a' }
