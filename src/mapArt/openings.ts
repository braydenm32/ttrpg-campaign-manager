/**
 * The door pieces of the art library (src/mapArt/lib/dg-doors.js) and what each version of one leaves
 * in its wall: one list for light and the .dd2vtt file (OPENINGS), one for tokens (TOKENS_PASS). Each
 * piece has eight versions; the comments say how the art library draws each one.
 */

/** What a door piece leaves in the wall for light: a door, bars you can see through, or just a gap. */
export type Opening = 'door' | 'window' | 'gap'
export const OPENINGS: Record<string, (variant: number) => Opening> = {
  // 5 is broken, hanging off one hinge
  'dg-door': (v) => (v === 5 ? 'gap' : 'door'),
  'dg-double-door': () => 'door',
  // 1 is raised and 5 is broken bars; 7 is a wooden palisade gate
  'dg-portcullis': (v) => (v === 1 || v === 5 ? 'gap' : v === 7 ? 'door' : 'window'),
  // 4 is a curtain: it hides what's beyond, so it stops light like a door (but it is no door to open
  // and shut with a click: src/mapDoors.ts isDoorPiece; a token walks through it, TOKENS_PASS)
  'dg-arch': (v) => (v === 4 ? 'door' : 'gap'),
  // only on the GM's copy: the players' copy has plain wall there
  'gm-secret-door': () => 'door',
}

/**
 * Whether a player's token can go through a door piece, by how the piece is drawn: a door or gate drawn
 * open lets it through, one drawn closed stops it, and so do bars (a token can't walk through what it
 * can see through). For moving tokens (src/mapWalls.ts tokenWallsOf); light keeps OPENINGS, with one
 * exception: a door with a badge (src/mapDoors.ts isDoorPiece) drawn open by this list lets light
 * through too, so a door means one thing for both. A piece OPENINGS leaves as a gap is open here too.
 */
export const TOKENS_PASS: Record<string, (variant: number) => boolean> = {
  // 0 plain, 1 iron-banded, 2 studded oak, 6 with a small barred window and 7 old and warped: closed.
  // 3 swung fully open, 4 half open, 5 broken, hanging off one hinge: open.
  'dg-door': (v) => v === 3 || v === 4 || v === 5,
  // 0 both closed, 3 grand carved, 4 iron-bound, 5 barred with a beam, 7 studded: closed.
  // 1 both open, 2 one open, 6 one broken off its hinges (the other closed): open.
  'dg-double-door': (v) => v === 1 || v === 2 || v === 6,
  // 0 portcullis down, 2 iron gate closed, 4 bars with a bent gap, 6 gate chained and padlocked,
  // 7 wooden palisade gate: closed. 1 raised, 3 iron gate swung open, 5 rusty broken bars: open.
  'dg-portcullis': (v) => v === 1 || v === 3 || v === 5,
  // an archway is open, its curtains (4 hanging, 5 beads) pushed aside
  'dg-arch': () => true,
  // only on the GM's copy, and shut
  'gm-secret-door': () => false,
}
