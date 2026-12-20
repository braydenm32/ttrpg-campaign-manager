import { useCallback, useSyncExternalStore } from 'react'
import { worldLoading } from './worldLoading'

const WHAT = {
  drawing: 'still being drawn',
  downloading: 'still downloading',
  unpacking: 'still being unpacked from the backup',
}

/**
 * While a world's maps and pictures are still arriving (an example's first open, a download, a
 * backup being unpacked), a screen that would say "none yet" says they are on their way instead
 * (SPEED-4): "This world's maps and pictures are still being drawn (14 of 154)…".
 */
export function StillArriving({ worldId, what }: { worldId: string; what: string }) {
  const job = useSyncExternalStore(
    worldLoading.subscribe,
    useCallback(() => worldLoading.get(worldId), [worldId]),
  )
  if (!job) return null
  return (
    <p className="calm-note still-arriving" role="status">
      This world’s maps and pictures are {WHAT[job.what]} ({job.done} of {job.total}). Its {what} appear here as each one is ready.
    </p>
  )
}

/** Whether a world's maps and pictures are still arriving. */
export function useArriving(worldId: string) {
  return useSyncExternalStore(
    worldLoading.subscribe,
    useCallback(() => worldLoading.busy(worldId), [worldId]),
  )
}
