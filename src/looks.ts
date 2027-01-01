/**
 * The looks a person can pick on this device, in the order the picker shows them. A look is a block of
 * colours in src/looks.css plus its line here (and its bar colours in public/look.js, which runs before
 * the app: tests/look-sweep.spec.ts checks the three agree). How to add one: docs/notes/looks.md.
 */
export type Look = 'candlelit' | 'parchment' | 'moonlit' | 'greenwood' | 'illuminated' | 'contrast' | 'contrast-light'

/** `contrast`: a look for eyes that need it (words 7 to 1). A person's own choice only: never offered for a world, and never set aside for a world's look. */
export const LOOKS: { id: Look; name: string; light: boolean; line: string; contrast?: boolean }[] = [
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

/** What the device itself asks for: light mode, and more contrast (its own setting for it, or Windows' contrast themes). */
export interface DeviceAsks {
  light: boolean
  contrast: boolean
}

/** The look a choice comes to: “match this device” is High contrast on a device that asks for it, else Parchment in light mode and Candlelit otherwise. */
export function wornLook(choice: LookChoice, device: DeviceAsks): Look {
  if (choice !== 'system') return choice
  if (device.contrast) return device.light ? 'contrast-light' : 'contrast'
  return device.light ? 'parchment' : 'candlelit'
}

const isContrast = (id: Look) => !!LOOKS.find((l) => l.id === id)?.contrast

/** The looks a GM can give a world. */
export const WORLD_LOOKS = LOOKS.filter((l) => !l.contrast)

/** The look a world was given (World.look), if it is one a world may have: anything else in that place counts as none. */
export const lookOfWorld = (world: { look?: unknown } | null | undefined): Look | undefined => WORLD_LOOKS.find((l) => l.id === world?.look)?.id

/**
 * The look worn in a world: the world's own, unless it has none, the person keeps their own everywhere, or
 * theirs is High contrast, which always wins. `own` is what wornLook gave. public/look.js does the same.
 */
export const lookInWorld = (own: Look, world: Look | undefined, useWorlds: boolean): Look => (world && useWorlds && !isContrast(own) ? world : own)

export const lookName = (id: Look) => LOOKS.find((l) => l.id === id)!.name

/**
 * One of the look's variables, as the browser worked it out ('--accent'). For what cannot read a variable
 * itself: a canvas, the phone's status bar. Read it once, before drawing, and hand it on.
 */
export const lookColour = (name: `--${string}`, from: Element = document.documentElement) => getComputedStyle(from).getPropertyValue(name).trim()

/** The browser tab's icon in a look: the gold star, or the logo's small mark in the look's two inks (public/tab-<look>.svg). public/look.js says the same before the app has loaded. */
export const tabIcon = (look: Look) => (look === 'candlelit' ? '/tab.svg' : `/tab-${look}.svg`)
