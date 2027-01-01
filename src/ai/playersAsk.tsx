import { useEffect, useState } from 'react'
import { Archive, PaperPlaneRight } from '@phosphor-icons/react'
import type { Entity, World } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { Markdown } from '../Markdown'
import { TextArea } from '../stretch'
import { useAuthSession } from '../cloud/auth'
import { cloudErrorMessage, supabase, SUPABASE_URL } from '../cloud/client'
import { aiHidden } from './hidden'
import { useKept } from './kept'
import { useBuilding } from '../building'
import { MODELS, type ClaudeModel } from './claude'
import { errorText } from '../errorWords'
import { ReportButton } from '../report'
import { takeBack } from './agreed'
import { ArchivistQuestions, mayAsk, useArchivistAnswer } from './archivistAsk'

/**
 * Players ask the Archivist (supabase/functions/ask-archivist, 20261214000000_players_archivist.sql).
 * A player's question goes to the server, which works out what that player may see by asking for it
 * AS THEM (member_world, the same copy their app gets), so an answer can only come from what they could
 * already read. Claude answers on the GM's own key, the one saved to their account, up to the monthly
 * cap the GM sets here. `World.playersAsk` only tells players' apps to show the box; the server's switch
 * (archivist_settings.open) is what counts.
 */

interface Settings {
  open: boolean
  model: ClaudeModel
  monthly_cap: number
  daily_per_player: number
}
const START: Settings = { open: false, model: 'claude-sonnet-5-5', monthly_cap: 5, daily_per_player: 20 }
/** What a server without archivist_models takes (20261231206000_newest_claudes.sql brings the newer ones). */
const BEFORE: ClaudeModel[] = ['claude-sonnet-5-5', 'claude-opus-5-5']
const MODEL_FOR: Record<ClaudeModel, string> = {
  'claude-sonnet-5-6': 'quick, half the price of Opus',
  'claude-haiku-5-5': 'the cheapest, simpler answers',
  'claude-opus-5-6': 'most capable',
  'claude-sonnet-5-5': 'quick, about half the price',
  'claude-opus-5-5': 'most capable',
}

interface Month {
  spent: number
  questions: number
}

