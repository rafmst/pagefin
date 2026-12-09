import { useEffect, useId, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { api, message } from './api'
import type { Book } from './api'
import { localBookURL, OnlineCover, onlineSearchURL } from './BookSearch'
import { Cover } from './Cover'
import type { OnlineBook, Results } from './BookSearch'

export function LibrarySearch({ books, query, onQuery }: { books: Book[]; query: string; onQuery: (value: string) => void }) {
  const [open, setOpen] = useState(false)
  const [online, setOnline] = useState<{ term: string; books?: OnlineBook[]; error?: string }>()
  const input = useRef<HTMLInputElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelID = useId()
  const term = query.trim()
  const showResults = open && term.length > 0
  const searchOnline = Array.from(term).length >= 2
  const remote = online?.term === term ? online : undefined
  const normalizedTerm = term.toLocaleLowerCase()
  const local = showResults ? books.filter(book => [book.title, book.author, ...(book.genres ?? [])]
    .some(value => value?.toLocaleLowerCase().includes(normalizedTerm))) : []

  useEffect(() => {
    if (!showResults || !searchOnline) return
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: term })
      api<Results>('/online-search?' + params, 'GET', undefined, controller.signal)
        .then(result => { if (!controller.signal.aborted) setOnline({ term, books: result.books }) })
        .catch(issue => { if (!controller.signal.aborted) setOnline({ term, error: message(issue) }) })
    }, 300)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [term, showResults, searchOnline])

  return <div className="library-quick-search" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
  }} onKeyDown={event => {
    if (event.key === 'Escape' && showResults) {
      event.preventDefault()
      input.current?.focus()
      setOpen(false)
    }
    if (event.key === 'ArrowDown' && event.target === input.current && showResults) {
      const firstResult = panel.current?.querySelector('a')
      if (firstResult) {
        event.preventDefault()
        firstResult.focus()
      }
    }
  }}>
    <label className="search"><Search size={18} />
      <input ref={input} type="search" placeholder="Search your library and online" aria-label="Search your library and online"
        aria-controls={showResults ? panelID : undefined} value={query} maxLength={160}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={event => { onQuery(event.currentTarget.value); setOpen(true) }} />
    </label>
    {showResults && <div ref={panel} id={panelID} className="library-search-results" aria-label="Book search results">
      <h2>In your library</h2>
      {local.length ? <ul>{local.map(book => <li key={book.id}>
        <a href={localBookURL(book.id)}>
          <div className="library-search-cover" aria-hidden="true"><Cover book={book} /></div>
          <div className="library-search-result-text"><strong>{book.title}</strong>{book.author && <span>{book.author}</span>}</div>
        </a>
      </li>)}</ul> : <p>No matching local books.</p>}
      {searchOnline && <>
        <h2>Open Library</h2>
        {!remote ? <p role="status">Searching online…</p> : remote.error ? <p role="status">{remote.error}</p> :
          remote.books?.length ? <ul>{remote.books.slice(0, 5).map(book => <li key={book.key}>
            <a href={`#/online-books/${book.key}?${new URLSearchParams({ q: term })}`}>
              <div className="library-search-cover" aria-hidden="true"><OnlineCover book={book} size="S" /></div>
              <div className="library-search-result-text"><strong>{book.title}</strong>{book.author_name?.length ? <span>{book.author_name.join(', ')}</span> : null}</div>
            </a>
          </li>)}</ul> : <p>No matching online books.</p>}
        <a className="text-button library-search-more" href={onlineSearchURL(term)}>View all online results</a>
      </>}
    </div>}
  </div>
}
