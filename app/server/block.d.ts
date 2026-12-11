// Types for block.js (the trade block), shared by the server function and the site's pages.
export type Listing = { player_id: string; team: string; note: string; asking: string; added_at: number }
export type BlockMe = { team: string | null; honcho: boolean }
export const MAX_NOTE: number
export const MAX_ASKING: number
export const MAX_PER_TEAM: number
export function blockView(docs: unknown): Listing[]
export function blockMe(me: { team?: string | null } | null, roles: { override?: boolean } | null): BlockMe
