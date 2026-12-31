/** People answer the chats themselves at these times, so the AI stays quiet: 10 am to 5 pm,
 *  Monday to Friday, Nepal time. The office is closed on Saturday and Sunday. */
const OPENS = 10
const CLOSES = 17
/** Nepal is 5 hours 45 minutes ahead of UTC all year. */
const NEPAL_OFFSET_MS = 345 * 60_000

/** When the office opens and closes on this day in Nepal, or null when it stays closed. */
export function officeDay(now = new Date()): { opens: Date; closes: Date } | null {
  const nepal = new Date(now.getTime() + NEPAL_OFFSET_MS)
  const day = nepal.getUTCDay()
  if (day === 0 || day === 6) return null
  const at = (hour: number) => new Date(nepal.setUTCHours(hour, 0, 0, 0) - NEPAL_OFFSET_MS)
  return { opens: at(OPENS), closes: at(CLOSES) }
}

export function isOfficeHours(now = new Date()): boolean {
  const day = officeDay(now)
  return !!day && now >= day.opens && now < day.closes
}

/** `YYYY-MM-DD` of the first office day after today in Nepal. */
export function nextOfficeDay(now = new Date()): string {
  const day = new Date(now.getTime() + NEPAL_OFFSET_MS)
  do day.setUTCDate(day.getUTCDate() + 1)
  while ([0, 6].includes(day.getUTCDay()))
  return day.toISOString().slice(0, 10)
}

/** Tells the AI what day it is, so it can say "tomorrow" or "Monday" and be right. */
export function officeDayNote(now = new Date()): string {
  const weekday = (d: Date) => new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' }).format(d)
  const nepal = new Date(now.getTime() + NEPAL_OFFSET_MS)
  const next = new Date(nextOfficeDay(now))
  const isTomorrow = next.getTime() - Date.parse(nepal.toISOString().slice(0, 10)) === 86_400_000
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(nepal)
  return `It is now ${weekday(nepal)}, ${date}, ${nepal.toISOString().slice(11, 16)}, in Nepal. ` +
    `The next office day is ${isTomorrow ? 'tomorrow, ' : ''}${weekday(next)}${isTomorrow ? '' : ', not tomorrow'}.`
}
