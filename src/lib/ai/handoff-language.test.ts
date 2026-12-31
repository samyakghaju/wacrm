import { expect, it } from 'vitest'
import { closingReply, wordlessReply, writesEnglish } from './handoff'

const user = (content: string) => ({ role: 'user' as const, content })

it('tells English from Nepali in English letters', () => {
  for (const s of ['What is the fee for online class?', 'Can you tell me about the course']) expect(writesEnglish([user(s)])).toBe(true)
  for (const s of ['online class ko fee kati ho', 'fee', 'Can online class garna milcha? kati ho', 'फी कति हो', 'k k sikaunu huncha to me']) expect(writesEnglish([user(s)])).toBe(false)
})

it('answers in the language they use', () => {
  const english = [user('What is the fee and can you call'), { role: 'assistant' as const, content: 'It is 18,000.' }]
  expect(closingReply([...english, user('ok thanks')])).toBe("You're welcome 😊")
  expect(closingReply([...english, user('ok')])).toBe('Okay 🙏')
  expect(closingReply([...english, { role: 'assistant', content: "You're welcome 😊" }, user('ok')])).toBe('')
  expect(wordlessReply('file', english)).toMatch(/^Sorry/)
  expect(wordlessReply('voice', [user('fee kati ho')])).toMatch(/hajur/)
})
