// Types for owners.js (the Owners page's and the profiles' shared maths).
export type Meet = { year: number; week: number; home: string; away: string; hs: number; as: number; team: string; res: 'W' | 'L' | 'T' }
export type OwnerBook = {
  owner: string; w: number; l: number; t: number; pf: number; pa: number; pw: number; pl: number; titles: number
  teams: Map<string, number>; tags: Set<string>; seasons: Set<string>; vs: Map<string, [number, number]>; byYear: Map<string, [number, number]>
  meets: Map<string, Meet[]>
}
export const TITLE_WEEK: number
export const LAST_REGULAR_WEEK: number
export const MIN_GAMES: number
export function ownerSlug(name: string | null | undefined): string
export function ownerBook(games: { year: number; week: number; home: string; away: string; hs: number; as: number; madden: string; ho: string | null; ao: string | null; how: string | null }[], who: (tag: string) => string, madden: string): OwnerBook[]
export function listedOwners(book: OwnerBook[]): OwnerBook[]
export function ringsOf(champions: { bowl: number; winner_owner: string | null; winner_team: string | null }[] | undefined, owner: string): { n: number; bowls: number[]; team: string | null }
