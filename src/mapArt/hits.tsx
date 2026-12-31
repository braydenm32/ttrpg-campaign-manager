/**
 * The click targets of the map builder, put on the page a few at a time. They used to be written as one
 * long piece of markup, which the browser read from the start again after every change: three thousand
 * pieces for one tree. Now only the ones that differ are taken off and put in.
 */
import { memo, useLayoutEffect, useRef } from 'react'
import { classicHits } from './classic'
import type { Drawing } from '../mapDrawing'

/** Markup as SVG elements. (`classicHits` escapes everything in it that isn't a number.) */
const elements = (html: string[]) => {
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  t.innerHTML = html.join('')
  return [...t.childNodes]
}

export const HitLayer = memo(function HitLayer({ drawing, W, H }: { drawing: Drawing; W: number; H: number }) {
  const g = useRef<SVGGElement>(null)
  useLayoutEffect(() => {
    const el = g.current!
    const next = classicHits(drawing, [W, H])
    // what is on the page now is kept on the element itself, so the two can't come apart
    const was = shown.get(el) ?? []
    let from = 0
    while (from < was.length && from < next.length && was[from] === next[from]) from++
    let end = 0
    while (end < was.length - from && end < next.length - from && was[was.length - 1 - end] === next[next.length - 1 - end]) end++
    const gone = [...el.childNodes].slice(from, was.length - end)
    const after = el.childNodes[was.length - end] ?? null
    for (const n of gone) n.remove()
    if (next.length - end > from) {
      const some = document.createDocumentFragment()
      some.append(...elements(next.slice(from, next.length - end)))
      el.insertBefore(some, after)
    }
    shown.set(el, next)
  }, [drawing, W, H])
  return <g ref={g} />
})
const shown = new WeakMap<Element, string[]>()
