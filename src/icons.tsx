import type { Icon as PhosphorIcon, IconProps } from '@phosphor-icons/react'
import {
  BeerStein,
  Books,
  CastleTurret,
  Compass,
  DiceFive,
  File,
  Fire,
  FlagBanner,
  Heart,
  Hourglass,
  Key,
  Lamp,
  LinkSimple,
  PawPrint,
  Question,
  Scroll,
  Skull,
  Shield,
  Sparkle,
  User,
  UsersThree,
} from '@phosphor-icons/react'
import type { CustomType, EntityType, LifeStatus } from './db'

/**
 * One set of thin line icons for the whole app, so nothing depends on how a phone draws emoji.
 * Custom page types keep the emoji the GM typed for them.
 */
export const TYPE_ICONS: Record<EntityType, PhosphorIcon> = {
  location: CastleTurret,
  npc: User,
  pc: Shield,
  faction: FlagBanner,
  item: Key,
  event: Scroll,
  quest: Compass,
  shop: BeerStein,
  deity: Sparkle,
  lore: Books,
  table: DiceFive,
  custom: File,
}

/** The app's own ready-made kinds (src/beasts.ts, src/families.ts) come with an emoji nobody chose: drawn as a line icon, unless the GM has typed another. */
const READY_ICONS: { one: string; emoji: string; icon: PhosphorIcon }[] = [
  { one: 'Beast', emoji: '🐾', icon: PawPrint },
  { one: 'Family', emoji: '🛡️', icon: UsersThree },
]

/** The icon for a page type: a line icon for built-in types and the ready-made kinds, the GM's own emoji for custom ones. */
export function TypeIcon({ type, custom, size = '1.1em' }: { type: EntityType; custom?: CustomType; size?: number | string }) {
  const ready = type === 'custom' && READY_ICONS.find((r) => r.one === custom?.one && r.emoji === custom.icon)
  if (ready) return <Ico as={ready.icon} size={size} />
  if (type === 'custom' && custom?.icon) return <span className="emoji-icon" aria-hidden="true">{custom.icon}</span>
  // A kind of page this version doesn't know (one from a newer version, or an old copy) still gets an icon.
  const I = TYPE_ICONS[type] ?? File
  return <I className="icon" size={size} aria-hidden="true" />
}

/** A quest's urgency, drawn as a line icon on cards and in the legend (the drop-downs keep words only). */
export const URGENCY_ICONS: Record<'high' | 'normal' | 'low', PhosphorIcon> = { high: Fire, normal: Hourglass, low: Lamp }

/** A character's status (alive, dead, missing, captured) as a line icon, beside its word. */
export const LIFE_ICONS: Record<LifeStatus, PhosphorIcon> = { alive: Heart, dead: Skull, missing: Question, captured: LinkSimple }

/**
 * A Phosphor icon at the app's usual size and weight. Only these three weights are in the built app:
 * the others are cut out of every icon as it is built (trimIconWeights in vite.config.ts).
 */
export function Ico({ as: I, size = '1.1em', ...rest }: { as: PhosphorIcon } & Omit<IconProps, 'weight'> & { weight?: 'regular' | 'fill' | 'bold' }) {
  return <I className="icon" size={size} aria-hidden="true" {...rest} />
}

/**
 * A door's badge on a map, as markup for a map marker (src/mapDoorsLayer.tsx): a shut door is a solid
 * door in its frame; an open one is the empty frame with the door swung out of it, so the two differ by
 * shape, not only by colour.
 */
export function doorIconSvg(open: boolean, size = 16) {
  const body = open
    ? '<path d="M7 3.5h10v17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M4 21h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M7 3.5l6 2.5v17l-6-2.5z" fill="currentColor"/>'
    : '<rect x="6.5" y="3" width="11" height="17" rx="1" fill="currentColor"/><path d="M4 21h16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="14.6" cy="12" r="1.3" fill="var(--door-knob, #fff)"/>'
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${body}</svg>`
}

/** A page's type icon, including the world's custom types. */
export function PageIcon({ page, world, size }: { page: { type: EntityType; customType?: string }; world?: { customTypes?: CustomType[] } | null; size?: number | string }) {
  return <TypeIcon type={page.type} custom={page.type === 'custom' ? world?.customTypes?.find((c) => c.id === page.customType) : undefined} size={size} />
}
