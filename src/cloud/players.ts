import { db, type Entity, type Hook, type Availability, type PlayerNote, type PlayerQuestion, type SharedInfo } from '../db'
import { tellPlayers } from './sync'
import { appLink, supabase } from './client'
import { downloadFiles, storePlayerCopy, tellOtherPlayers, type MyChange, type SharedPayload } from './share'
import { copyTail } from '../paths'
import { readPrices, readsAsBefore } from '../purse'
import { askRoomsAgain, leaveRooms, sendOnce } from './live'
import { goneWords, noteGone } from './gone'
import { askAfresh, oneAnswer } from './oneAnswer'
import { refusedUpload } from './storageSpace'
import { softFor } from '../softWords'

/**
 * Players joining a world. The GM makes an invite link; a player opens it, signs in, and gets a
 * read-only copy of the player-safe parts (filtered on the server by public.member_world), plus the
 * chance to claim a player character as theirs.
 */

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export const inviteUrl = (token: string) => appLink(`/join/${token}`)
/** The co-GM link opens the same join page; the server decides the role from the token. */
export const gmInviteUrl = (token: string) => appLink(`/join/${token}?as=gm`)

/** Local id of a joined world's copy on a player's device. */
export const memberWorldId = (cloudWorldId: string) => `member-${cloudWorldId}`

// ---- GM side ----

export async function getInviteToken(worldId: string): Promise<string | null> {
  const { data, error } = await supabase.from('cloud_worlds').select('invite_token').eq('id', worldId).maybeSingle()
  if (error) throw error
  return (data?.invite_token as string | null) ?? null
}

/** Creates a new invite link, replacing any old one. Players who already joined stay in. */
export async function createInviteLink(worldId: string) {
  const token = newToken()
  const { error } = await supabase.from('cloud_worlds').update({ invite_token: token }).eq('id', worldId)
  if (error) throw error
  return token
}

export async function revokeInviteLink(worldId: string) {
  const { error } = await supabase.from('cloud_worlds').update({ invite_token: null }).eq('id', worldId)
  if (error) throw error
}

// ---- Co-GMs (owner only) ----

/**
 * The co-GM link that is out, and when it stops working (7 days after it was made:
 * 20261231203000_cogm_links_run_out.sql). No date on a server that doesn't keep one: its links don't run out.
 */
export async function getGmInvite(worldId: string): Promise<{ token: string; until?: number } | null> {
  const { data, error } = await supabase.from('gm_invites').select('*').eq('world_id', worldId).maybeSingle()
  if (error) throw error
  if (!data?.token) return null
  const until = typeof data.expires_at === 'string' ? Date.parse(data.expires_at) : NaN
  return { token: data.token as string, until: Number.isFinite(until) ? until : undefined }
}

/** Creates a new co-GM link, replacing any old one. Co-GMs who already joined stay in. */
export async function createGmInviteLink(worldId: string) {
  const token = newToken()
  const { error } = await supabase.from('gm_invites').upsert({ world_id: worldId, token }, { onConflict: 'world_id' })
  if (error) throw error
  return token
}

export async function revokeGmInviteLink(worldId: string) {
  const { error } = await supabase.from('gm_invites').delete().eq('world_id', worldId)
  if (error) throw error
}

/** Your part in a cloud world: its owner, a co-GM, a player, or nothing. */
export async function myRole(worldId: string): Promise<'owner' | 'gm' | 'player' | null> {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return null
  const { data: w } = await supabase.from('cloud_worlds').select('owner').eq('id', worldId).maybeSingle()
  if (w?.owner === auth.user.id) return 'owner'
  const { data: m } = await supabase.from('world_members').select('role').eq('world_id', worldId).eq('user_id', auth.user.id).maybeSingle()
  return (m?.role as 'gm' | 'player' | undefined) ?? null
}

export interface Member {
  userId: string
  /** As it is shown: a coarse word in it is dots, unless the GM switched that off (src/softWords.ts). Never saved. */
  name: string
  /** As it is kept on the server, for a box that edits it and for telling names apart. */
  typed: string
  role: string
  joinedAt: string
}

export interface Claim {
  entityId: string
  userId: string
  notes: string
  /** False while the GM hasn't approved the claim yet. */
  approved: boolean
  /** When it was asked for ('' if the server doesn't say). */
  createdAt: string
}

const CLAIMED = (worldId: string) => `codex.claimed.${worldId}`

/**
 * The characters players have claimed (and the GM approved) in a world, as this device last heard:
 * the table screen names them even while their pages are GM only, since their players know them.
 */
