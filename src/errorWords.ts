/**
 * Errors in plain words. The browser's own words for what went wrong ("TypeError: Failed to fetch",
 * "NotAllowedError: play() failed…") tell a GM nothing about what to do, so a screen says what
 * happened and what to try in its own sentence, with the raw words kept at the end for whoever
 * looks into it. A sentence the app wrote itself (thrown as a plain Error that ends like one) is
 * passed on as it is.
 */

/** The browser's and JavaScript's own kinds of error: their words are never shown alone. */
const BUILT_IN = new Set(['TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError', 'InternalError'])

/**
 * True when the error is one of the app's own sentences, meant to be shown as it is: a plain Error
 * (or one of the app's own kinds, like ZipError) whose words end like a sentence.
 */
export function ownWords(err: unknown): err is Error {
  if (!(err instanceof Error) || (typeof DOMException !== 'undefined' && err instanceof DOMException) || BUILT_IN.has(err.name)) return false
  const words = err.message.trim()
  return /[.!?)”]$/.test(words) && words.includes(' ') && !/^[A-Z][A-Za-z]*(Error|Exception)\b/.test(words)
}

/** True when the error is the connection failing (offline, the server out of reach). */
export const offline = (err: unknown) => err instanceof Error && /failed to fetch|networkerror|load failed|network request failed|internet connection/i.test(`${err.name} ${err.message}`)

/** The raw words, shortened, for the end of a plain sentence: “(Details: TypeError: Failed to fetch)”. */
export function details(err: unknown) {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : typeof err === 'string' ? err : ''
  const words = raw.replace(/\s+/g, ' ').trim()
  return words ? ` (Details: ${words.length > 160 ? `${words.slice(0, 157)}…` : words})` : ''
}

/**
 * What to show for an error: the app's own sentence as it is; else `plain` (what happened and what to
 * try), or `away` when the connection failed, with the raw words after it.
 */
export function errorText(plain: string, err: unknown, away = 'Couldn’t reach the server. Check you’re online, then try again.') {
  if (ownWords(err)) return err.message
  return `${offline(err) ? away : plain}${details(err)}`
}
