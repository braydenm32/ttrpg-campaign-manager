/** A coat of arms as a picture file (PNG), drawn from its SVG on the device. */
import { armsHeight, armsSvg, type Look } from './draw'
import type { Arms } from './model'

export async function armsPng(arms: Arms, look: Look, px = 1024): Promise<Blob> {
  const svg = armsSvg(arms, { look, px })
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    img.decoding = 'async'
    await new Promise<void>((done, failed) => {
      img.onload = () => done()
      img.onerror = () => failed(new Error('The picture couldn’t be drawn. Try again, or use another browser.'))
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = px
    canvas.height = Math.round(armsHeight(arms, px))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('The picture couldn’t be drawn. Try again, or use another browser.')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((done, failed) => canvas.toBlob((b) => (b ? done(b) : failed(new Error('The picture couldn’t be drawn. Try again, or use another browser.'))), 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
}
