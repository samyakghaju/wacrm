/** People answer the chats themselves at these times, so the AI stays quiet: 10 am to 5 pm,
 *  Monday to Friday, Nepal time. The office is closed on Saturday and Sunday. */
const OPENS = 10
const CLOSES = 17
/** Nepal is 5 hours 45 minutes ahead of UTC all year. */
const NEPAL_OFFSET_MS = 345 * 60_000

export function isOfficeHours(now = new Date()): boolean {
  const nepal = new Date(now.getTime() + NEPAL_OFFSET_MS)
  const day = nepal.getUTCDay()
  const hour = nepal.getUTCHours()
  return day >= 1 && day <= 5 && hour >= OPENS && hour < CLOSES
}
