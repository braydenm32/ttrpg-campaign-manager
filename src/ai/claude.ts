import { agreedTo, NOT_AGREED } from './agreed'
import type { BetaMessageParam, BetaTextBlockParam, BetaTool, BetaToolResultBlockParam } from '@anthropic-ai/sdk/resources/beta/messages'

/**
 * Talking to Claude with the GM's own Anthropic API key, straight from the browser. Every AI tool in
 * the app goes through here, so they all handle errors, refusals and costs the same way.
 */

/**
 * The Claude models the app uses or a GM can pick, with their prices in US dollars per million tokens
 * (Anthropic's price list, read on 30 December 2026; the same as in supabase/functions/ask-archivist).
 * Big jobs (recaps with world updates, continuity checks, prep) get the most capable one; small ones
 * (flavour, NPC lines, Archivist questions) a quicker one at half the price. Haiku, the cheapest, is
 * only for players' questions, when the GM picks it. The 5.5 ones are kept for a world still set to one.
 * `long`: what a model charges instead once one request reads more than LONG_PROMPT tokens.
 */
export const LONG_PROMPT = 100_000
export const MODELS = {
  'claude-opus-5-6': { name: 'Claude Opus 5.6', input: 4, output: 20, cachedRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-6': { name: 'Claude Sonnet 5.6', input: 2, output: 10, cachedRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { name: 'Claude Haiku 5.5', input: 0.1, output: 0.5, cachedRead: 0.01, cacheWrite: 0.125, long: { input: 0.5, output: 2.5, cachedRead: 0.05, cacheWrite: 0.625 } },
  'claude-opus-5-5': { name: 'Claude Opus 5.5', input: 4, output: 20, cachedRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { name: 'Claude Sonnet 5.5', input: 2, output: 10, cachedRead: 0.1, cacheWrite: 2.5 },
} as const
export type ClaudeModel = keyof typeof MODELS

/** For big jobs, and anything that doesn't say. */
export const MODEL: ClaudeModel = 'claude-opus-5-6'
/** For small, quick jobs. */
export const QUICK_MODEL: ClaudeModel = 'claude-sonnet-5-6'

/** "Claude Sonnet 5.6". */
export const modelName = (model: ClaudeModel) => MODELS[model].name

type Price = { input: number; output: number; cachedRead: number; cacheWrite: number }
type Prices = Price & { name: string; long?: Price }
/** What one request that read `prompt` tokens (cached ones too) is charged at. */
const priceFor = (p: Prices, prompt: number): Price => (p.long && prompt > LONG_PROMPT ? p.long : p)

/**
 * Models that can answer instead when the asked one declines (fallbacks: 'default'). They bill at
 * their own prices, in US dollars per million tokens as above.
 */
const FALLBACK_PRICES: Record<string, Prices> = {
  'claude-opus-5': { name: 'Claude Opus 5', input: 5, output: 25, cachedRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { name: 'Claude Opus 4.8', input: 5, output: 25, cachedRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5': { name: 'Claude Sonnet 5', input: 2, output: 10, cachedRead: 0.2, cacheWrite: 2.5 },
}

/** The prices of the model that actually answered; the asked one's when it isn't known here. */
const pricesOf = (model: string | null | undefined, asked: ClaudeModel): Prices =>
  (model && ((MODELS as Record<string, Prices>)[model] ?? FALLBACK_PRICES[model])) || MODELS[asked]

/** "Claude Opus 4.8", or the id itself for a model the app doesn't know. */
export const anyModelName = (model: string) => (MODELS as Record<string, Prices>)[model]?.name ?? FALLBACK_PRICES[model]?.name ?? model

/** Rough cost in US dollars of a job on that model. */
export const claudeCost = (model: ClaudeModel, input: number, output: number, cachedRead = 0, cacheWrite = 0) => {
  const p = priceFor(MODELS[model], input + cachedRead + cacheWrite)
  return (input * p.input + output * p.output + cachedRead * p.cachedRead + cacheWrite * p.cacheWrite) / 1e6
}

/**
 * About three characters per token. Both models cut English into smaller pieces than older Claudes
 * did (about four characters each), so this errs on the high side.
 */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3)

/**
 * Claude thinks before it answers, and thinking is billed like the answer. How much varies a lot, so
 * the price shown before a job is a range: the answer alone, up to the answer plus about twice as much
 * again in thinking.
 */
export const THINKING = 2

/** The price range of a job before it runs: low (the answer only) and high (with thinking). */
export const costRange = (model: ClaudeModel, input: number, expectOut: number) => ({
  low: claudeCost(model, input, expectOut),
  high: claudeCost(model, input, expectOut * (1 + THINKING)),
})

/** "about US$0.12", never "US$0.00". */
export const dollars = (usd: number) => `US$${Math.max(0.01, usd).toFixed(2)}`

/** "US$0.10 to US$0.30", or one figure when both ends round the same. */
export const dollarRange = ({ low, high }: { low: number; high: number }) =>
  dollars(low) === dollars(high) ? dollars(high) : `${dollars(low)} to ${dollars(high)}`

export interface ClaudeUsage {
  input: number
  output: number
  cachedRead: number
  cacheWrite: number
  /** What it cost, each part priced at the rate of the model that did it (a stand-in included). */
  usd?: number
  /** Set when another model answered instead of the one asked (Claude Opus 4.8, say). */
  servedBy?: string
}
export const usageCost = (model: ClaudeModel, u: ClaudeUsage) => u.usd ?? claudeCost(model, u.input, u.output, u.cachedRead, u.cacheWrite)

type UsageLike = { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null; model?: string | null }

/** A new, empty tally. */
export const noUsage = (): ClaudeUsage => ({ input: 0, output: 0, cachedRead: 0, cacheWrite: 0 })

/**
 * Adds one reply's use to `u`. When a model declined and another took over, the reply's `iterations`
 * list every attempt with its own model (the declined one still bills for what it wrote, and isn't in
 * the reply's own figures); otherwise the reply's own figures count, at its model's price.
 */
export function addUsage(u: ClaudeUsage, asked: ClaudeModel, message: { model: string; usage: UsageLike & { iterations?: unknown } }) {
  const listed = Array.isArray(message.usage.iterations)
    ? (message.usage.iterations as UsageLike[]).filter((it) => typeof it?.input_tokens === 'number' && typeof it.output_tokens === 'number')
    : []
  for (const it of listed.length ? listed : [message.usage]) {
    const read = it.cache_read_input_tokens ?? 0
    const write = it.cache_creation_input_tokens ?? 0
    const p = priceFor(pricesOf(it.model ?? message.model, asked), it.input_tokens + read + write)
    u.input += it.input_tokens
    u.output += it.output_tokens
    u.cachedRead += read
    u.cacheWrite += write
    u.usd = (u.usd ?? 0) + (it.input_tokens * p.input + it.output_tokens * p.output + read * p.cachedRead + write * p.cacheWrite) / 1e6
  }
  if (message.model && message.model !== asked) u.servedBy = message.model
  return u
}

/** "That cost about US$0.04 with Claude Sonnet 5.6." It names the model that stood in, if one did. */
export const costNote = (asked: ClaudeModel, u: ClaudeUsage, what = 'That') =>
  `${what} cost about ${dollars(usageCost(asked, u))} with ${u.servedBy ? `${anyModelName(u.servedBy)} (standing in for ${modelName(asked)})` : modelName(asked)}.`

export type { BetaMessageParam as ClaudeMessage }

/** A tool Claude can call, run here on this device (reading pages from the GM's own world). */
export interface LocalTool {
  name: string
  description: string
  input_schema: BetaTool['input_schema']
  run: (input: Record<string, unknown>) => Promise<string> | string
}

export interface AskOptions {
  apiKey: string
  /** Which Claude; the big one unless the job is small. */
  model?: ClaudeModel
  /** Instructions and material that stay the same between questions; cached so follow-ups are cheap. */
  system: string
  messages: BetaMessageParam[]
  tools?: LocalTool[]
  /** Shorter, quicker answers for small jobs. */
  effort?: 'low' | 'medium' | 'high'
  maxTokens?: number
  /** Called with the text written so far in this answer. */
  onText?: (soFar: string) => void
  /** Called when Claude reads something with a tool, e.g. "Reading Cinderford". */
  onStep?: (what: string) => void
  /** Describes a tool call for onStep. */
  describe?: (name: string, input: Record<string, unknown>) => string
  signal?: AbortSignal
}

/**
 * Asks Claude, running any tools it calls until it answers. Returns the final text, the whole
 * exchange (to carry on the conversation) and what it used.
 */
export async function askClaude(opts: AskOptions) {
  if (!agreedTo('claude')) throw new Error(NOT_AGREED)
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  // The key belongs to the person using this device and is only ever sent to Anthropic.
  const client = new Anthropic({ apiKey: opts.apiKey, dangerouslyAllowBrowser: true })
  const system: BetaTextBlockParam[] = [{ type: 'text', text: opts.system, cache_control: { type: 'ephemeral' } }]
  const tools = opts.tools?.map(({ name, description, input_schema }) => ({ name, description, input_schema }))
  const messages = [...opts.messages]
  const usage = noUsage()
  let text = ''
  /** Said alongside the answer when it isn't the whole of it. */
  let warning: string | undefined
  try {
    for (let round = 0; ; round++) {
      if (round === MAX_ROUNDS) {
        warning = 'Claude was still reading pages when it had to stop, so this answer may be unfinished. Try asking about something narrower.'
        break
      }
      const stream = client.beta.messages.stream(
        {
          model: opts.model ?? MODEL,
          max_tokens: opts.maxTokens ?? 32000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system,
          ...(tools?.length ? { tools } : {}),
          ...(opts.effort ? { output_config: { effort: opts.effort } } : {}),
          // The conversation so far is cached too, so each follow-up only pays for what's new.
          cache_control: { type: 'ephemeral' },
          messages,
        },
        { signal: opts.signal },
      )
      let soFar = ''
      stream.on('text', (delta) => {
        soFar += delta
        opts.onText?.(soFar)
      })
      const message = await stream.finalMessage()
      addUsage(usage, opts.model ?? MODEL, message)
      if (message.stop_reason === 'refusal') throw new Error('Claude declined to answer that one.')
      if (message.stop_reason === 'max_tokens' || message.stop_reason === 'model_context_window_exceeded') warning = CUT_OFF
      messages.push({ role: 'assistant', content: message.content })
      text = message.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')
      const calls = message.content.filter((b) => b.type === 'tool_use')
      if (message.stop_reason === 'pause_turn') continue
      if (message.stop_reason !== 'tool_use' || !calls.length) break
      const results: BetaToolResultBlockParam[] = []
      for (const call of calls) {
        const tool = opts.tools?.find((t) => t.name === call.name)
        const input = call.input && typeof call.input === 'object' ? (call.input as Record<string, unknown>) : {}
        opts.onStep?.(opts.describe?.(call.name, input) ?? call.name)
        try {
          results.push({ type: 'tool_result', tool_use_id: call.id, content: tool ? await tool.run(input) : `There is no tool called ${call.name}.`, is_error: !tool })
        } catch (err) {
          results.push({ type: 'tool_result', tool_use_id: call.id, content: (err as Error).message || 'That didn’t work.', is_error: true })
        }
      }
      messages.push({ role: 'user', content: results })
    }
    return { text, messages, usage, warning }
  } catch (err) {
    throw friendly(err, Anthropic)
  }
}

/** Rounds of reading pages with tools before Claude has to answer. */
const MAX_ROUNDS = 12

/** When Claude stops because the answer hit its length limit. */
export const CUT_OFF = 'Claude ran out of room before it finished, so the end of this answer is missing. Try a smaller job, or use “Open in Claude” instead.'

/** Turns the SDK's errors into something a GM can act on. */
export function friendly(err: unknown, Anthropic: typeof import('@anthropic-ai/sdk').default) {
  if (err instanceof Anthropic.AuthenticationError) return new Error('Anthropic didn’t accept the API key. Check it in World settings › This device.')
  if (err instanceof Anthropic.RateLimitError) return new Error('Anthropic says you’re over your limit for now. Wait a minute and try again.')
  if (err instanceof Anthropic.APIError && /credit/i.test(err.message)) return new Error('Your Anthropic account is out of credit. Add some at console.anthropic.com › Billing.')
  if (err instanceof Anthropic.APIConnectionError) return new Error('Couldn’t reach Anthropic. Check your internet connection, then try again.')
  if (err instanceof Anthropic.APIError && (err.status === 413 || (err.status === 400 && /too long|too many tokens|context (window|length)/i.test(err.message))))
    return new Error('That’s more than Claude can read in one go. Try a smaller job (one page, or one recording), or use “Open in Claude” instead.')
  if (err instanceof Anthropic.APIError && (err.status === 529 || (err.status ?? 0) >= 500))
    return new Error('Anthropic is busy or having trouble right now. Wait a few minutes and try again.')
  return err
}
