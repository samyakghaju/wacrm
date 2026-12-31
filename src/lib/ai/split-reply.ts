/** More than this many messages in a row feels like spam. */
const MOST_MESSAGES = 3
/** A paragraph longer than this is broken up between sentences. */
const LONG = 120
const COMFORTABLE = 90

/**
 * Cuts one answer into the short messages a person would send one by one. The AI is told
 * to leave an empty line between them; long blocks it still writes are cut at sentences.
 */
export function splitReply(text: string): string[] {
  const parts = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap((p) => (p.length > LONG ? bySentence(p) : [p]))
  if (parts.length <= MOST_MESSAGES) return parts
  return [...parts.slice(0, MOST_MESSAGES - 1), parts.slice(MOST_MESSAGES - 1).join('\n')]
}

function bySentence(paragraph: string): string[] {
  const out: string[] = []
  for (const sentence of paragraph.split(/(?<=[.!?।])\s+(?=[\p{Lu}\p{Lo}])/u)) {
    const last = out.at(-1)
    if (last !== undefined && last.length + sentence.length < COMFORTABLE) out[out.length - 1] = `${last} ${sentence}`
    else out.push(sentence)
  }
  return out
}
