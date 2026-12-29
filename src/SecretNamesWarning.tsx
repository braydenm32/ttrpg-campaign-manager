import { useLiveQuery } from 'dexie-react-hooks'
import { wordsFor } from './building'
import { buildingWorlds, db, type Entity } from './db'
import { Help } from './help'
import { Ico } from './icons'
import { playersDetails } from './details'
import { linkWordsOnly, nameIndex, secretNamesInPlain } from './links'
import { stripSecrets } from './Markdown'
import { sure } from './review'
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

type OpenWords = Pick<Entity, 'fields'> & Partial<Pick<Entity, 'id' | 'type' | 'summary' | 'body' | 'playerBody' | 'relations' | 'objectives' | 'rewards' | 'clocks' | 'hooks' | 'entries'>>

/**
 * The short lines players get with a page besides its summary and description: a quest's steps and
 * rewards, clocks and relationships marked “Players know”, details with no lock, a character's wants,
 * a random table's lines. What public.player_view keeps back is left out here too (a detail that
 * links to a page players can't see goes whole). `seen` says whether players have a page.
 */
export function openLines(e: OpenWords, seen: (id: string) => boolean) {
  return [
    ...(e.objectives ?? []).filter((o) => o.known).map((o) => o.text),
    ...(e.rewards ?? []).filter((r) => r.known).map((r) => r.text),
    ...(e.clocks ?? []).filter((c) => c.known).map((c) => c.name),
    ...playersDetails(e.fields ?? [], seen).flatMap((f) => [f.key, f.value]),
    ...(e.relations ?? []).filter((r) => r.known && seen(r.to)).flatMap((r) => [r.kind ?? '', r.note ?? '']),
    ...(e.hooks ?? []).map((h) => h.text),
    ...(e.entries ?? []).filter((x) => !x.trim().startsWith('#')),
  ].filter((t) => t?.trim())
}

/**
 * Every GM-only name players would read once these pages are revealed: the [[links]] in the text
 * (secretNames), and any name written in the short lines that go out with it, as a link or not
 * (CAMPAIGN-2: a quest's step named a hidden page, and the review said nothing). The one check behind
 * every reveal, so a new field players receive belongs in openLines above.
 */
export function namesRevealed(list: Entity[], pages: Entity[]) {
  if (!list.length) return []
  const going = new Set(list.map((e) => e.id))
  // The pages going out are no secret any more (their nicknames still are).
  const after = pages.map((p) => (going.has(p.id) && p.visibility === 'gm' ? { ...p, visibility: 'players' as const } : p))
  const open = new Set(after.filter((p) => p.visibility === 'players').map((p) => p.id))
  const seen = (id: string) => open.has(id)
  const linked = secretNames(list.flatMap((e) => [e.summary, e.body, e.playerBody]), after)
  const lines = list.flatMap((e) => openLines(e, seen).map(stripSecrets)).join('\n')
  const plain = lines.trim() ? secretNamesInPlain(lines, after) : []
  const had = new Set(linked.map((n) => n.toLowerCase()))
  return [...linked, ...plain.filter((n) => !had.has(n.toLowerCase()))]
}

/**
 * Before “Players know” goes on one line of something players can already read (a quest's step, a
 * clock, a note on how a place sees the party): asks only when the words name a GM-only page
 * (CAMPAIGN-2), as giving loot does. True to go on.
 */
export async function sureTheyMayKnow(worldId: string, ...texts: (string | undefined)[]) {
  const said = texts.map((t) => stripSecrets(t ?? '').trim()).filter(Boolean)
  if (!said.length) return true
  const pages = await db.entities.where({ worldId }).filter((e) => !e.template).toArray()
  const named = secretNamesInPlain(said.join('\n'), pages)
  if (!named.length) return true
  const words = wordsFor(buildingWorlds.has(worldId))
  return sure({
    title: words.building ? 'Make this public?' : 'Let players know this?',
    see: said.map((t) => `“${linkWordsOnly(t)}”`),
    warn: `It has ${named.length === 1 ? 'a' : ''} ${words.building ? 'Private' : 'GM-only'} ${named.length === 1 ? 'name' : 'names'} in it, so ${words.building ? 'readers' : 'players'} would read ${named.length === 1 ? 'it' : 'them'}: ${named.join(', ')}.`.replace('has  ', 'has '),
    confirm: words.building ? 'Make it public' : 'Players may know',
    cancel: words.building ? 'Keep it private' : 'Keep it GM only',
  })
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
