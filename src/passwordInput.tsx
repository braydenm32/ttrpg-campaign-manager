import { useEffect, useLayoutEffect, useRef, useState, type InputHTMLAttributes } from 'react'
import { Eye, EyeSlash } from '@phosphor-icons/react'
import { Ico } from './icons'

/**
 * A password box with an eye button that shows what is typed (FIRSTRUN-35): typing blind on a phone is
 * where sign-ups fail. `label` is the box's own name, so the button beside it is never read as part of
 * it. The button is one name with a state (“Show password”, pressed or not); pressing it leaves the
 * caret where it was, and sending the form hides the words again, so the browser still offers to keep them.
 */
export function PasswordInput({ label, ...props }: { label: string } & Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>) {
  const [shown, setShown] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  const caret = useRef<[number, number] | undefined>(undefined)
  // Some browsers put the caret at the start when the box changes its kind.
  useLayoutEffect(() => {
    const at = caret.current
    caret.current = undefined
    if (at && document.activeElement === box.current) box.current?.setSelectionRange(...at)
  }, [shown])
  useEffect(() => {
    const form = box.current?.form
    const hide = () => setShown(false)
    form?.addEventListener('submit', hide)
    return () => form?.removeEventListener('submit', hide)
  }, [])
  return (
    <span className="password-box">
      <input {...props} ref={box} type={shown ? 'text' : 'password'} aria-label={label} autoCapitalize="none" autoCorrect="off" spellCheck={false} />
      <button
        type="button"
        className="ghost"
        aria-label="Show password"
        aria-pressed={shown}
        title={shown ? 'Hide password' : 'Show password'}
        // (the caret stays in the box, and a phone's keyboard stays up)
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          const el = box.current
          if (el && el.selectionStart !== null) caret.current = [el.selectionStart, el.selectionEnd ?? el.selectionStart]
          setShown(!shown)
        }}
      >
        <Ico as={shown ? EyeSlash : Eye} />
      </button>
    </span>
  )
}
