import { useState } from 'react'
import { inCampaign } from '../campaignPages'
import { useCampaigns } from '../threads'
import { withoutAi } from './hidden'
import { useLiveQuery } from 'dexie-react-hooks'
import { Sparkle } from '@phosphor-icons/react'
import { blankPrep, db, newId, type Entity, type Session, type World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { Markdown } from '../Markdown'
import { DraftText } from '../components'
import { editPrep } from '../prep'
import { partyOf, sessionsBefore } from '../sessions'
import { isOpenQuest, tickingClocks } from '../counts'
import { MODEL } from './claude'
import { ClaudeJob } from './ClaudeJob'
import { useKept } from './kept'
import { toast } from '../undo'
import { feedbackLines, useFeedback } from '../players/StarsWishes'
import { useInbox } from '../Sidebar'
import { describeStep, MARKUP_NOTE, pageByName, pageText, sessionIndex, sessionText, untrusted, worldHeader, worldIndex, worldTools } from './worldText'
import { useSessionSystem } from '../gameSystem'

/**
 * The prep helper: Claude reads the last sessions, the open threads and the party, then suggests a
 * strong start, scenes, secrets and clues, and who to have ready. The GM ticks what they want and it
 * goes onto the prep sheet. Before asking, the GM can write where the party is heading next and their
 * own ideas (new threads, quests, clues); they're saved with the session's prep and Claude builds the
 * suggestions around them. Players' stars and wishes go along only if the GM ticks "Include players'
 * feedback" (off to begin with), since they're the players' own words.
 */

interface Suggestion {
  strongStart: string
  scenes: string[]
  clues: string[]
  ready: string[]
  /** Claude's answer as written, when it didn't use the headings the app reads. */
  raw?: string
}

const HEADS = { strongStart: /^#{1,3}\s*Strong start/i, scenes: /^#{1,3}\s*Scenes/i, clues: /^#{1,3}\s*Secrets/i, ready: /^#{1,3}\s*Have ready/i }

export function parsePrep(text: string): Suggestion {
  const out: Suggestion = { strongStart: '', scenes: [], clues: [], ready: [] }
  let part: keyof typeof HEADS | undefined
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const head = (Object.keys(HEADS) as (keyof typeof HEADS)[]).find((k) => HEADS[k].test(line))
    if (head) {
      part = head
      continue
    }
    if (!part || /^#/.test(line)) continue
    if (part === 'strongStart') out.strongStart += (out.strongStart ? '\n' : '') + line
    else if (/^\s*([-*]|\d+[.)])\s+/.test(line)) out[part].push(line.replace(/^\s*([-*]|\d+[.)])\s+/, '').trim())
    else if (line.trim() && out[part].length) out[part][out[part].length - 1] += ` ${line.trim()}`
  }
  out.strongStart = out.strongStart.trim()
  // Nothing in the usual headings: keep the answer as it came, so it isn't lost.
  if (!out.strongStart && !out.scenes.length && !out.clues.length && !out.ready.length) out.raw = text.trim()
  return out
}

