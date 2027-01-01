import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type TextareaHTMLAttributes } from 'react'

/** The browser grows the box itself (Chrome, Edge, newer Safari); anywhere else it is measured. */
const GROWS = typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')

/**
 * A box for one line of words that grows as tall as the words need (PAGES-13: a detail's value, the
 * summary), so all of what is being changed can be read. It holds no line breaks: Enter does nothing, and
 * pasted lines become one. For writing with paragraphs there is `TextArea` (src/stretch.tsx).
 */
export const GrowBox = forwardRef<HTMLTextAreaElement, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & { value: string; onText: (text: string) => void }>(function GrowBox({ onText, className = '', ...rest }, ref) {
  const el = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => el.current as HTMLTextAreaElement)
  useLayoutEffect(() => {
    if (GROWS) return
    const fit = () => {
      const box = el.current
      if (!box) return
      box.style.height = 'auto'
      box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [rest.value])
  return (
    <textarea
      ref={el}
      rows={1}
      {...rest}
      className={`grow-box ${className}`}
      onKeyDown={(e) => {
        rest.onKeyDown?.(e)
        if (e.key === 'Enter') e.preventDefault()
      }}
      onChange={(e) => onText(e.target.value.replace(/\s*\n\s*/g, ' '))}
    />
  )
})

/**
 * A detail's value: a box that grows. Dress offers periods as you type, which a browser only does in a
 * one-line box, so a short one is that; one opened with a sentence in it is the box that grows.
 */
export function ValueBox({ dress, onText, ...rest }: { value: string; onText: (text: string) => void; dress?: boolean; placeholder?: string; autoFocus?: boolean; 'aria-label': string }) {
  const [short] = useState(rest.value.length <= 24)
  if (dress && short) return <input {...rest} list="dress-ideas" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} onChange={(e) => onText(e.target.value)} />
  return <GrowBox {...rest} onText={onText} />
}
