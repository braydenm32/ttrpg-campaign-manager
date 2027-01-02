import type { Page } from '@playwright/test'

/**
 * What bigger words break on the screen as it is scrolled now: the page scrolling sideways, a button partly
 * outside the window, words cut off by their box with no “…”, words squeezed to a letter a line, and words drawn over other words. (Words on a
 * map keep their own size, so what is inside a map is left out.)
 */
export function brokenByBigWords(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Set<string>()
    const W = document.documentElement.clientWidth
    const H = window.innerHeight
    const LEFT_OUT = 'svg, canvas, script, style, noscript, [aria-hidden="true"], .sr-only, .leaflet-container'
    const styles = new Map<Element, CSSStyleDeclaration>()
    const css = (el: Element) => styles.get(el) ?? (styles.set(el, getComputedStyle(el)), styles.get(el)!)
    const shows = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })
    const named = (el: Element) => `${el.tagName.toLowerCase()}${typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : ''}`
    const words = (s: string | null) => (s ?? '').trim().replace(/\s+/g, ' ').slice(0, 40)
    const solid = (el: Element) => {
      const s = css(el)
      const c = s.backgroundColor.match(/[\d.]+/g)?.map(Number) ?? []
      return s.backgroundImage !== 'none' || s.backdropFilter !== 'none' || (c.length > 0 && (c[3] ?? 1) > 0.85)
    }
    /** What is left of a box once everything that clips it has cut it. */
    const showing = (el: Element, r: DOMRect, self: boolean) => {
      let [left, top, right, bottom] = [Math.max(r.left, 0), Math.max(r.top, 0), Math.min(r.right, W), Math.min(r.bottom, H)]
      for (let p: Element | null = self ? el : el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
        const s = css(p)
        const b = p.getBoundingClientRect()
        if (s.overflowX !== 'visible') [left, right] = [Math.max(left, b.left), Math.min(right, b.right)]
        if (s.overflowY !== 'visible') [top, bottom] = [Math.max(top, b.top), Math.min(bottom, b.bottom)]
        if (s.position === 'fixed') break
      }
      return right - left > 1 && bottom - top > 1 ? { left, top, right, bottom } : null
    }

    const wide = document.scrollingElement!.scrollWidth - document.scrollingElement!.clientWidth
    if (wide > 1) out.add(`the page scrolls ${wide} px sideways`)

    for (const el of document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')) {
      if (!shows(el) || el.closest(LEFT_OUT)) continue
      const r = el.getBoundingClientRect()
      if (r.width < 4 || r.bottom < 0 || r.top > H) continue
      // (inside a strip that slides, what is past its edge can be brought in)
      let slides = false
      for (let p = el.parentElement; p; p = p.parentElement) if (css(p).overflowX !== 'visible') slides = true
      if (!slides && (r.left < -2 || r.right > W + 2)) out.add(`${named(el)} “${words(el.textContent)}” is partly off the screen`)
    }

    const runs: { el: Element; text: string; r: { left: number; top: number; right: number; bottom: number } }[] = []
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    const looked = new Set<Element>()
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement
      if (!n.nodeValue?.trim() || !el || el.closest(LEFT_OUT) || !shows(el)) continue
      const box = el.getBoundingClientRect()
      if (box.width <= 2 || box.height <= 2) continue
      if (!looked.has(el)) {
        looked.add(el)
        const s = css(el)
        const hides = (v: string) => v === 'hidden' || v === 'clip'
        if (showing(el, box, false) && s.display !== 'inline') {
          if (el.scrollWidth - el.clientWidth > 2 && hides(s.overflowX) && s.textOverflow !== 'ellipsis') out.add(`${named(el)} “${words(el.textContent)}” is cut at the side`)
          // (squeezed until a word stands one or two letters to a line)
          const em = parseFloat(s.fontSize)
          const longest = Math.max(...(el.textContent ?? '').split(/\s+/).map((x) => x.length))
          if (longest > 4 && box.width < em * 2.5 && box.height > em * 5) out.add(`${named(el)} “${words(el.textContent)}” is squeezed to a letter a line`)
          if (el.scrollHeight - el.clientHeight > 4 && hides(s.overflowY) && !/\d/.test(s.webkitLineClamp)) out.add(`${named(el)} “${words(el.textContent)}” is cut at the foot`)
        }
      }
      range.selectNodeContents(n)
      for (const r of range.getClientRects()) {
        const left = r.width > 2 && r.height > 2 && showing(el, r, true)
        if (left) runs.push({ el, text: words(n.nodeValue), r: left })
      }
    }
    runs.sort((a, b) => a.r.top - b.r.top)
    for (let i = 0; i < runs.length; i++)
      for (let j = i + 1; j < runs.length && runs[j].r.top < runs[i].r.bottom - 3; j++) {
        const [a, b] = [runs[i], runs[j]]
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue
        const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)
        const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
        // (the lines of one paragraph sit close: it counts when it crosses a good part of the lower of the two)
        if (x < 4 || y < 0.4 * Math.min(a.r.bottom - a.r.top, b.r.bottom - b.r.top)) continue
        const top = document.elementFromPoint(Math.max(a.r.left, b.r.left) + x / 2, Math.max(a.r.top, b.r.top) + y / 2)
        const [over, under] = a.el.contains(top) ? [a, b] : b.el.contains(top) ? [b, a] : []
        if (!over || !under) continue
        // One with a ground of its own covers what is behind it (a bar over the page): that is not words over words.
        let covers = false
        for (let p: Element | null = over.el; p && !p.contains(under.el); p = p.parentElement) covers ||= solid(p)
        if (!covers) out.add(`“${over.text}” is drawn over “${under.text}”`)
      }
    return [...out]
  })
}
