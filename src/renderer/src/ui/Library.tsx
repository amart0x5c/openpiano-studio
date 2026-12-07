import { useRef, useState } from 'react'
import { ChevronRight, Music2, Pencil, Search, Star, Trash2, X } from 'lucide-react'
import type { Entry } from '../../../shared/studio'
import type { Lang, Strings } from '../i18n'
import { Mark } from './Mark'

type Props = {
  entries: Entry[]
  favorites?: string[]
  pieceId: string
  t: Strings
  lang: Lang
  open: (id: string) => void
  edit: (entry: Entry, kind: 'rename-piece' | 'delete-piece') => void
  favorite: (id: string, enabled: boolean) => Promise<void>
}

export function Library({ entries, favorites, pieceId, t, lang, open, edit, favorite }: Props) {
  const [query, search] = useState('')
  const [target, setTarget] = useState<Entry>()
  const [pending, setPending] = useState<string>()
  const menu = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const starred = new Set(favorites)
  const term = query.trim().normalize().toLocaleLowerCase(lang)
  const visible = [{ id: 'demo', title: t.demo, date: 0, pageCount: 1 }, ...entries]
    .filter((e) => e.title.normalize().toLocaleLowerCase(lang).includes(term))
    .sort((a, b) => Number(starred.has(b.id)) - Number(starred.has(a.id)))
  function editEntry(entry: Entry, kind: 'rename-piece' | 'delete-piece') {
    menu.current?.hidePopover()
    edit(entry, kind)
  }
  return (
    <main className="library page-content">
      <div className="library-heading">
        <h1>{t.library}</h1>
        <div className="library-search">
          <Search />
          <input
            ref={input}
            type="search"
            placeholder={t.searchLibrary}
            aria-label={t.searchLibrary}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          {query && (
            <button
              title={t.clearSearch}
              aria-label={t.clearSearch}
              onClick={() => {
                search('')
                input.current?.focus()
              }}
            >
              <X />
            </button>
          )}
        </div>
      </div>
      {visible.map((e) => (
        <div
          className="library-entry"
          key={e.id}
          onContextMenu={(event) => {
            if (e.id === 'demo') return
            event.preventDefault()
            setTarget(e)
            const popup = menu.current!
            popup.showPopover()
            popup.style.left = Math.min(event.clientX, innerWidth - popup.offsetWidth - 8) + 'px'
            popup.style.top = Math.min(event.clientY, innerHeight - popup.offsetHeight - 8) + 'px'
            popup.querySelector('button')?.focus()
          }}
        >
          <button className="open-piece" onClick={() => open(e.id)}>
            {e.id === 'demo' ? <Mark /> : <Music2 />}
            <div>
              {e.title}
              <small>
                {e.id === 'demo'
                  ? t.example
                  : new Date(e.date).toLocaleDateString(lang) + ' · ' + e.pageCount + ' ' + t.pages}
              </small>
            </div>
            {pieceId === e.id && <span className="tag">{t.resume}</span>}
            <ChevronRight />
          </button>
          <button
            className="favorite-piece"
            aria-pressed={starred.has(e.id)}
            title={starred.has(e.id) ? t.unfavorite : t.favorite}
            aria-label={(starred.has(e.id) ? t.unfavorite : t.favorite) + ' · ' + e.title}
            disabled={pending === e.id}
            onClick={async () => {
              setPending(e.id)
              try {
                await favorite(e.id, !starred.has(e.id))
              } finally {
                setPending(undefined)
              }
            }}
          >
            <Star fill={starred.has(e.id) ? 'currentColor' : 'none'} />
          </button>
          {e.id !== 'demo' && (
            <>
              <button
                className="edit-piece"
                title={t.renamePiece}
                aria-label={t.renamePiece + ' · ' + e.title}
                onClick={() => editEntry(e, 'rename-piece')}
              >
                <Pencil />
              </button>
              <button
                className="remove-piece"
                title={t.deletePiece}
                aria-label={t.deletePiece + ' · ' + e.title}
                onClick={() => editEntry(e, 'delete-piece')}
              >
                <Trash2 />
              </button>
            </>
          )}
        </div>
      ))}
      <div className="library-menu" popover="auto" ref={menu}>
        <button onClick={() => target && editEntry(target, 'rename-piece')}>
          <Pencil />
          {t.renamePiece}
        </button>
        <button onClick={() => target && editEntry(target, 'delete-piece')}>
          <Trash2 />
          {t.deletePiece}
        </button>
      </div>
      {!visible.length ? (
        <p role="status">{t.noLibraryResults}</p>
      ) : (
        !entries.length && !term && <p>{t.empty}</p>
      )}
    </main>
  )
}
