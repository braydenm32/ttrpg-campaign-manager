import { useState, type ComponentType, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { Entity, World } from './db'

/** Where anyone can write to whoever runs the app: on About, on the front page, and where a report goes when the app can't send it itself. */
export const SUPPORT = 'support@wardedatlas.com'

/** What a report is about, from the button that opens it. */
export type ReportAbout =
  | { kind: 'problem'; /** The error screen's own words, sent when the person leaves them ticked. */ error?: string }
  | { kind: 'world'; world: World }
  | { kind: 'page'; world: World; page: Pick<Entity, 'id' | 'name'> }
  | { kind: 'player'; world: World; person?: { userId: string; name: string }; /** To pick from, when the button isn't by one person. */ people?: { userId: string; name: string }[]; page?: Pick<Entity, 'id' | 'name'> }
  | { kind: 'archivist'; world: World; answer: string }

/**
 * Opens the Report form (src/reportForm.tsx): on a world, a page, a player, an Archivist answer, and as
 * “Report a problem” for something that doesn't work. The form is fetched when it is first opened. If
 * it can't be (offline before it was ever kept, say), the address to write to is given instead. Drawn
 * over the whole page (a portal), so a menu that closes behind it doesn't take it along.
 */
export function ReportButton({ about, children, className = 'link small', title }: { about: ReportAbout; children: ReactNode; className?: string; title?: string }) {
  const [Form, setForm] = useState<ComponentType<{ about: ReportAbout; onClose: () => void }>>()
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <>
      <button
        type="button"
        className={className}
        title={title}
        onClick={() => {
          setOpen(true)
          setFailed(false)
          if (!Form)
            import('./reportForm').then(
              (m) => setForm(() => m.default),
              () => setFailed(true),
            )
        }}
      >
        {children}
      </button>
      {open && failed && (
        <span className="error small" role="alert">
          {' '}
          The form couldn’t be opened. Write to <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a> instead.
        </span>
      )}
      {open && Form && createPortal(<Form about={about} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}
