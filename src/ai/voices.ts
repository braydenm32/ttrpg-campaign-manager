import type { TranscriptLine } from '../db'
import { audioWindows } from './device'
import { clipsIn, groupVoices, letterLines, matchVoices } from './voiceSums'
import { savedVoices } from './voicesSaved'
import type { VoiceRequest, VoiceResponse } from './voices.worker'

/**
 * "Tell voices apart": speaker names for a transcript made on this device. Whisper writes down the
 * words but not who said them, so a second pass listens to each line again with a small voice model
 * (WavLM, run on the device like Whisper: downloaded once, then offline), which gives each line a
 * voice print. The prints are grouped into as many voices as the GM says were talking, and each line
 * gets its voice's letter (A, B…, in the order they first speak), as cloud transcripts have. The GM
 * names the letters as usual.
 *
 * Voices named before: when the GM names a letter, that voice's print is kept on this device under
 * the name (never in the world, a backup or the cloud: a voice print is personal), so the next
 * session's voices that match are named by themselves. "Forget saved voices" clears them.
 */

export const VOICE_MODEL = 'Xenova/wavlm-base-plus-sv'
const RATE = 16000

export interface VoiceProgress {
  phase: 'download' | 'listen' | 'group'
  fraction: number
  detail: string
}

export interface VoicesResult {
  /** A letter for each line (undefined only when nothing could be heard at all). */
  labels: (string | undefined)[]
  /** Each letter's voice print, kept on this device for naming. */
  prints: Record<string, Float32Array>
  /** Letters named from voices named before. */
  named: Record<string, string>
}

/** Listens to every line again and groups them into `voices` speakers. */
export async function tellVoicesApart(opts: {
  blob: Blob
  lines: TranscriptLine[]
  voices: number
  worldId: string
  signal: AbortSignal
  onProgress: (p: VoiceProgress) => void
}): Promise<VoicesResult> {
  const worker = new Worker(new URL('./voices.worker.ts', import.meta.url), { type: 'module' })
  let waiting: { resolve: (m: VoiceResponse) => void; reject: (e: Error) => void } | undefined
  const abort = () => {
    worker.terminate()
    waiting?.reject(new DOMException('Cancelled', 'AbortError'))
  }
  opts.signal.addEventListener('abort', abort)
  worker.onmessage = (e: MessageEvent<VoiceResponse>) => {
    const m = e.data
    if (m.type === 'download')
      opts.onProgress({
        phase: 'download',
        fraction: m.total ? m.loaded / m.total : 0,
        detail: m.total ? `Downloading the voice model (one time only): ${Math.round(m.loaded / 1e6)} of ${Math.round(m.total / 1e6)} MB` : 'Downloading the voice model (one time only)…',
      })
    else if (m.type === 'error') waiting?.reject(new Error(m.message))
    else waiting?.resolve(m)
  }
  worker.onerror = (e) => waiting?.reject(new Error(e.message || 'The voice model stopped working.'))
  const send = (req: VoiceRequest, transfer: Transferable[] = []) =>
    new Promise<VoiceResponse>((resolve, reject) => {
      waiting = { resolve, reject }
      worker.postMessage(req, transfer)
    })

  try {
    opts.onProgress({ phase: 'download', fraction: 0, detail: 'Loading the voice model…' })
    await send({ type: 'load', model: VOICE_MODEL }).catch((err: Error) => {
      if (err.name === 'AbortError') throw err
      throw new Error(
        /fetch|network|load/i.test(err.message)
          ? 'Couldn’t download the voice model. The first time needs an internet connection; after that it works offline.'
          : `The voice model couldn’t start on this device: ${err.message}`,
      )
    })
    const end = opts.lines.reduce((m, l) => Math.max(m, l.end), 0)
    const heard: { line: number; print: Float32Array }[] = []
    let id = 0
    const began = Date.now()
    for await (const w of audioWindows(opts.blob, 0)) {
      if (opts.signal.aborted) throw new DOMException('Cancelled', 'AbortError')
      const length = w.samples.length / RATE
      const clips = clipsIn(opts.lines, w.start, length)
      if (clips.length) {
        const audio = clips.map((c) => w.samples.slice(Math.floor((c.start - w.start) * RATE), Math.ceil((c.end - w.start) * RATE)))
        const res = await send({ type: 'embed', id: ++id, clips: audio }, audio.map((a) => a.buffer))
        if (res.type === 'embeddings') res.vectors.forEach((v, i) => heard.push({ line: clips[i].line, print: v }))
      }
      const at = w.start + length
      const rate = at / ((Date.now() - began) / 1000)
      const left = end && rate > 0 ? (end - at) / rate : 0
      opts.onProgress({
        phase: 'listen',
        fraction: end ? Math.min(1, at / end) : 0,
        detail: `Listened to ${Math.round(Math.min(at, end) / 60)} of ${Math.round(end / 60)} minutes${left > 60 ? `, about ${Math.round(left / 60)} min to go` : ''}`,
      })
      if (at >= end) break
    }
    if (!heard.length) throw new Error('No line in this transcript was long enough to tell whose voice it is.')
    opts.onProgress({ phase: 'group', fraction: 1, detail: 'Telling the voices apart…' })
    // Let the progress show before the sums hold the page for a moment.
    await new Promise((r) => setTimeout(r, 30))
    const { of, centres } = groupVoices(
      heard.map((h) => h.print),
      opts.voices,
    )
    const { labels, letters } = letterLines(
      opts.lines,
      heard.map((h, i) => ({ line: h.line, voice: of[i] })),
    )
    const prints: Record<string, Float32Array> = {}
    for (const [voice, label] of letters) prints[label] = centres[voice]
    return { labels, prints, named: matchVoices(prints, savedVoices(opts.worldId)) }
  } finally {
    opts.signal.removeEventListener('abort', abort)
    worker.terminate()
  }
}
