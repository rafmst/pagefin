import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, ArrowUpRight, BookOpen, Search } from 'lucide-react'
import type { Book } from './api'

const openLibrary = 'https://openlibrary.org'
const pageSize = 20

type OpenLibraryBook = {
  title: string
  author_name?: string[]
  first_publish_year?: number
  editions?: { docs?: OpenLibraryEdition[] }
}

type OpenLibraryEdition = {
  key: string
  title: string
  cover_i?: number
  language?: string[]
}

type SearchResponse = {
  docs: OpenLibraryBook[]
  numFound?: number
  num_found?: number
}

export function webBookSearchHref(query = '') {
  return query ? `#web-search?${new URLSearchParams({ q: query })}` : '#web-search'
}

export function webBookSearchFromURL(hash: string) {
  const match = /^#web-search(?:\?(.*))?$/.exec(hash)
  return match ? new URLSearchParams(match[1]).get('q') ?? '' : undefined
}

function normalizeTitle(title: string) {
  return title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
}

function englishEdition(book: OpenLibraryBook) {
  return book.editions?.docs?.find(edition =>
    edition.language?.includes('eng') && /^\/books\/OL\d+M$/.test(edition.key))
}

function ResultCover({ id }: { id?: number }) {
  const [failed, setFailed] = useState(false)
  return <span className="web-result-cover" aria-hidden="true">
    {id && !failed
      ? <img src={`https://covers.openlibrary.org/b/id/${id}-M.jpg?default=false`} alt=""
          loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      : <BookOpen size={20} />}
  </span>
}

export default function WebBookSearch({ initialQuery, books, libraryLoading, libraryError }: {
  initialQuery: string
  books: Book[]
  libraryLoading: boolean
  libraryError: string
}) {
  const [input, setInput] = useState(initialQuery)
  const [request, setRequest] = useState<{ query: string; page: number }>()
  const [results, setResults] = useState<SearchResponse>()
  const [error, setError] = useState('')
  const ownedTitles = useMemo(() => new Set(books.map(book => normalizeTitle(book.Name))), [books])

  useEffect(() => {
    if (!request) return
    const controller = new AbortController()
    const params = new URLSearchParams({
      q: `(${request.query}) AND language:eng`,
      lang: 'en',
      fields: 'key,title,author_name,first_publish_year,editions,editions.key,editions.title,editions.cover_i,editions.language',
      page: String(request.page),
      limit: String(pageSize),
    })
    void fetch(`${openLibrary}/search.json?${params}`, {
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      referrerPolicy: 'no-referrer',
    }).then(async response => {
      if (!response.ok) throw new Error(`Open Library returned HTTP ${response.status}.`)
      const data: SearchResponse = await response.json()
      if (!Array.isArray(data.docs)) throw new Error('Open Library returned an unexpected response.')
      if (!controller.signal.aborted) setResults(data)
    }).catch(() => {
      if (!controller.signal.aborted) setError('Open Library search failed. Try again.')
    })
    return () => controller.abort()
  }, [request])

  function search(query: string, page = 1) {
    setResults(undefined)
    setError('')
    setRequest({ query, page })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const query = input.trim()
    if (query) search(query)
  }

  const page = request?.page ?? 1
  const total = results?.numFound ?? results?.num_found ?? 0
  const hasNext = page * pageSize < total
  const englishResults = results?.docs.flatMap(book => {
    const edition = englishEdition(book)
    return edition ? [{ book, edition }] : []
  }) ?? []

  return <main className="library web-book-search">
    <a className="library-back" href="#library"><ArrowLeft size={15} aria-hidden="true" /> Library</a>
    <h1>Search the web</h1>
    <form className="web-search-form" onSubmit={submit}>
      <label className="search">
        <Search size={17} aria-hidden="true" />
        <input aria-label="Title, author, or ISBN" placeholder="Title, author, or ISBN" type="search" required
          value={input} onChange={event => setInput(event.target.value)} />
      </label>
      <button className="primary" disabled={!input.trim()}>Search Open Library</button>
    </form>
    {request && !results && !error && <p className="notice" role="status">Searching Open Library…</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {results && englishResults.length === 0 && <p className="notice" role="status">No English editions found on this page.</p>}
    {englishResults.length > 0 && <>
      {libraryLoading && <p className="notice" role="status">Checking your Jellyfin library…</p>}
      {libraryError && <p className="notice error">Couldn’t check which titles you own.</p>}
      <ul className="web-search-results" aria-label="Open Library results">
        {englishResults.map(({ book, edition }) => {
          const href = `${openLibrary}${edition.key}`
          const title = edition.title || book.title
          const metadata = [book.author_name?.join(', '), book.first_publish_year].filter(Boolean).join(' · ')
          return <li key={href}>
            <a href={href} target="_blank" rel="noopener noreferrer">
              <ResultCover key={edition.cover_i} id={edition.cover_i} />
              <div>
                <strong>{title}</strong>
                {metadata && <p>{metadata}</p>}
              </div>
              {[title, book.title].some(name => ownedTitles.has(normalizeTitle(name))) && <span className="owned-badge">Owned</span>}
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </li>
        })}
      </ul>
    </>}
    {results && request && (page > 1 || hasNext) && <nav className="web-search-pagination" aria-label="Search result pages">
        <button disabled={page === 1} onClick={() => search(request.query, page - 1)}>Previous</button>
        <span>Page {page}</span>
        <button disabled={!hasNext} onClick={() => search(request.query, page + 1)}>Next</button>
    </nav>}
  </main>
}
