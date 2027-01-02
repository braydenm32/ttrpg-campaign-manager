import { useLayoutEffect, useState, type RefObject } from 'react'

/**
 * Whether what is in `box` (a table) is wider than the box, so that part of it would be out of sight:
 * then it is better drawn another way. The width it needed is remembered, and it goes back to the
 * table once the box is that wide again. `key` is what the table is made of (its columns): a change
 * measures it afresh, as a change of the size of the words or a font arriving does.
 */
export function useTooWide(box: RefObject<HTMLElement | null>, key: string) {
  const [needs, setNeeds] = useState<{ key: string; width: number; rem: string }>()
  const tooWide = needs?.key === key
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const rem = () => getComputedStyle(document.documentElement).fontSize
    const look = () => {
      if (tooWide) {
        if (el.clientWidth >= needs.width || rem() !== needs.rem) setNeeds(undefined)
      } else if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) setNeeds({ key, width: el.scrollWidth, rem: rem() })
    }
    look()
    const watcher = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(look) : undefined
    watcher?.observe(el)
    // (the words inside change, or their letters do: the box itself stays as wide as it was)
    if (el.firstElementChild) watcher?.observe(el.firstElementChild)
    document.fonts?.addEventListener?.('loadingdone', look)
    return () => {
      watcher?.disconnect()
      document.fonts?.removeEventListener?.('loadingdone', look)
    }
  }, [box, key, tooWide, needs])
  return tooWide
}
