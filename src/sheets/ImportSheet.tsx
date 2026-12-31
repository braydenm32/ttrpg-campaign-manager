import { useState } from 'react'
import { useGameSystem } from '../gameSystem'
import { useWorld } from '../hooks'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate } from 'react-router-dom'
import { FileArrowUp, LinkSimple, TextAa } from '@phosphor-icons/react'
import { ClaudeJob } from '../ai/ClaudeJob'
import { Modal } from '../components'
import { db, type Entity } from '../db'
import { Help } from '../help'
import { Ico } from '../icons'
import { pagePath } from '../paths'
import { applySheet, gearLine, gearOf } from './apply'
import { sheetFromReply, sheetRequest } from './claude'
import { importsNamed, readsBeyond } from '../appKind'
import { ddbDataUrl, dicecloudDataUrl, NO_BEYOND, parseSheetJson, pathbuilderDataUrl, secretsIn, withoutSecrets, type Sheet } from './parse'
import { byName } from '../text'
import { TextArea } from '../stretch'
import { intoView } from '../intoView'
import { useWordsHere } from '../building'

/**
 * "Import character sheet": a file (Foundry VTT, D&D Beyond, Pathbuilder, Hero Lab, Fantasy Grounds,
 * Shadowdarklings, DiceCloud or a fillable PDF), a share link (D&D Beyond, Pathbuilder, DiceCloud) or
 * a sheet's text for Claude to sort. Shows what it found before
 * anything changes. The GM makes a new character or updates one; a player gets it in their own editor.
 */
