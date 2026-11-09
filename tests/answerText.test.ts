import { expect, it } from 'vitest'
import { answerText } from '../src/main/answerText'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Reply } from '../src/renderer/src/ui/Reply'

it('renders paragraphs, emphasis and lists while keeping model markup inert', () => {
  const text = '**F♮**\n\n1. Press\n2. Release\n- <img src=x onerror=alert(1)>'
  const html = renderToStaticMarkup(createElement(Reply, { text }))
  expect(html).toContain('<p><strong>F♮</strong></p>')
  expect(html).toContain('<ol><li>Press</li><li>Release</li></ol>')
  expect(html).toContain('<ul><li>&lt;img')
  expect(html).not.toContain('<img')
})

it('shows accidentals and note names in a plain-text answer', () => {
  const reply =
    'Natural $\\natural$ cancels a flat. Play $\\text{F}\\flat$, then $\\text{F}\\natural$ or $\\text{F}$.'
  expect(answerText(reply)).toBe('Natural ♮ cancels a flat. Play F♭, then F♮ or F.')
})

it('handles inline and display notation, including raised accidentals', () => {
  expect(answerText('\\(\\mathrm{C}^{\\sharp}\\) → $$D\\flat$$\n\\[\\frac{3}{4}\\]')).toBe(
    'C♯ → D♭\n3/4',
  )
  expect(answerText('**B\\flat** and A\\natural, $G \\sharp$')).toBe('**B♭** and A♮, G♯')
})

it('keeps plain text, unknown formulas and prices intact', () => {
  const text = 'F♯, F♮, ♩ = 90\n\n$5 or $10. $\\sqrt{2}$'
  expect(answerText(text)).toBe(text)
})

it('renders Markdown headings, nested lists, musical symbols and compact tables', () => {
  const text = [
    '## **Meter**',
    '',
    '1. Play *softly*',
    '   - Use `♯`',
    '   - Rest',
    '',
    '| Pitch | Touch |',
    '| --- | --- |',
    '| **D♯** | *short* |',
    '',
    '• Ready',
  ].join('\n')
  const html = renderToStaticMarkup(createElement(Reply, { text }))
  expect(html).toContain('<h4><strong>Meter</strong></h4>')
  expect(html).toContain('<ol><li>Play <em>softly</em><ul><li>Use <code>♯</code></li>')
  expect(html).toContain('<th scope="col"')
  expect(html).toContain('<strong>D♯</strong>')
  expect(html).toContain('<em>short</em>')
  expect(html).toContain('<ul><li>Ready</li></ul>')
  expect(answerText('$\\textmusicalnote$')).toBe('♪')
})

it('keeps untrusted destinations and markup out of React attributes and elements', () => {
  const text = [
    '[**guide**](https://example.org/) ![score](https://example.org/file.png)',
    '',
    '[here](javascript:alert(1))',
    '',
    '<iframe src="https://example.org"></iframe>',
    '',
    '| X | Y |',
    '|---|---|',
    '| <img src=x> | [next](file:///example) |',
  ].join('\n')
  const html = renderToStaticMarkup(createElement(Reply, { text }))
  expect(html).toContain('<strong>guide</strong> score')
  expect(html).toContain('&lt;iframe')
  expect(html).not.toMatch(/<(?:img|a|script|iframe|object|svg|style)\b|javascript:|file:\/\//i)
})
