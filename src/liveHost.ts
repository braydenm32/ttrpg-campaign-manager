/**
 * Which of the GM's devices keeps a shown map live (src/liveMap.tsx, LiveMapHost): the sums, and what
 * this device remembers of them (localStorage, never in a world). One window of a device does the work
 * (the Web Lock `atlas-live:<map>`); between devices it goes by claims said in the GM's room
 * (`live-host`, src/cloud/liveMap.ts), where only GMs can send.
 *
 *  - A device claims a map when it shows it, changes its fog, or (the master screen) opens on it or
 *    moves something on it (fogChangedHere in src/fog.ts). A claim says when (`at`: this device's clock,
 *    but never before a claim it has heard, claimTime) and which device. The window keeping the map live
 *    says this device's claim when it begins to (so after a claim that made this device the one) and
 *    each time the GM's room connects again; never for each move.
 *  - A device keeping the map live that hears another device's claim steps down if that claim outranks
 *    its own (outranks: the later, and of two at the same moment the larger device id), so two claims made
 *    at once (two devices taking over after the same release) still leave exactly one. If its own claim
 *    outranks the one heard (that device never heard it: it was offline, or its clock is behind), it says
 *    its own claim once more, unchanged, so that device steps down. Hearing never makes a device claim,
 *    so nothing said can bring on an answer that brings on another.
 *  - A device that goes away for good with no other GM window of its own open on the world says it
 *    lets the map go (`released`, best effort); a GM device that hears that, has the world open and isn't
 *    keeping the map live takes it over after a random wait of up to RELEASE_WAIT, unless it hears a
 *    claim meanwhile.
 *  - A device that isn't keeping the map live, and has heard nothing from a device keeping it live
 *    (a list of the map, an answer to a try, a cover) for HOST_QUIET, takes the map over when a
 *    player's try arrives or the pins it would send change, if still nothing is heard DEAD_GRACE later:
 *    the device keeping it live has gone to sleep or lost its connection. A quiet table with no tries and
 *    no changes notices nothing, and needs nothing.
 */

/** A claim: when (by the claiming device's clock, see claimTime) and which device. */
export interface Claim {
  at: number
  device: string
}

/** Whether claim `b` outranks claim `a` (none: always): the later one, and of two at the same moment the larger device id. */
export const outranks = (b: Claim, a: Claim | undefined) => !a || b.at > a.at || (b.at === a.at && b.device > a.device)

/** The time a claim made now says: this device's clock, but never before the latest claim it has heard, so a device whose clock is behind still takes over once it has heard the others. */
export const claimTime = (now: number, heard: number) => Math.max(now, heard + 1)

/**
 * What a device does on hearing another device's claim on a map it has up: nothing while it doesn't
 * keep the map live; else it steps down when that claim outranks its own, and otherwise says its own
 * claim once more (that device never heard it, or its clock is behind), so the other steps down.
 */
export function onClaimHeard(here: boolean, mine: Claim | undefined, heard: Claim): 'none' | 'down' | 'again' {
  if (!here) return 'none'
  return outranks(heard, mine) ? 'down' : 'again'
}

/** The longest wait before taking over after a release. */
export const RELEASE_WAIT = 2000
/** The wait before taking over after a release: random, up to RELEASE_WAIT, so two devices seldom both claim (and if they do, outranks leaves one). */
export const releaseWait = (r = Math.random()) => Math.floor(Math.max(0, Math.min(0.999, r)) * RELEASE_WAIT)

/** Whether a device takes the map over once its wait after a release is up: only if it isn't keeping it live and has heard no claim since the release. */
export const takesOverAfterRelease = (o: { here: boolean; releaseHeard: number; claimHeard: number }) => !o.here && o.claimHeard < o.releaseHeard

/** No `map` heard from any device for this long while the map is shown: the device keeping it live may be gone. */
export const HOST_QUIET = 20_000
/** And still nothing heard this long after a try or a change: this device takes the map over. */
export const DEAD_GRACE = 3000

/** Whether the device keeping a map live looks gone: nothing heard from it (or any device) for HOST_QUIET. */
export const hostLooksGone = (lastHeard: number, now: number) => now - lastHeard > HOST_QUIET

// ---------- what this device remembers (shared by its windows) ----------

const claimKey = (mapId: string) => `atlas.liveClaim.${mapId}`
const heardKey = (mapId: string) => `atlas.liveHeard.${mapId}`
const memory = new Map<string, number>()

function read(key: string) {
  try {
    const v = Number(localStorage.getItem(key))
    if (Number.isFinite(v) && v > 0) return v
    return 0
  } catch {
    return memory.get(key) ?? 0
  }
}

function write(key: string, v: number) {
  memory.set(key, v)
  try {
    localStorage.setItem(key, String(v))
  } catch {
    // Storage blocked: this window remembers.
  }
}

/** This device's latest claim on a map (its time; 0: none). */
export const claimHere = (mapId: string) => read(claimKey(mapId))

/** Notes a claim made here now (fogChangedHere): its time, never before a claim heard. Returns it. */
export function noteClaimHere(mapId: string, now = Date.now()) {
  const at = claimTime(now, read(heardKey(mapId)))
  write(claimKey(mapId), at)
  return at
}

/** Notes a claim heard from another device (only its time counts: the next claim here says later). */
export function noteClaimHeard(mapId: string, at: number) {
  if (Number.isFinite(at) && at > read(heardKey(mapId))) write(heardKey(mapId), at)
}
