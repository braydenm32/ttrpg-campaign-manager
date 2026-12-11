import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Entity, Visibility } from './db'
import { revealDue } from './revealDue'

/**
 * The app has two lenses: the GM sees everything, players see only what the GM has revealed.
 * "Player view" is a preview of exactly what a player would see. The GM can also preview as one
 * particular player, which adds the pages and ":::for" passages revealed to them alone.
 */
type Mode = 'gm' | 'player'

/** The player the GM is previewing as: their account id and the names of the characters they play. */
export interface PreviewAs {
  userId: string
  name: string
  characterNames: string[]
  /** The ids of those characters, for the campaigns they play in (pages of another campaign don't reach them). */
  characterIds?: string[]
}

interface ViewModeValue {
  mode: Mode
  setMode: (m: Mode) => void
  previewAs?: PreviewAs
  setPreviewAs: (p: PreviewAs | undefined) => void
}

const ViewModeContext = createContext<ViewModeValue>({
  mode: 'gm',
  setMode: () => {},
  setPreviewAs: () => {},
})

/**
 * Outside any world (the shelf of worlds, sign-in pages) there is nothing to preview, so it is the
 * GM view. This also tidies away the old setting that was shared by every world.
 */
export function ViewModeProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    try {
      localStorage.removeItem('viewMode')
    } catch {
      /* storage unavailable */
    }
    document.documentElement.dataset.viewMode = 'gm'
  }, [])
  return <>{children}</>
}

const storedMode = (worldId: string): Mode => {
  try {
    return localStorage.getItem(`viewMode.${worldId}`) === 'player' ? 'player' : 'gm'
  } catch {
    return 'gm'
  }
}

/**
 * The view mode for one world, remembered on this device for that world alone, so previewing one
 * world as a player doesn't leave the next one stuck in the player view. Mount it with
 * key={worldId}: changing world then starts again from that world's own setting, with no player
 * previewed.
 */
export function WorldViewMode({ worldId, children }: { worldId: string; children: ReactNode }) {
  const [mode, setModeState] = useState<Mode>(() => storedMode(worldId))
  const [previewAs, setPreviewAs] = useState<PreviewAs>()
  const setMode = (m: Mode) => {
    setModeState(m)
    if (m === 'gm') setPreviewAs(undefined)
    try {
      localStorage.setItem(`viewMode.${worldId}`, m)
    } catch {
      /* storage unavailable: the choice lasts until the page is closed */
    }
  }
  useEffect(() => {
    document.documentElement.dataset.viewMode = mode
    return () => {
      document.documentElement.dataset.viewMode = 'gm'
    }
  }, [mode])
  return (
    <ViewModeContext.Provider value={{ mode, setMode, previewAs: mode === 'player' ? previewAs : undefined, setPreviewAs }}>
      {children}
    </ViewModeContext.Provider>
  )
}

/**
 * The names a ":::for" passage is matched against: each claimed character's full name and first name.
 * Keep in step with public.viewer_names in supabase/migrations.
 */
export function characterNames(names: string[]) {
  return [...new Set(names.flatMap((n) => [n.trim(), n.trim().split(' ')[0]]).filter(Boolean).map((n) => n.toLowerCase()))]
}

export function useViewMode() {
  const { mode, setMode, previewAs, setPreviewAs } = useContext(ViewModeContext)
  const isGM = mode === 'gm'
  /** True when the current viewer may see content with this visibility. */
  const canSee = (v: Visibility | undefined) => isGM || v === 'players'
  /** Like canSee, for pages: also true for a GM-only page revealed to the player being previewed. */
  const canSeeEntity = (e: Pick<Entity, 'visibility' | 'revealedTo' | 'revealAt'>) =>
    canSee(e.visibility) || (!!previewAs && !!e.revealedTo?.includes(previewAs.userId)) || revealDue(e)
  return { mode, setMode, isGM, canSee, canSeeEntity, previewAs, setPreviewAs }
}

/** Locks everything inside it to the player view (used for read-only worlds opened from a share link). */
export function ForcePlayerView({ children }: { children: ReactNode }) {
  return (
    <ViewModeContext.Provider value={{ mode: 'player', setMode: () => {}, setPreviewAs: () => {} }}>{children}</ViewModeContext.Provider>
  )
}
