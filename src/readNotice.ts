/** What public/notice.json says, for src/siteNotice.tsx (apart from it so the tests can read it without a browser). */

export interface SiteNotice {
  text: string
  link?: string
}

/** The longest notice shown: it is a line or two, not a letter. */
export const NOTICE_MOST = 300

/** Read defensively: anything that isn't a notice in date is no notice. */
export function readNotice(raw: unknown, now = new Date()): SiteNotice | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const { text, link, until } = raw as Record<string, unknown>
  if (typeof text !== 'string' || !text.trim()) return undefined
  if (typeof until === 'string' && until.trim()) {
    // The whole of its last day, wherever the reader is.
    const last = new Date(`${until.trim()}T23:59:59`)
    if (!Number.isNaN(last.getTime()) && last < now) return undefined
  }
  const words = text.trim()
  return {
    text: words.length > NOTICE_MOST ? `${words.slice(0, NOTICE_MOST - 1).trimEnd()}…` : words,
    ...(typeof link === 'string' && /^https:\/\/\S+$/.test(link.trim()) ? { link: link.trim() } : {}),
  }
}
