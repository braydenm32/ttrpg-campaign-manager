import type { ComponentType, ReactNode } from 'react'
import { Sparkle } from '@phosphor-icons/react'
import type { World } from '../db'
import { FeatureRow } from '../featureRow'
import { useWords } from '../building'
import { useWorld } from '../hooks'

/**
 * "Hide AI tools" (World settings): with it on, the world shows no AI buttons at all, for the GM or
 * players: no Archivist, no recap, prep or highlights help from Claude, no transcripts, no "Add
 * flavour", no "Open in Claude", no Claude reading notes or sheets in imports. Spotlight and Read
 * aloud aren't AI and stay. Nothing is deleted: turn it off and everything is back as it was.
 */
export const aiHidden = (world: Pick<World, 'hideAi'> | null | undefined) => !!world?.hideAi

/** Whether the world on screen hides its AI tools. */
export function useAiHidden() {
  return aiHidden(useWorld().world)
}

/** The same component, drawn only while the world on screen shows AI tools. */
export function withoutAi<P extends object>(Inner: ComponentType<P>) {
  function IfAi(props: P) {
    return useAiHidden() ? null : <Inner {...props} />
  }
  IfAi.displayName = `IfAi(${Inner.displayName ?? Inner.name})`
  return IfAi
}

/**
 * World settings › Features › AI tools: the Hide AI tools switch, said the positive way round (on is
 * `hideAi` unset), with a plain word on how AI is used here. `children` go under it (the Archivist for players).
 */
export function HideAiSettings({ world, update, setUp, children }: { world: World; update: (changes: Partial<World>) => unknown; setUp?: string; children?: ReactNode }) {
  const { building } = useWords()
  return (
    <FeatureRow
      id="ai"
      icon={Sparkle}
      name="AI tools"
      pitch={`The Archivist, Claude’s help with prep, recaps, highlights and imports, transcripts and “Open in Claude”, for you and ${building ? 'anyone you share it with' : 'your players'}. Off, none of them show. Nothing is deleted.`}
      kept="world"
      help="hideAi"
      on={!aiHidden(world)}
      onChange={(on) => update({ hideAi: on ? undefined : true })}
      setUp={setUp ? { to: setUp, label: 'Keys' } : undefined}
    >
      <p className="muted small">
        How AI is used here: nothing in your world goes to an AI unless you press one of its buttons{building ? '' : ', or let your players ask the Archivist'}, and then only to the service you chose (your own Anthropic or AssemblyAI key, or a chat you open yourself). The first time on each device, you{building ? '' : ' and your players'} are told what goes and to whom, and asked. Recordings turned into text on this device never leave it. This app itself is written with help from Claude.
      </p>
      {children}
    </FeatureRow>
  )
}
