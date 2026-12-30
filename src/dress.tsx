import { ArrowSquareOut } from '@phosphor-icons/react'
import { DRESS_IDEAS, type DressLink } from './fashion'
import { Ico } from './icons'
import { newTab } from './appKind'

/** The link beside a Dress detail: what was worn in the period it names, on another site (a new tab; the apps hand it to the browser). */
export function DressOut({ link }: { link: DressLink }) {
  return (
    <a className="dress-link" href={link.url} target="_blank" rel="noreferrer" title={`What was worn: ${link.about}, on ${link.site === 'Wikipedia' ? 'Wikipedia' : 'the Fashion History Timeline'} (opens in ${newTab()})`}>
      What was worn <Ico as={ArrowSquareOut} />
    </a>
  )
}

/** The periods and peoples offered while a Dress detail is typed (an input names it with list="dress-ideas"). */
export function DressIdeas() {
  return (
    <datalist id="dress-ideas">
      {DRESS_IDEAS.map((x) => (
        <option key={x} value={x} />
      ))}
    </datalist>
  )
}