export function claimedCharacters(worldId: string): Set<string> {
  try {
    const ids = JSON.parse(localStorage.getItem(CLAIMED(worldId)) ?? '[]') as unknown
    return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

/** Who has joined, and who plays which character (for the GM). */
export async function listPlayers(worldId: string): Promise<{ members: Member[]; claims: Claim[] }> {
  const got = await oneAnswer('players', worldId, () => fetchPlayers(worldId))
  try {
    localStorage.setItem(CLAIMED(worldId), JSON.stringify(got.claims.filter((c) => c.approved).map((c) => c.entityId)))
  } catch {
    // Storage full or blocked: the table screen keeps "Ally 1".
  }
  return got
}

async function fetchPlayers(worldId: string): Promise<{ members: Member[]; claims: Claim[] }> {
  const [m, c] = await Promise.all([
    supabase.from('world_members').select('user_id, display_name, role, created_at').eq('world_id', worldId).order('created_at'),
    supabase.from('character_claims').select('*').eq('world_id', worldId),
  ])
  if (m.error) throw m.error
  if (c.error) throw c.error
  // A coarse word in someone's name is dots on every screen that shows it, unless the GM switched that off.
  const soft = await softFor(await db.worlds.get(worldId))
  return {
    members: m.data.map((r) => ({ userId: r.user_id, name: soft(r.display_name) || UNNAMED, typed: r.display_name || UNNAMED, role: r.role, joinedAt: r.created_at })),
    claims: c.data.map((r) => ({ entityId: r.entity_id, userId: r.user_id, notes: r.player_notes, approved: r.approved !== false, createdAt: r.claimed_at ?? '' })),
  }
}

/** The GM lets a player play the character they asked for. */
export async function approveClaim(worldId: string, entityId: string) {
  const { error } = await supabase.from('character_claims').update({ approved: true }).eq('world_id', worldId).eq('entity_id', entityId)
  if (error) throw error
  askAfresh(worldId)
  await tellPlayers(worldId)
}

/** What someone who joined with no name (or only a link) is listed as. */
export const UNNAMED = 'Unnamed player'

/**
 * Characters a name could hide another name with, refused: control characters, ones that don't
 * show (a zero-width space, a soft hyphen, fillers, unused format characters) and ones that turn
 * text around (a right-to-left override makes "Sam" show as something else). The same list as
 * public.member_name_ok (supabase/migrations/20261107000000_security_audit.sql): keep them in step.
 */
const HIDDEN_CHARS =
  /[\p{Cc}\u00ad\u061c\u115f\u1160\u17b4\u17b5\u180e\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff0-\ufffb\u{1bca0}-\u{1bca3}\u{1d173}-\u{1d17a}\u{e0000}-\u{e001f}\u{e0080}-\u{e00ff}\u{e01f0}-\u{e0fff}]/u
/** A joiner belongs between other letters (in Persian, emoji, Indian scripts), not at either end or next to an A-Z letter, digit or sign. */
const STRAY_JOINER = /(^|[\u0001-\u007f])[\u200c\u200d]|[\u200c\u200d]([\u0001-\u007f]|$)/u
/** Characters that don't show and only change how the letter before looks: left out when names are compared (as in public.member_name_key). */
const IGNORED_CHARS = /[\u034f\u180b-\u180d\u180f\u200c\u200d\ufe00-\ufe0f\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu

/** A name as the table tells names apart: letter case, spacing, look-alike letters ("Ｓａｍ") and characters that don't show don't count. */
const foldName = (n: string) =>
  n.normalize('NFKC').replace(new RegExp(HIDDEN_CHARS.source, 'gu'), '').replace(IGNORED_CHARS, '').replace(/\s+/g, ' ').trim().toLowerCase()
export const sameName = (a: string, b: string) => foldName(a) === foldName(b)

/** A name that reads as the GM's: "GM", "DM Sam", "The Game Master". */
export const soundsLikeGM = (n: string) => /^\s*(the\s+)?(gm|dm|game\s*master|dungeon\s*master)\b/i.test(n.normalize('NFKC'))

/**
 * What's wrong with a name for the table, or '' if it's fine: empty, the invite link pasted into
 * the name box (the usual slip), hidden characters, a name someone else in the world already has
 * (`taken`: the others' names), or, for a player naming themselves (`player`), one that reads as
 * the GM's. The server checks the first two (public.member_name_ok); the rest need it to as well.
 */
export function nameProblem(name: string, whose: 'your' | 'their' = 'your', { taken = [], player = false }: { taken?: string[]; player?: boolean } = {}) {
  const n = name.trim()
  if (!n) return `Type the name the table should call ${whose === 'your' ? 'you' : 'them'}.`
  if (/:\/\/|^www\.|\/join\//i.test(n)) return `That looks like the invite link. Type ${whose} name instead, e.g. Sam.`
  if (HIDDEN_CHARS.test(n) || STRAY_JOINER.test(n) || !foldName(n)) return `That name has hidden characters in it (ones that don’t show, or that turn the text around). Type ${whose === 'your' ? 'your' : 'the'} name again by hand.`
  if (taken.some((t) => t !== UNNAMED && sameName(t, n))) return `Someone in this world is already called “${n}”. Pick a name the table can tell apart, e.g. ${n.split(/\s+/)[0]} B.`
  if (player && soundsLikeGM(n)) return `That reads like the GM’s name. Pick ${whose} own, so nobody takes ${whose === 'your' ? 'you' : 'them'} for the GM.`
  return ''
}

/**
 * A name that works but may not be what they meant: an email address, which everyone in the world would
 * read (PLAYERS-16). Said beside the box, and never stops them.
 */
export const nameWarning = (name: string) =>
  /^\S+@\S+\.\S+$/.test(name.trim()) ? 'That’s an email address, and everyone in the world will see it. A first name or a nickname is safer, e.g. Sam.' : ''

/** What's wrong with someone's name as it is now, for a notice by it: a link, hidden characters, or someone else's name too. */
export function nameNow(name: string, others: string[]) {
  const n = name.trim()
  if (!n || name === UNNAMED) return undefined
  if (/:\/\/|^www\.|\/join\//i.test(n)) return 'link'
  if (nameProblem(n)) return 'hidden'
  if (others.some((o) => o !== UNNAMED && sameName(o, n))) return 'taken'
  return undefined
}

/** The GM (or a co-GM) renames someone who joined: a typo, or a link where their name should be. */
export async function renamePlayer(worldId: string, userId: string, name: string) {
  const problem = nameProblem(name, 'their')
  if (problem) throw new Error(problem)
  const { error } = await supabase.rpc('rename_member', { wid: worldId, uid: userId, name: name.trim().slice(0, 60) })
  if (error) throw error
  askAfresh(worldId)
  await tellPlayers(worldId)
}

export async function removePlayer(worldId: string, userId: string) {
  const { error } = await supabase.from('world_members').delete().eq('world_id', worldId).eq('user_id', userId)
  if (error) throw error
  tellRemoved(worldId, userId)
}

/**
 * Tells someone's app they were just taken out of a world, so it leaves the live table at once
 * (LEAKS-9): a room already open lets them go on hearing it until their sign-in renews, up to an hour.
 * Said in the GM's room, where only GMs can speak, and only a reason to ask: the app leaves when the
 * server says it is no longer a player (loadMemberWorld). The rest of the table fetches the new list.
 */
export function tellRemoved(worldId: string, userId: string) {
  askAfresh(worldId)
  void sendOnce(`table:${worldId}`, 'left', { uid: userId }).then(() => tellPlayers(worldId))
}

// ---- Remove and block (owner only; 20261230100000_block_players.sql) ----

/** Someone whose account may not join a world: the name they went by there. */
export interface Blocked {
  userId: string
  name: string
  since: string
}

/** The server hasn't the thing asked for: no such function (PGRST202), or no such table (PGRST205; 42P01 from an older server). */
const notThere = (error: { code?: string } | null) => !!error && ['PGRST202', 'PGRST205', '42P01'].includes(error.code ?? '')

/** Who is blocked from a world, or undefined while the server has no such list yet: then a removal makes a new invite link instead. */
export async function listBlocked(worldId: string): Promise<Blocked[] | undefined> {
  const { data, error } = await supabase.from('world_blocks').select('user_id, display_name, created_at').eq('world_id', worldId).order('created_at')
  if (notThere(error)) return undefined
  if (error) throw error
  const soft = await softFor(await db.worlds.get(worldId))
  return data.map((r) => ({ userId: r.user_id, name: soft(r.display_name) || UNNAMED, since: r.created_at }))
}

/**
 * Takes someone out of the world, keeps their account from joining again, and makes a new invite link:
 * signed out, or with another account, the old link would still have named the world to them. The block
 * comes first, since having them out matters most; if the link then can't be changed, that is said
 * ('blocked-old-link'), as nobody is left to press it for again. 'blocked' is with invites off, so there
 * was no link to replace.
 *
 * On a server that can't block yet it does the next best thing: a new invite link, so the one they have
 * stops working, then the removal ('new-link'; 'removed' when invites were off). There the link comes
 * first: if that fails nobody has been removed and it can simply be pressed again.
 */
export async function blockPlayer(worldId: string, userId: string): Promise<'blocked' | 'blocked-new-link' | 'blocked-old-link' | 'new-link' | 'removed'> {
  const { error } = await supabase.rpc('block_player', { wid: worldId, uid: userId })
  if (!error) {
    // Their app leaves the table at once, as after an ordinary Remove.
    tellRemoved(worldId, userId)
    try {
      if (!(await getInviteToken(worldId))) return 'blocked'
      await createInviteLink(worldId)
      return 'blocked-new-link'
    } catch {
      return 'blocked-old-link'
    }
  }
  if (!notThere(error)) throw error
  const had = await getInviteToken(worldId)
  if (had) await createInviteLink(worldId)
  await removePlayer(worldId, userId)
  return had ? 'new-link' : 'removed'
}

export async function unblockPlayer(worldId: string, userId: string) {
  const { error } = await supabase.from('world_blocks').delete().eq('world_id', worldId).eq('user_id', userId)
  if (error) throw error
}

// ---- Player side ----

/** A player changes the name others in the world see them by. `me` is their user id (the world's shared.me); the server checks it's really them. */
export async function renameMe(cloudId: string, me: string, name: string) {
  // The others in the world, as their copy of it last heard: two people with one name can't be told apart.
  const copy = await db.worlds.filter((w) => w.shared?.memberOf === cloudId).first()
  const taken = (copy?.shared?.members ?? []).filter((m) => m.userId !== me).map((m) => m.name)
  const problem = nameProblem(name, 'your', { taken, player: true })
  if (problem) throw new Error(problem)
  const clean = name.trim().slice(0, 60)
  const { error } = await supabase.rpc('rename_member', { wid: cloudId, uid: me, name: clean })
  if (error) throw error
  await db.worlds
    .filter((w) => w.shared?.memberOf === cloudId)
    .modify((w) => {
      const m = w.shared?.members?.find((x) => x.userId === me)
      if (m) m.name = clean
    })
  tellOtherPlayers(cloudId)
}

/**
 * What an invite link says before joining (the owner's 18g): its world's name and who sent it, for a
 * signed-in holder of a link that works (`invite_preview`, 20261220000000_invite_preview.sql). Nothing
 * for a link that doesn't work, and nothing while that function isn't on the server yet (or offline):
 * the join screen then reads as it always did.
 */
export async function invitePreview(token: string): Promise<{ world: string; from?: string } | undefined> {
  try {
    const { data, error } = await supabase.rpc('invite_preview', { token })
    if (error || !data || typeof data !== 'object') return undefined
    const d = data as Record<string, unknown>
    const world = typeof d.world === 'string' ? d.world.trim().slice(0, 120) : ''
    const from = typeof d.from === 'string' ? d.from.trim().slice(0, 60) : ''
    return world ? { world, from: from || undefined } : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether the person signed in is already in the world an invite names: one they joined, or their own
 * synced world on this device (`own`). An invite says its world only by name, so this goes by the name,
 * and says nothing when two of theirs are called the same. On a co-GM link only being a GM already
 * counts: a player being made a co-GM still has to join.
 */
export async function alreadyIn(world: string, asGM = false): Promise<{ cloudId: string; own: boolean } | undefined> {
  const same = (n: string | undefined) => (n ?? '').trim().slice(0, 120) === world
  try {
    const joined = asGM ? [] : (await listMyMemberships()).filter((m) => same(m.name)).map((m) => ({ cloudId: m.cloudId, own: false }))
    const own = (await db.worlds.filter((w) => !w.shared && !!w.cloud?.enabled && same(w.name)).toArray()).map((w) => ({ cloudId: w.id, own: true }))
    const all = [...own, ...joined.filter((m) => !own.some((o) => o.cloudId === m.cloudId))]
    return all.length === 1 ? all[0] : undefined
  } catch {
    return undefined
  }
}

/** Joins with an invite link. Returns the cloud world id, and whether you're one of its GMs (its owner, or a co-GM link). */
export async function joinWorld(token: string, name: string) {
  const { data, error } = await supabase.rpc('join_world', { token, name })
  if (error) throw error
  if (!data) throw new Error('This invite link no longer works. Ask your GM for a new one.')
  const cloudId = data as string
  const role = await myRole(cloudId)
  const isGM = role === 'owner' || role === 'gm'
  // GMs can read the world's row; players get its name from their list of worlds.
  const worldName = isGM
    ? (((await supabase.from('cloud_worlds').select('name').eq('id', cloudId).maybeSingle()).data?.name as string | undefined) ?? '')
    : ((await listMyMemberships()).find((m) => m.cloudId === cloudId)?.name ?? '')
  return { cloudId, isGM, name: worldName }
}

/** Fetches (or refreshes) a joined world onto this device. Returns the local world id. */
export async function loadMemberWorld(cloudId: string, mine?: MyChange): Promise<string> {
  const { data, error } = await supabase.rpc('member_world', { wid: cloudId })
  if (error) throw error
  if (!data) {
    // Removed from the world by the GM (or left on another device), or the world is gone from the cloud: drop the stale copy.
    leaveRooms(cloudId)
    const local = await db.worlds.get(memberWorldId(cloudId))
    if (local) await deleteLocalCopy(local.id)
    throw new Error(goneWords(memberWorldId(cloudId)))
  }
  noteGone(memberWorldId(cloudId))
  askRoomsAgain(cloudId)
  const { data: session } = await supabase.auth.getSession()
  const access = session.session?.access_token
  const p = data as SharedPayload & Pick<SharedInfo, 'me' | 'members' | 'claims' | 'notes' | 'availability' | 'questions'>
  // Everyone's name but your own, which you see as you typed it.
  const soft = await softFor(p.world)
  const members = p.members?.map((m) => (m.userId === p.me || !m.name ? m : { ...m, name: soft(m.name) }))
  return storePlayerCopy(
    p,
    memberWorldId(cloudId),
    copyTail({ memberOf: cloudId }),
    { memberOf: cloudId, me: p.me, members, claims: p.claims, notes: p.notes, availability: p.availability, questions: p.questions },
    (ids) => downloadFiles({ world: cloudId }, ids, access),
    mine,
  )
}

/** The GM's id for a character in a joined world (local ids carry a suffix). */
const cloudEntityId = (localId: string) => localId.replace(/@m[0-9a-f]{8}$/, '')

export async function claimCharacter(cloudId: string, localEntityId: string) {
  const { error } = await supabase.rpc('claim_character', { wid: cloudId, eid: cloudEntityId(localEntityId) })
  if (error) throw error
  await loadMemberWorld(cloudId)
}

/** Lets go of a character: the player who holds it, or the GM (pass the GM's own entity id). */
export async function releaseCharacter(cloudId: string, entityId: string, refresh = true) {
  const { error } = await supabase.rpc('release_character', { wid: cloudId, eid: cloudEntityId(entityId) })
  if (error) throw error
  askAfresh(cloudId)
  if (refresh) await loadMemberWorld(cloudId)
}

export async function savePlayerNotes(cloudId: string, localEntityId: string, notes: string) {
  const { error } = await supabase.rpc('set_player_notes', { wid: cloudId, eid: cloudEntityId(localEntityId), notes })
  if (error) throw error
  // Update the local copy straight away rather than waiting for a refresh.
  const worldId = memberWorldId(cloudId)
  await db.worlds
    .where('id')
    .equals(worldId)
    .modify((w) => {
      const c = w.shared?.claims?.find((x) => x.entityId === localEntityId)
      if (c) c.notes = notes
    })
}

export type Sheet = { summary: string; fields: { key: string; value: string }[]; playerBody: string }
const PART_NAMES: Record<string, string> = { summary: 'one-line summary', fields: 'details', playerBody: 'write-up' }

/** Your GM changed the character while the form was open: nothing was saved, and `now` is what it says now. */
export class CharacterClash extends Error {
  parts: string[]
  now: Sheet
  constructor(parts: string[], now: Sheet) {
    super(`Your GM changed your character’s ${parts.map((p) => PART_NAMES[p] ?? p).join(' and ')} a moment ago, so nothing was saved yet. Press Save again to keep your version of what you changed, or Cancel to see theirs.`)
    this.parts = parts
    this.now = now
  }
}

/** The details as the server compares them: no GM-only ones, no empty lines, key and value only. */
export const sheetFields = (fields: { key: string; value: string; gm?: boolean }[]) => fields.filter((f) => !f.gm && (f.key.trim() || f.value.trim())).map((f) => ({ key: f.key, value: f.value }))

/**
 * A player updates the character they play: summary, details and their own write-up. Never touches the
 * GM's text or secrets. With `seen` (the sheet as the form opened), only the parts the player changed
 * are written, and not over a change the GM made meanwhile (PLAYER-3): CharacterClash says which.
 */
export async function editMyCharacter(cloudId: string, localEntityId: string, sheet: Sheet, seen?: Sheet) {
  const args = {
    wid: cloudId,
    eid: cloudEntityId(localEntityId),
    summary: sheet.summary,
    fields: sheetFields(sheet.fields),
    player_body: sheet.playerBody,
  }
  let { data, error } = seen ? await supabase.rpc('edit_my_character', { ...args, seen: { ...seen, fields: sheetFields(seen.fields) } }) : await supabase.rpc('edit_my_character', args)
  // A server without the careful version yet (PGRST202: no such function) gets the whole sheet.
  if (seen && error?.code === 'PGRST202') ({ data, error } = await supabase.rpc('edit_my_character', args))
  if (error) throw error
  const result = (data ?? {}) as { ok?: boolean; changed?: string[]; now?: Sheet }
  if (result.ok === false && result.now) {
    await loadMemberWorld(cloudId).catch(() => undefined)
    throw new CharacterClash(result.changed ?? [], result.now)
  }
  await loadMemberWorld(cloudId, { [args.eid]: ['new writing', 'details'] })
  tellOtherPlayers(cloudId)
}

/** The longest side of a player's portrait, and its type: small enough to send to every phone. */
const PORTRAIT_SIDE = 768

/** A picture as a JPEG no bigger than PORTRAIT_SIDE on its longest side (a phone photo is several MB). */
export async function portraitJpeg(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error('Couldn’t open that picture. Use a JPEG, PNG or WebP (on an iPhone, Settings › Camera › Formats › “Most Compatible”).')
  }
  const scale = Math.min(1, PORTRAIT_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Couldn’t read that picture.'))), 'image/jpeg', 0.85))
}

/**
 * A player gives the character they play a new portrait. The picture goes into the world's files
 * under a name only they can use (uploadPortrait), and set_my_portrait (on the server)
 * checks it's theirs, a picture and small, then makes it the character's picture. The GM's app picks
 * it up like any other file. Players can't send a picture they didn't upload themselves.
 */
export async function setMyPortrait(cloudId: string, localEntityId: string, picture: Blob) {
  const file = await uploadPortrait(cloudId, picture)
  const { error } = await supabase.rpc('set_my_portrait', { wid: cloudId, eid: cloudEntityId(localEntityId), file })
  if (error) throw error
  await loadMemberWorld(cloudId, { [cloudEntityId(localEntityId)]: ['new picture'] })
  tellOtherPlayers(cloudId)
  // The picture this one took the place of goes, so only the one in use takes the GM's space.
  await tidyMyPortraits(cloudId)
}

/**
 * Whether a picture on a page of a joined world is one this player sent themselves: its name holds their
 * account number, or, from a server that hides those (my_portrait_tag, LIVE-8), the tag it gives them.
 */
export async function isMyPortrait(imageId: string | undefined, me: string | undefined) {
  if (!me || !imageId?.startsWith('portrait-')) return false
  if (imageId.startsWith(`portrait-${me}-`)) return true
  const { data: tag } = await supabase.rpc('my_portrait_tag')
  return typeof tag === 'string' && !!tag && imageId.startsWith(`portrait-${tag}-`)
}

/**
 * Deletes the pictures this player sent that are shown nowhere in the world any more. The server picks
 * them (tidy_my_portraits) and checks each again as it goes, so one still on a page, a token, a handout
 * or in anyone's words stays. A server without it keeps them all, as before; never worth an error.
 */
async function tidyMyPortraits(cloudId: string) {
  try {
    const { data, error } = await supabase.rpc('tidy_my_portraits', { wid: cloudId })
    const files = error || !Array.isArray(data) ? [] : data.filter((f): f is string => typeof f === 'string')
    if (files.length) await supabase.storage.from('assets').remove(files.map((f) => `${cloudId}/${f}`))
  } catch {
    // Offline half way: the next new picture tidies again.
  }
}

/** A player takes the picture they sent off their character, and its file goes. A picture the GM chose stays. */
export async function takeOffMyPortrait(cloudId: string, localEntityId: string) {
  const { error } = await supabase.rpc('take_off_my_portrait', { wid: cloudId, eid: cloudEntityId(localEntityId) })
  if (error?.code === 'PGRST202') throw new Error('You can’t take a picture off yourself yet. Your GM can, on the character’s page.')
  if (error) throw error
  await loadMemberWorld(cloudId)
  tellOtherPlayers(cloudId)
  await tidyMyPortraits(cloudId)
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/**
 * A player's picture, made small, into the world's files under a name only they can use; gives the name.
 * The name goes wherever the picture goes, a public link too, so it holds a tag the server makes from the
 * player's account number and not the number itself (LIVE-8). A server without tags yet
 * (20261231210001_portrait_names.sql) takes only the number, so there the name is as it always was.
 */
export async function uploadPortrait(cloudId: string, picture: Blob) {
  const { data: who } = await supabase.auth.getUser()
  const me = who.user?.id
  if (!me) throw new Error('Sign in again to send a picture.')
  const jpeg = await portraitJpeg(picture)
  const upload = async (whose: string) => {
    const file = `portrait-${whose}-${crypto.randomUUID()}`
    const { error } = await supabase.storage.from('assets').upload(`${cloudId}/${file}`, jpeg, { contentType: 'image/jpeg', upsert: false })
    return { file, error }
  }
  const { data: tag } = await supabase.rpc('my_portrait_tag')
  const tagged = typeof tag === 'string' && UUID.test(tag)
  const send = async () => {
    const first = await upload(tagged ? tag : me)
    // The server gives tags but its rule for files doesn't take them (the two went live apart): the old name.
    return first.error && tagged && /row-level security/i.test(first.error.message) ? upload(me) : first
  }
  let up = await send()
  if (up.error && refusedUpload(up.error)) {
    // Refused for room: old pictures of theirs may make some; if not, say which room it is that's short.
    await tidyMyPortraits(cloudId)
    const { data: room } = await supabase.rpc('portrait_room', { wid: cloudId })
    if (room === 'full') throw new Error('The GM’s cloud space is full, so there’s no room for a new picture just now. Tell your GM: deleting files they no longer need makes some.')
    if (room === 'many') throw new Error('You already have as many pictures in this world as a player may keep. Take one off a character first, then try again.')
    if (room === 'ok') up = await send()
  }
  if (up.error) throw up.error
  return up.file
}

/** For the GM: the picture a player sent with a new character, to look at before saying yes. */
export async function requestPortrait(worldId: string, file: string): Promise<Blob | undefined> {
  const { data, error } = await supabase.storage.from('assets').download(`${worldId}/${file}`)
  return error ? undefined : (data ?? undefined)
}

/**
 * A player changes one detail on their sheet (their HP, say) without opening the whole editor. Only
 * that one detail changes on the server (set_my_detail), and only if it still holds what this copy
 * shows, so a change the GM made a moment ago is never written over: the player is told the new
 * number instead. A server without set_my_detail yet gets the whole sheet, as the editor sends it.
 */
export async function setMyField(cloudId: string, entity: Entity, key: RegExp, value: string) {
  const field = entity.fields.find((f) => !f.gm && key.test(f.key.trim()))
  if (!field) throw new Error('That detail isn’t on your sheet any more. Your GM may have changed it.')
  const { data, error } = await supabase.rpc('set_my_detail', { wid: cloudId, eid: cloudEntityId(entity.id), key: field.key, value, expected: field.value })
  if (error && error.code === 'PGRST202') {
    const fields = entity.fields.map((f) => (f === field ? { ...f, value } : f))
    return editMyCharacter(cloudId, entity.id, { summary: entity.summary, fields, playerBody: entity.playerBody ?? '' })
  }
  if (error) throw error
  const result = (data ?? {}) as { ok?: boolean; value?: string | null }
  // The fresh copy shows the new number (or the GM's); if it can't be fetched now, the next refresh brings it.
  await loadMemberWorld(cloudId, result.ok ? { [cloudEntityId(entity.id)]: ['details'] } : undefined).catch(() => undefined)
  if (!result.ok) {
    throw new Error(
      typeof result.value === 'string'
        ? `Your GM changed ${field.key} a moment ago: it’s ${result.value.trim() || 'empty'} now. Check it, then try again.`
        : 'That detail isn’t on your sheet any more. Your GM may have changed it.',
    )
  }
  tellOtherPlayers(cloudId)
}

/**
 * A player changes the wants and hooks the table knows on the character they play (Entity.hooks). The
 * server writes it only if the list is still as `seen` (this copy's), so a change the GM made a moment
 * ago is never written over: the copy refreshes and the player is asked to make theirs again. Lines
 * sent back unchanged keep the GM's own words on the server; the GM's private ones are never touched.
 */
export async function setMyHooks(cloudId: string, entity: Entity, hooks: Hook[]) {
  const { data, error } = await supabase.rpc('set_my_hooks', { wid: cloudId, eid: cloudEntityId(entity.id), hooks, seen: entity.hooks ?? [] })
  if (error?.code === 'PGRST202') throw new Error('Changing these isn’t switched on for this world yet. Tell your GM instead.')
  if (error) throw new Error(error.message)
  await loadMemberWorld(cloudId).catch(() => undefined)
  if ((data as { ok?: boolean } | null)?.ok === false) throw new Error('Your GM changed these a moment ago, so nothing was saved. Here they are now: make your change again.')
  tellOtherPlayers(cloudId)
}

/** A group note someone else saved while this player was typing. */
export interface NoteClash {
  body: string
  updatedBy: string
  updatedAt: string
}

/**
 * Saves a player's note on a page ('' for the scratchpad), private or for the whole group. For a group
 * note, `expected` is when the note was last saved as this player saw it: if someone else has saved
 * since, nothing is written and their version comes back. Pass null to save anyway.
 */
export async function savePlayerNote(cloudId: string, localEntityId: string, shared: boolean, body: string, expected: string | null = null, basedOn: string | null = null): Promise<NoteClash | null> {
  const args = { wid: cloudId, eid: localEntityId ? cloudEntityId(localEntityId) : '', shared, body, expected }
  // With the text the draft started from, a save from this player's other device is caught too (PLAYER-2).
  // A server without that yet (PGRST202: no such function) gets the call it knows.
  let { data, error } = await supabase.rpc('save_player_note', { ...args, based_on: basedOn })
  if (error?.code === 'PGRST202') ({ data, error } = await supabase.rpc('save_player_note', args))
  if (error) throw error
  const clash = data as NoteClash | null
  await db.worlds
    .where('id')
    .equals(memberWorldId(cloudId))
    .modify((w) => {
      if (!w.shared) return
      const notes = (w.shared.notes ?? []).filter((n) => !(n.entityId === localEntityId && n.shared === shared))
      notes.push(clash ? { entityId: localEntityId, shared, ...clash } : { entityId: localEntityId, shared, body, updatedBy: w.shared.me, updatedAt: new Date().toISOString() })
      w.shared.notes = notes
    })
  if (shared && !clash) tellOtherPlayers(cloudId)
  return clash
}

/** The group's notes in a world (for the GM). entityId is the GM's own page id, or '' for the scratchpad. */
export async function listGroupNotes(worldId: string): Promise<PlayerNote[]> {
  const { data, error } = await supabase.from('player_notes').select('entity_id, body, updated_by, updated_at').eq('world_id', worldId).eq('scope', 'group')
  if (error) throw error
  return data.map((r) => ({ entityId: r.entity_id, shared: true, body: r.body, updatedBy: r.updated_by, updatedAt: r.updated_at }))
}

/** Everyone's answers to proposed session dates (for the GM). */
export async function listAvailability(worldId: string): Promise<NonNullable<SharedInfo['availability']>> {
  const { data, error } = await supabase.from('availability').select('option_id, user_id, answer').eq('world_id', worldId)
  if (error) throw error
  return data.map((r) => ({ optionId: r.option_id, userId: r.user_id, answer: r.answer }))
}

/** A player says whether they can make a proposed date (null takes the answer back). */
export async function setAvailability(cloudId: string, optionId: string, answer: Availability | null) {
  const { error } = await supabase.rpc('set_availability', { wid: cloudId, option_id: optionId, answer })
  if (error) throw error
  await db.worlds
    .where('id')
    .equals(memberWorldId(cloudId))
    .modify((w) => {
      if (!w.shared?.me) return
      const me = w.shared.me
      const rest = (w.shared.availability ?? []).filter((a) => !(a.optionId === optionId && a.userId === me))
      w.shared.availability = answer ? [...rest, { optionId, userId: me, answer }] : rest
    })
  tellOtherPlayers(cloudId)
}

// ---- Questions to the GM ----

/** A player asks the GM something about a page ('' for anything else). */
export async function askQuestion(cloudId: string, localEntityId: string, body: string) {
  const { data, error } = await supabase.rpc('ask_question', { wid: cloudId, eid: localEntityId ? cloudEntityId(localEntityId) : '', body })
  if (error) throw error
  await db.worlds
    .where('id')
    .equals(memberWorldId(cloudId))
    .modify((w) => {
      if (!w.shared) return
      w.shared.questions = [...(w.shared.questions ?? []), { id: data as string, entityId: localEntityId, body, createdAt: new Date().toISOString() }]
    })
}

/** A player takes back a question they asked. */
export async function withdrawQuestion(cloudId: string, questionId: string) {
  const { error } = await supabase.rpc('withdraw_question', { qid: questionId })
  if (error) throw error
  await db.worlds
    .where('id')
    .equals(memberWorldId(cloudId))
    .modify((w) => {
      if (w.shared) w.shared.questions = (w.shared.questions ?? []).filter((q) => q.id !== questionId)
    })
}

/** Every player's questions in a world (for the GM), newest first. entityId is the GM's own page id. */
export const listQuestions = (worldId: string) => oneAnswer('questions', worldId, () => fetchQuestions(worldId))

async function fetchQuestions(worldId: string): Promise<PlayerQuestion[]> {
  const { data, error } = await supabase
    .from('player_questions')
    .select('id, entity_id, user_id, body, answer, answered_at, created_at')
    .eq('world_id', worldId)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data.map((r) => ({ id: r.id, entityId: r.entity_id, userId: r.user_id, body: r.body, answer: r.answer, answeredAt: r.answered_at, createdAt: r.created_at }))
}

/** The GM answers (or changes an answer); an empty answer marks it unanswered again. */
export async function answerQuestion(worldId: string, questionId: string, answer: string) {
  const a = answer.trim()
  const { error } = await supabase
    .from('player_questions')
    .update({ answer: a || null, answered_at: a ? new Date().toISOString() : null })
    .eq('world_id', worldId)
    .eq('id', questionId)
  if (error) throw error
  askAfresh(worldId)
  await tellPlayers(worldId)
}

export async function deleteQuestion(worldId: string, questionId: string) {
  const { error } = await supabase.from('player_questions').delete().eq('world_id', worldId).eq('id', questionId)
  if (error) throw error
  askAfresh(worldId)
  await tellPlayers(worldId)
}

export async function leaveWorld(cloudId: string) {
  // The server first: only once it has let you go is the copy here taken away (PLAYERS-4). Offline, it
  // used to go from the device alone, with your notes and your character's claim still on the server.
  const { data: auth, error: signedIn } = await supabase.auth.getSession()
  if (signedIn) throw signedIn
  if (!auth.session) throw new Error('You’re signed out, so you’re still in this world. Sign in, then leave.')
  const { error } = await supabase.from('world_members').delete().eq('world_id', cloudId).eq('user_id', auth.session.user.id)
  if (error) throw error
  leaveRooms(cloudId)
  await deleteLocalCopy(memberWorldId(cloudId))
  // What this device kept about it goes too: pages opened, unsent notes, the welcome, the view picked.
  // Every such key names the world by its long id. A GM's own copy of the world on this device has that very
  // id, so with one here only what names the player's copy goes: the rest is the GM's own settings.
  const names = (await db.worlds.get(cloudId)) ? memberWorldId(cloudId) : cloudId
  try {
    for (const store of [localStorage, sessionStorage]) for (const key of Object.keys(store)) if (key.includes(names)) store.removeItem(key)
  } catch {
    // Storage blocked: nothing was kept.
  }
}

/** Worlds joined with an invite that are saved on this device (read-only player copies). */
export const joinedHere = () => db.worlds.filter((w) => !!w.shared?.memberOf).toArray()

/**
 * Removes this device's copies of joined worlds (when signing out on a shared computer, say).
 * Only the copies here: you stay a member, and Home lists them to open again once you sign back in.
 */
export async function removeJoinedCopies() {
  for (const w of await joinedHere()) await deleteLocalCopy(w.id)
}

export async function deleteLocalCopy(worldId: string) {
  await db.transaction('rw', [db.worlds, db.campaigns, db.entities, db.maps, db.pins, db.sessions, db.assets, db.reputation], async () => {
    for (const t of [db.campaigns, db.entities, db.maps, db.pins, db.sessions, db.assets, db.reputation] as const) await t.where({ worldId }).delete()
    await db.worlds.delete(worldId)
  })
}

/** Worlds you've joined as a player (for opening them on another device). */
export async function listMyMemberships(): Promise<{ cloudId: string; name: string }[]> {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) return []
  const { data, error } = await supabase.rpc('my_memberships')
  if (error) throw error
  return ((data ?? []) as { cloudId: string; name: string | null }[]).map((r) => ({ cloudId: r.cloudId, name: r.name || 'A world' }))
}

/** Remembers an invite across signing up (the confirmation email opens the app without it). */
/**
 * An invite someone opened while signed out, so the app can bring them back to it after they sign in
 * (Google sends them to the front page) or confirm their email. Kept for a day at most, and dropped as
 * soon as a signed-in person sees the invite page: otherwise an invite opened once and left would send
 * the front page back to it every time, and the Back button could never get past it.
 */
const INVITE_KEY = 'codex.pendingInvite'
const INVITE_KEEP_MS = 24 * 3600 * 1000
export const pendingInvite = {
  get: (): string | null => {
    try {
      const raw = localStorage.getItem(INVITE_KEY)
      if (!raw) return null
      // Older versions kept the bare token with no date: treat it as stale.
      const saved = raw.startsWith('{') ? (JSON.parse(raw) as { token?: string; at?: number }) : {}
      if (saved.token && saved.at && Date.now() - saved.at < INVITE_KEEP_MS) return saved.token
      localStorage.removeItem(INVITE_KEY)
      return null
    } catch {
      return null
    }
  },
  set: (token: string | null) => {
    try {
      if (token) localStorage.setItem(INVITE_KEY, JSON.stringify({ token, at: Date.now() }))
      else localStorage.removeItem(INVITE_KEY)
    } catch {
      // Storage blocked; the player can open the invite link again.
    }
  },
}

// ---- GM replies in the party's notes ----

/** The GM adds a line, signed "GM", to the party's shared notes on a page ('' for the scratchpad). */
export async function replyInGroupNotes(worldId: string, entityId: string, line: string) {
  const { error } = await supabase.rpc('gm_note_reply', { wid: worldId, eid: entityId, line })
  if (error) throw error
  await tellPlayers(worldId)
}

// ---- Players buy from an open shop ----

/** What the server says after a purchase: the item the party now has (the GM's id), what it cost, and what that coin has left. */
export interface Bought {
  id: string
  name: string
  amount: number
  coin: string
  left: number
  /** Every coin it cost, with what that line of the purse has left (a server from before 30 December 2026 leaves it out). */
  paid?: { amount: number; coin: string; left: number }[]
}

/**
 * A player buys one of an item from a shop the GM opened for buying. `price` is the price as this
 * player sees it: if the GM changed it meanwhile, the server refuses and says the new one. The server
 * takes the price from the party's purse and moves the item (one of a stack) into the party's stash.
 * What this app read in the price goes along: a server that reads something else sells nothing. A server
 * that doesn't know that call yet reads prices the old way, so it is only asked for a price both ways
 * read the same (20261230140001_shop_prices.sql says what happens for each pair of old and new).
 */
export async function buyItem(cloudId: string, localItemId: string, price: string): Promise<Bought> {
  const args = { wid: cloudId, eid: cloudEntityId(localItemId), price }
  let { data, error } = await supabase.rpc('buy_item', { ...args, reading: readPrices(price) ?? [] })
  if (error?.code === 'PGRST202') {
    if (!readsAsBefore(price)) throw new Error('A price written like this can’t be bought here yet. Ask your GM for it instead.')
    ;({ data, error } = await supabase.rpc('buy_item', args))
  }
  if (error?.code === 'PGRST202') throw new Error('Buying isn’t switched on for this world yet. Use “I’d like this” to ask your GM instead.')
  if (error) throw new Error(error.message)
  await loadMemberWorld(cloudId, { [(data as Bought).id]: ['new', 'changed hands'] }).catch(() => undefined)
  tellOtherPlayers(cloudId)
  return data as Bought
}

// ---- Players' new characters ----

export interface CharacterSheet {
  name: string
  summary: string
  fields: { key: string; value: string }[]
  playerBody: string
  /** A picture the player uploaded with it (uploadPortrait): on a yes, the server makes it one of the world's files. */
  portrait?: string
}

export interface CharacterRequest {
  id: string
  userId: string
  sheet: CharacterSheet
  status: 'pending' | 'approved' | 'declined'
  gmNote: string
  createdAt: string
}

const toRequest = (r: Record<string, unknown>): CharacterRequest => ({
  id: r.id as string,
  userId: r.user_id as string,
  sheet: r.sheet as CharacterSheet,
  status: r.status as CharacterRequest['status'],
  gmNote: (r.gm_note as string) ?? '',
  createdAt: r.created_at as string,
})

/** A player sends the GM a character they've written up. */
export async function requestCharacter(cloudId: string, sheet: CharacterSheet) {
  const { error } = await supabase.rpc('request_character', { wid: cloudId, sheet })
  if (error) throw error
}

/** A player's own requests in a world (waiting or turned down; approved ones are just their character). */
export async function listMyCharacterRequests(cloudId: string): Promise<CharacterRequest[]> {
  const { data: auth } = await supabase.auth.getUser()
  const { data, error } = await supabase
    .from('character_requests')
    .select('id, user_id, sheet, status, gm_note, created_at')
    .eq('world_id', cloudId)
    .eq('user_id', auth.user?.id ?? '')
    .neq('status', 'approved')
    .order('created_at')
  if (error) throw error
  return data.map(toRequest)
}

/**
 * A player's own approved requests that came with a note from the GM ("Welcome aboard!"). The request
 * stays on the server after it's approved and its player may read it, so the note is fetched from there.
 * `me` is their user id (the world's shared.me); the server only ever hands a player their own requests.
 */
export async function listMyApprovalNotes(cloudId: string, me: string): Promise<CharacterRequest[]> {
  const { data, error } = await supabase
    .from('character_requests')
    .select('id, user_id, sheet, status, gm_note, created_at')
    .eq('world_id', cloudId)
    .eq('user_id', me)
    .eq('status', 'approved')
    .neq('gm_note', '')
    .order('created_at')
  if (error) throw error
  return data.map(toRequest)
}

export async function withdrawCharacterRequest(id: string) {
  const { error } = await supabase.rpc('withdraw_character_request', { rid: id })
  if (error) throw error
}

/** New characters waiting for the GM. */
export async function listCharacterRequests(worldId: string): Promise<CharacterRequest[]> {
  const { data, error } = await supabase
    .from('character_requests')
    .select('id, user_id, sheet, status, gm_note, created_at')
    .eq('world_id', worldId)
    .eq('status', 'pending')
    .order('created_at')
  if (error) throw error
  return data.map(toRequest)
}

/** The GM answers. Approving needs the id of the page the GM's app made for the character. */
export async function answerCharacterRequest(worldId: string, id: string, approve: boolean, note: string, entityId = '') {
  const { error } = await supabase.rpc('answer_character_request', { rid: id, approve, note, eid: entityId })
  if (error) throw error
  askAfresh(worldId)
  await tellPlayers(worldId)
}

// ---- Players' suggested edits and new pages ----

/** What a player suggests: a page's name, line and text. `base` is what they saw (for an edit). */
export interface SuggestedPage {
  name: string
  summary: string
  body: string
  base?: { name: string; summary: string; body: string }
}

export interface PageSuggestion {
  id: string
  userId: string
  /** The GM's page id ('' for a new page; once a new page is taken, the page made for it). */
  entityId: string
  suggestion: SuggestedPage
  status: 'pending' | 'accepted' | 'declined'
  gmNote: string
  createdAt: string
  updatedAt: string
}

const toSuggestion = (r: Record<string, unknown>): PageSuggestion => ({
  id: r.id as string,
  userId: r.user_id as string,
  entityId: (r.entity_id as string) ?? '',
  suggestion: r.suggestion as SuggestedPage,
  status: r.status as PageSuggestion['status'],
  gmNote: (r.gm_note as string) ?? '',
  createdAt: r.created_at as string,
  updatedAt: (r.updated_at as string) ?? (r.created_at as string),
})
const SUGGESTION_COLUMNS = 'id, user_id, entity_id, suggestion, status, gm_note, created_at, updated_at'

/** A player sends a suggestion: for a page in their copy (its local id), or a new page (''). */
export async function suggestPage(cloudId: string, localEntityId: string, suggestion: SuggestedPage) {
  const { error } = await supabase.rpc('suggest_page', { wid: cloudId, eid: localEntityId ? cloudEntityId(localEntityId) : '', suggestion })
  if (error) throw error
}

/** A player's own suggestions in a world, newest first (the server only hands a player their own). */
export async function listMySuggestions(cloudId: string, me: string): Promise<PageSuggestion[]> {
  const { data, error } = await supabase.from('page_suggestions').select(SUGGESTION_COLUMNS).eq('world_id', cloudId).eq('user_id', me).order('created_at', { ascending: false })
  if (error) throw error
  return data.map(toSuggestion)
}

/** A player takes back a waiting suggestion, or clears away an answered one. */
export async function withdrawSuggestion(id: string) {
  const { error } = await supabase.rpc('withdraw_suggestion', { sid: id })
  if (error) throw error
}

/** Suggestions waiting for the GM. */
export async function listSuggestions(worldId: string): Promise<PageSuggestion[]> {
  const { data, error } = await supabase.from('page_suggestions').select(SUGGESTION_COLUMNS).eq('world_id', worldId).eq('status', 'pending').order('created_at')
  if (error) throw error
  return data.map(toSuggestion)
}

/** The GM answers. Taking a new page names the page the GM's app made for it. */
export async function answerSuggestion(worldId: string, id: string, accept: boolean, note: string, entityId = '') {
  const { error } = await supabase.rpc('answer_suggestion', { sid: id, accept, note, eid: entityId })
  if (error) throw error
  await tellPlayers(worldId)
}
