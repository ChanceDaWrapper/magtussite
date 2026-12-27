/** Says so when the draft pick list couldn't be loaded, so a page never quietly shows the wrong owners
 *  (`note`: lib/tradeview.ts useTradeFiles). Nothing when all is well. */
export function PicksNotice({ note }: { note?: string | null }) {
  return note ? <div className="dr-banner" role="status">{note}</div> : null
}
