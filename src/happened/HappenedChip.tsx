/**
 * The quick note's chip (the owner's 20a): when a note reads like something happened (“Odile died
 * in the night”), a chip by the note offers “Odile Fairweather died? Record it…”, which opens the
 * short box with the note as its line. Never always there. The note itself still goes into What
 * happened as usual.
 *
 * To use it on any quick note: render `<HappenedChip text={what is typed, or the line just added}
 * worldId sessionId campaignId? added={true when the line is already in What happened}
 * onRecorded={clear the box} onDismiss? />` inside the note's form (the CSS places
 * `.quick-note .hap-from-note` under the note on a laptop and above it on a phone). The reading is
 * `readHappening(text, pages)` in src/happened/fromNote.ts, a pure function.
 */
import { useDeferredValue, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Lightning, X } from '@phosphor-icons/react'
import { db } from '../db'
import { Ico } from '../icons'
import { useVisibleEntities } from '../hooks'
import { HappenedBox } from './HappenedBox'
import { readHappening } from './fromNote'
import { KIND_LABEL } from './sums'

export function HappenedChip({ text, worldId, sessionId, campaignId, added, onRecorded, onDismiss }: { text: string; worldId: string; sessionId: string; campaignId?: string; added?: boolean; onRecorded: () => void; onDismiss?: () => void }) {
  const pages = useVisibleEntities(worldId)
  const world = useLiveQuery(() => db.worlds.get(worldId), [worldId])
  const later = useDeferredValue(text)
  const found = useMemo(() => readHappening(later, pages), [later, pages])
  const [open, setOpen] = useState<{ note: string; added?: boolean; found: NonNullable<typeof found> }>()
  if (!world) return null
  return (
    <>
      {found && !open && (
        <span className="hap-from-note">
          <button type="button" className="hap-chip" onClick={() => setOpen({ note: later.trim(), added, found })}>
            <Ico as={Lightning} /> {found.page.name} {KIND_LABEL[found.kind].toLowerCase()}? Record it…
          </button>
          {added && onDismiss && (
            <button type="button" className="hap-chip-off ghost" aria-label="Not now" title="Not now" onClick={onDismiss}>
              <Ico as={X} />
            </button>
          )}
        </span>
      )}
      {open && (
        <HappenedBox
          page={open.found.page}
          world={world}
          onClose={() => setOpen(undefined)}
          from={{ note: open.note, sessionId, campaignId, added: open.added, kind: open.found.kind, done: onRecorded }}
        />
      )}
    </>
  )
}
