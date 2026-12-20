/** The time on a 12-hour clock, in words, from seconds since midnight: "8:00 in the morning", "12:00 noon", "11:30 at night" (the owner's answer 16h). */
export function timeInWords(secs: number) {
  const d = (((Math.floor(secs) % 86400) + 86400) % 86400)
  const h = Math.floor(d / 3600)
  const m = Math.floor((d % 3600) / 60)
  const at = `${h % 12 || 12}:${String(m).padStart(2, '0')}`
  if (!m && h === 0) return `${at} midnight`
  if (!m && h === 12) return `${at} noon`
  return `${at} ${h >= 5 && h < 12 ? 'in the morning' : h >= 12 && h < 18 ? 'in the afternoon' : h >= 18 && h < 22 ? 'in the evening' : 'at night'}`
}
