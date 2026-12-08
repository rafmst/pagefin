import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, CircleAlert, Globe2, RefreshCw, Search } from 'lucide-react'
import { api, message } from './api'

type OnlineBook = { key: string; title: string; author_name?: string[]; first_publish_year?: number; cover_i?: number }
type Results = { books: OnlineBook[]; total: number }
type SearchState = { results?: Results; error?: string }

const pageSize = 20

export function onlineSearchURL(term = '', page = 1) {
  const params = new URLSearchParams()
  if (term.trim()) params.set('q', term.trim().slice(0, 160))
  if (page > 1) params.set('page', String(page))
  return '#/search' + (params.size ? '?' + params : '')
}

export function readOnlineSearch() {
  const [path, query] = window.location.hash.slice(1).split('?', 2)
  if (path !== '/search') return undefined
  const params = new URLSearchParams(query)
  const term = (params.get('q') ?? '').trim().slice(0, 160)
  const page = Number(params.get('page'))
  return { term, page: Number.isInteger(page) && page >= 1 && page <= 100 ? page : 1 }
}

function OnlineCover({ book }: { book: OnlineBook }) {
  const [failed, setFailed] = useState(false)
  const cover = book.cover_i
  return <div className="online-cover" aria-hidden="true">
    <BookOpen size={24} strokeWidth={1.4} />
    {cover && cover > 0 && !failed ? <img src={`https://covers.openlibrary.org/b/id/${cover}-M.jpg?default=false`} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : null}
  </div>
}

export function BookSearch({ term, page }: { term: string; page: number }) {
  const [input, setInput] = useState(term)
  const [state, setState] = useState<SearchState>({})
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (Array.from(term).length < 2) return
    const controller = new AbortController()
    const params = new URLSearchParams({ q: term, page: String(page) })
    api<Results>('/online-search?' + params, 'GET', undefined, controller.signal)
      .then(results => { if (!controller.signal.aborted) setState({ results }) })
      .catch(error => { if (!controller.signal.aborted) setState({ error: message(error) }) })
    return () => controller.abort()
  }, [term, page, retry])

  const { results, error } = state
  const totalPages = Math.min(100, Math.ceil((results?.total ?? 0) / pageSize))
  const submitted = Array.from(term).length >= 2
  return <div className="library-content online-page">
    <div className="library-heading">
      <h1>Search online</h1>
      <p className="muted">Find books by title, author, or ISBN in the Open Library catalog.</p>
    </div>
    <form className="online-search-form" onSubmit={event => {
      event.preventDefault()
      if (Array.from(input.trim()).length < 2) return
      const next = onlineSearchURL(input)
      if (next === window.location.hash) { setState({}); setRetry(value => value + 1) }
      else window.location.hash = next
    }}>
      <label className="search online-search-input">
        <Search size={18} />
        <input autoFocus type="search" aria-label="Title, author, or ISBN" placeholder="Title, author, or ISBN" value={input} maxLength={160} onChange={event => setInput(event.currentTarget.value)} />
      </label>
      <button className="button primary" disabled={Array.from(input.trim()).length < 2}>Search</button>
    </form>
    {!submitted ? <div className="library-state"><Globe2 size={29} /><h2>Find your next book</h2><p>Enter a title, author, or ISBN to see results here.</p></div> :
      error ? <div className="library-state" role="alert"><CircleAlert size={28} /><h2>Couldn’t load results</h2><p>{error}</p><button className="button secondary" onClick={() => { setState({}); setRetry(value => value + 1) }}>Try again</button></div> :
      !results ? <div className="library-state" role="status"><RefreshCw className="spin" size={27} /><h2>Searching Open Library</h2></div> :
      !results.books.length ? <div className="library-state"><BookOpen size={29} /><h2>No books found</h2><p>Try a shorter title, a different spelling, or an author’s name.</p>{page > 1 && <a className="button secondary" href={onlineSearchURL(term)}>Back to first page</a>}</div> :
      <>
        <p className="book-count" role="status">{results.total.toLocaleString()} {results.total === 1 ? 'result' : 'results'} for “{term}”</p>
        <ul className="online-results">
          {results.books.map(book => <li key={book.key}>
            <OnlineCover book={book} />
            <div className="online-result-info"><h2>{book.title}</h2>
              {book.author_name?.length ? <p>{book.author_name.join(', ')}</p> : null}
              {book.first_publish_year ? <p className="online-year">First published {book.first_publish_year}</p> : null}
              <a className="text-button" href={`https://openlibrary.org/works/${book.key}`} target="_blank" rel="noopener noreferrer" aria-label={`View ${book.title} on Open Library`}>View on Open Library <ArrowUpRight size={15} /></a>
            </div>
          </li>)}
        </ul>
        {(page > 1 || totalPages > 1) && <nav className="online-pagination" aria-label="Search result pages">
          {page > 1 ? <a className="button secondary" href={onlineSearchURL(term, page - 1)}><ArrowLeft size={16} /> Previous</a> : <span />}
          <span>Page {page} of {totalPages}</span>
          {page < totalPages ? <a className="button secondary" href={onlineSearchURL(term, page + 1)}>Next <ArrowRight size={16} /></a> : <span />}
        </nav>}
      </>}
  </div>
}
