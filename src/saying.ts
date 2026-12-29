/**
 * Small words round a generated person, kept apart from the generators' lists (src/generators.ts) so
 * Your first game can say them without loading those.
 */

/** "a hunter", "an overly formal hunter". A word that starts with a "you" or "won" sound takes "a" ("a unicorn stable", "a one-eyed smith"). */
export const withA = (words: string) => `${/^[aeiou]/i.test(words) && !/^(uni(?![dmns])|use|usu|eu|one\b|once\b)/i.test(words) ? 'an' : 'a'} ${words}`

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Manners that are a phrase of their own read after the person ("a goblin farmer, suspicious of strangers"). */
const AFTER = /^(suspicious of strangers|distracted, always busy)$/

/** A generated person in a few words, with no "a" in front: "gruff but fair human guard", "human guard, suspicious of strangers". */
export function personWords(n: { manner: string; role: string; ancestry?: string }) {
  const who = [n.ancestry, n.role].filter(Boolean).join(' ')
  return AFTER.test(n.manner) ? `${who}, ${n.manner}` : `${n.manner} ${who}`
}

/** The same with their look: "a gruff but fair human guard with mismatched eyes". */
export const personWithLook = (n: { manner: string; role: string; ancestry?: string; look: string }) => `${withA(personWords(n))}${AFTER.test(n.manner) ? ',' : ''} with ${n.look}`
