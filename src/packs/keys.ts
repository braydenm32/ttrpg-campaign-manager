/**
 * Names and keys of map-pack pieces, kept apart from the map builder's art (packs/art.ts) so that
 * backups and sync, which load on every first screen, don't download the art with them.
 */
import type { PackPiece, PackVersion } from '../db'
import type { Drawing } from '../mapDrawing'

export const PACK_PREFIX = 'pack:'
export const isPackAsset = (name: string) => name.startsWith(PACK_PREFIX)
export const packAssetName = (pieceId: string, rev: number) => `${PACK_PREFIX}${pieceId}@${rev}`
export function parsePackAsset(name: string): { pieceId: string; rev: number } | undefined {
  const m = /^pack:([^@]+)@(\d+)$/.exec(name)
  return m ? { pieceId: m[1], rev: Number(m[2]) } : undefined
}
export const fileKey = (pieceId: string, rev: number, version: number, kind: 'full' | 'thumb') => `${pieceId}@${rev}/${version}/${kind}`
/** The versions a rev of a piece has. */
export const versionsOf = (piece: PackPiece, rev = piece.rev): PackVersion[] => (rev === piece.rev ? piece.versions : (piece.older?.[rev] ?? piece.versions))
/** The walls, fences and floor textures from packs a drawing uses, by asset name. */
export function kitsIn(d: Drawing | undefined): Set<string> {
  const used = new Set<string>()
  for (const v of Object.values(d?.tiles ?? {})) used.add(v.split('|')[0])
  if (d?.groundBase && isPackAsset(d.groundBase)) used.add(d.groundBase)
  for (const g of d?.ground ?? []) if (isPackAsset(g.ground)) used.add(g.ground)
  return used
}

/**
 * The pack pieces a drawing uses: for each, the designs and conditions placed. Walls, fences and
 * floor textures are in it too (with no designs listed: they use all of theirs).
 */
export function packPiecesIn(d: Drawing | undefined): Map<string, { variant: number; state?: string }[]> {
  const used = new Map<string, { variant: number; state?: string }[]>()
  for (const name of kitsIn(d)) used.set(name, [])
  for (const s of d?.shapes ?? []) {
    if (s.kind !== 'asset' || !isPackAsset(s.asset)) continue
    const list = used.get(s.asset) ?? []
    if (!list.some((u) => u.variant === s.variant && u.state === s.state)) list.push({ variant: s.variant, state: s.state })
    used.set(s.asset, list)
  }
  return used
}
