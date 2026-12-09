import { useLiveQuery } from 'dexie-react-hooks'
import { db, type Entity } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { nameIndex } from './links'
import { stripSecrets } from './Markdown'
import { readOpener } from './secretText'
import { characterNames } from './viewMode'
import { Warning } from '@phosphor-icons/react'

/**
 * The names a player would read in [[links]] that point at pages they can't see. Only text outside
 * secret passages counts, since that is all they receive. A link with its own label ([[Name|label]])
 * counts too: the screen shows only the label, but the page's name still goes to players inside the
 * text. Pages are matched by any of their names.
 */
export function secretNames(texts: (string | undefined)[], pages: Entity[]) {
  const byName = nameIndex(pages)
  const found = new Map<string, string>()
  for (const t of texts) {
    if (!t) continue
    for (const m of stripSecrets(t).matchAll(/\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) {
      const name = m[1].trim()
      const page = byName.get(name.toLowerCase())
      if (page?.visibility === 'gm' && !found.has(name.toLowerCase())) found.set(name.toLowerCase(), name)
    }
  }
  return [...found.values()]
}

/**
 * ":::for" names that more than one player character answers to. A passage is matched against each
 * claimed character's full name and first name (public.viewer_names), so ":::for Ana" reaches the
 * players of Ana Vel and Ana Kross both. Each such name comes back with the characters it reaches.
 */
export function sharedForNames(texts: (string | undefined)[], pages: Entity[]) {
  const pcs = pages.filter((e) => e.type === 'pc' && !e.template)
  const found = new Map<string, { name: string; who: string[] }>()
  for (const t of texts) {
    if (!t) continue
    for (const line of t.split(/\r\n?|\n/)) {
      const opener = readOpener(line)
      if (opener?.kind !== 'for') continue
      for (const name of opener.names) {
        const key = name.trim().toLowerCase()
        if (!key || found.has(key)) continue
        const who = pcs.filter((pc) => characterNames([pc.name]).includes(key)).map((pc) => pc.name)
        if (who.length > 1) found.set(key, { name: name.trim(), who })
      }
    }
  }
  return [...found.values()]
}

/**
 * A reminder under a text box whose text players will read: lists [[links]] to GM-only pages, whose
 * names players would see, and ":::for" names that reach more than one character's player. It only
 * warns, saving is never held up. `show` is false when players
 * won't receive the text (the page or pin is still GM only).
 */
export function SecretNamesWarning({ worldId, texts, show = true }: { worldId: string; texts: (string | undefined)[]; show?: boolean }) {
  const pages = useLiveQuery(() => db.entities.where({ worldId }).filter((e) => !e.template).toArray(), [worldId])
  if (!show || !pages) return null
  const names = secretNames(texts, pages)
  const shared = sharedForNames(texts, pages)
  if (!names.length && !shared.length) return null
  return (
    <>
      {names.length > 0 && (
        <p className="secret-names small" role="status">
          <Ico as={Warning} /> Players will see these names: {names.join(', ')}. <Help topic="secretNames" />
        </p>
      )}
      {shared.map((s) => (
        <p key={s.name} className="secret-names small" role="status">
          <Ico as={Warning} /> “{s.name}” in a passage for some players matches {s.who.join(' and ')}, so all their players read it. Write the full name to
          keep it to one. <Help topic="forNames" />
        </p>
      ))}
    </>
  )
}
