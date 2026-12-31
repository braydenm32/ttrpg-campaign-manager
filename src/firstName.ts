/** Words before a name that aren't it: “Brother Oswin” is Oswin, “Old Captain Hale” is Hale (JOURNEYS-36). */
export const TITLES: ReadonlySet<string> = new Set(['sir', 'dame', 'lord', 'lady', 'king', 'queen', 'prince', 'princess', 'duke', 'duchess', 'count', 'countess', 'baron', 'baroness', 'father', 'mother', 'brother', 'sister', 'captain', 'reeve', 'master', 'mistress', 'old', 'young', 'the', 'saint', 'st', 'doctor', 'dr', 'dr.', 'st.', 'professor', 'magister', 'archmage', 'high', 'lady.', 'mr', 'mrs', 'ms'])

/** What someone is called where their whole name doesn't fit: the first word of it that isn't a title (all titles: the first word). */
export function firstName(name: string) {
  const words = name.trim().split(/\s+/)
  return words.find((w) => !TITLES.has(w.toLowerCase()) && !/^\d+$/.test(w)) ?? words[0]
}
