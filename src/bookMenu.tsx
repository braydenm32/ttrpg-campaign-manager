import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Circle, RadioButton } from '@phosphor-icons/react'
import { canPrint } from './appKind'
import { useWords } from './building'
import { useMenu } from './components'
import type { Entity, World } from './db'
import { Ico } from './icons'
import { worldPath } from './paths'
import { PrintElsewhere } from './printButton'
import { inApp } from './saveFile'
import { inBook, isPart } from './story'
import { saveBook } from './storyFiles'
import { toast } from './undo'

/**
 * A story to take away: the book as a Word file or an ebook, made here, or the print screen for a PDF
 * (Export in the writer, “Take it with you” on the book).
 *
 * A writer is asked which copy first (the owner's answer to digest 2's question 2.1): every chapter, or
 * only the chapters players can read, with how many are still GM only beside it. It asks only when the
 * two differ; nothing is picked to start with, so next month's chapter never goes to the group by a slip.
 * A reader has only what they can read, so they are never asked (`writer` false).
 */
export function BookMenu({ world, story, chapters, writer, children }: { world: World; story: Entity; chapters: Entity[]; writer: boolean; /** What is on the button. */ children: ReactNode }) {
  const menu = useMenu()
  const navigate = useNavigate()
  const words = useWords()
  const [picked, setPicked] = useState<'mine' | 'players'>()
  const book = inBook(chapters)
  const real = book.filter((c) => !isPart(c))
  const open = story.visibility === 'players' ? book.filter((c) => c.visibility === 'players') : []
  const openChapters = open.filter((c) => !isPart(c)).length
  const waiting = real.length - openChapters
  // A part still GM only makes the copies differ too, though it is no chapter.
  const asks = writer && openChapters > 0 && open.length < book.length
  const which = !writer ? 'players' : asks ? picked : 'mine'
  const save = async (kind: 'docx' | 'epub') => {
    menu.setOpen(false)
    try {
      const saved = await saveBook(kind, story, writer && which === 'players' ? open : chapters)
      if (saved === undefined) return toast('There are no chapters in this story to export yet.')
      // Closed the desktop or phone app's save box without saving.
      if (!saved) return
      const look = inApp() ? '' : ' Look in your downloads.'
      const copy = asks ? (which === 'players' ? `, the ${words.building ? 'readers’' : 'players’'} copy` : ', your own copy') : ''
      toast(`${kind === 'docx' ? 'Saved as a Word file' : 'Saved as an ebook'}${copy}.${look}`)
    } catch (err) {
      console.warn('Export failed', err)
      toast(canPrint() ? 'That export didn’t work. Try again, or use PDF.' : 'That export didn’t work. Try again.')
    }
  }
  const { onClick } = menu.buttonProps
  const copy = (id: 'mine' | 'players', label: string, note: string) => (
    <button role="menuitemradio" aria-checked={which === id} className={`book-copy${which === id ? ' on' : ''}`} onClick={() => setPicked(id)}>
      {/* (an empty circle says there is a choice to make; a filled one, which it is) */}
      <Ico as={which === id ? RadioButton : Circle} />
      <span>
        {label}
        <span className="muted small">{note}</span>
      </span>
    </button>
  )
  const chaptersWord = (n: number) => `${n} ${n === 1 ? 'chapter' : 'chapters'}`
  return (
    <span className="menu-wrap story-export" {...menu.wrapProps}>
      <button
        {...menu.buttonProps}
        onClick={() => {
          setPicked(undefined)
          onClick()
        }}
      >
        {children} ▾
      </button>
      {menu.open && (
        <span className="menu book-menu" {...menu.menuProps}>
          {asks && (
            <>
              <span className="book-copies" role="group" aria-label="Which copy?">
                <span className="small book-menu-ask">Which copy?</span>
                {copy('mine', 'Your copy', `Every chapter${waiting ? `. ${waiting === 1 ? '1 chapter is' : `${waiting} chapters are`} still ${words.building ? 'private' : 'GM only'}` : ''}.`)}
                {copy('players', words.building ? 'Readers’ copy' : 'Players’ copy', `Only what ${words.them} can read: ${chaptersWord(openChapters)}.`)}
              </span>
              <hr />
              {!which && <span className="muted small book-menu-note" id="book-pick-first">Pick a copy first, then the kind of file.</span>}
            </>
          )}
          {writer && !asks && waiting > 0 && (
            <span className="muted small book-menu-note">
              Every chapter goes in. {words.building ? 'Readers' : 'Players'} can’t read any of this story yet.
            </span>
          )}
          <button role="menuitem" disabled={!which} aria-describedby={which ? undefined : 'book-pick-first'} onClick={() => void save('docx')}>
            Word (.docx)
          </button>
          <button role="menuitem" disabled={!which} aria-describedby={which ? undefined : 'book-pick-first'} onClick={() => void save('epub')}>
            Ebook (.epub)
          </button>
          {canPrint() ? (
            <button
              role="menuitem"
              disabled={!which}
              aria-describedby={which ? undefined : 'book-pick-first'}
              onClick={() => {
                menu.setOpen(false)
                navigate(`${worldPath(world.id)}/print/b/${story.id}${which === 'players' ? '?copy=players' : ''}`)
              }}
            >
              PDF (print or save)
            </button>
          ) : (
            <PrintElsewhere short />
          )}
          <span className="muted small book-menu-note">Pictures inside chapters go in the PDF only.</span>
        </span>
      )}
    </span>
  )
}
