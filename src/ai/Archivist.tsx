import { useEffect, useRef, useState } from 'react'
import { aiHidden, withoutAi } from './hidden'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, ChatCircleText, Check, ClipboardText, PaperPlaneRight, PenNib, Scales, Sparkle, X } from '@phosphor-icons/react'
import { db, LIFE_STATUS, saveEntity, type Entity, type Session, type World } from '../db'
import { Help } from '../help'
import '../more.css'
import { useVisibleEntities, useWorld } from '../hooks'
import { useGameSystem } from '../gameSystem'
import { Ico } from '../icons'
import { Markdown, findBacklinks } from '../Markdown'
import { pagePath, worldPath } from '../paths'
import { ReportButton } from '../report'
import { useWords, type Words } from '../building'
import { useViewMode } from '../viewMode'
import { Empty, Skeleton } from '../components'
import { toast } from '../undo'
import { anyModelName, askClaude, costRange, dollarRange, dollars, estimateTokens, MODEL, modelName, QUICK_MODEL, usageCost, type ClaudeMessage } from './claude'
import { ClaudeJob, ModelTag } from './ClaudeJob'
import { moveJob, startJob, stopJob, takeFinished, useJob } from './jobs'
import { getKept, setKept, useKept } from './kept'
import { useAiSettings } from './settings'
import { copyNow, OpenedNote, OpenInChat, type Opened } from './OpenInChat'
import { describeStep, findPages, inWorldWords, markupNote, pageByName, pageText, sessionIndex, sessionText, worldHeader, worldIndex, worldTools } from './worldText'
import { TextArea } from '../stretch'
import { changeOf, checkProgress, differ, fixProgress, fixInstructions, issueSettled, namedIn, pagesFirst, PART_WORDS, readFixes, targetOf, wholeOf, type Amendment, type FixRound, type Target } from './contradictionFixes'
import { NotForPlayers } from '../NotForPlayers'

/**
 * The Archivist: Claude, reading the GM's own world. Ask it anything about your notes, or have it
 * look for places where the notes disagree with each other. GM only.
 */
export default function Archivist() {
  const { worldId, world } = useWorld()
  const { isGM } = useViewMode()
  const entities = useVisibleEntities(worldId)
  const sessions = useLiveQuery(() => db.sessions.where({ worldId }).toArray(), [worldId]) ?? []
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'check' ? 'check' : 'ask'
  const words = useWords()
  if (!world) return <Skeleton />
  if (!isGM) return <NotForPlayers what="The Archivist is" />
  if (aiHidden(world))
    return (
      <div className="page archivist more-screen">
        <header className="page-header">
          <h1>
            <Ico as={Archive} /> The Archivist <Help topic="archivist" />
          </h1>
        </header>
        <Empty>
          AI tools are hidden in this world, so the Archivist is too. <Link to={`${worldPath(worldId)}/settings?at=ai`}>Show them again</Link> in World settings.
        </Empty>
      </div>
    )
  return (
    <div className="page archivist more-screen">
      <header className="page-header">
        <h1>
          <Ico as={Archive} /> The Archivist <Help topic="archivist" />
        </h1>
      </header>
      <p className="muted">Claude, reading your own world. It answers from your pages{words.building ? '' : ' and sessions'} (secrets included), and links what it mentions. Nothing changes in your world unless you change it.</p>
      <div className="segmented tabs">
        <button className={tab === 'ask' ? 'on' : ''} aria-pressed={tab === 'ask'} onClick={() => tab !== 'ask' && setParams({})}>
          <Ico as={ChatCircleText} /> Ask your world
        </button>
        <button className={tab === 'check' ? 'on' : ''} aria-pressed={tab === 'check'} onClick={() => tab !== 'check' && setParams({ tab: 'check' })}>
          <Ico as={Scales} /> Check for contradictions
        </button>
      </div>
      {tab === 'ask' ? <AskWorld world={world} entities={entities} sessions={sessions} /> : <Continuity world={world} entities={entities} sessions={sessions} />}
    </div>
  )
}

// ---------- Ask your world ----------

function askSystem(world: World, entities: Entity[], sessions: Session[], copy?: { question: string }, game?: string) {
  const found = copy ? findPages(copy.question, entities, 20) : []
  return `${inWorldWords(world, "You are the Archivist for a tabletop roleplaying game master's world. The GM asks you questions about their own notes.")}

How to answer:
- Answer only from what is written in this world.${copy ? ' The pages most likely to matter are written out in full below.' : ' The index below lists every page; read the pages you need with read_pages (and search_world when the index doesn’t show where something is) before you answer. Don’t answer from the index alone.'}
- If the notes don't say, say so plainly. You may then offer an idea that fits, clearly labelled as a suggestion.
- Give the short answer first, then any detail. Keep it brief. Use Markdown.
- Write the name of any page you mention exactly as listed, inside double square brackets like [[Name]], so it links.
- ${inWorldWords(world, "Say when something is a secret the players don't know.")}

${worldHeader(world, game)}
${markupNote(world)}

Every page in the world (name, kind, other names, summary):
${worldIndex(world, entities)}
${sessions.length ? `\nSessions played:\n${sessionIndex(sessions)}\n` : ''}${found.length ? `\nPages that may matter, in full:\n\n${found.map((e) => pageText(e, world, entities)).join('\n\n---\n\n')}\n` : ''}`
}

