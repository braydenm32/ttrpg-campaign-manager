import { useNavigate } from 'react-router-dom'
import { FileText } from '@phosphor-icons/react'
import { copyBoardIntoPage } from '../boardText'
import { db, type Board, type Entity } from '../db'
import { Ico } from '../icons'
import { pagePath } from '../paths'
import { toast } from '../undo'

/** "Copy into a page": makes the page, opens it, and offers Undo. */
export function CopyBoardButton({ board, entities, className }: { board: Board; entities: Entity[]; className?: string }) {
  const navigate = useNavigate()
  return (
    <button
      className={className}
      onClick={async () => {
        // Read the pages now, not from the screen's list: a click before that list has loaded would name every page "deleted".
        const pages = entities.length ? entities : await db.entities.where({ worldId: board.worldId }).filter((e) => !e.template).toArray()
        const page = await copyBoardIntoPage(board, new Map(pages.map((e) => [e.id, e])))
        navigate(pagePath(board.worldId, page.id))
        toast(`“${board.name}” copied into a GM-only page. The board is still there until you delete it.`, () => db.entities.delete(page.id))
      }}
    >
      <Ico as={FileText} /> Copy into a page
    </button>
  )
}
