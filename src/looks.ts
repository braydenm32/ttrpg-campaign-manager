/**
 * The looks a person can pick on this device, in the order the picker shows them. A look is a block of
 * colours in src/looks.css plus its line here (and its bar colours in public/look.js, which runs before
 * the app: tests/look-sweep.spec.ts checks the three agree). How to add one: docs/notes/looks.md.
 */
export type Look = 'candlelit' | 'parchment' | 'moonlit' | 'greenwood' | 'illuminated' | 'contrast' | 'contrast-light'

/** `contrast`: made for someone who needs it to read (words 7 to 1), so it is a person's own choice, never one made for them. */
export const LOOKS: { id: Look; name: string; light: boolean; line: string; contrast?: true }[] = [
  { id: 'candlelit', name: 'Candlelit', light: false, line: 'Dark, with candle gold' },
  { id: 'parchment', name: 'Parchment', light: true, line: 'Light: warm paper in a leather frame' },
  { id: 'moonlit', name: 'Moonlit', light: false, line: 'Dark: a night sky, silver and teal' },
  { id: 'greenwood', name: 'Greenwood', light: false, line: 'Dark: green leather and brass' },
  { id: 'illuminated', name: 'Illuminated', light: true, line: 'Light: vellum, with red and blue ink' },
  { id: 'contrast', name: 'High contrast, dark', light: false, line: 'White on black, the easiest to read', contrast: true },
  { id: 'contrast-light', name: 'High contrast, light', light: true, line: 'Black on white, the easiest to read', contrast: true },
]

/** What is kept on the device: a look by its name, or “match this device”. Before looks had names, Candlelit was kept as 'dark' and Parchment as 'light'. */
export type LookChoice = Look | 'system'

export function readChoice(kept: string | null): LookChoice {
  if (kept === 'system') return 'system'
  if (kept === 'light') return 'parchment'
  return LOOKS.find((l) => l.id === kept)?.id ?? 'candlelit'
}

/** The look a choice comes to: “match this device” is Parchment on a device in light mode, Candlelit otherwise. */
export const wornLook = (choice: LookChoice, deviceIsLight: boolean): Look => (choice !== 'system' ? choice : deviceIsLight ? 'parchment' : 'candlelit')

/**
 * One of the look's variables, as the browser worked it out ('--accent'). For what cannot read a variable
 * itself: a canvas, the phone's status bar. Read it once, before drawing, and hand it on.
 */
export const lookColour = (name: `--${string}`, from: Element = document.documentElement) => getComputedStyle(from).getPropertyValue(name).trim()

/** The browser tab's icon in a look: the gold star, or the logo's small mark in the look's two inks (public/tab-<look>.svg). public/look.js says the same before the app has loaded. */
export const tabIcon = (look: Look) => (look === 'candlelit' ? '/tab.svg' : `/tab-${look}.svg`)