/** World settings › "Players ask the Archivist": the owner's switch, cap and daily share, and this month's spend. */
export function PlayersAskSettings({ world, update }: { world: World; update: (changes: Partial<World>) => unknown }) {
  const building = useBuilding(world)
  const { user } = useAuthSession()
  const synced = !!world.cloud?.enabled && !world.shared
  const [settings, setSettings] = useState<Settings>()
  /** The Claudes the server takes, in the order the list shows them. */
  const [models, setModels] = useState(BEFORE)
  const [month, setMonth] = useState<Month>()
  const [hasKey, setHasKey] = useState<boolean>()
  const [status, setStatus] = useState('')
  /** The settings couldn't be read (the server change isn't in yet, say): no form, just this. */
  const [error, setError] = useState('')
  /** A change that didn't save: said under the form, which stays as the server has it. */
  const [saveError, setSaveError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    if (!synced || !user) return
    let live = true
    ;(async () => {
      const [s, m, k, c] = await Promise.all([
        supabase.from('archivist_settings').select('open, model, monthly_cap, daily_per_player').eq('world_id', world.id).maybeSingle(),
        supabase.rpc('archivist_month', { wid: world.id }),
        supabase.from('ai_keys').select('anthropic_key').eq('user_id', user.id).maybeSingle(),
        supabase.rpc('archivist_models'),
      ])
      if (!live) return
      // Before the server change is in, the table isn't there: say so rather than offer a switch that can't work.
      if (s.error) return setError(cloudErrorMessage(s.error, { reader: 'gm', doing: 'opening' }))
      const taken = Array.isArray(c.data) ? (c.data as string[]).filter((x): x is ClaudeModel => x in MODELS) : []
      const offered = taken.length ? taken : BEFORE
      const start = { ...START, model: offered[0] }
      const now = s.data ? { ...start, ...s.data, monthly_cap: Number(s.data.monthly_cap), model: s.data.model in MODELS ? (s.data.model as ClaudeModel) : start.model } : start
      // A world set to an earlier Claude keeps it, and sees it in the list, until its GM picks another.
      setModels(offered.includes(now.model) ? offered : [...offered, now.model])
      setSettings(now)
      if (m.data) setMonth({ spent: Number(m.data.spent) || 0, questions: Number(m.data.questions) || 0 })
      setHasKey(!!k.data?.anthropic_key?.trim())
      // The mark players' apps go by follows the server's switch, in case saving one of them failed before.
      if (!!world.playersAsk !== now.open) update({ playersAsk: now.open || undefined })
    })()
    return () => {
      live = false
    }
    // world.playersAsk is left out on purpose: this runs when the section opens, not on every change of the mark.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [synced, user, world.id, reload])

  const save = async (next: Settings) => {
    setSettings(next)
    setStatus('Saving…')
    setSaveError('')
    const { error } = await supabase.from('archivist_settings').upsert({ world_id: world.id, ...next })
    if (error) {
      setStatus('')
      setSaveError(`${cloudErrorMessage(error, { reader: 'gm' })} Showing what’s saved.`)
      // Back to what the server has, rather than to what this form had before (another change may have saved meanwhile).
      return setReload((n) => n + 1)
    }
    // Players' apps show the box from this; the server checks the real switch on every question.
    if (!!world.playersAsk !== next.open) await update({ playersAsk: next.open || undefined })
    setStatus('Saved.')
  }

  return (
    <section id="settings-players-ask">
      <h2>
        <Ico as={Archive} /> Players ask the Archivist <Help topic="playersAsk" />
      </h2>
      {!synced ? (
        <p className="muted small">Turn on cloud sync and invite {building ? 'people' : 'players'} first (World settings › {building ? 'Readers and sharing' : 'Players and sharing'}): {building ? 'they' : 'players'} ask from their Common Room.</p>
      ) : !user ? (
        <p className="muted small">Sign in to set this up.</p>
      ) : error ? (
        <p className="error small" role="alert">{error}</p>
      ) : !settings ? (
        <p className="muted small">Loading…</p>
      ) : (
        <>
          <p className="muted small">
            Players who are 18 or over can ask the Archivist about the world in their Common Room. It answers only from what each player can already see (never your secrets), on the Claude key saved to your account, so you pay, up to the limit you set here.
          </p>
          {hasKey === false && (
            <p className="note small">
              First save your Anthropic key to your account: in World settings › This device › AI tools, add the key and tick “Save my keys to my account”. Until then players are told the Archivist can’t answer yet.
            </p>
          )}
          <div className="form">
            <label className="check">
              <input type="checkbox" checked={settings.open} onChange={(e) => save({ ...settings, open: e.target.checked })} />
              <span>Let players ask the Archivist</span>
            </label>
            <label>
              Most it may spend a month (US dollars)
              <input
                type="number"
                min={0}
                max={500}
                step={1}
                inputMode="decimal"
                value={settings.monthly_cap}
                onChange={(e) => setSettings({ ...settings, monthly_cap: Number(e.target.value) })}
                onBlur={(e) => {
                  const v = Math.min(500, Math.max(0, Math.round(Number(e.target.value) * 100) / 100 || 0))
                  save({ ...settings, monthly_cap: v })
                }}
              />
              <span className="muted small">A question usually costs one to five US cents. While it’s answered, each one sets aside the most it could cost (up to a dollar or so in a big world), so the last few cents of a month may go unused.</span>
            </label>
            <label>
              Questions each player may ask a day
              <input
                type="number"
                min={1}
                max={500}
                step={1}
                value={settings.daily_per_player}
                onChange={(e) => setSettings({ ...settings, daily_per_player: Number(e.target.value) })}
                onBlur={(e) => save({ ...settings, daily_per_player: Math.min(500, Math.max(1, Math.round(Number(e.target.value)) || 1)) })}
              />
            </label>
            <label>
              Which Claude
              <select value={settings.model} onChange={(e) => save({ ...settings, model: e.target.value as ClaudeModel })}>
                {models.map((id) => (
                  <option key={id} value={id}>
                    {MODELS[id].name} ({models === BEFORE || BEFORE.indexOf(id) < 0 ? MODEL_FOR[id] : 'an earlier one'})
                  </option>
                ))}
              </select>
            </label>
          </div>
          {saveError && <p className="error small" role="alert">{saveError}</p>}
          <p className="muted small">
            {month ? `This month: ${month.questions} question${month.questions === 1 ? '' : 's'}, about US$${month.spent.toFixed(2)} of US$${settings.monthly_cap.toFixed(2)}.` : ''} {status}
          </p>
        </>
      )}
    </section>
  )
}

interface Turn {
  q: string
  a: string
  note?: string
}

/** The Common Room's "Ask the Archivist" card, for a player in a world whose GM switched it on. */
export function AskArchivistCard({ world, memberOf, entities }: { world: World; memberOf?: string; entities: Entity[] }) {
  if (aiHidden(world) || !world.playersAsk) return null
  return (
    <section className="card room-card" id="archivist">
      <h3 className="room-card-title">
        <Ico as={Archive} /> Ask the Archivist <Help topic="playersAsk" />
      </h3>
      {memberOf ? (
        <AskedFirst world={world} memberOf={memberOf} entities={entities} />
      ) : (
        <p className="muted small">Players who are 18 or over ask the Archivist about the world here. It answers from what each of them can see, on your Claude key.</p>
      )}
    </section>
  )
}

/** Down to the box for a question to the GM, on the same part of the Journal, ready to type in. */
function toQuestions() {
  const box = document.getElementById('questions')
  box?.scrollIntoView({ block: 'center' })
  box?.querySelector('textarea')?.focus({ preventScroll: true })
}

/** The box to ask in, once this player has said they are 18 or over and that sending is OK (archivistAsk.tsx); until then, the way to answer. */
function AskedFirst({ world, memberOf, entities }: { world: World; memberOf: string; entities: Entity[] }) {
  const { user, loading } = useAuthSession()
  const who = user?.id ?? 'nobody'
  const answer = useArchivistAnswer(who)
  const [asking, setAsking] = useState(false)
  /** The box was closed, or sending wasn't OK: said until the player leaves, never kept. */
  const [closed, setClosed] = useState(false)
  if (loading) return <p className="muted small">Loading…</p>
  if (!user) return <p className="muted small">Sign in to ask the Archivist.</p>
  if (answer === 'yes') return <AskBox world={world} memberOf={memberOf} entities={entities} />
  const askGm = (
    <button type="button" onClick={toQuestions}>
      Ask your GM
    </button>
  )
  return (
    <div className="players-ask">
      {answer === 'under18' ? (
        <>
          <p className="small" role="status">
            The Archivist stays off for you on this device. It’s an AI, and it’s only for people 18 and over. Your GM can still answer your questions, and knows this world better than any AI does.
          </p>
          <div className="row wrap">
            {askGm}
            <button type="button" className="ghost small" onClick={() => setAsking(true)}>
              Answer that question again
            </button>
          </div>
        </>
      ) : closed ? (
        <>
          <p className="small" role="status">
            The Archivist stays off on this device, and nothing was sent. It opens once you’ve said that you’re 18 or over and that sending your questions is OK. Your GM can still answer your questions.
          </p>
          <div className="row wrap">
            {askGm}
            <button type="button" className="ghost small" onClick={() => setAsking(true)}>
              Open the Archivist
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="muted small">Ask an AI about anything your group has been shown: people, places, what happened last time. It’s for people 18 and over, and it asks two questions before it opens.</p>
          <div className="row">
            <button type="button" onClick={() => setAsking(true)}>
              <Ico as={Archive} /> Open the Archivist
            </button>
          </div>
        </>
      )}
      {asking && (
        <ArchivistQuestions
          who={who}
          onDone={(how) => {
            setAsking(false)
            setClosed(how === 'closed')
          }}
        />
      )}
    </div>
  )
}

function AskBox({ world, memberOf, entities }: { world: World; memberOf: string; entities: Entity[] }) {
  // Kept per person, so someone else signing in on this tab never sees (or sends back) these answers.
  const { user } = useAuthSession()
  const key = `players-ask:${memberOf}:${user?.id ?? 'nobody'}`
  const [turns, setTurns] = useKept<Turn[]>(key, [])
  const [question, setQuestion] = useKept(`${key}:draft`, '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const ask = async () => {
    const q = question.trim()
    if (!q || busy) return
    setBusy(true)
    setError('')
    try {
      const { data } = await supabase.auth.getSession()
      const access = data.session?.access_token
      if (!access) throw new Error('Sign in to ask the Archivist.')
      // The box only shows after both answers; asked again here, for whoever is signed in at this moment.
      if (!mayAsk(data.session!.user.id)) throw new Error('Nothing was sent: the Archivist has to be opened on this device first.')
      const res = await fetch(`${SUPABASE_URL}/functions/v1/ask-archivist`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ world: memberOf, question: q, history: turns.slice(-6).map(({ q, a }) => ({ q, a })) }),
      })
      const body = (await res.json().catch(() => ({}))) as { answer?: string; left?: number | null; warning?: string; error?: string }
      if (!res.ok || typeof body.answer !== 'string') throw new Error(body.error || 'The Archivist couldn’t answer just now. Try again in a minute.')
      const note = [body.warning, typeof body.left === 'number' ? `${body.left} question${body.left === 1 ? '' : 's'} left today.` : ''].filter(Boolean).join(' ')
      setTurns((was) => [...was, { q, a: body.answer!, note }].slice(-20))
      setQuestion('')
    } catch (err) {
      setError(err instanceof TypeError ? 'Couldn’t reach the Archivist. Check your internet connection, then try again.' : errorText('The Archivist couldn’t answer that. Try again in a minute.', err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="players-ask">
      <p className="muted small">Ask about anything your group has been shown: people, places, what happened last time. It only knows what you can read in this app.</p>
      {turns.map((t, i) => (
        <div key={i} className="ask-turn">
          <p className="ask-q">{t.q}</p>
          <div className="ask-a">
            {/* Read as players' words (no pictures from the web, no HTML): the server already takes those out of answers. */}
            <Markdown text={t.a} entities={entities} worldId={world.id} showSecrets={false} playerWritten />
            <p className="muted small">
              {t.note}{' '}
              <ReportButton className="link small" about={{ kind: 'archivist', world, answer: t.a }}>
                Report this answer
              </ReportButton>
            </p>
          </div>
        </div>
      ))}
      <TextArea
        box="players-ask"
        rows={2}
        value={question}
        maxLength={1000}
        placeholder="Who have we met so far?"
        aria-label="Your question for the Archivist"
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) ask()
        }}
      />
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="row spread">
        {turns.length > 0 ? (
          <button className="ghost small" disabled={busy} onClick={() => setTurns([])}>
            Start again
          </button>
        ) : (
          <span />
        )}
        <button onClick={ask} disabled={busy || !question.trim()}>
          <Ico as={PaperPlaneRight} /> {busy ? 'Reading the notes…' : 'Ask'}
        </button>
      </div>
      <p className="muted small">
        When you press Ask, your question and what you can read of this world go through the Warded Atlas’s server to Anthropic, the company in the United States that makes Claude, on your GM’s account. Claude writes the answer, and it can be wrong: your GM has the last word.
      </p>
      <p className="muted small ask-agreed">
        You said you’re 18 or over, and that this is OK, on this device.{' '}
        <button type="button" className="ghost small" onClick={() => takeBack('archivist', 'The Archivist')}>
          Take it back
        </button>
      </p>
    </div>
  )
}
