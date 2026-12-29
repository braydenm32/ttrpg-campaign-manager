import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Flashlight } from '@phosphor-icons/react'
import { db, type Entity, type Session } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { formatTime } from '../recorder'
import { notesFromPlay, partyOf } from '../sessions'
import { presentCharacters } from '../attendance'
import { stripSecrets } from '../Markdown'
import { speakerName } from './transcript'
import { hooksOf, saveHooks, sessionsSince } from '../wants'
import { toast } from '../undo'

/**
 * Spotlight: who got time at the table. Worked out on this device from the transcripts (how long
 * each speaker talked, when the transcript tells speakers apart) and from how often each character
 * comes up. No AI and nothing sent anywhere.
 */

interface Bar {
  name: string
  value: number
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Every name a character might be called by: full name, first name and nicknames. */
function callNames(e: Entity) {
  const first = e.name.replace(/^(the|sir|lady|lord|brother|sister)\s+/i, '').split(/\s+/)[0]
  return [...new Set([e.name, first, ...(e.aliases ?? [])].filter((n) => n.length >= 3))]
}

export function spotlight(sessions: Session[], party: Entity[]) {
  const talk = new Map<string, number>()
  let transcribed = 0
  const said: string[] = []
  for (const s of sessions)
    for (const r of s.recordings) {
      const t = r.transcript
      if (!t || t.pending) continue
      transcribed++
      for (const l of t.lines) {
        said.push(l.text)
        const who = speakerName(t, l.speaker)
        if (who) talk.set(who, (talk.get(who) ?? 0) + Math.max(0, l.end - l.start))
      }
    }
  // Without a transcript, what the GM wrote about the session is the next best thing.
  const text = transcribed ? said.join('\n') : sessions.map((s) => `${stripSecrets(s.recap)}\n${notesFromPlay(s)}`).join('\n')
  const mentions: Bar[] = party.map((e) => {
    // Not \b: it only knows plain English letters, so "Zoë" or "Élodie" would never count.
    const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${callNames(e).map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'giu')
    return { name: e.name, value: text.match(re)?.length ?? 0 }
  })
  return {
    transcribed,
    talk: [...talk].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    mentions: mentions.sort((a, b) => b.value - a.value),
    fromNotes: !transcribed,
  }
}

function Bars({ bars, format }: { bars: Bar[]; format: (v: number) => string }) {
  const total = bars.reduce((n, b) => n + b.value, 0) || 1
  const top = Math.max(...bars.map((b) => b.value), 1)
  return (
    <ul className="spotlight-bars">
      {bars.map((b) => (
        <li key={b.name}>
          <span className="spotlight-name">{b.name}</span>
          <span className="spotlight-track">
            <span className="spotlight-fill" style={{ width: `${(b.value / top) * 100}%` }} />
          </span>
          <span className="spotlight-value small">
            {format(b.value)} · {Math.round((b.value / total) * 100)}%
          </span>
        </li>
      ))}
    </ul>
  )
}

export function SpotlightPanel({ session, entities }: { session: Session; entities: Entity[] }) {
  const [scope, setScope] = useState<'session' | 'campaign'>('session')
  const campaign = useLiveQuery(() => db.sessions.where({ worldId: session.worldId }).filter((s) => s.campaignId === session.campaignId).toArray(), [session.worldId, session.campaignId])
  const sessions = useMemo(() => (scope === 'session' ? [session] : (campaign ?? [])), [scope, session, campaign])
  // For one session, the characters who were there (an absent one didn't miss the spotlight).
  const party = useMemo(
    () => (scope === 'session' && session.present ? presentCharacters(session, entities) : partyOf(entities, session.campaignId)),
    [entities, session, scope],
  )
  const away = scope === 'session' && session.present ? partyOf(entities, session.campaignId, { activeOnly: true }).filter((p) => !session.present!.includes(p.id)) : []
  // Reading every transcript of a campaign is slow, so only when something it uses changes.
  const stats = useMemo(() => spotlight(sessions, party), [sessions, party])
  const hasAnything = stats.transcribed > 0 || sessions.some((s) => s.recap.trim() || notesFromPlay(s).trim())
  // The party's open wants and hooks (src/wants.ts), the longest waiting first.
  const world = useLiveQuery(() => db.worlds.get(session.worldId), [session.worldId])
  const everyone = useMemo(() => partyOf(entities, session.campaignId, { activeOnly: true }), [entities, session.campaignId])
  const open = everyone
    .flatMap((pc) => hooksOf(pc, world).filter((h) => !h.done).map((h) => ({ pc, h, waited: sessionsSince(h, campaign ?? [], session.campaignId) })))
    .sort((a, b) => b.waited - a.waited)
  if (!everyone.length || (!(party.length && hasAnything) && !open.length)) return null
  const counted = stats.mentions.filter((m) => m.value > 0)
  const avg = stats.mentions.reduce((n, m) => n + m.value, 0) / Math.max(1, stats.mentions.length)
  const quiet = stats.mentions.length >= 3 && avg > 3 ? stats.mentions.filter((m) => m.value < avg * 0.5) : []
  return (
    <section className="card spotlight">
      <div className="row spread">
        <h2>
          <Ico as={Flashlight} /> Spotlight <Help topic="spotlight" />
        </h2>
        <div className="segmented small">
          <button className={scope === 'session' ? 'on' : ''} aria-pressed={scope === 'session'} onClick={() => setScope('session')}>
            This session
          </button>
          <button className={scope === 'campaign' ? 'on' : ''} aria-pressed={scope === 'campaign'} onClick={() => setScope('campaign')}>
            Whole campaign
          </button>
        </div>
      </div>
      {party.length > 0 && hasAnything && stats.talk.length > 0 && (
        <>
          <h3 className="small">Who talked</h3>
          <Bars bars={stats.talk} format={formatTime} />
        </>
      )}
      {party.length > 0 && hasAnything && (
        <>
          <h3 className="small">How often each character came up {stats.fromNotes ? '(in your recap and the notes from play)' : '(in the transcript)'}</h3>
          {counted.length ? <Bars bars={stats.mentions} format={(v) => `${v}×`} /> : <p className="muted small">None of the party’s names came up yet.</p>}
          {away.length > 0 && <p className="muted small">Not at the table: {away.map((p) => p.name).join(', ')}.</p>}
          {quiet.length > 0 && (
            <p className="small">
              <b>{quiet.map((q) => q.name).join(' and ')}</b> got less of the spotlight. Maybe give {quiet.length > 1 ? 'them' : 'them a'} scene{quiet.length > 1 ? 's' : ''} next time: a clue from their past, an NPC who wants something from them.
            </p>
          )}
        </>
      )}
      {open.length > 0 && (
        <>
          <h3 className="small">
            Wants and hooks still open <Help topic="wants" />
          </h3>
          <ul className="wants-list spotlight-wants">
            {open.slice(0, 12).map(({ pc, h, waited }) => (
              <li key={h.id}>
                <span className="wants-text">
                  <b>{pc.name.split(/\s+/)[0]}</b>: {h.text}
                  {/* “Came up lately” only once the GM said it came up; a want no session has passed since says nothing. */}
                  {(waited > 0 || !!h.touched) && (
                    <span className="muted small"> · {waited === 0 ? 'came up lately' : waited === 1 ? 'untouched for 1 session' : `untouched for ${waited} sessions`}</span>
                  )}
                </span>
                <button
                  className="small"
                  title="It came up at the table: start counting again from now"
                  onClick={async () => {
                    const list = hooksOf(pc, world)
                    await saveHooks(pc, list.map((x) => (x.id === h.id ? { ...x, touched: Date.now() } : x)))
                    toast(`Marked “${h.text}” as having come up.`)
                  }}
                >
                  Came up
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
