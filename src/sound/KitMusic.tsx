import { Link } from 'react-router-dom'
import { worldPath } from '../paths'
import { Soundboard } from './Soundboard'

/** The Table kit's Music (SESSION-39): the world's own buttons, tap to play and tap to stop. The bar under it has Stop for all of it. */
export default function KitMusic({ worldId }: { worldId: string }) {
  return (
    <section className="kit-part kit-music" aria-label="Music">
      <div className="kit-label-row">
        <h3 className="kit-label">Music</h3>
        <Link className="small" to={`${worldPath(worldId)}/sounds`}>
          Edit
        </Link>
      </div>
      <Soundboard worldId={worldId} />
    </section>
  )
}
