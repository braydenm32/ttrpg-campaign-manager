import { db, saveEntity } from '../db'
import type { Roll } from '../dice'
import type { Review } from '../review'
import { saveFailed, toast, warnUntilClosed } from '../undo'
import { worldPath } from '../paths'
import { setKept } from '../ai/kept'
import { addHappened, timedLine } from '../sessions'
import { moveWorldDate } from '../worldDate'
import { giveNewItem } from '../giveItem'
import type { Answer } from './answers'

/** What running an answer needs from the screen it is on. */
export interface RunContext {
  worldId: string
  /** Asks first: `askFirst` (src/review.tsx) or a screen's own `useReview().ask`. */
  ask: (r: Review) => Promise<string | null>
  navigate: (to: string) => void
  /** Puts words in the box the answer came from (an example, or a “>” in front). */
  setText: (text: string) => void
  /** Keeps a new roll under the answer's key, so the box shows the roll just made (the `Rolls` memo). */
  keep: (key: string, value: Roll | string) => void
  /** The session being played now (`usePlayingSession`): a dice roll made again is noted in its What happened. */
  playing?: { id: string; number: number }
  /** The campaign a new item takes (the session's in a world with two or more, else the Campaign box's). */
  campaignId?: string
}

/** Whether Enter keeps the box open (a roll made again, words put in the box). Everything else closes it first. */
export const staysOpen = (a: Answer) => a.does.kind === 'again' || a.does.kind === 'type'

/** A roll as it is written in What happened: “Rolled 2d6+3: 10 (2d6 [1, 6] + 3)”. */
export const rollLine = (r: Roll) => `Rolled ${r.expr}: ${r.total}${r.outcome ? ` ${r.outcome}` : ''} (${r.detail})`

/** Takes the last copy of exactly this line out of a session's What happened (a roll's Undo). */
async function takeLine(sessionId: string, line: string) {
  await db.sessions
    .where('id')
    .equals(sessionId)
    .modify((s) => {
      const lines = (s.happened ?? '').split('\n')
      const at = lines.lastIndexOf(line)
      if (at < 0) return
      lines.splice(at, 1)
      s.happened = lines.join('\n')
    })
}

/** Does what Enter on an answer says it does, with its Undo or its question. */
export async function runAnswer(a: Answer, c: RunContext): Promise<void> {
  const d = a.does
  try {
    switch (d.kind) {
      case 'type':
        return c.setText(d.text)
      case 'go':
        return c.navigate(d.to)
      case 'lookup': {
        // Look it up keeps its box's words for the tab: they are waiting there when it opens.
        setKept(`lookup:${c.worldId}:words`, d.words)
        setKept(`lookup:${c.worldId}:section`, d.refs ? 'refs' : 'game')
        if (d.from) setKept(`lookup:${c.worldId}:source`, d.from)
        return c.navigate(`${worldPath(c.worldId)}/lookup${d.refs ? `?in=refs${d.from ? `&from=${d.from}` : ''}` : ''}`)
      }
      case 'again': {
        const r = d.reroll()
        c.keep(d.key, r)
        // A dice roll while a session is being played goes in its What happened, as the quick note writes it.
        if (typeof r !== 'string' && c.playing) {
          const line = timedLine(rollLine(r))
          const id = c.playing.id
          await db.sessions
            .where('id')
            .equals(id)
            .modify((s) => addHappened(s, line))
          toast(`${r.total}${r.outcome ? ` ${r.outcome}` : ''}: added to What happened in #${c.playing.number}.`, () => takeLine(id, line))
        }
        return
      }
      case 'date': {
        if (d.reveals.length) {
          const pages = (await db.entities.bulkGet(d.reveals)).filter((e) => !!e && e.visibility === 'gm')
          if (pages.length) {
            const answer = await c.ask({
              title: `${a.title}?`,
              note: 'You set these pages to be revealed on a day this reaches, so players can read them from then on. Undo hides them again.',
              see: pages.map((e) => `the page ${e!.name}`),
              confirm: 'Move the date',
            })
            if (answer !== 'ok') return
          }
        }
        // Its own note says the new date and what came with it, with one Undo for all of it.
        if (!(await moveWorldDate(c.worldId, d.days))) warnUntilClosed('This world has no date to move yet. Set today’s date in Date and time first.')
        return
      }
      case 'hours': {
        const { passTime } = await import('./acts')
        const r = await passTime(c.worldId, d.hours * 3600)
        const n = Math.abs(d.hours)
        toast(`The clock moved ${d.hours > 0 ? 'on' : 'back'} ${n} ${n === 1 ? 'hour' : 'hours'}.${r.text ? ` ${r.text}` : ''}`, r.undo)
        return
      }
      case 'hand': {
        // Read again: it may have changed since the box was drawn.
        const item = await db.entities.get(d.itemId)
        if (!item) return warnUntilClosed('That item page isn’t there any more.')
        const holder = d.to === 'party' ? undefined : await db.entities.get(d.to)
        if (d.to !== 'party' && !holder) return warnUntilClosed('That character’s page isn’t there any more.')
        const was = item.heldBy
        // Through saveEntity, so History keeps the page as it was (players may see who carries it).
        await saveEntity({ ...item, heldBy: d.to, updatedAt: Date.now() })
        toast(`${item.name} is now carried by ${holder ? holder.name : 'the party'}.`, async () => {
          const now = await db.entities.get(item.id)
          // Only if nobody handed it on meanwhile.
          if (now?.heldBy === d.to) await saveEntity({ ...now, heldBy: was, updatedAt: Date.now() })
        })
        return
      }
      case 'make': {
        const holder = d.to === 'party' ? undefined : await db.entities.get(d.to)
        if (d.to !== 'party' && !holder) return warnUntilClosed('That character’s page isn’t there any more.')
        await giveNewItem({ worldId: c.worldId, name: d.name, holder, campaignId: c.campaignId, ask: c.ask })
        return
      }
      case 'show': {
        const page = await db.entities.get(d.pageId)
        if (!page) return warnUntilClosed('That page isn’t there any more.')
        const { showPageNow } = await import('./acts')
        await showPageNow(c.worldId, page, c.ask)
        return
      }
    }
  } catch (err) {
    saveFailed(a.title, err)
  }
}
