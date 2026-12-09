import { useEffect } from 'react'

/** Paint the page in one team's color: overrides the section hue (styles/section-color.css --hue / --hue2) while the page is
 *  mounted, so the glow, card edges, tabs and headings of a team or player page are that team's. */
export function useHue(color: string | undefined | null, color2?: string | null) {
  useEffect(() => {
    if (!color) return
    const el = document.documentElement
    el.style.setProperty('--hue', color)
    el.style.setProperty('--hue2', color2 || color)
    return () => { el.style.removeProperty('--hue'); el.style.removeProperty('--hue2') }
  }, [color, color2])
}
