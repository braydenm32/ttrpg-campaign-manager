"""Makes the brightened portraits the app ships out of the owner's painted originals.

    python3 scripts/brighten-portraits.py            (needs Pillow and numpy; the app itself needs neither)

Reads  art-originals/portraits/*.webp        the paintings as they were given, never changed
Writes src/example/art/portraits/*.webp      what the app loads

The originals are nearly black at the size of a list or a map token. This lifts the light, the face
most of all, keeps the deepest shadow deep and keeps the colours, so it still reads as a candle-lit
painting. Every picture gets its own amount: a face that is already lit is lifted less. To change how
bright they come out, change FACE (how bright the lit side of a face should be, 0 to 1) and BODY (how
much the rest is lifted: smaller is brighter), and run it again.
"""
import glob
import os

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FROM = os.path.join(HERE, 'art-originals', 'portraits')
TO = os.path.join(HERE, 'src', 'example', 'art', 'portraits')
FACE = 0.52
BODY = 0.55
QUALITY = 76  # about the size the originals are

LUMA = np.array([0.299, 0.587, 0.114], np.float32)


def soft(im, radius):
    return np.asarray(im.filter(ImageFilter.GaussianBlur(radius))).astype(np.float32) / 255


def brighten(im):
    im = im.convert('RGB')
    a = np.asarray(im).astype(np.float32) / 255
    # Where a painting is nearly black, all that is left of it is the squares of its old compression:
    # soften those before lifting them, and leave everything lit exactly as it is.
    keep = np.clip((soft(im.convert('L'), 4) - 0.03) / 0.05, 0, 1)
    keep = (keep * keep * (3 - 2 * keep))[..., None]
    a = soft(im, 7) * (1 - keep) + a * keep

    light = a @ LUMA
    h, w = light.shape
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    # Everyone is painted with their face in the same place: an oval there, fading out.
    face = np.exp(-((x / w - 0.46) / 0.27) ** 2 - ((y / h - 0.2) / 0.17) ** 2)
    lit = max(float(np.percentile(light[face > 0.55], 82)), 0.03)
    g_face = float(np.clip(np.log(FACE + 0.12) / np.log(lit), 0.42, 0.95))
    power = max(BODY, g_face) + (g_face - max(BODY, g_face)) * face

    # Worked out from a picture half softened, so brush strokes and edges keep their contrast.
    whole = Image.fromarray((np.clip(light, 0, 1) * 255).astype(np.uint8))
    base = 0.45 * soft(whole, 6) + 0.55 * light
    out = light * np.minimum(np.power(np.maximum(base, 1e-3) + 0.004, power - 1), 5.5)
    # Put the deepest shadow back, less so round the face.
    t = 0.085 * (1 - 0.6 * face)
    out = np.where(out < 2 * t, out * out / (4 * t), out - t) / (1 - t)
    # The shaft of light never burns out to white.
    out = np.where(out > 0.7, 0.7 + 0.3 * np.tanh((out - 0.7) / 0.3), out)

    grey = out[..., None]
    colour = grey + (a * (out / np.maximum(light, 1e-3))[..., None] - grey) * 0.94
    return Image.fromarray((np.clip(colour, 0, 1) * 255 + 0.5).astype(np.uint8))


if __name__ == '__main__':
    os.makedirs(TO, exist_ok=True)
    before = after = n = 0
    for path in sorted(glob.glob(os.path.join(FROM, '*.webp'))):
        to = os.path.join(TO, os.path.basename(path))
        brighten(Image.open(path)).save(to, 'WEBP', quality=QUALITY, method=6)
        before += os.path.getsize(path)
        after += os.path.getsize(to)
        n += 1
    print(f'{n} portraits: {before / 1e6:.2f} MB as given, {after / 1e6:.2f} MB brightened')
