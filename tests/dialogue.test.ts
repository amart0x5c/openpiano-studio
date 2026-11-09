import { expect, test } from 'vitest'
import { recentDialogue, replyLanguage } from '../src/main/assistant'

const pair = (question: string, answer: string) => [
  { role: 'user' as const, content: question },
  { role: 'assistant' as const, content: answer },
]

test('follow-ups retain the end of detailed explanations and the nearest complete exchanges', () => {
  const recent = pair('Could you explain the whole phrase?', 'a'.repeat(1800) + ' Release here.')
  const last = pair('Why here?', 'The phrase ends with a rest.')
  expect(recentDialogue([...pair('Earlier', 'x'.repeat(3000)), ...recent, ...last])).toEqual([
    ...recent,
    ...last,
  ])
  expect(recentDialogue([...pair('Earlier', 'First'), ...last, ...recent, ...last])).toEqual([
    ...last,
    ...recent,
    ...last,
  ])
})

test('an unusually long reply keeps both ends within the dialogue budget', () => {
  const messages = recentDialogue(pair('Help', 'First.' + 'a'.repeat(4600) + 'Last.'))
  expect(messages[1].content).toMatch(/^First\..+….*Last\.$/)
  expect(messages[0].content.length + messages[1].content.length).toBeLessThanOrEqual(4500)
})

test('the latest question selects its language independently of the interface', () => {
  expect(replyLanguage('Does it continue?', 'Ukrainian')).toBe('English')
  expect(replyLanguage('Чи є тут пауза?', 'English')).toBe('Ukrainian')
  expect(replyLanguage('♯?', 'Ukrainian')).toBe('Ukrainian')
})
