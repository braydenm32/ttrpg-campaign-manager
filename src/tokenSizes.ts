/**
 * How big a token can be besides one square (PinToken.size): how many squares across it covers on a
 * map with squares, and how many times bigger it is drawn on a map with hexes or neither. Its name on
 * the token's card. One more size is one more line here, and in the server's player_token (a new migration).
 *
 * (A file of its own with nothing to import, so src/db.ts can name the sizes without pulling in the
 * map sums: the build checks db.ts on its own too, for the example world.)
 */
export const TOKEN_SIZES = {
  large: { label: 'Large', squares: 2, times: 1.5 },
  huge: { label: 'Huge', squares: 3, times: 2 },
  gargantuan: { label: 'Gargantuan', squares: 4, times: 2.5 },
} as const satisfies Record<string, { label: string; squares: number; times: number }>

export type TokenSize = keyof typeof TOKEN_SIZES
