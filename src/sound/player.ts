import { useSyncExternalStore } from 'react'
import { db, type Sound } from '../db'
import { syrinscape } from './syrinscape'

/**
 * Plays soundboard buttons. Uploaded files play right here; Syrinscape buttons tell the GM's
 * Syrinscape player to start or stop. Playing carries on while the GM moves around the app.
 */

interface Playing {
  audio?: HTMLAudioElement
  url?: string
  sound?: Sound
}

const playing = new Map<string, Playing>()
/** Syrinscape moods marked as playing; Syrinscape plays one mood at a time. */
const moods = new Set<string>()
let snapshot: string[] = []
const listeners = new Set<() => void>()
const changed = () => {
  snapshot = [...playing.keys()]
  listeners.forEach((l) => l())
}

/** The ids of the buttons playing now (Syrinscape buttons count as playing until stopped here). */
export function usePlaying() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => snapshot,
  )
}

/** Syrinscape buttons whose "play" is on its way, so a quick second tap doesn't send it twice. */
const sending = new Set<string>()

export async function play(sound: Sound) {
  if (playing.has(sound.id) || sending.has(sound.id)) return
  if (sound.source === 'syrinscape') {
    if (!sound.syrinscape) return
    sending.add(sound.id)
    try {
      await syrinscape.send(sound.syrinscape, 'play')
    } finally {
      sending.delete(sound.id)
    }
    // Elements are one-off sounds; only moods keep "playing".
    if (sound.syrinscape.kind === 'mood') {
      // Starting a mood replaces any other mood in Syrinscape.
      for (const id of moods) playing.delete(id)
      moods.clear()
      moods.add(sound.id)
      playing.set(sound.id, { sound })
      changed()
    }
    return
  }
  // Marked as playing before the file is read, so a quick second tap stops it instead of starting a
  // second copy that nothing could stop.
  const mine: Playing = { sound }
  playing.set(sound.id, mine)
  changed()
  const asset = sound.assetId ? await db.assets.get(sound.assetId).catch(() => undefined) : undefined
  if (playing.get(sound.id) !== mine) return
  if (!asset) {
    stopLocal(sound.id)
    throw new Error('The file for this sound is missing. It may still be syncing from another device.')
  }
  const url = URL.createObjectURL(asset.blob)
  const audio = new Audio(url)
  audio.loop = sound.loop
  audio.volume = Math.max(0, Math.min(1, sound.volume))
  audio.onended = () => stopLocal(sound.id)
  mine.audio = audio
  mine.url = url
  try {
    await audio.play()
  } catch (err) {
    // Stopped again before it started: nothing went wrong.
    if (playing.get(sound.id) !== mine) return
    stopLocal(sound.id)
    throw err
  }
}

function stopLocal(id: string) {
  const p = playing.get(id)
  if (!p) return
  p.audio?.pause()
  if (p.url) URL.revokeObjectURL(p.url)
  playing.delete(id)
  moods.delete(id)
  changed()
}

export async function stop(sound: Sound) {
  if (sound.source === 'syrinscape' && sound.syrinscape) await syrinscape.send(sound.syrinscape, 'stop')
  stopLocal(sound.id)
}

export const toggle = (sound: Sound) => (playing.has(sound.id) ? stop(sound) : play(sound))

/** The sounds behind `ids` (from `usePlaying`): their names, for a Stop that says what it stops. */
export const soundsOf = (ids: string[]) => ids.flatMap((id) => playing.get(id)?.sound ?? [])

/** Quiet, now: everything playing here stops, a Syrinscape mood too. What wouldn't stop is thrown once the rest is quiet. */
export async function stopPlaying() {
  const failed = (await Promise.allSettled(soundsOf(snapshot).map((s) => stop(s)))).find((r) => r.status === 'rejected')
  if (failed) throw failed.reason
}

/**
 * What's playing now that isn't one of the world's saved buttons: a mood started straight from a
 * Syrinscape soundset. Players' "now playing" lists these too.
 */
export const playingUnsaved = (ids: string[], saved: Sound[]) => {
  const have = new Set(saved.map((s) => s.id))
  return ids.filter((id) => !have.has(id)).flatMap((id) => playing.get(id)?.sound ?? [])
}

/** Changes the volume of a file that's playing now. */
export function setLiveVolume(id: string, volume: number) {
  const a = playing.get(id)?.audio
  if (a) a.volume = Math.max(0, Math.min(1, volume))
}

/** Stops the music playing (looping sounds and Syrinscape moods) except one, so a scene's music takes over from the last. */
export async function stopMusicExcept(keepId: string) {
  for (const [id, p] of [...playing]) {
    const s = p.sound
    if (id === keepId || !s) continue
    if (s.loop || s.syrinscape?.kind === 'mood') await stop(s).catch(() => stopLocal(id))
  }
}

/** Stops every file here, and everything in Syrinscape if it's set up. */
export async function stopAll() {
  for (const id of [...playing.keys()]) stopLocal(id)
  if (syrinscape.token()) await syrinscape.stopAll()
}
