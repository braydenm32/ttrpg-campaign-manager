import type { ComponentType } from 'react'
import type { World } from '../db'
import { Help } from '../help'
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

/** World settings › "AI tools in this world": the Hide AI tools switch, with a plain word on how AI is used here. */
export function HideAiSettings({ world, update }: { world: World; update: (changes: Partial<World>) => unknown }) {
  return (
    <section id="settings-ai">
      <h2>
        AI tools in this world <Help topic="hideAi" />
      </h2>
      <label className="check">
        <input type="checkbox" checked={aiHidden(world)} onChange={(e) => update({ hideAi: e.target.checked || undefined })} />
        <span>
          Hide AI tools
          <br />
          <span className="muted small">
            No Archivist, no help from Claude with prep, recaps, highlights or imports, no transcripts, no “Open in Claude”, for you or your players. Nothing is deleted: untick it and they’re back.
          </span>
        </span>
      </label>
      <p className="muted small">
        How AI is used here: nothing in your world goes to an AI unless you press one of its buttons, and then only to the service you chose (your own Anthropic or AssemblyAI key, or a chat you open yourself). Recordings turned into text on this device never leave it. This app itself is written with help from Claude.
      </p>
    </section>
  )
}
