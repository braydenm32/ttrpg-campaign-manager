/**
 * Session audio recording.
 *  - "mic": one microphone in the room (in-person play).
 *  - "mic+system": microphone mixed with audio from another tab or app the GM shares
 *    (Discord, Zoom, Foundry in a browser tab), for online play.
 */
export type RecordSource = 'mic' | 'mic+system'

export interface ActiveRecording {
  stop: () => Promise<Blob>
  startedAt: number
  mime: string
}

/**
 * Something wrong with the sound while recording, said the moment the browser says so:
 *  - stopped: nothing is being recorded any more (the microphone was unplugged, a headset went flat,
 *    the browser took the microphone back);
 *  - mic: the microphone stopped, but the shared audio is still recorded;
 *  - sharing: sharing stopped, so only the microphone is recorded;
 *  - muted: the microphone went quiet for now (another app took it, a locked phone); it may come back.
 */
export interface RecordingTrouble {
  kind: 'stopped' | 'mic' | 'sharing' | 'muted'
  at: number
}

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']

export function recordingSupported() {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

export function systemAudioSupported() {
  return !!navigator.mediaDevices?.getDisplayMedia
}

/**
 * Starts recording. onPiece gets each few seconds of audio as it's made, so it can be saved straight
 * away; onTrouble hears when the sound stops or goes quiet (undefined once it's back).
 */
export async function startRecording(
  source: RecordSource,
  onPiece?: (piece: Blob, totalBytes: number) => void,
  onTrouble?: (trouble: RecordingTrouble | undefined) => void,
): Promise<ActiveRecording> {
  const streams: MediaStream[] = []
  const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  streams.push(mic)

  let recordStream = mic
  let ctx: AudioContext | undefined
  if (source === 'mic+system') {
    let shared: MediaStream
    try {
      // Browsers require video in the request; we ignore the picture and keep the audio.
      shared = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
    } catch (err) {
      mic.getTracks().forEach((t) => t.stop())
      throw err
    }
    streams.push(shared)
    if (!shared.getAudioTracks().length) {
      streams.forEach((s) => s.getTracks().forEach((t) => t.stop()))
      throw new Error('No audio was shared. When choosing what to share, pick the tab or screen and tick "Share audio".')
    }
    ctx = new AudioContext()
    const dest = ctx.createMediaStreamDestination()
    ctx.createMediaStreamSource(mic).connect(dest)
    ctx.createMediaStreamSource(new MediaStream(shared.getAudioTracks())).connect(dest)
    recordStream = dest.stream
  }

  const mimeType = MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m))
  const rec = new MediaRecorder(recordStream, mimeType ? { mimeType, audioBitsPerSecond: 64000 } : undefined)
  const chunks: Blob[] = []
  let bytes = 0
  rec.ondataavailable = (e) => {
    if (e.data.size) {
      chunks.push(e.data)
      bytes += e.data.size
      onPiece?.(e.data, bytes)
    }
  }
  // The recorder can stop by itself (when the microphone it records ends): this settles either way,
  // after its last piece has arrived.
  const ended = new Promise<void>((resolve) => rec.addEventListener('stop', () => resolve(), { once: true }))
  let stopping = false
  const trouble = (kind: RecordingTrouble['kind'] | undefined) => {
    if (!stopping) onTrouble?.(kind && { kind, at: Date.now() })
  }
  rec.addEventListener('stop', () => trouble('stopped'))
  rec.addEventListener('error', () => trouble('stopped'))
  for (const t of mic.getAudioTracks()) {
    t.addEventListener('ended', () => trouble(ctx ? 'mic' : 'stopped'))
    t.addEventListener('mute', () => trouble('muted'))
    t.addEventListener('unmute', () => trouble(undefined))
  }
  if (ctx) for (const t of streams[1].getAudioTracks()) t.addEventListener('ended', () => trouble('sharing'))
  rec.start(5000)

  return {
    startedAt: Date.now(),
    mime: rec.mimeType || mimeType || 'audio/webm',
    stop: async () => {
      stopping = true
      if (rec.state !== 'inactive') rec.stop()
      // Never wait for ever: a recorder that stopped by itself has said so already.
      await Promise.race([ended, new Promise((r) => setTimeout(r, 4000))])
      streams.forEach((s) => s.getTracks().forEach((t) => t.stop()))
      ctx?.close().catch(() => {})
      return new Blob(chunks, { type: rec.mimeType || 'audio/webm' })
    },
  }
}

export function formatTime(seconds: number) {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
