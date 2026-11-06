import type { ReactNode } from 'react'

// Only a small subset of formatting is supported. All model text stays in React text nodes.
function emphasis(line: string) {
  return line
    .split(/(\*\*[^*\n]+\*\*)/g)
    .map((part, i) => (i % 2 ? <strong key={i}>{part.slice(2, -2)}</strong> : part))
}

export function Reply({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let kind: 'p' | 'ol' | 'ul' = 'p'
  let lines: string[] = []
  function flush() {
    if (!lines.length) return
    const List = kind
    blocks.push(
      kind === 'p' ? (
        <p key={blocks.length}>{emphasis(lines.join('\n'))}</p>
      ) : (
        <List key={blocks.length}>
          {lines.map((line, i) => (
            <li key={i}>{emphasis(line)}</li>
          ))}
        </List>
      ),
    )
    lines = []
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    const prefix = /^(?:(\d+)[.)]|[-*•])\s+/.exec(line)
    const next = prefix ? (prefix[1] ? 'ol' : 'ul') : 'p'
    if (!line || next !== kind) flush()
    if (!line) continue
    kind = next
    lines.push(line.slice(prefix?.[0].length ?? 0))
  }
  flush()
  return <div className="reply">{blocks}</div>
}