interface Turn {
  q: string
  a: string
  note?: string
}

const STARTERS = ['Who in the world would want the party dead, and why?', 'What do the players know about the main villain so far?', 'Which clues haven’t the players found yet?', 'What’s happening in the place the party is heading to?']
/** The same, for a world with no game in it (the owner's 6a): questions a worldbuilder asks of their own world. */
const BUILDING_STARTERS = ['Which places have no ruler written down?', 'Who has the most reason to start the next war, and why?', 'What do the realms believe about the oldest event on the timeline?', 'Which people are named on a page but have no page of their own?']

/** One conversation with the Archivist: what's shown, and the exchange as Claude saw it (with the pages it read), so follow-ups know what came before. */
interface Conversation {
  turns: Turn[]
  history: ClaudeMessage[]
  spent: number
}
const NEW_CONVERSATION: Conversation = { turns: [], history: [], spent: 0 }

/** Questions are short jobs, so they use the quicker model. */
const ASK_MODEL = QUICK_MODEL

function AskWorldWithAi({ world, entities, sessions }: { world: World; entities: Entity[]; sessions: Session[] }) {
  const game = useGameSystem(world)
  const words = useWords()
  const settings = useAiSettings()
  const key = settings.anthropicKey.trim()
  // The conversation and the question being typed outlive this panel, and so does a question
  // Claude is still answering (see jobs.ts), so going to read a page and coming back loses nothing.
  const talkKey = `ask:${world.id}`
  const [{ turns }, setTalk] = useKept<Conversation>(talkKey, NEW_CONVERSATION)
  const [question, setQuestion] = useKept(`${talkKey}:draft`, '')
  const job = useJob(talkKey)
  const writing = job?.status === 'writing' ? job : undefined
  const [error, setError] = useState('')
  /** The question sent to Claude or ChatGPT in a new chat, and what the press did. */
  const [copied, setCopied] = useState<{ q: string; opened: Opened }>()
  const [pasted, setPasted] = useState('')
  const { pathname, search } = useLocation()
  useEffect(() => {
    if (!job) return
    if (job.status === 'writing') return moveJob(job.id, pathname, pathname + search)
    takeFinished(job, undefined, setError)
  }, [job, pathname, search])

  const ask = (q: string) => {
    if (!q.trim() || writing) return
    setError('')
    const talk = getKept<Conversation>(talkKey) ?? NEW_CONVERSATION
    const short = q.length > 40 ? `${q.slice(0, 40).trimEnd()}…` : q
    startJob(
      { id: talkKey, worldId: world.id, title: `An answer to “${short}”`, path: pathname, href: pathname + search, model: ASK_MODEL, asked: q },
      async ({ signal, onText, onStep }) => {
        const res = await askClaude({
          apiKey: key,
          model: ASK_MODEL,
          system: askSystem(world, entities, sessions, undefined, game),
          messages: [...talk.history, { role: 'user', content: q }],
          tools: worldTools(world, entities, sessions),
          describe: describeStep,
          signal,
          onText,
          onStep,
        })
        // Added to the conversation as soon as it's done, wherever the GM is by then.
        const cost = usageCost(ASK_MODEL, res.usage)
        const now = getKept<Conversation>(talkKey) ?? NEW_CONVERSATION
        const spent = now.spent + cost
        const note = `${res.warning ? `${res.warning} ` : ''}About ${dollars(cost)}${now.turns.length ? `, ${dollars(spent)} so far` : ''}, with ${res.usage.servedBy ? `${anyModelName(res.usage.servedBy)} (standing in for ${modelName(ASK_MODEL)})` : modelName(ASK_MODEL)}.`
        setKept<Conversation>(talkKey, { turns: [...now.turns, { q, a: res.text, note }], history: res.messages, spent })
        if (getKept(`${talkKey}:draft`) === q) setKept(`${talkKey}:draft`, '')
        return {}
      },
    )
  }

  const whole = () => {
    const q = question.trim()
    return `${askSystem(world, entities, sessions, { question: q }, game)}\n\n${inWorldWords(world, 'The GM asks')}: ${q}`
  }
  const onOpened = (opened: Opened) => {
    setError('')
    setCopied({ q: question.trim(), opened })
  }

  const firstCost = costRange(ASK_MODEL, estimateTokens(askSystem(world, entities, sessions, undefined, game)) * 1.4, 800)

  return (
    <section className="ask-world">
      {turns.length === 0 && !writing && (
        <div className="ask-starters">
          <span className="muted small">Try:</span>
          {(words.building ? BUILDING_STARTERS : STARTERS).map((s) => (
            <button key={s} className="chip" onClick={() => setQuestion(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      {turns.map((t, i) => (
        <div key={i} className="ask-turn">
          <p className="ask-q">{t.q}</p>
          <div className="card ask-a">
            <Markdown text={t.a} entities={entities} worldId={world.id} showSecrets />
            <div className="row spread small muted">
              <span>{t.note}</span>
              <button className="ghost small" onClick={() => navigator.clipboard.writeText(t.a).catch(() => undefined)}>
                <Ico as={ClipboardText} /> Copy
              </button>
              <ReportButton className="ghost small" about={{ kind: 'archivist', world, answer: t.a }}>
                Report
              </ReportButton>
            </div>
          </div>
        </div>
      ))}
      {writing && (
        <div className="ask-turn">
          <p className="ask-q">{writing.asked}</p>
          <div className="card ask-a">
            <div className="row spread small">
              <span>
                <Ico as={PenNib} /> {writing.step && !writing.text ? `${writing.step}…` : writing.text ? 'Writing…' : 'Looking through your world…'}
              </span>
              <button className="ghost small" onClick={() => stopJob(talkKey)}>
                Stop
              </button>
            </div>
            {writing.text ? <Markdown text={writing.text} entities={entities} worldId={world.id} showSecrets /> : <progress />}
          </div>
        </div>
      )}
      <form
        className={`ask-box ${turns.length || writing ? 'asked' : ''}`}
        onSubmit={(e) => {
          e.preventDefault()
          if (key) ask(question)
          // Without a key, Enter opens Claude with the question filled in.
          else if (question.trim()) e.currentTarget.querySelector<HTMLAnchorElement>('a[data-chat="claude"]')?.click()
        }}
      >
        <TextArea
          rows={2}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              e.currentTarget.form?.requestSubmit()
            }
          }}
          placeholder={turns.length ? 'Ask a follow-up…' : 'Ask anything about your world'}
          disabled={!!writing}
          aria-label="Your question"
        />
        <div className="row wrap">
          <button className="primary" disabled={!question.trim() || !!writing || !key} title={key ? 'Uses your Anthropic API key' : 'Add an Anthropic API key in World settings first'}>
            <Ico as={PaperPlaneRight} /> Ask{!turns.length && question.trim() ? ` (about ${dollarRange(firstCost)})` : ''}
          </button>
          {key && !turns.length && question.trim() && <ModelTag model={ASK_MODEL} />}
          <OpenInChat text={whole} onOpened={onOpened} disabled={!question.trim() || !!writing} />
          {turns.length > 0 && !writing && (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                const was = getKept<Conversation>(talkKey) ?? NEW_CONVERSATION
                setTalk(NEW_CONVERSATION)
                toast(`Conversation of ${was.turns.length} question${was.turns.length === 1 ? '' : 's'} cleared.`, () => setTalk(was))
              }}
            >
              New conversation
            </button>
          )}
        </div>
      </form>
      {!key && <p className="muted small">“Open in Claude” and “Open in ChatGPT” are free with your own account there: a new chat opens with your question and the pages most likely to matter. For answers right here, add an Anthropic API key in <Link to={`${worldPath(world.id)}/settings?tab=device`}>World settings › This device</Link>.</p>}
      {copied && (
        <div className="recap-paste">
          <OpenedNote
            opened={copied.opened}
            back="paste the answer here to keep it with its links"
            onCopyAgain={() => void copyNow(whole()).then((ok) => setCopied({ ...copied, opened: { ...copied.opened, copied: ok } }))}
          />
          <TextArea rows={4} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste the answer here" />
          <div className="row">
            <button
              className="primary"
              disabled={!pasted.trim()}
              onClick={() => {
                setTalk((t) => ({ ...t, turns: [...t.turns, { q: copied.q, a: pasted, note: `From ${copied.opened.app === 'chatgpt' ? 'ChatGPT' : copied.opened.app === 'claude' ? 'Claude' : 'a chat you pasted into'}.` }] }))
                setPasted('')
                setCopied(undefined)
                setQuestion('')
              }}
            >
              Show it here
            </button>
            <button className="ghost" onClick={() => setCopied(undefined)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </section>
  )
}

// ---------- Continuity check ----------

interface Issue {
  id: string
  title: string
  text: string
}
interface CheckResult {
  at: number
  scope: string
  issues: Issue[]
  dismissed: string[]
  /** What the GM wrote under each contradiction (issue id → words), for “Fix with Claude”. */
  context?: Record<string, string>
  /** The changes Claude proposed, and what the GM did with each. */
  fixes?: FixRound
}

const NONE = 'No contradictions found.'


/** Splits Claude's list into one problem per bullet: "- **Title**: what's wrong…". */
export function parseIssues(text: string): Issue[] {
  const items: string[] = []
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    if (/^([-*]|\d+[.)])\s+/.test(line)) items.push(line.replace(/^([-*]|\d+[.)])\s+/, ''))
    else if (items.length && line.trim() && !/^#/.test(line)) items[items.length - 1] += `\n${line.trim()}`
  }
  return items.map((raw) => {
    const m = raw.match(/^\*\*(.+?)\*\*[:.\s—–-]*([\s\S]*)$/)
    const title = (m ? m[1] : raw.split(/[.:]/)[0]).replace(/[:.]$/, '').trim()
    const body = (m ? m[2] : raw).trim()
    // The same problem found twice keeps the same id, so a dismissed one stays dismissed.
    let h = 0
    for (const c of title.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) | 0
    return { id: `i${(h >>> 0).toString(36)}`, title, text: body }
  })
}

/** Only Claude's exact "none found" counts as an all-clear: an answer in another shape (an apology, say) is shown as it came. */
function readIssues(text: string): Issue[] {
  const issues = parseIssues(text)
  if (issues.length || !text.trim()) return issues
  return [{ id: 'unlisted', title: 'Claude’s answer (not in the usual list)', text: text.trim() }]
}

const storeKey = (worldId: string) => `codex.continuity.${worldId}`
function loadCheck(worldId: string): CheckResult | undefined {
  try {
    return JSON.parse(localStorage.getItem(storeKey(worldId)) ?? 'null') ?? undefined
  } catch {
    return undefined
  }
}
function saveCheck(worldId: string, r: CheckResult) {
  try {
    // Kept on this device only: it quotes secrets.
    localStorage.setItem(storeKey(worldId), JSON.stringify(r))
  } catch {
    // Storage full or blocked: the result lasts until the page closes.
  }
}

/** A page plus everything it links to, links to it, sits in or holds. */
function neighbours(page: Entity, entities: Entity[]) {
  const ids = new Set([page.id])
  if (page.parentId) ids.add(page.parentId)
  page.relations?.forEach((r) => ids.add(r.to))
  for (const m of page.body.matchAll(/\[\[([^\]|]+)/g)) {
    const e = pageByName(m[1], entities)
    if (e) ids.add(e.id)
  }
  entities.filter((e) => e.parentId === page.id || e.relations?.some((r) => r.to === page.id)).forEach((e) => ids.add(e.id))
  findBacklinks(page, entities).forEach((e) => ids.add(e.id))
  return entities.filter((e) => ids.has(e.id))
}

function Continuity({ world, entities, sessions }: { world: World; entities: Entity[]; sessions: Session[] }) {
  const game = useGameSystem(world)
  const words = useWords()
  const [result, setResult] = useState<CheckResult | undefined>(() => loadCheck(world.id))
  const [scope, setScope] = useState<'all' | 'page'>('all')
  const [pageName, setPageName] = useState('')
  const page = scope === 'page' ? pageByName(pageName, entities) : undefined
  // The newest result, for a change used (or undone) after the screen has moved on.
  const latest = useRef(result)
  useEffect(() => {
    latest.current = result
  })
  const update = (r: CheckResult) => {
    latest.current = r
    setResult(r)
    saveCheck(world.id, r)
  }
  const patch = (fn: (r: CheckResult) => CheckResult) => {
    const r = latest.current ?? loadCheck(world.id)
    if (r) update(fn(r))
  }

  const build = () => {
    const pages = page ? neighbours(page, entities) : entities.filter((e) => !e.template && e.type !== 'table')
    const system = `${inWorldWords(world, "You check a tabletop roleplaying game master's world")} for continuity problems: places where the notes contradict each other.

Look for things like: a character who is dead in one place and active in another; dates, ages or distances that don't add up; someone in two places at once; names spelled two ways for the same thing; relationships described differently on each side; ${words.building ? 'a status' : 'a recap or session note that disagrees with a page; a quest or status'} that doesn't match what happened. Ignore things that are simply unknown or unwritten, deliberate mysteries, and rumours or lies that a page marks as untrue.

Write each problem as one bullet starting with a short bold title, then say what disagrees and where, then suggest a fix, e.g.
- **Brannoc's age**: [[Brannoc Saltash]] says he is 40, but [[The Burning of Saltmere]] has him fighting there 50 years ago. Make him older, or move the battle.

Write the name of every page you mention inside double square brackets exactly as written, so it links. Put the most serious problems first. Write nothing before or after the list. If you find none, write exactly: ${NONE}

${worldHeader(world, game)}
${markupNote(world)}`
    const prompt = page
      ? `Check ${page.name} against the pages around it.\n\n${pages.map((e) => pageText(e, world, entities)).join('\n\n---\n\n')}\n\nThe rest of the world, for reference (read any of it with read_pages if you need to):\n${worldIndex(world, entities)}`
      : `Here is the whole world.\n\n${pages.map((e) => pageText(e, world, entities)).join('\n\n---\n\n')}${sessions.length ? `\n\n---\n\nSessions:\n\n${[...sessions].sort((a, b) => a.number - b.number).map((s) => sessionText(s, world)).join('\n\n---\n\n')}` : ''}`
    return {
      system,
      prompt,
      tools: page ? worldTools(world, entities, sessions) : undefined,
      describe: describeStep,
      // Reading the whole world for contradictions is a big job: the most capable model.
      model: MODEL,
      maxTokens: 32000,
      expectOut: 4000,
    }
  }

  const shown = result?.issues.filter((i) => !result.dismissed.includes(i.id)) ?? []
  const context = result?.context ?? {}
  const fixes = result?.fixes

  /** "Fix with Claude": every contradiction still listed, numbered as on the full list, with the GM's context. */
  const buildFix = () => {
    const all = result?.issues ?? []
    const listed = all.map((i, n) => ({ i, n: n + 1 })).filter(({ i }) => shown.includes(i))
    const named = namedIn(
      listed.flatMap(({ i }) => [i.text, context[i.id] ?? '']),
      entities,
      sessions,
    )
    const system = `${inWorldWords(world, `You fix continuity problems in a tabletop roleplaying game master's world notes. A check found the contradictions below, and under some of them the GM wrote context of their own. The GM's context is the final word on what is true in their world: follow it over anything the notes say and over the fix the check suggested. Where the GM wrote nothing, fix it the way the check suggested, if the notes make clear which side is right.

Propose exact changes to named parts of named pages, and only when a session's own recap or notes are what's wrong, to that session as well. The GM looks over each change before anything is saved, and may edit it. Read any page you need with read_pages before changing it, and copy the wording you replace exactly as it is written.

${fixInstructions()}`)}

${worldHeader(world, game)}
${markupNote(world)}`
    const prompt = `The contradictions:

${listed.map(({ i, n }) => `${n}. **${i.title}**: ${i.text}${context[i.id]?.trim() ? `\n   ${inWorldWords(world, "The GM's context")}: ${context[i.id].trim().replace(/\s*\n\s*/g, ' ')}` : ''}`).join('\n\n')}

The pages they name, in full:

${named.pages.map((e) => pageText(e, world, entities)).join('\n\n---\n\n') || '(none named)'}${named.sessions.length ? `\n\nThe sessions they name:\n\n${named.sessions.map((s) => sessionText(s, world)).join('\n\n---\n\n')}` : ''}

Every page in the world (read any of it with read_pages):
${worldIndex(world, entities)}${sessions.length ? `\n\nSessions played:\n${sessionIndex(sessions)}` : ''}`
    return { system, prompt, tools: worldTools(world, entities, sessions), describe: describeStep, model: MODEL, maxTokens: 16000, expectOut: 3000 }
  }

  /** Uses one change: worked out again against the page as it is now, saved, with Undo. */
  const applyFix = async (a: Amendment, replace: string) => {
    const t = targetOf(a, entities, sessions)
    const fresh: Target | undefined =
      t?.kind === 'page'
        ? await db.entities.get(t.page.id).then((page) => page && { kind: 'page' as const, page })
        : t && (await db.sessions.get(t.session.id).then((session) => session && { kind: 'session' as const, session }))
    if (!fresh) return toast('That page isn’t there any more.')
    const c = changeOf(a, fresh, replace, entities)
    if (!c.ok) return toast(c.why)
    let undoWrite: () => Promise<unknown>
    if (fresh.kind === 'page') {
      const before = fresh.page
      await saveEntity({ ...(c.next as Entity), updatedAt: Date.now() })
      undoWrite = () => saveEntity({ ...before, updatedAt: Date.now() })
    } else {
      // Only the box that changed, so nothing else on the session is written over.
      const before = fresh.session
      const next = c.next as Session
      const key = (['recap', 'happened', 'notes'] as const).find((k) => next[k] !== before[k])
      if (key) await db.sessions.update(before.id, { [key]: next[key] } as Partial<Pick<Session, 'recap' | 'happened' | 'notes'>>)
      undoWrite = async () => (key ? db.sessions.update(before.id, { [key]: before[key] } as Partial<Pick<Session, 'recap' | 'happened' | 'notes'>>) : undefined)
    }
    let closed = false
    patch((r) => {
      const amendments = (r.fixes?.amendments ?? []).map((x) => (x.id === a.id ? { ...x, replace, state: 'used' as const } : x))
      closed = issueSettled(amendments, a.issue) && !r.dismissed.includes(a.issue)
      return { ...r, fixes: r.fixes && { ...r.fixes, amendments }, dismissed: closed ? [...r.dismissed, a.issue] : r.dismissed }
    })
    const name = fresh.kind === 'page' ? fresh.page.name : `Session ${fresh.session.number}`
    toast(`${name}: ${PART_WORDS[a.part].toLowerCase()} changed${closed ? ', and that contradiction is done' : ''}.`, async () => {
      await undoWrite()
      patch((r) => ({
        ...r,
        fixes: r.fixes && { ...r.fixes, amendments: r.fixes.amendments.map((x) => (x.id === a.id ? { ...x, state: undefined } : x)) },
        dismissed: closed ? r.dismissed.filter((d) => d !== a.issue) : r.dismissed,
      }))
    })
  }
  const skipFix = (a: Amendment, state?: 'skipped') =>
    patch((r) => {
      const amendments = (r.fixes?.amendments ?? []).map((x) => (x.id === a.id ? { ...x, state } : x))
      // Everything for it decided, something used: that contradiction is done.
      const closed = !!state && issueSettled(amendments, a.issue) && !r.dismissed.includes(a.issue)
      return { ...r, fixes: r.fixes && { ...r.fixes, amendments }, dismissed: closed ? [...r.dismissed, a.issue] : r.dismissed }
    })
  const editFix = (a: Amendment, replace: string) =>
    patch((r) => ({ ...r, fixes: r.fixes && { ...r.fixes, amendments: r.fixes.amendments.map((x) => (x.id === a.id ? { ...x, replace } : x)) } }))

  /** Contradictions whose session changes the GM asked to see before the pages were done. */
  const [askedEarly, setAskedEarly] = useState<string[]>([])
  /** How a change is shown: the passage alone, or the whole text before and after (a choice of this device). */
  const [look, setLook] = useState<'passage' | 'whole'>(() => (localStorage.getItem('atlas.fixLook') === 'whole' ? 'whole' : 'passage'))
  const pickLook = (l: 'passage' | 'whole') => {
    setLook(l)
    try {
      localStorage.setItem('atlas.fixLook', l)
    } catch {
      // Storage blocked: the choice lasts until the page closes.
    }
  }
  const contextKey = shown.map((i) => `${i.id}:${(context[i.id] ?? '').length}`).join()
  return (
    <section className="continuity">
      <p className="muted small">
        Claude reads {scope === 'all' ? (words.building ? 'every page' : 'every page and session') : 'one page and every page around it'} and lists where your notes disagree with each other, with a suggested fix. <Help topic="continuity" />
      </p>
      <ClaudeJob
        worldId={world.id}
        jobId={`continuity:${world.id}`}
        jobTitle="A check for contradictions"
        label="Check now"
        build={build}
        disabled={scope === 'page' && !page}
        priceKey={`${scope}:${page?.id ?? ''}:${entities.length}`}
        progress={checkProgress}
        extra={
          <>
            <select value={scope} onChange={(e) => setScope(e.target.value as 'all' | 'page')} aria-label="What to check">
              <option value="all">The whole world</option>
              <option value="page">One page and its neighbours</option>
            </select>
            {scope === 'page' && (
              <>
                <input list="continuity-pages" value={pageName} onChange={(e) => setPageName(e.target.value)} placeholder="Which page?" aria-label="Page to check" />
                <datalist id="continuity-pages">
                  {entities.map((e) => (
                    <option key={e.id} value={e.name} />
                  ))}
                </datalist>
              </>
            )}
          </>
        }
        onResult={(text) => {
          const issues = text.includes(NONE) ? [] : readIssues(text)
          // What the GM wrote under a contradiction found again stays with it.
          const was = latest.current?.context ?? {}
          const kept = Object.fromEntries(issues.filter((i) => was[i.id]?.trim()).map((i) => [i.id, was[i.id]]))
          update({
            at: Date.now(),
            scope: page ? page.name : 'The whole world',
            issues,
            dismissed: latest.current?.dismissed ?? [],
            context: kept,
          })
        }}
      />
      {result && (
        <div className="continuity-results">
          <h3>
            {result.scope}, checked {new Date(result.at).toLocaleDateString()}
          </h3>
          {fixes && fixes.amendments.length > 0 && shown.length > 0 && (
            <div className="segmented small fix-look" role="group" aria-label="How changes are shown">
              <button className={look === 'passage' ? 'on' : ''} aria-pressed={look === 'passage'} onClick={() => pickLook('passage')}>
                Just the change
              </button>
              <button className={look === 'whole' ? 'on' : ''} aria-pressed={look === 'whole'} onClick={() => pickLook('whole')}>
                Whole text
              </button>
            </div>
          )}
          {shown.length === 0 ? (
            <p className="muted">
              <Ico as={Check} /> {result.issues.length ? 'You’ve dealt with everything it found.' : 'No contradictions found.'}
            </p>
          ) : (
            shown.map((i) => {
              const { pages: forPages, sessions: forSessions, pagesDone } = pagesFirst(fixes?.amendments ?? [], i.id)
              const sessionsOpen = forSessions.length > 0 && (pagesDone || askedEarly.includes(i.id))
              const card = (a: Amendment) => <FixCard key={a.id} a={a} look={look} world={world} entities={entities} sessions={sessions} words={words} onUse={applyFix} onSkip={skipFix} onEdit={editFix} />
              return (
                <div key={i.id} className="card continuity-issue">
                  <div className="row spread">
                    <strong>
                      <Ico as={Sparkle} /> {i.title}
                    </strong>
                    <button className="ghost small" title="Fixed, or not a problem: hide it" onClick={() => update({ ...result, dismissed: [...result.dismissed, i.id] })}>
                      <Ico as={X} /> Done
                    </button>
                  </div>
                  <Markdown text={i.text} entities={entities} worldId={world.id} showSecrets />
                  <TextArea
                    box="continuity-context"
                    rows={2}
                    value={context[i.id] ?? ''}
                    onChange={(e) => patch((r) => ({ ...r, context: { ...(r.context ?? {}), [i.id]: e.target.value } }))}
                    placeholder="Anything Claude should know? Which version is right, what really happened…"
                    aria-label={`Your context for “${i.title}”`}
                  />
                  {fixes?.notes[i.id] && (
                    <div className="continuity-note small">
                      <Ico as={ChatCircleText} /> <Markdown text={fixes.notes[i.id]} entities={entities} worldId={world.id} showSecrets />
                    </div>
                  )}
                  {forPages.map(card)}
                  {forSessions.length > 0 && !sessionsOpen && (
                    <p className="continuity-sessions muted small">
                      Claude also suggests {forSessions.length === 1 ? 'a change' : `${forSessions.length} changes`} to the session notes. You’ll be asked about {forSessions.length === 1 ? 'it' : 'them'} once the pages are done.{' '}
                      <button className="link small" onClick={() => setAskedEarly((x) => [...x, i.id])}>
                        Show {forSessions.length === 1 ? 'it' : 'them'} now
                      </button>
                    </p>
                  )}
                  {sessionsOpen && (
                    <div className="continuity-sessions">
                      {forSessions.some((a) => !a.state) && (
                        <div className="row spread small">
                          <strong>{forPages.length ? 'Also change the session notes to match?' : 'Change the session notes?'}</strong>
                          <button className="ghost small" onClick={() => forSessions.filter((a) => !a.state).forEach((a) => skipFix(a, 'skipped'))}>
                            No, leave the sessions
                          </button>
                        </div>
                      )}
                      {forSessions.map(card)}
                    </div>
                  )}
                </div>
              )
            })
          )}
          {result.dismissed.length > 0 && (
            <button className="link small" onClick={() => update({ ...result, dismissed: [] })}>
              Show the {result.dismissed.length} you hid
            </button>
          )}
          {shown.length > 0 && (
            <div className="continuity-fix">
              <h3>
                Fix with Claude <Help topic="continuityFix" />
              </h3>
              <p className="muted small">
                Claude reads the {shown.length === 1 ? 'contradiction' : `${shown.length} contradictions`} above, with what you wrote under {shown.length === 1 ? 'it' : 'them'}, and proposes changes to the pages. Nothing is saved until you use a change.
              </p>
              <ClaudeJob
                worldId={world.id}
                jobId={`continuity-fix:${world.id}`}
                jobTitle="Fixes for contradictions"
                label={fixes ? 'Ask again' : 'Fix with Claude'}
                build={buildFix}
                priceKey={`${result.at}:${contextKey}:${entities.length}`}
                progress={fixProgress}
                onResult={(text) => {
                  const r = latest.current
                  if (!r) return
                  const round = readFixes(text, r.issues.map((i) => i.id))
                  update({ ...r, fixes: round })
                }}
              />
              {fixes?.unread && (
                <div className="card">
                  <p className="small muted">Claude’s answer wasn’t in the usual shape, so here it is as it came:</p>
                  <Markdown text={fixes.unread} entities={entities} worldId={world.id} showSecrets />
                </div>
              )}
              {fixes && !fixes.unread && !fixes.amendments.length && !Object.keys(fixes.notes).length && <p className="muted small">Claude proposed no changes.</p>}
            </div>
          )}
        </div>
      )}
    </section>
  )
}

/** “Whole text”: the part as it reads now and as it would read, side by side, the change marked in each. */
function WholeText({ a, before, after }: { a: Amendment; before: Target; after: Target }) {
  const d = differ(wholeOf(a, before), wholeOf(a, after))
  // A long text opens scrolled to the change, in both boxes.
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    for (const p of box.current?.querySelectorAll<HTMLElement>('p') ?? []) {
      const mark = p.querySelector<HTMLElement>('del, ins')
      if (mark) p.scrollTop = Math.max(0, mark.offsetTop - 48)
    }
  }, [d.head.length])
  return (
    <div className="fix-whole" ref={box}>
      <div>
        <span className="muted small">Now</span>
        <p>
          {d.head}
          <del>{d.was}</del>
          {d.tail}
        </p>
      </div>
      <div>
        <span className="muted small">With the change</span>
        <p>
          {d.head}
          <ins>{d.now}</ins>
          {d.tail}
        </p>
      </div>
    </div>
  )
}

/** One change Claude proposes: the words it replaces, the new words to edit, and Use this or Skip. */
function FixCard({
  a,
  look,
  world,
  entities,
  sessions,
  words,
  onUse,
  onSkip,
  onEdit,
}: {
  a: Amendment
  look: 'passage' | 'whole'
  world: World
  entities: Entity[]
  sessions: Session[]
  words: Words
  onUse: (a: Amendment, replace: string) => Promise<unknown>
  onSkip: (a: Amendment, state?: 'skipped') => void
  onEdit: (a: Amendment, replace: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const target = targetOf(a, entities, sessions)
  const change = target ? changeOf(a, target, a.replace, entities) : ({ ok: false, why: `There’s no ${a.session !== undefined ? `session ${a.session}` : `page called “${a.page}”`}.` } as const)
  const name = target?.kind === 'page' ? target.page.name : target ? `Session ${target.session.number}: ${target.session.title}` : (a.page ?? `Session ${a.session}`)
  const to = target?.kind === 'page' ? pagePath(world.id, target.page.id) : target ? `${worldPath(world.id)}/s/${target.session.id}` : undefined
  const part = a.part === 'detail' ? `Detail “${a.detail}”` : PART_WORDS[a.part]
  if (a.state)
    return (
      <div className="continuity-amend done small">
        <span>
          {a.state === 'used' ? <Ico as={Check} /> : null} {name}, {part.toLowerCase()}: {a.state === 'used' ? 'changed' : 'skipped'}
        </span>
        {a.state === 'skipped' && (
          <button className="link small" onClick={() => onSkip(a)}>
            Bring it back
          </button>
        )}
      </div>
    )
  const readers = change.ok ? change.readers : undefined
  return (
    <div className="continuity-amend">
      <div className="row spread small">
        <span>
          {to ? <Link to={to}>{name}</Link> : name} · {part}
        </span>
        {readers && (
          <span className={`readers-chip${readers === 'gm' ? '' : ' warn'}`}>
            {readers === 'gm' ? words.hidden : readers === 'some' ? `Only some ${words.them} see this part` : words.shown}
          </span>
        )}
      </div>
      {change.ok ? (
        <>
          {look === 'whole' && target ? (
            <WholeText a={a} before={target} after={{ ...target, [target.kind]: change.next } as Target} />
          ) : change.old ? (
            <del className="continuity-old">{change.old}</del>
          ) : (
            <p className="muted small">{a.part === 'detail' ? 'A new detail.' : 'Added at the end.'}</p>
          )}
          {a.part === 'status' ? (
            <select value={a.replace.trim().toLowerCase()} onChange={(e) => onEdit(a, e.target.value)} aria-label="Alive or dead">
              {Object.entries(LIFE_STATUS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          ) : (
            <TextArea box="continuity-new" rows={Math.min(8, Math.max(2, Math.ceil(a.replace.length / 90)))} value={a.replace} onChange={(e) => onEdit(a, e.target.value)} aria-label="The new wording" />
          )}
        </>
      ) : (
        <p className="error small">{change.why}</p>
      )}
      {a.why && <p className="muted small">{a.why}</p>}
      <div className="row">
        {change.ok && (
          <button
            className="primary small"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              void onUse(a, a.replace).finally(() => setBusy(false))
            }}
          >
            <Ico as={Check} /> Use this
          </button>
        )}
        <button className="ghost small" onClick={() => onSkip(a, 'skipped')}>
          Skip
        </button>
      </div>
    </div>
  )
}

/** Hidden while the world's AI tools are (World settings › Hide AI tools). */
export const AskWorld = withoutAi(AskWorldWithAi)
