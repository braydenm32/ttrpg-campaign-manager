/**
 * The heavy half of the coats of arms: every charge's drawing, where things go and the blazon.
 * Nothing on the first page needs it, so it is only ever reached through `loadArms` in `lib.ts`
 * (and by the maker, which is loaded the same way): import from here nowhere else.
 */
export { armsPng } from './armsFile'
export { blazon } from './blazon'
export { armsHeight, armsSvg, armsUrl } from './draw'