function PrepHelperWithAi({ world, session, entities }: { world: World; session: Session; entities: Entity[] }) {
  const every = entities
  const campaignIds = new Set(useCampaigns(world.id).map((c) => c.id))
  const sessions = useLiveQuery(() => db.sessions.where({ worldId: world.id }).toArray(), [world.id]) ?? []
  // Stars and wishes players sent about the last sessions: what to keep doing, and what they'd like more of.
  // They're the players' own words, so they only go to Claude when the GM ticks "Include players' feedback".
  const feedback = useFeedback(world)
  const game = useSessionSystem(world, session)
  const [withFeedback, setWithFeedback] = useKept(`prep:${session.id}:feedback`, false)
  const { nameOf } = useInbox()
  // Kept outside the panel, so the suggestion is still here after a look at another page (see kept.ts).
  const kept = `prep:${session.id}`
  const [suggestion, setSuggestion] = useKept<Suggestion | undefined>(kept, undefined)
  const [skipped, setSkipped] = useKept<string[]>(`${kept}:skip`, [])
  const skip = new Set(skipped)
  const [added, setAdded] = useState(false)
  const saved = { ...blankPrep(), ...session.prep }
  const heading = saved.heading ?? ''
  const ideas = saved.ideas ?? ''

  const earlier = sessionsBefore(sessions, session).slice(0, 2).reverse()
  const said = feedback.list.filter((f) => earlier.some((s) => s.id === f.sessionId) && (f.star.trim() || f.wish.trim()))
  const senders = new Set(said.map((f) => f.userId)).size

  const build = (copy = false) => {
    // Pages of another campaign stay out of this one's prep (the shared world's pages are in).
    const entities = every.filter((e) => inCampaign(e, session.campaignId, campaignIds))
    const party = partyOf(entities, session.campaignId, { activeOnly: true })
    const asked = withFeedback ? feedbackLines(said, earlier, nameOf) : ''
    const open = entities.filter(isOpenQuest)
    const clocks = tickingClocks(entities).map(({ clock: c, owner: e }) => `- ${c.name} (on [[${e.name}]]): ${c.filled} of ${c.segments}`)
    const prep = { ...blankPrep(), ...session.prep }
    const planned = [
      prep.strongStart.trim() && `Strong start: ${prep.strongStart.trim()}`,
      ...prep.scenes.map((x) => `- Scene: ${x.text}`),
      ...prep.clues.map((x) => `- Clue: ${x.text}`),
    ].filter(Boolean)
    const system = `You help a tabletop roleplaying game master prepare their next session, in the style of "Return of the Lazy Dungeon Master": a strong start, a few likely scenes, secrets and clues that could be found in many ways, and the people to have ready.

If the GM says where the party is heading next or gives their own ideas, those come first: they're the GM's plan, so build the strong start, the scenes, the clues and the people around them, and turn any new thread, quest or clue they name into scenes and clues that lead to it. Keep what they wrote as they meant it; don't change it into something else. Their ideas may be new to the world, so you don't need a page for them.

Build on what has actually happened and on threads that are open. The party's wants and hooks (listed on each character) are the best place to start: give one or two open ones a scene or a clue, above all one untouched for a while. Don't tie off a want for the players; give them the chance to. Prefer what's already in the world over inventing; when you do invent, keep it small and say so. ${copy ? 'If you need to know more about a page, ask me for it and I’ll paste it here.' : 'Read any page you need with read_pages.'}

Answer with exactly these four headings and nothing before the first:
## Strong start
One short paragraph: the session opens in the middle of something happening.
## Scenes
3 to 5 bullets, one likely scene each, one line each.
## Secrets and clues
6 to 10 bullets, each one secret or clue the players could learn, written as a fact, one line each. Don't repeat clues already found.
## Have ready
3 to 6 bullets: "[[Name]]: why they matter this session".

Write the name of any page you mention exactly as written, inside double square brackets like [[Name]].

${worldHeader(world, game)}
${MARKUP_NOTE}

Every page in the world:
${worldIndex(world, entities)}

Sessions:
${sessionIndex(sessions)}`
    const prompt = `Help me prepare session ${session.number}${session.title ? `: ${session.title}` : ''}.

${earlier.length ? `The last sessions:\n\n${earlier.map((s) => sessionText(s, world)).join('\n\n---\n\n')}` : 'This is the first session of the campaign.'}

${party.length ? `The party:\n\n${party.map((e) => pageText(e, world, entities, { sessions })).join('\n\n---\n\n')}` : ''}

${open.length ? `Open quests and loose threads:\n${open.map((e) => `- [[${e.name}]]${e.summary ? `: ${e.summary}` : ''}`).join('\n')}` : ''}

${clocks.length ? `Clocks still running:\n${clocks.join('\n')}` : ''}

${heading.trim() ? `Where I want the party heading next:\n${heading.trim()}` : ''}

${ideas.trim() ? `My own ideas for this session (new threads, quests, clues and the like). Build your suggestions around these:\n${ideas.trim()}` : ''}

${asked ? `What the players said about the last sessions (stars: what they loved; wishes: what they'd like more of). Give them more of what they wished for where it fits:\n${untrusted('player_written', asked)}` : ''}

${planned.length ? `What I've planned so far (add to it, don't repeat it):\n${planned.join('\n')}` : ''}`.replace(/\n{3,}/g, '\n\n')
    // Planning a session from what's happened is a bigger job, so it gets the most capable model.
    return { system, prompt, tools: worldTools(world, entities, sessions), describe: describeStep, model: MODEL, expectOut: 2500 }
  }

  const add = async () => {
    if (!suggestion) return
    const keep = (part: string, list: string[]) => list.filter((_, i) => !skip.has(`${part}${i}`))
    const scenes = keep('s', suggestion.scenes)
    const clues = keep('c', suggestion.clues)
    await editPrep(session.id, (p) => {
      if (suggestion.strongStart && !skip.has('start')) p.strongStart = p.strongStart.trim() ? `${p.strongStart.trim()}\n\n${suggestion.strongStart}` : suggestion.strongStart
      p.scenes.push(...scenes.map((text) => ({ id: newId(), text, done: false })))
      p.clues.push(...clues.map((text) => ({ id: newId(), text, done: false })))
    })
    // The people to have ready join the pages linked to this session, so they're at hand in the Lectern.
    const ready = keep('r', suggestion.ready)
      .map((line) => pageByName(line.match(/\[\[([^\]|]+)/)?.[1] ?? '', entities)?.id)
      .filter((id): id is string => !!id && !session.entityIds.includes(id))
    if (ready.length)
      await db.sessions
        .where('id')
        .equals(session.id)
        .modify((s) => void (s.entityIds = [...new Set([...s.entityIds, ...ready])]))
    setAdded(true)
    setSuggestion(undefined)
  }

  const tick = (k: string) => (
    <input
      type="checkbox"
      checked={!skip.has(k)}
      onChange={() => setSkipped((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))}
    />
  )

  return (
    <section className="card prep-helper">
      <h3>
        <Ico as={Sparkle} /> Prep with Claude <Help topic="prepHelper" />
      </h3>
      {!suggestion || added ? (
        <>
          <p className="muted small">
            {added
              ? '✓ Added to your prep sheet. Ask again for more ideas.'
              : 'Claude reads the last two sessions, the party and their wants, open quests and clocks, and suggests a strong start, scenes, secrets and clues, and who to have ready.'}
          </p>
          <div className="prep-ideas">
            <h4>
              Your ideas first <Help topic="prepIdeas" />
            </h4>
            <label className="prep-idea">
              <span className="small">Where the party is heading next</span>
              <DraftText
                value={heading}
                aria-label="Where the party is heading next"
                placeholder="e.g. Up the river to Saltmere, to find the missing ferryman"
                onCommit={(v) => editPrep(session.id, (p) => void (p.heading = v))}
              />
            </label>
            <label className="prep-idea">
              <span className="small">Threads, quests, clues and other ideas you want in</span>
              <DraftText
                multiline
                grow
                rows={3}
                value={ideas}
                aria-label="Your ideas for this session"
                placeholder={'One idea per line, e.g.\nA rival party is after the same map\nThe innkeeper knows more than she lets on\nStart a quest to find the lost bell'}
                onCommit={(v) => editPrep(session.id, (p) => void (p.ideas = v))}
              />
            </label>
          </div>
          <ClaudeJob
            worldId={world.id}
            jobId={kept}
            jobTitle={`Prep ideas for session ${session.number}`}
            label="Suggest prep"
            build={build}
            priceKey={`${session.id}:${sessions.length}:${entities.length}:${withFeedback ? said.length : 0}:${Math.round((heading.length + ideas.length) / 200)}`}
            extra={
              said.length > 0 && (
                <label className="check small">
                  <input type="checkbox" checked={withFeedback} onChange={(e) => setWithFeedback(e.target.checked)} />
                  <span>
                    Include players’ feedback (from {senders === 1 ? '1 player' : `${senders} players`}) <Help topic="prepFeedback" />
                  </span>
                </label>
              )
            }
            onResult={(text) => {
              setSuggestion(parsePrep(text))
              setSkipped([])
              setAdded(false)
            }}
          />
        </>
      ) : (
        <div className="prep-suggestion">
          {suggestion.raw !== undefined && (
            <div className="notice small">
              <p>Claude’s answer didn’t come in the shape the app can read, so nothing can be added from it here. This is what it wrote:</p>
              {suggestion.raw ? <Markdown text={suggestion.raw} entities={entities} worldId={world.id} showSecrets /> : <p className="muted">(Nothing.)</p>}
            </div>
          )}
          {suggestion.raw === undefined && <p className="muted small">Untick anything you don’t want, then add the rest to your prep sheet.</p>}
          {suggestion.strongStart && (
            <label className="suggest-item">
              {tick('start')}
              <span>
                <b>Strong start:</b> <Markdown text={suggestion.strongStart} entities={entities} worldId={world.id} showSecrets />
              </span>
            </label>
          )}
          {(
            [
              ['s', 'Scenes', suggestion.scenes],
              ['c', 'Secrets and clues', suggestion.clues],
              ['r', 'Have ready (linked to this session)', suggestion.ready],
            ] as const
          ).map(
            ([k, title, list]) =>
              list.length > 0 && (
                <div key={k}>
                  <h4>{title}</h4>
                  {list.map((text, i) => (
                    <label key={i} className="suggest-item">
                      {tick(`${k}${i}`)}
                      <span>
                        <Markdown text={text} entities={entities} worldId={world.id} showSecrets />
                      </span>
                    </label>
                  ))}
                </div>
              ),
          )}
          <div className="row">
            {suggestion.raw === undefined && (
              <button className="primary" onClick={add}>
                Add to my prep
              </button>
            )}
            <button
              className="ghost"
              onClick={() => {
                const was = suggestion
                setSuggestion(undefined)
                toast('Prep ideas thrown away.', () => setSuggestion(was))
              }}
            >
              Throw these away
            </button>
          </div>
        </div>
      )}
    </section>
  )
}

/** Hidden while the world's AI tools are (World settings › Hide AI tools). */
export const PrepHelper = withoutAi(PrepHelperWithAi)
