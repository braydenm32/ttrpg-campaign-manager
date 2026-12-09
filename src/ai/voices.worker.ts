/// <reference lib="webworker" />
// Turns short pieces of a recording into voice prints (one list of numbers per piece, close together
// for the same voice), off the main thread. Used by "Tell voices apart" (src/ai/voices.ts).
import { AutoModelForXVector, AutoProcessor, type PreTrainedModel, type Processor } from '@huggingface/transformers'

export type VoiceRequest = { type: 'load'; model: string } | { type: 'embed'; id: number; clips: Float32Array[] }

export type VoiceResponse =
  | { type: 'download'; loaded: number; total: number }
  | { type: 'ready' }
  | { type: 'embeddings'; id: number; vectors: Float32Array[] }
  | { type: 'error'; message: string }

let processor: Processor | undefined
let model: PreTrainedModel | undefined
const post = (m: VoiceResponse, transfer: Transferable[] = []) => self.postMessage(m, transfer)

/** Download progress over every file of the model, however the library reports it. */
const files = new Map<string, { loaded: number; total: number }>()
function progress(p: { status: string; file?: string; loaded?: number; total?: number }) {
  if (p.status === 'progress_total') return post({ type: 'download', loaded: p.loaded ?? 0, total: p.total ?? 0 })
  if (p.status !== 'progress' || !p.file) return
  files.set(p.file, { loaded: p.loaded ?? 0, total: p.total ?? 0 })
  let loaded = 0
  let total = 0
  for (const f of files.values()) {
    loaded += f.loaded
    total += f.total
  }
  post({ type: 'download', loaded, total })
}

async function load(name: string) {
  // On the processor (WebAssembly), with the smaller 8-bit copy of the model: slower than a graphics
  // card would be, but it runs the same on every device.
  processor = await AutoProcessor.from_pretrained(name, { progress_callback: progress })
  model = await AutoModelForXVector.from_pretrained(name, { device: 'wasm', dtype: 'q8', progress_callback: progress })
  post({ type: 'ready' })
}

async function embed(clip: Float32Array) {
  const inputs = await processor!(clip)
  const out = (await model!(inputs)) as { embeddings: { data: Float32Array } }
  const v = Float32Array.from(out.embeddings.data)
  // Unit length, so comparing two is one sum.
  let n = 0
  for (const x of v) n += x * x
  n = Math.sqrt(n) || 1
  for (let i = 0; i < v.length; i++) v[i] /= n
  return v
}

self.onmessage = async (e: MessageEvent<VoiceRequest>) => {
  const msg = e.data
  try {
    if (msg.type === 'load') return await load(msg.model)
    if (!processor || !model) throw new Error('The voice model is not loaded yet.')
    const vectors: Float32Array[] = []
    for (const clip of msg.clips) vectors.push(await embed(clip))
    post({ type: 'embeddings', id: msg.id, vectors }, vectors.map((v) => v.buffer))
  } catch (err) {
    post({ type: 'error', message: (err as Error).message || String(err) })
  }
}
