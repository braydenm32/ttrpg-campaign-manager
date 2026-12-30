import { ENTITY_LABELS, QUEST_STAGE, stageOf, type Entity, type Session, type World } from '../db'
import { formatDate, formatSpan } from '../calendar'
import { isOpenQuest } from '../counts'
import { transcriptText } from './transcript'
import { UNTRUSTED_NOTE, untrusted } from './worldText'
import { readUpdates, UPDATES_HEADING, updatesInstructions } from './worldUpdates'
import { addUsage, costRange, CUT_OFF, friendly, MODEL, noUsage } from './claude'
import { agreedTo, NOT_AGREED } from './agreed'
import { presentLine } from '../attendance'
import { notesFromPlay, planNotes } from '../sessions'
import { HIGHLIGHTS_HEADING, highlightsInstructions, parseHighlights } from '../highlights'

export const GM_HEADING = '## GM summary'
export const PLAYER_HEADING = '## Player recap'

/**
 * The instructions and material for a recap. The same text is used for one-click recaps
 * and for "Open in Claude", so both give the same kind of result.
 */
export function buildRecapPrompt(world: World, session: Session, entities: Entity[], system = world.system) {
  const transcripts = session.recordings
    .filter((r) => r.transcript && !r.transcript.pending)
    .map((r, i, all) => {
      const t = r.transcript!
      const head = all.length > 1 ? `Recording ${i + 1} (started ${new Date(r.startedAt).toLocaleTimeString()})\n` : ''
      return head + transcriptText(t)
    })
  const bookmarks = session.recordings.flatMap((r) => r.bookmarks.map((b) => `- ${b.text}`))
  // Every page with its nicknames and one-line summary, so Claude can match misheard names and
  // tell what's new. Secret pages are marked so the player recap leaves them alone.
  const names = entities
    .filter((e) => e.type !== 'table' && !e.template)
    .map((e) => {
      const about = [
        e.type === 'custom' ? 'page' : (ENTITY_LABELS[e.type]?.one ?? 'page').toLowerCase(),
        e.aliases?.length ? `also called ${e.aliases.map((a) => `"${a}"`).join(', ')}` : '',
        e.type === 'quest' ? `quest, ${QUEST_STAGE[stageOf(e)].label.toLowerCase()}` : '',
        e.status && e.status !== 'alive' ? e.status : '',
        e.type === 'event' ? formatSpan(world.calendar, e.eventWhen, e.eventEnd) || e.eventDate || '' : '',
        e.visibility === 'gm' ? 'secret' : '',
      ].filter(Boolean)
      const summary = e.summary.replace(/\s+/g, ' ').trim().slice(0, 140)
      return `- ${e.name} (${about.join('; ')})${summary ? `: ${summary}` : ''}`
    })
  // The GM's plan: which scenes were reached and which clues were found (or not), for the GM summary.
  const prep = session.prep
  const planned = prep
    ? [
        ...(prep.strongStart.trim() ? [`Planned opening: ${prep.strongStart.trim()}`] : []),
        ...prep.scenes.filter((x) => x.text.trim()).map((x) => `- Scene ${x.done ? '(played)' : '(not reached)'}: ${x.text}`),
        ...prep.clues.filter((x) => x.text.trim()).map((x) => `- Clue ${x.done ? '(found)' : '(not found yet)'}: ${x.text}`),
        ...prep.encounters.map((x) => `- Fight planned: ${x.name}`),
      ]
    : []
  const threads = entities
    .filter(isOpenQuest)
    .map((e) => `- ${e.name}`)
  // The GM's two notes boxes, kept apart so a plan is never taken for what happened.
  const plan = planNotes(session).trim()
  const happened = notesFromPlay(session).trim()

  return `You are helping the game master of a tabletop roleplaying campaign write up a session.

World: ${world.name}${system ? ` (${system})` : ''}
Session ${session.number}: ${session.title}${session.date ? `, played ${session.date}` : ''}${session.worldDate && world.calendar ? `\nIn-world date at the start of the session: ${formatDate(world.calendar, session.worldDate, false)}` : ''}${presentLine(session, entities) ? `\n${presentLine(session, entities)} Characters who weren't there didn't take part; don't give them moments, lines or awards.` : ''}

Below is a transcript of the session recorded at the table. It was made automatically, so expect misheard words, cross-talk and out-of-character chatter. Speaker names may be generic labels. Read it for what actually happened in the story. ${UNTRUSTED_NOTE}

Write four things, using exactly these four headings and nothing before the first one:

${GM_HEADING}
For the GM's own notes. A concise account of what happened, in order, as bullet points grouped under short scene headings (use ### for those). Note decisions the players made, NPCs met, items gained or lost, promises and threats, and anything the GM said would happen later. Finish with a short "Left hanging" list of unresolved hooks and questions the players raised.

${PLAYER_HEADING}
For the players to read before next session. Two to five short paragraphs in a warm "previously on…" voice, past tense, about the characters rather than the players. Only include what happened at the table. Do not use anything from the GM's notes below, which may contain secrets.

${HIGHLIGHTS_HEADING}
${highlightsInstructions()}

${UPDATES_HEADING}
${updatesInstructions()}

When you mention a person, place, faction or thing from the list of known pages in the GM summary or the player recap, write it exactly as listed inside double square brackets, like [[Name]], so it links to its page. Only link names from the list. Use Markdown. Pages marked "secret" are hidden from the players: leave them out of the player recap unless the players actually met or learned about them at the table.
${names.length ? `\nKnown pages in the world (name, kind, other names, summary):\n${names.join('\n')}\n` : ''}${threads.length ? `\nOpen quests and loose threads the GM is tracking (mention any that moved):\n${threads.join('\n')}\n` : ''}${bookmarks.length ? `\nMoments the GM marked while recording:\n${bookmarks.join('\n')}\n` : ''}${planned.length ? `\nThe GM's prep for this session (secret, for the GM summary only; say which unfound clues are still in play):\n<gm_prep>\n${planned.join('\n')}\n</gm_prep>\n` : ''}${plan ? `\nThe GM's plan notes, written before the game (secret, for the GM summary only; they say what was planned, not what happened):\n<gm_plan_notes>\n${plan}\n</gm_plan_notes>\n` : ''}${happened ? `\nThe GM's own notes on what happened, written during and after the game (secret, for the GM summary only):\n<gm_notes>\n${happened}\n</gm_notes>\n` : ''}
${untrusted('transcript', transcripts.join('\n\n') || '(No transcript. Work from the GM’s notes on what happened.)')}`
}

/** Splits Claude's reply into the GM summary, the player recap and the suggested world updates. */
export function parseRecap(text: string) {
  const t = text.replace(/\r\n/g, '\n').trim()
  const heads = [
    { key: 'gm', at: t.search(/^#{1,3}\s*GM summary\s*$/im) },
    { key: 'players', at: t.search(/^#{1,3}\s*Player recap\s*$/im) },
    { key: 'updates', at: t.search(/^#{1,3}\s*World updates\s*$/im) },
    { key: 'highlights', at: t.search(/^#{1,3}\s*Highlights\s*$/im) },
  ]
    .filter((h) => h.at >= 0)
    .sort((a, b) => a.at - b.at)
  const part: Record<string, string> = {}
  heads.forEach((h, i) => (part[h.key] = t.slice(h.at, heads[i + 1]?.at ?? t.length).replace(/^.*\n?/, '').trim()))
  // Without headings, the whole reply is the GM's: nothing reaches players by accident.
  if (!heads.length) part.gm = t
  else if (heads[0].at > 0 && !part.gm) part.gm = t.slice(0, heads[0].at).trim()
  const read = part.updates !== undefined ? readUpdates(part.updates) : undefined
  // "Nothing to change" only when Claude said so: a missing or garbled list is shown to the GM as it is.
  const updatesProblem = !read ? '' : read.readable ? undefined : part.updates
  return { gm: part.gm ?? '', players: part.players ?? '', highlights: part.highlights ? parseHighlights(part.highlights) : undefined, updates: read?.updates ?? [], updatesProblem }
}

/** Writes the recap with the GM's own Anthropic API key, streaming text as it arrives. */
export async function recapWithClaude(prompt: string, apiKey: string, onText: (soFar: string) => void, signal: AbortSignal) {
  if (!agreedTo('claude')) throw new Error(NOT_AGREED)
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  // The key belongs to the person using this device and is only ever sent to Anthropic.
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true })
  let soFar = ''
  try {
    const stream = client.beta.messages.stream(
      {
        model: RECAP_MODEL,
        // Thinking counts toward this as well as the write-up, so a long session needs plenty of room.
        max_tokens: 64000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        messages: [{ role: 'user', content: prompt }],
      },
      { signal },
    )
    stream.on('text', (delta) => {
      soFar += delta
      onText(soFar)
    })
    const message = await stream.finalMessage()
    if (message.stop_reason === 'refusal') throw new Error('Claude declined to write this recap. You can still use “Open in Claude” or “Open in ChatGPT” instead.')
    const text = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
    const cutOff = message.stop_reason === 'max_tokens' || message.stop_reason === 'model_context_window_exceeded'
    return { text, usage: addUsage(noUsage(), RECAP_MODEL, message), cutOff, warning: cutOff ? CUT_OFF : undefined }
  } catch (err) {
    throw friendly(err, Anthropic)
  }
}

/** Recaps (with their world updates) are a big job, so they use the most capable model. */
export const RECAP_MODEL = MODEL

/** Rough price range in US dollars of a recap, before it's written (see costRange). */
export const recapCost = (input: number, output: number) => costRange(RECAP_MODEL, input, output)

export { estimateTokens } from './claude'
