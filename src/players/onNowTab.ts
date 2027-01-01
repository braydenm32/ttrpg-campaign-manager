import { worldPath } from '../paths'

/** Whether an address is the Common Room's Now tab: the table itself. */
export function onNowTab(worldId: string, pathname: string, search: string) {
  if (pathname.replace(/\/$/, '') !== worldPath(worldId)) return false
  const tab = new URLSearchParams(search).get('tab')
  return !tab || !['me', 'party', 'journal', 'leads', 'notes'].includes(tab)
}
