import { SUPPORT, type ReportAbout } from './report'

/** What a report holds and how it reads (sent by src/reportSend.ts): pure sums, tested without a browser. */

export interface Report {
  kind: ReportAbout['kind']
  reason: string
  words: string
  /** The cloud's id of the world, for a joined or an own world; a reader's wiki link (token) finds it on the server. */
  world?: string
  token?: string
  worldName?: string
  page?: string
  pageName?: string
  about?: string
  aboutName?: string
  quote?: string
  screen?: string
  device?: string
  version: string
}

/** The words of the app's own addresses that say which screen it is; everything else in one is a name, an id or a link. */
const SCREEN_WORD = /^[a-z]{1,12}$/
/**
 * Which screen, with no names in it: “/w/…/p/…” for a page, “/w/…/settings?tab=device”. An address
 * holds the world's and the page's names, an invite or a wiki link: only the parts the app itself
 * names (the first, and the one after the world) are kept.
 */
export function screenOf(path: string, search = '') {
  const parts = path.split('/').filter(Boolean)
  if (!parts.length) return 'the front page'
  const said = parts.map((p, i) => ((i === 0 || i === 2) && SCREEN_WORD.test(p) ? p : '…'))
  const tab = new URLSearchParams(search).get('tab') ?? ''
  return `/${said.join('/')}${/^[a-z]{1,12}$/.test(tab) ? `?tab=${tab}` : ''}`
}

/** The kind of device and browser, in a few words: “Safari on an iPhone, 390 by 844, touch”. */
export function deviceOf(ua: string, width: number, height: number, touch: boolean, app: boolean) {
  const version = (re: RegExp) => ua.match(re)?.[1]
  const browser = app
    ? 'The app'
    : /Edg\//.test(ua)
      ? `Edge ${version(/Edg\/(\d+)/)}`
      : /OPR\//.test(ua)
        ? `Opera ${version(/OPR\/(\d+)/)}`
        : /SamsungBrowser\//.test(ua)
          ? `Samsung Internet ${version(/SamsungBrowser\/(\d+)/)}`
          : /Firefox\/|FxiOS\//.test(ua)
            ? `Firefox ${version(/(?:Firefox|FxiOS)\/(\d+)/)}`
            : /Chrome\/|CriOS\//.test(ua)
              ? `Chrome ${version(/(?:Chrome|CriOS)\/(\d+)/)}`
              : /Safari\//.test(ua)
                ? `Safari ${version(/Version\/(\d+)/) ?? ''}`.trim()
                : 'A browser'
  const on = /iPhone/.test(ua)
    ? 'an iPhone'
    : // An iPad says it is a Mac; only the iPad has a touch screen.
      /iPad/.test(ua) || (/Macintosh/.test(ua) && touch)
      ? 'an iPad'
      : /Android/.test(ua)
        ? /Mobile/.test(ua)
          ? 'an Android phone'
          : 'an Android tablet'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Macintosh/.test(ua)
            ? 'a Mac'
            : /CrOS/.test(ua)
              ? 'a Chromebook'
              : /Linux/.test(ua)
                ? 'Linux'
                : 'an unknown device'
  return `${browser} on ${on}, ${width} by ${height}${touch ? ', touch' : ''}`
}

const KIND: Record<Report['kind'], string> = { problem: 'Something that doesn’t work', world: 'A world', page: 'A page', player: 'A person', archivist: 'An Archivist answer' }

/** Everything in a report but the person's own words, line by line: what the form lists, and what the email says. */
export function reportLines(r: Report): [string, string][] {
  const ref = [r.world && `world ${r.world}`, r.page && `page ${r.page}`, r.about && `person ${r.about}`].filter(Boolean).join(', ')
  const lines: [string, string | undefined][] = [
    ['About', KIND[r.kind]],
    ['What is wrong', r.reason],
    ['World', r.worldName],
    ['Wiki link', r.token && `https://wardedatlas.com/shared/${r.token}`],
    ['Page', r.pageName],
    ['Person', r.aboutName],
    [r.kind === 'archivist' ? 'The answer' : 'The error', r.quote],
    ['Screen', r.screen],
    ['Device', r.device],
    ['App version', r.version],
    ['Reference', ref],
  ]
  return lines.filter((l): l is [string, string] => !!l[1])
}

/** The report as an email's text. */
export const reportText = (r: Report) => `${r.words.trim()}\n\n---\n${reportLines(r).map(([k, v]) => `${k}: ${v}`).join('\n')}`

/** A mail app takes an address of about 2,000 letters; past that some open nothing at all. */
const MAIL_MAX = 1900
/** The link that opens the report in the person's own mail app. Words too long for one are cut there, and say so (Copy has them all). */
export function mailLink(r: Report) {
  const subject = r.kind === 'problem' ? 'A problem with the Warded Atlas' : `A report: ${KIND[r.kind].toLowerCase().replace('archivist', 'Archivist')}`
  const link = (words: string, quote = r.quote) => `mailto:${SUPPORT}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(reportText({ ...r, words, quote }).replace(/\n/g, '\r\n'))}`
  if (link(r.words).length <= MAIL_MAX) return { href: link(r.words), cut: false }
  const quote = r.quote && r.quote.length > 160 ? `${r.quote.slice(0, 160)}…` : r.quote
  const letters = [...r.words]
  let keep = letters.length
  while (keep > 0 && link(`${letters.slice(0, keep).join('')}… (cut short: paste the rest here)`, quote).length > MAIL_MAX) keep = Math.floor(keep * 0.85)
  return { href: keep === letters.length ? link(r.words, quote) : link(`${letters.slice(0, keep).join('')}… (cut short: paste the rest here)`, quote), cut: true }
}
