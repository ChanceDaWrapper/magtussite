// Shared bits of the dev trait override editor (components/DevOverrideEditor.tsx), used by Admin -> Dev traits and the
// owner's controls on the Dev Watch page.
import type { DevOverride, DevOverrideMode } from './live/types'

export const PILL = ['', 'st', 'ss', 'xf']             // the dev badges the rosters use (layout.css .pill.dev)
export const TIER_NAMES = ['Normal', 'Star', 'Superstar', 'X-Factor']
export const MODES: { v: DevOverrideMode; label: string; about: string }[] = [
  { v: 'pin', label: 'Pin', about: 'He ends up at exactly this trait' },
  { v: 'hold', label: 'Hold', about: 'He keeps the trait he has now' },
  { v: 'release', label: 'Release', about: 'Grade him like anyone else, even if he would be held (rookie, CPU team, injured, few games)' },
]
/** Madden never gives these groups X-Factor, so they can be pinned up to Superstar only. */
export const NO_XFACTOR = new Set(['OL', 'K'])

/** The highest tier a player in this position group can be pinned to. */
export const maxTierFor = (group: string) => (NO_XFACTOR.has(group) ? 2 : 3)

/** A saved call in words, e.g. "Pin → X-Factor". */
export function overrideText(o: DevOverride, names: string[] = TIER_NAMES): string {
  return o.mode === 'pin' ? `Pin → ${names[o.tier ?? 0] ?? TIER_NAMES[o.tier ?? 0] ?? '?'}` : o.mode === 'hold' ? 'Hold' : 'Release'
}
