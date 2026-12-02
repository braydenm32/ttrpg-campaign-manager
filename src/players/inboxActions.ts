import { cloudErrorMessage } from '../cloud/client'
import { answerCharacterRequest, answerSuggestion, approveClaim, deleteQuestion, releaseCharacter, type CharacterRequest, type PageSuggestion } from '../cloud/players'
import { afterUndo, toast } from '../undo'
import { db } from '../db'
import { deleteDowntime } from './Downtime'
import { holdBack, type PendingClaim } from './inbox'

/**
 * The Inbox's answers that can't be taken back once they reach the server or a player: deleting a
 * question or downtime, approving or turning down a claim, turning down a new character. Each one
 * leaves the list at once with an Undo note, and only happens once the note goes (see afterUndo).
 */

function answerLater(key: string, text: string, commit: () => Promise<unknown>, reload: () => Promise<unknown>) {
  holdBack(key, true)
  afterUndo(
    text,
    async () => {
      try {
        await commit()
        await reload()
      } catch (e) {
        toast(`That didn’t go through: ${cloudErrorMessage(e, { reader: 'gm' })}`)
      } finally {
        holdBack(key, false)
      }
    },
    () => holdBack(key, false),
  )
}

export const deleteQuestionLater = (worldId: string, id: string, reload: () => Promise<unknown>) =>
  answerLater(id, 'Question deleted.', () => deleteQuestion(worldId, id), reload)

export const deleteDowntimeLater = (worldId: string, id: string, reload: () => Promise<unknown>) =>
  answerLater(id, 'Downtime deleted.', () => deleteDowntime(worldId, id), reload)

/** The character's name, read when the button is pressed (a list on screen may still be loading its names). */
const characterName = async (entityId: string) => (await db.entities.get(entityId))?.name ?? 'a character'

/** Approving lets the player edit the character and read what's written for them, so it waits out its Undo too. */
export const approveClaimLater = async (worldId: string, c: PendingClaim, reload: () => Promise<unknown>) =>
  answerLater(`claim:${c.entityId}`, `${c.who} now plays ${await characterName(c.entityId)}.`, () => approveClaim(worldId, c.entityId), reload)

export const declineClaimLater = async (worldId: string, c: PendingClaim, reload: () => Promise<unknown>) =>
  answerLater(`claim:${c.entityId}`, `Turned down ${c.who}’s request to play ${await characterName(c.entityId)}.`, () => releaseCharacter(worldId, c.entityId, false), reload)

export const turnDownCharacterLater = (worldId: string, r: CharacterRequest, note: string, reload: () => Promise<unknown>) =>
  answerLater(r.id, `${r.sheet.name} turned down.`, () => answerCharacterRequest(worldId, r.id, false, note), reload)

/** A suggestion being answered stays off the lists while its Undo note is up. */
export const holdSuggestion = (id: string, on: boolean) => holdBack(id, on)

const TAKEN = 'codex.suggestionsTaken'
function takenList(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(TAKEN) ?? '{}') as unknown
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, string>) : {}
  } catch {
    return {}
  }
}
function setTaken(id: string, entityId: string | null) {
  try {
    const all = takenList()
    if (entityId === null) delete all[id]
    else all[id] = entityId
    localStorage.setItem(TAKEN, JSON.stringify(all))
  } catch {
    // Storage blocked: Take may apply the change a second time (it says what it will change first).
  }
}

/**
 * A suggestion this device already took (the page changed) whose answer never reached the server:
 * the page it changed or made, or undefined. Taking it again only sends the answer, never the change twice.
 */
export const takenHere = (id: string): string | undefined => takenList()[id]

/** Sends the GM's answer to a suggestion once its Undo note has gone (the page itself changed at once). */
export async function answerSuggestionLater(worldId: string, s: PageSuggestion, accept: boolean, note: string, entityId: string, reload: () => Promise<unknown> | void) {
  try {
    await answerSuggestion(worldId, s.id, accept, note, entityId)
    setTaken(s.id, null)
    await reload()
  } catch (e) {
    if (accept) setTaken(s.id, entityId || s.entityId)
    toast(`That didn’t go through: ${cloudErrorMessage(e, { reader: 'gm' })}${accept ? ' Your page has the change; press Take again to send the answer.' : ''}`)
  } finally {
    holdBack(s.id, false)
  }
}
