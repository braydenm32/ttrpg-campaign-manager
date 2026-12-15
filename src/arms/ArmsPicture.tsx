/** A coat of arms drawn on the page: a picture made from the design each time, never a file. */
import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { DownloadSimple } from '@phosphor-icons/react'
import { Modal } from '../components'
import type { World } from '../db'
import { Ico } from '../icons'
import { fileSafe, saveFile } from '../saveFile'
import { useArmsLib } from './lib'
import { worldLook, type Look } from './look'
import { readArms, type Arms } from './model'

/** The arms as a picture. `quiet` is for a small one beside the name it belongs to, where a screen reader has no use for the blazon each time. */
export function ArmsPicture({ arms, look, px, className, quiet }: { arms: Arms; look: Look; px: number; className?: string; quiet?: boolean }) {
  // The drawing code comes the first time a shield is shown; its place is kept until then, so nothing jumps.
  const lib = useArmsLib()
  const src = useMemo(() => lib?.armsUrl(arms, { look, px }), [lib, arms, look, px])
  const words = useMemo(() => (quiet || !lib ? '' : `Coat of arms: ${lib.blazon(arms)}`), [lib, arms, quiet])
  const name = className ? `arms-picture ${className}` : 'arms-picture'
  if (!lib || !src) return <span className={`${name} arms-coming`} style={{ width: px, height: Math.round(px * 1.18) }} aria-hidden="true" />
  return <img className={name} src={src} width={px} height={Math.round(lib.armsHeight(arms, px))} alt={words} draggable={false} />
}

/**
 * A page's arms as a small shield beside its name; a tap shows them large with the blazon. `value`
 * is whatever the page holds: it is read afresh here, so nothing odd in it is ever drawn.
 */
export function ArmsBadge({ value, world, name, px = 44, still }: { value: unknown; world: Pick<World, 'armsLook'> | null | undefined; name: string; px?: number; still?: boolean }) {
  const arms = useMemo(() => readArms(value), [value])
  const [open, setOpen] = useState(false)
  const lib = useArmsLib()
  if (!arms) return null
  const look = worldLook(world)
  if (still) return <ArmsPicture arms={arms} look={look} px={px} className="arms-badge" quiet />
  return (
    <>
      <button type="button" className="arms-badge-button" onClick={() => setOpen(true)} aria-label={`The arms of ${name}: show them large`} title="Coat of arms">
        <ArmsPicture arms={arms} look={look} px={px} quiet />
      </button>
      {open &&
        createPortal(
          <Modal title={`The arms of ${name}`} onClose={() => setOpen(false)}>
            <div className="arms-view">
              <ArmsPicture arms={arms} look={look} px={280} />
              <p className="arms-blazon">{lib?.blazon(arms)}</p>
              <p className="muted small">That sentence is the blazon: the arms in a herald’s words, enough to draw them again from nothing.</p>
              <div className="row">
                <button
                  type="button"
                  disabled={!lib}
                  onClick={async () => {
                    if (lib) await saveFile(await lib.armsPng(arms, look), `${fileSafe(name, 'arms')} arms.png`)
                  }}
                >
                  <Ico as={DownloadSimple} /> Save as a picture
                </button>
              </div>
            </div>
          </Modal>,
          document.body,
        )}
    </>
  )
}
