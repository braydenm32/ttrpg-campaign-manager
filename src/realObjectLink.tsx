import { ArrowSquareOut } from '@phosphor-icons/react'
import { Ico } from './icons'
import { newTab } from './appKind'
import { MUSEUMS, type SourceLink } from './realObjects'

/** The link beside a Source detail that names a museum's object: its own page there, in a new tab (the apps hand it to the browser). */
export function SourceOut({ link }: { link: SourceLink }) {
  return (
    <a className="dress-link source-link" href={link.url} target="_blank" rel="noreferrer" title={`${link.label}, at ${MUSEUMS[link.museum].name} (opens in ${newTab()})`}>
      {link.label} <Ico as={ArrowSquareOut} />
    </a>
  )
}
