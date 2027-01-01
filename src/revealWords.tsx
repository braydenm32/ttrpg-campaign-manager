import { useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, isStoryPage, type Entity } from './db'
import { linkWordsOnly } from './links'
import { Markdown, stripSecrets } from './Markdown'
import { withoutEmptyHeadings } from './emptyHeadings'
import { ScrollPart } from './scrollPart'

/**
 * The actual words that go out with a reveal (the owner's answer to digest 1's question 4, part 1,
 * JOURNEYS-27): each line of “Players will see” opens to show them, as players will read them: without
 * secret passages, a [[link|with words of its own]] by its words, no heading with nothing under it. With
 * one page going out they show at once. What each line opens to is worked out in src/reveal.tsx (whatGoes).
 */

/** One line of what goes out, and the words behind it: plain lines (`words`), or a longer text as it will look (`text`). */
export interface Goes {
  line: string
  words?: string[]
  text?: { body: string; worldId: string; playerWritten?: boolean }
}

/** A short piece of text as players read it. */
export const asRead = (t: string | undefined) => linkWordsOnly(stripSecrets(t ?? '')).trim()

function LongText({ body, worldId, playerWritten }: NonNullable<Goes['text']>) {
  const pages = useLiveQuery(() => db.entities.where({ worldId }).filter((e) => e.visibility === 'players' && !e.template).toArray(), [worldId])
  // (drawn only once the pages are here: which [[links]] are links depends on them)
  return pages ? <Markdown text={body} entities={pages} worldId={worldId} showSecrets={false} stillLinks playerWritten={playerWritten} /> : null
}

function Words({ goes }: { goes: Goes[] }) {
  return (
    <>
      {goes.map((g, i) => (
        <div key={i}>
          {g.words?.map((w, j) => (
            <p key={j}>{w}</p>
          ))}
          {g.text && <LongText {...g.text} />}
        </div>
      ))}
    </>
  )
}

const hasWords = (g: Goes) => !!g.words?.length || !!g.text

/** A line that opens to the words behind it. */
function Opens({ line, goes, open: first }: { line: ReactNode; goes: Goes[]; open?: boolean }) {
  const [open, setOpen] = useState(!!first)
  const said = goes.filter(hasWords)
  if (!said.length) return <>{line}</>
  return (
    <details className="goes" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{line}</summary>
      {/* (a long text scrolls inside its box, and says how much there is of it) */}
      {open && (
        <ScrollPart className="goes-words" label="The words that go out" words>
          <Words goes={said} />
        </ScrollPart>
      )}
    </details>
  )
}

/** One page going out: a line for each thing, its words open. */
export const linesOf = (goes: Goes[]): ReactNode[] => goes.map((g, i) => <Opens key={i} line={g.line} goes={[g]} open />)

/** One of several things going out: a line with the page's name, which opens to all of its words. */
export const pageLine = (e: Pick<Entity, 'name'>, goes: Goes[], open?: boolean): ReactNode => (
  <Opens
    line={
      <>
        <strong>{e.name}</strong>: {goes.map((g) => g.line).join('; ')}
      </>
    }
    goes={goes}
    open={open}
  />
)

/** The description as a line of Goes: nothing when no words of it go out. */
export const textOf = (e: Pick<Entity, 'worldId' | 'type' | 'customType'>, body: string | undefined, playerWritten?: boolean): Goes['text'] => {
  const open = playerWritten || isStoryPage(e) ? stripSecrets(body ?? '') : withoutEmptyHeadings(stripSecrets(body ?? ''))
  return open.trim() ? { body: open, worldId: e.worldId, ...(playerWritten ? { playerWritten } : {}) } : undefined
}

// ---------- marks typed by hand ----------

/**
 * The app's own mark where it is none: “:::gm” or “:::for Wren” in the middle of a line (a passage only opens
 * at the start of one), or miswritten (“::gm”, “:::gmonly”). Real passages are out before this is asked.
 */
const MISPLACED = /:{3,}[ \t]*(?:gm|for(?!m))|::[ \t]*gm/i

/**
 * "[!secret]" (Obsidian's box), or "GM:", "**GM only:**", "DM notes:" where a line, a sentence or a bracket
 * starts, or after a dash or a comma. In capitals only, unless the line itself starts with it. Not in the
 * middle of a sentence: "a box headed **Warded · GM only**: players never see it" talks about GM notes.
 */
const MARKS = [MISPLACED, /\[!(?:secret|gm|spoiler)\b/i, /(?:^|[.!?…,;:)(\["“|/]|[-–—](?=\s))[^\p{L}\p{N}·]*(?<![\p{L}\p{N}])(?:GM|DM)(?:[ -](?:only|notes?))?[*_]*[ \t]*[:：]/u, /^[^\p{L}\p{N}]*(?:gm|dm)(?:[ -](?:only|notes?))?[*_]*[ \t]*[:：]/iu]
/** A line as plain words, to quote: without the marks of a quote, a list, a heading, bold or a box. */
const plainWords = (line: string) => line.replace(/^[\s>#|]*(?:[-*+]\s+|\d+[.)]\s+)?/, '').replace(/\[!(\w+)\][+-]?/g, '$1:').replace(/[*_`~]{1,3}(?=\S)|(?<=\S)[*_`~]{1,3}/g, '').trim()

/**
 * The lines in these texts marked as secret by hand, in a way that hides nothing in this app (the owner's
 * answer to question 4, part 2, JOURNEYS-1): only a GM-only passage does. Secret passages are left out first.
 */
export function handMarked(texts: (string | undefined)[]) {
  const out: string[] = []
  for (const t of texts)
    for (const line of stripSecrets(t ?? '').split(/\r\n?|\n/)) {
      const plain = linkWordsOnly(line).trim()
      if (plain && MARKS.some((m) => m.test(plain)) && !out.includes(plain)) out.push(plain)
    }
  return out
}

/** What to say about such lines, before the page goes out. */
export function markedWords(lines: string[], building: boolean) {
  if (!lines.length) return ''
  const short = (line: string) => {
    const l = plainWords(line)
    return `“${l.length > 90 ? `${l.slice(0, 89).trimEnd()}…` : l}”`
  }
  const shown = lines.slice(0, 3).map(short).join(', ')
  const more = lines.length > 3 ? ` and ${lines.length - 3} more` : ''
  return `${lines.length === 1 ? 'A line is' : `${lines.length} lines are`} marked as secret by hand, which hides nothing here, so ${building ? 'readers' : 'players'} will read ${lines.length === 1 ? 'it' : 'them'}: ${shown}${more}. To keep ${lines.length === 1 ? 'it' : 'them'} yours, make ${lines.length === 1 ? 'it' : 'them'} a ${building ? 'private' : 'GM-only'} passage first.${lines.some((l) => MISPLACED.test(l)) ? ' “:::gm” and “:::for” work only at the start of a line of their own.' : ''}`
}