export function ImportSheet({
  worldId,
  system,
  into,
  onSheet,
  onClose,
}: {
  worldId: string
  /** The world's game, to help Claude read pasted text. */
  system: string
  /** The character to update (from its page, or the player's own). */
  into?: Entity
  /** Players: hand the sheet to their editor instead of saving it here. */
  onSheet?: (sheet: Sheet) => void
  onClose: () => void
}) {
  // The game of the campaign this character plays in, else the game being played (the campaign in
  // hand's, else the world's: src/gameSystem.ts), else the one passed in.
  const game = useGameSystem(useWorld().world, into?.campaignId) || system
  const [sheet, setSheet] = useState<Sheet>()
  /** A file with several characters in it (a Hero Lab portfolio): which one. */
  const [several, setSeveral] = useState<Sheet[]>()
  const [link, setLink] = useState('')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState('')

  const attempt = async (what: string, fn: () => Promise<Sheet | Sheet[]> | Sheet | Sheet[]) => {
    setBusy(what)
    setError('')
    setBlocked('')
    try {
      const found = await fn()
      if (!Array.isArray(found)) setSheet(found)
      else if (found.length === 1) setSheet(found[0])
      else setSeveral(found)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }

  const readFile = (f: File) =>
    attempt('Reading the sheet…', async () => {
      if (/\.pdf$/i.test(f.name) || f.type === 'application/pdf') return (await import('./pdf')).readPdfSheet(f, f.name)
      if (/\.por$/i.test(f.name)) return (await import('./xml')).readHeroLabPortfolio(f)
      const content = await f.text()
      if (/\.xml$/i.test(f.name) || content.trimStart().startsWith('<?xml') || /^\s*<(document|root)\b/.test(content)) return (await import('./xml')).parseSheetXml(content)
      return parseSheetJson(content)
    })

  const readLink = () => {
    // (in the iPhone and iPad app a D&D Beyond link isn't fetched: it says where to instead)
    if (!readsBeyond() && /dndbeyond\.com/i.test(link)) return setError(NO_BEYOND)
    const url = (readsBeyond() && ddbDataUrl(link)) || pathbuilderDataUrl(link) || dicecloudDataUrl(link)
    if (!url) return setError(importsNamed('That isn’t a D&D Beyond, Pathbuilder or DiceCloud link. For Foundry, Hero Lab, Roll20 and others, use a file, or paste the sheet’s text under “Any other sheet”.'))
    attempt('Fetching the character…', async () => {
      let res: Response
      try {
        res = await fetch(url)
      } catch {
        // The other site doesn't let web apps read it directly; the saved file works just the same.
        setBlocked(url)
        throw new Error('')
      }
      if (res.status === 403 || res.status === 404)
        throw new Error('That character is private or doesn’t exist. Make it public in its sharing settings, then try again.')
      if (!res.ok) throw new Error(`The other site answered “${res.status}”. Try again in a minute, or save the file and pick it instead.`)
      return parseSheetJson(await res.text())
    })
  }

  return (
    <Modal title={into ? `Import a sheet for ${into.name}` : 'Import a character sheet'} onClose={onClose}>
      {several && !sheet ? (
        <div className="form">
          <p>That file has {several.length} characters in it. Which one?</p>
          <ul>
            {several.map((s, i) => (
              <li key={i}>
                <button className="link" onClick={() => setSheet(s)}>
                  <strong>{s.name}</strong>
                </button>
                {s.summary && <span className="muted small"> · {s.summary}</span>}
              </li>
            ))}
          </ul>
          <div className="row end">
            <button type="button" onClick={() => setSeveral(undefined)}>
              Back
            </button>
          </div>
        </div>
      ) : !sheet ? (
        <div className="form sheet-import">
          <p className="muted small">
            <Help topic="importSheet" /> Nothing changes until you’ve looked over what was found.
          </p>

          <div className="sheet-way">
            <h3>
              <Ico as={FileArrowUp} /> A file
            </h3>
            <label className="button">
              Pick a file
              <input
                type="file"
                className="sr-only"
                accept=".json,.pdf,.xml,.por,.txt,.htm,.html,application/json,application/pdf,application/xml,text/xml"
                onChange={(e) => (e.target.files?.[0] && readFile(e.target.files[0]), (e.target.value = ''))}
              />
            </label>
            <ul className="muted small">
              <li>
                <strong>Foundry VTT</strong> (any game): right-click the character in the Actors list, Export Data.
              </li>
              <li>
                <strong>Fillable PDF</strong>: the official D&D sheet{readsBeyond() ? ', D&D Beyond’s “Export to PDF”,' : ''} and most publishers’ sheets.
              </li>
              <li>
                <strong>Hero Lab Classic</strong> (Pathfinder, Starfinder, D&D 5e and more): the portfolio file (.por), or File, Save Custom Output as XML.
              </li>
              <li>
                <strong>Fantasy Grounds</strong>: on the character selection screen, Export the character (.xml).
              </li>
              <li>
                <strong>Shadowdarklings</strong> (Shadowdark): Export JSON.
              </li>
              <li>
                {readsBeyond() && <><strong>D&D Beyond</strong>, </>}<strong>Pathbuilder</strong> or <strong>DiceCloud</strong> data saved from the link below.
              </li>
            </ul>
          </div>

          <div className="sheet-way">
            <h3>
              <Ico as={LinkSimple} /> A share link
            </h3>
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault()
                readLink()
              }}
            >
              <input value={link} onChange={(e) => setLink(e.target.value)} placeholder={`${readsBeyond() ? 'dndbeyond.com/characters/…, ' : ''}Pathbuilder’s JSON link or dicecloud.com/character/…`} />
              <button disabled={!link.trim() || !!busy}>Fetch</button>
            </form>
            <p className="muted small">
              {readsBeyond() && 'D&D Beyond: the character must be public (its sharing setting). '}Pathbuilder: Menu, Export JSON, then copy the link it gives. DiceCloud: the
              character’s address, with its sharing set so anyone with the link can view it.
            </p>
            {blocked && (
              <p className="notice small">
                That site won’t let the app read it directly, so take one more step: open{' '}
                <a href={blocked} target="_blank" rel="noreferrer">
                  the character’s data
                </a>
                , select all of it and copy it, then paste it into the box at the bottom.
              </p>
            )}
          </div>

          <div className="sheet-way">
            <h3>
              <Ico as={TextAa} /> Any other sheet
            </h3>
            <TextArea
              rows={5}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste the sheet’s text: from Hero Lab Online (its statblock), Demiplane, Roll20, Wanderer’s Guide, a PDF, a website or your own notes. Claude sorts it into the page. Pasted data from the tools above is read here, free."
            />
            {text.trim().startsWith('{') || text.trim().startsWith('<') ? (
              <button
                className="primary"
                onClick={() =>
                  attempt('Reading the sheet…', async () => (text.trim().startsWith('<') ? (await import('./xml')).parseSheetXml(text) : parseSheetJson(text)))
                }
              >
                Read it
              </button>
            ) : (
              text.trim() && (
                <ClaudeJob
                  worldId={worldId}
                  jobId={`sheet:${worldId}:${into?.id ?? 'new'}`}
                  jobTitle="Reading a character sheet"
                  label="Read it with Claude"
                  build={() => sheetRequest(text, game)}
                  priceKey={text}
                  onResult={(reply) => attempt('Reading Claude’s answer…', () => sheetFromReply(reply))}
                />
              )
            )}
          </div>
        </div>
      ) : (
        <SheetPreview worldId={worldId} sheet={sheet} into={into} onSheet={onSheet} onBack={() => setSheet(undefined)} onClose={onClose} />
      )}
      {busy && <p className="muted small">{busy}</p>}
      {error && <p className="error small" role="alert" ref={intoView}>{error}</p>}
    </Modal>
  )
}

