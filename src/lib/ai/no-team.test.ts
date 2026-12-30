import { expect, it } from 'vitest'
import { withoutTeamPromises } from './no-team'

it('drops only the sentence that hands the customer to the team', () => {
  expect(withoutTeamPromises('Online class 6 pm ma huncha. Aru kura team lai bhanchu hai! Join garne ho?'))
    .toBe('Online class 6 pm ma huncha. Join garne ho?')
  expect(withoutTeamPromises('Batch chittai suru huncha.\n\nExact date hamro team le confirm garnu huncha!'))
    .toBe('Batch chittai suru huncha.')
})

it('says it does not know when nothing else is left', () => {
  for (const text of ['Hajur 🙏 Team ko sathi le yaha chittai reply garcha.', 'A team member will help you with this soon!']) {
    expect(withoutTeamPromises(text)).toMatch(/thaha chaina/)
  }
})

it('leaves other messages exactly as they were', () => {
  for (const text of [
    'Bilkul huncha hajur! Naya sathi haru lai sajilo huncha. 😊',
    'Yaha cha:  https://www.candlecraftacademy.com.np/courses/physical-class\n\nJoin garne ho?',
    'Hamro team ma 3 jana mentor cha.',
  ]) expect(withoutTeamPromises(text)).toBe(text)
})
