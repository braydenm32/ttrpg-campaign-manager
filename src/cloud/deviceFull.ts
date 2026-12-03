/** The browser refused to save because the device (or this site's share of it) is full. */
export const isDeviceFull = (e: unknown) =>
  (e as { name?: string })?.name === 'QuotaExceededError' ||
  (e as { inner?: { name?: string } })?.inner?.name === 'QuotaExceededError' ||
  /QuotaExceeded|quota (has been )?exceeded|not enough (disk )?space/i.test((e as Error)?.message ?? '')