/** What was found, and where it goes. */
function SheetPreview({
  worldId,
  sheet: found,
  into,
  onSheet,
  onBack,
  onClose,
}: {
  worldId: string
  sheet: Sheet
  into?: Entity
  onSheet?: (s: Sheet) => void
  onBack: () => void
  onClose: () => void
}) {
  const navigate = useNavigate()
  // A player's own file can hold what their GM keeps from them (Foundry's export does): none of it is shown to them.
  const sheet = onSheet ? withoutSecrets(found) : found
  const secrets = secretsIn(found)
  const characters =
    useLiveQuery(
      () =>
        db.entities
          .where({ worldId, type: 'pc' })
          .filter((e) => !e.template)
          .toArray().then(byName),
      [worldId],
    ) ?? []
  const same = characters.find((c) => c.name.trim().toLowerCase() === sheet.name.trim().toLowerCase())
  const [target, setTarget] = useState<string>()
  const chosen = target ?? into?.id ?? same?.id ?? ''
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const gear = gearOf(sheet)
  const words = useWordsHere()
  // Ticked, as a character named by hand starts visible; a worldbuilding world's pages start Private.
  const [visible, setVisible] = useState(!words.building)

  const save = async () => {
    if (onSheet) return (onSheet(sheet), onClose())
    setBusy(true)
    try {
      const id = await applySheet(worldId, sheet, chosen || undefined, { visible })
      onClose()
      if (id !== into?.id) navigate(pagePath(worldId, id))
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="form">
      <p>
        <strong>{sheet.name}</strong>
        {sheet.summary && <> · {sheet.summary}</>} <span className="muted small">from {sheet.source}</span>
      </p>
      {sheet.fields.length > 0 && (
        <dl className="sheet-fields">
          {sheet.fields.map((f) => (
            <div key={f.key}>
              <dt>{f.key}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {sheet.worked && (
        <p className="muted small">
          {sheet.source} leaves {sheet.worked.join(' and ')} to its own app, so the app worked {sheet.worked.length === 1 ? 'it' : 'them'} out. Check {sheet.worked.length === 1 ? 'it' : 'them'} against the sheet.
        </p>
      )}
      {gear.length > 0 && (
        <details>
          <summary className="small">
            Gear: {gear.length} item{gear.length === 1 ? '' : 's'}
            {onSheet ? '' : ', each becoming an item page this character carries'}
          </summary>
          <p className="small">{gear.map(gearLine).join(', ')}</p>
          {!onSheet && <p className="muted small">✓ means worn or in hand. Items show in Party loot under the character, as visible as the character is.</p>}
        </details>
      )}
      {sheet.body && (
        <details>
          <summary className="small">The rest of the sheet (features, spells, backstory)</summary>
          <pre className="sheet-body">{sheet.body}</pre>
        </details>
      )}
      {secrets > 0 && (
        <p className="notice small sheet-secrets">
          {onSheet
            ? `${secrets === 1 ? '1 thing in this file is' : `${secrets} things in this file are`} marked for the GM alone, so ${secrets === 1 ? 'it was' : 'they were'} left out.`
            : `${secrets === 1 ? '1 thing in this sheet is' : `${secrets} things in this sheet are`} for you alone (a secret passage, a GM’s note, or what an unidentified item really is). ${secrets === 1 ? 'It goes' : 'They go'} in ${words.building ? 'Private' : 'GM-only'} passages, which ${words.building ? 'readers' : 'players'} never get.`}
        </p>
      )}
      {onSheet ? (
        <p className="muted small">This goes into your editor for you to look over. Your GM’s own description and secrets stay as they are.</p>
      ) : (
        <label>
          Put it on
          <select value={chosen} onChange={(e) => setTarget(e.target.value)}>
            <option value="">A new character page</option>
            {characters.map((c) => (
              <option key={c.id} value={c.id}>
                Update {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {!chosen && !onSheet && (
        <>
          <label className="inline-check sheet-visible">
            <input type="checkbox" checked={visible} onChange={(e) => setVisible(e.target.checked)} aria-describedby="sheet-visible-note" />
            {words.building ? 'Can readers see it?' : 'Can players see it?'}
          </label>
          <p className="muted small" id="sheet-visible-note">
            {visible
              ? words.building
                ? 'The page and its gear start Public. Your Private notes on it stay hidden.'
                : 'The player can find and claim it, and everyone can read the sheet and its gear. Your GM notes on it stay hidden.'
              : `It starts ${words.hidden}, with its gear, until you ${words.building ? 'make it Public' : 'reveal it'}.`}
          </p>
        </>
      )}
      {chosen && !onSheet && (
        <p className="muted small">
          The sheet’s numbers and its “Character sheet” section are replaced, and gear they already carry is updated rather than doubled. GM notes, secrets and
          anything else you wrote stay as they are.
        </p>
      )}
      {error && <p className="error small" role="alert" ref={intoView}>{error}</p>}
      <div className="row end">
        <button type="button" onClick={onBack}>
          Back
        </button>
        <button className="primary" disabled={busy} onClick={save}>
          {onSheet ? 'Put it in my editor' : chosen ? 'Update the character' : 'Add the character'}
        </button>
      </div>
    </div>
  )
}
