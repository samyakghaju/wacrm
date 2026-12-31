import { expect, it } from 'vitest'
import { splitReply } from './split-reply'

it('sends what the AI separated as separate messages', () => {
  expect(splitReply('Online class 6 to 7 pm ho.\n\nJoin garne ho? 😊')).toEqual(['Online class 6 to 7 pm ho.', 'Join garne ho? 😊'])
  expect(splitReply('Hus hajur 🙏')).toEqual(['Hus hajur 🙏'])
  expect(splitReply('  ')).toEqual([])
})

it('cuts a crowded answer between sentences, never inside a number or a link', () => {
  const parts = splitReply('Online class 6 to 7 pm ko ho, fee NPR 18,000 cha. Physical class 5 to 6 pm ko ho, fee 30,000 one-time (installment ma 35,000). Kun join garne sochnu bhako cha?')
  expect(parts).toEqual([
    'Online class 6 to 7 pm ko ho, fee NPR 18,000 cha.',
    'Physical class 5 to 6 pm ko ho, fee 30,000 one-time (installment ma 35,000).',
    'Kun join garne sochnu bhako cha?',
  ])
  const link = 'https://candlecraftacademy.com.np/payment?course=physical-class&price=NPR+30000'
  expect(splitReply(`Thank you hajur! Physical class ko fee 30,000 ho, yo link bata pay garna milcha: ${link}`).at(-1)).toContain(link)
})

it('never sends more than three, and loses nothing', () => {
  expect(splitReply('a\n\nb\n\nc\n\nd')).toEqual(['a', 'b', 'c\nd'])
})
