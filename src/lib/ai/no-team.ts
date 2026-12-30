const SOMEONE = /\b(team|staff|admin|sathi le)\b/i
const WILL_DEAL_WITH_IT = /\b(bhan|vann|vanch|vanid|sodh|repl|help|contact|confirm|sahayog|jankari|call|check|forward|inform|get back)/i
const DO_NOT_KNOW = 'Yo chai ahile malai exact thaha chaina hajur. Aru k bujhnu cha? 😊'

/** Drops sentences that promise someone else will deal with it ("team lai bhanchu"). The
 *  AI is told not to write them, but a free model does not always listen. */
export function withoutTeamPromises(text: string): string {
  const isPromise = (s: string) => SOMEONE.test(s) && WILL_DEAL_WITH_IT.test(s)
  if (!isPromise(text)) return text
  return text
    .split('\n')
    .map((line) => line.split(/(?<=[.!?])\s+/).filter((s) => !isPromise(s)).join(' '))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim() || DO_NOT_KNOW
}
