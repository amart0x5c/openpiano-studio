import { expect, it } from 'vitest'
import { answerText } from '../src/main/answerText'

it('shows accidentals and note names in a plain-text answer', () => {
  const reply =
    'Natural $\\natural$ cancels a flat. Play $\\text{F}\\flat$, then $\\text{F}\\natural$ or $\\text{F}$.'
  expect(answerText(reply)).toBe('Natural ♮ cancels a flat. Play F♭, then F♮ or F.')
})

it('handles inline and display notation, including raised accidentals', () => {
  expect(answerText('\\(\\mathrm{C}^{\\sharp}\\) → $$D\\flat$$\n\\[\\frac{3}{4}\\]')).toBe(
    'C♯ → D♭\n3/4',
  )
  expect(answerText('**B\\flat** and A\\natural, $G \\sharp$')).toBe('B♭ and A♮, G♯')
})

it('keeps plain text, unknown formulas and prices intact', () => {
  const text = 'F♯, F♮, ♩ = 90\n\n$5 or $10. $\\sqrt{2}$'
  expect(answerText(text)).toBe(text)
})
