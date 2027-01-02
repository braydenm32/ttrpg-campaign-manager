import type { NavigateFunction } from 'react-router-dom'
import { blankEntity, type CalDate, type World } from './db'
import { openNewPage } from './pendingPages'
import { eventOn } from './timelineScale'

/** “+” on a day of the Month (HISTORY-28): a new event on that date, in the part of the timeline the date falls in, open to write. */
export function newEventOn(navigate: NavigateFunction, world: World, building: boolean, on: CalDate, place?: string) {
  const e = Object.assign(blankEntity(world.id, 'event', 'New event'), eventOn(world, building, on))
  if (place) e.parentId = place
  openNewPage(navigate, e)
}
