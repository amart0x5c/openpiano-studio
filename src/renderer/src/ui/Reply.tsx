import { memo, type ReactNode } from 'react'
import { marked, type Token, type Tokens } from 'marked'

function row(cells: Tokens.TableCell[]) {
  return cells.map((cell, index) => {
    const Cell = cell.header ? 'th' : 'td'
    return (
      <Cell
        key={index}
        scope={cell.header ? 'col' : undefined}
        style={{ textAlign: cell.align ?? 'left' }}
      >
        {render(cell.tokens)}
      </Cell>
    )
  })
}

// Only create known React elements. Model text, including raw HTML, stays
// text. Links and images keep their labels without triggering navigation or I/O.
function render(tokens: Token[] = []): ReactNode {
  return tokens.map((token, i): ReactNode => {
    switch (token.type) {
      case 'space':
      case 'def':
        return null
      case 'paragraph':
        return <p key={i}>{render(token.tokens)}</p>
      case 'heading': {
        const Heading = token.depth === 1 ? 'h3' : token.depth === 2 ? 'h4' : 'h5'
        return <Heading key={i}>{render(token.tokens)}</Heading>
      }
      case 'strong':
        return <strong key={i}>{render(token.tokens)}</strong>
      case 'em':
        return <em key={i}>{render(token.tokens)}</em>
      case 'del':
        return <del key={i}>{render(token.tokens)}</del>
      case 'br':
        return <br key={i} />
      case 'hr':
        return <hr key={i} />
      case 'blockquote':
        return <blockquote key={i}>{render(token.tokens)}</blockquote>
      case 'codespan':
        return <code key={i}>{token.text}</code>
      case 'code':
        return (
          <pre key={i}>
            <code>{token.text}</code>
          </pre>
        )
      case 'list': {
        const items = token.items.map((item: Tokens.ListItem, j: number) => (
          <li key={j}>{render(item.tokens)}</li>
        ))
        return token.ordered ? (
          <ol
            start={typeof token.start === 'number' && token.start !== 1 ? token.start : undefined}
            key={i}
          >
            {items}
          </ol>
        ) : (
          <ul key={i}>{items}</ul>
        )
      }
      case 'table':
        return (
          <div className="reply-table" key={i} tabIndex={0}>
            <table>
              <thead>
                <tr>{row(token.header)}</tr>
              </thead>
              <tbody>
                {token.rows.map((cells: Tokens.TableCell[], j: number) => (
                  <tr key={j}>{row(cells)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      case 'image':
      case 'link':
      case 'text':
        return token.tokens ? render(token.tokens) : token.text
      case 'escape':
        return token.text
      default:
        return token.raw
    }
  })
}

export const Reply = memo(function Reply({ text }: { text: string }) {
  // Some models emit typographic bullets instead of Markdown list markers.
  const source = text.replace(/^( *)•[ \t]+/gm, '$1- ')
  const tokens = marked.lexer(source, { gfm: true, breaks: true })
  return <div className="reply">{render(tokens)}</div>
})
