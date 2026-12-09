import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, CircleAlert, Globe2, RefreshCw, Search, Star } from 'lucide-react'
import { api, message } from './api'

export type OnlineBook = { key: string; title: string; author_name?: string[]; first_publish_year?: number; cover_i?: number }
type Rating = { average: number; count: number }
type OnlineBookDetails = OnlineBook & {
  number_of_pages_median?: number
  rating?: Rating
  description?: string
  series?: { id: string; name: string; position?: string }[]
  similar?: OnlineBook[]
}
export type Results = { books: OnlineBook[]; total: number }
type SearchState = { results?: Results; error?: string }

const pageSize = 20

export function onlineSearchURL(term = '', page = 1) {
  return '#/search' + onlineSearchQuery(term, page)
}

function onlineSearchQuery(term: string, page: number) {
  const params = new URLSearchParams()
  if (term.trim()) params.set('q', term.trim().slice(0, 160))
  if (page > 1) params.set('page', String(page))
  return params.size ? '?' + params : ''
}

export function readBookRoute() {
  const [path, query] = window.location.hash.slice(1).split('?', 2)
  const params = new URLSearchParams(query)
  const local = /^\/books\/([a-zA-Z0-9-]{1,80})$/.exec(path)?.[1]
  const series = /^\/online-series\/(OL[0-9]+L)$/.exec(path)?.[1]
  const work = /^\/online-books\/(OL[0-9]+W)$/.exec(path)?.[1] ??
    (series ? /^OL[0-9]+W$/.exec(params.get('from') ?? '')?.[0] : undefined)
  if (path !== '/search' && !work && !series && !local) return undefined
  const term = (params.get('q') ?? '').trim().slice(0, 160)
  const page = Number(params.get('page'))
  return { work, series, local, term, page: Number.isInteger(page) && page >= 1 && page <= 100 ? page : 1 }
}

function OnlineCover({ book, large = false }: { book: OnlineBook; large?: boolean }) {
  const [failed, setFailed] = useState(false)
  const cover = book.cover_i
  return <div className={large ? 'cover' : 'online-cover'} aria-hidden="true">
    <BookOpen size={24} strokeWidth={1.4} />
    {cover && cover > 0 && !failed ? <img src={`https://covers.openlibrary.org/b/id/${cover}-${large ? 'L' : 'M'}.jpg?default=false`} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : null}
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
            <a className="online-card" href={`#/online-books/${book.key}${onlineSearchQuery(term, page)}`} aria-label={`View details for ${book.title}`}>
              <OnlineCover book={book} />
              <div className="online-result-info"><h2>{book.title}</h2>
                {book.author_name?.length ? <p>{book.author_name.join(', ')}</p> : null}
                {book.first_publish_year ? <p className="online-year">First published {book.first_publish_year}</p> : null}
                <span className="online-card-action">View details <ArrowRight size={15} /></span>
              </div>
            </a>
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

function RatingRow({ source, rating }: { source: string; rating?: Rating }) {
  return <div><dt>{source}</dt><dd className="online-rating">{rating && rating.count > 0 ? <>
    <span className="online-stars" aria-hidden="true">{[0, 1, 2, 3, 4].map(index => <span key={index}>
      <Star size={17} />
      <span style={{ width: `${Math.min(1, Math.max(0, rating.average - index)) * 100}%` }}><Star size={17} fill="currentColor" /></span>
    </span>)}</span>
    <span>{rating.average.toFixed(1)} / 5</span>
    <span className="online-rating-count">({rating.count.toLocaleString()} {rating.count === 1 ? 'rating' : 'ratings'})</span>
  </> : rating ? 'No public ratings yet' : 'Unavailable'}</dd></div>
}

function CatalogCards({ books, term, page }: { books: OnlineBook[]; term: string; page: number }) {
  return <ul className="catalog-cards">{books.map(book => <li key={book.key}>
    <a href={`#/online-books/${book.key}${onlineSearchQuery(term, page)}`}>
      <OnlineCover book={book} />
      <strong>{book.title}</strong>
      {book.author_name?.length ? <span className="muted">{book.author_name.join(', ')}</span> : null}
    </a>
  </li>)}</ul>
}

function Synopsis({ children }: { children: ReactNode }) {
  const preview = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)

  useEffect(() => {
    const previewNode = preview.current
    const contentNode = content.current
    if (!previewNode || !contentNode || expanded) return
    const checkOverflow = () => setOverflowing(previewNode.scrollHeight > previewNode.clientHeight)
    const observer = new ResizeObserver(checkOverflow)
    observer.observe(contentNode)
    checkOverflow()
    return () => observer.disconnect()
  }, [children, expanded])

  return <>
    <div id="online-synopsis" ref={preview} className="online-synopsis-preview" data-expanded={expanded}
      onFocus={event => {
        const bottom = preview.current?.getBoundingClientRect().bottom
        if (!expanded && bottom !== undefined && event.target.getBoundingClientRect().bottom > bottom) {
          setExpanded(true)
        }
      }}>
      <div ref={content} className="online-synopsis">
        {children}
      </div>
    </div>
    {(overflowing || expanded) && <button type="button" className="text-button online-synopsis-toggle"
      aria-controls="online-synopsis" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
      {expanded ? 'Read less' : 'Read more'}
    </button>}
  </>
}

export function BookDetailPage({ title, author, cover, backURL, backLabel, series, facts, actions, controls, synopsis, similar }: {
  title: string; author?: string; cover: ReactNode; backURL: string; backLabel: string
  series?: ReactNode; facts?: ReactNode; actions: ReactNode; controls?: ReactNode; synopsis?: ReactNode; similar?: ReactNode
}) {
  return <div className="library-content online-page">
    <a className="text-button" href={backURL}><ArrowLeft size={16} /> {backLabel}</a>
    <article className="online-book-detail" aria-labelledby="online-book-title">
      {cover}
      <div>
        {series}
        <h1 id="online-book-title">{title}</h1>
        <p className="muted">{author || 'Unknown author'}</p>
        {facts && <dl className="online-book-facts">{facts}</dl>}
        <div className="online-book-links">{actions}</div>
      </div>
    </article>
    {controls}
    <section className="online-book-section" aria-labelledby="synopsis-heading">
      <h2 id="synopsis-heading">Synopsis</h2>
      <Synopsis>{synopsis || <p>No synopsis available.</p>}</Synopsis>
    </section>
    {similar && <section className="online-book-section" aria-labelledby="similar-heading">
      <h2 id="similar-heading">Similar books</h2>
      {similar}
    </section>}
  </div>
}

export function OnlineBookPage({ work, term, page }: { work: string; term: string; page: number }) {
  const [book, setBook] = useState<OnlineBookDetails>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api<OnlineBookDetails>(`/online-books/${work}`, 'GET', undefined, controller.signal)
      .then(result => { if (!controller.signal.aborted) setBook(result) })
      .catch(issue => { if (!controller.signal.aborted) setError(message(issue)) })
    return () => controller.abort()
  }, [work, retry])

  const author = book?.author_name?.join(', ')
  const pages = book?.number_of_pages_median
  const seriesQuery = new URLSearchParams(onlineSearchQuery(term, page))
  seriesQuery.set('from', work)
  const archiveQuery = new URLSearchParams({
    q: [book?.title, book?.author_name?.[0]].filter(Boolean).join(' '),
    ext: 'epub',
    lang: 'en',
  })
  if (!book) return <div className="library-content online-page">
    <a className="text-button" href={onlineSearchURL(term, page)}><ArrowLeft size={16} /> Back to search</a>
    {error ? <div className="library-state" role="alert">
      <CircleAlert size={28} /><h2>Couldn’t load book details</h2><p>{error}</p>
      <button className="button secondary" onClick={() => { setError(''); setRetry(value => value + 1) }}>Try again</button>
    </div> : <div className="library-state" role="status">
      <RefreshCw className="spin" size={27} /><h2>Loading book details</h2>
    </div>}
  </div>

  return <BookDetailPage title={book.title} author={author} cover={<OnlineCover book={book} large />}
    backURL={onlineSearchURL(term, page)} backLabel="Back to search"
    series={book.series?.length ? <div className="online-series-links">
      {book.series.map(series => <a key={series.id} className="text-button online-series-link" href={`#/online-series/${series.id}?${seriesQuery}`}>
        {series.name}{series.position ? ` #${series.position}` : ''}
      </a>)}
    </div> : null}
    facts={<>
      <div><dt>Pages</dt><dd>{pages && pages > 0 ? pages.toLocaleString() : 'Unavailable'}</dd></div>
      <RatingRow source="Open Library rating" rating={book.rating} />
    </>}
    actions={<>
      <a className="button primary" href={`https://annasarchive.io/search?${archiveQuery}`} target="_blank" rel="noopener noreferrer">Search Anna’s Archive <ArrowUpRight size={16} /></a>
      <a className="text-button" href={`https://openlibrary.org/works/${work}`} target="_blank" rel="noopener noreferrer">View on Open Library <ArrowUpRight size={15} /></a>
    </>}
    synopsis={book.description?.trim() ? <Markdown skipHtml disallowedElements={['img']}>{book.description.trim()}</Markdown> : null}
    similar={book.similar?.length ? <CatalogCards books={book.similar} term={term} page={page} /> : <p className="muted">No similar books available.</p>}
  />
}

export function OnlineSeriesPage({ series, work, term, page }: { series: string; work?: string; term: string; page: number }) {
  const [result, setResult] = useState<{ name: string; books: OnlineBook[] }>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api<{ name: string; books: OnlineBook[] }>(`/online-series/${series}`, 'GET', undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) setResult(value) })
      .catch(issue => { if (!controller.signal.aborted) setError(message(issue)) })
    return () => controller.abort()
  }, [series, retry])

  return <div className="library-content online-page">
    <a className="text-button" href={work ? `#/online-books/${work}${onlineSearchQuery(term, page)}` : onlineSearchURL(term, page)}>
      <ArrowLeft size={16} /> {work ? 'Back to book' : 'Back to search'}
    </a>
    {error ? <div className="library-state" role="alert"><CircleAlert size={28} /><h2>Couldn’t load the series</h2><p>{error}</p>
      <button className="button secondary" onClick={() => { setError(''); setRetry(value => value + 1) }}>Try again</button>
    </div> : !result ? <div className="library-state" role="status"><RefreshCw size={27} className="spin" /><h2>Loading series</h2></div> :
      <section className="online-book-section" aria-labelledby="series-heading">
        <h1 id="series-heading">{result.name}</h1>
        {result.books.length ? <CatalogCards books={result.books} term={term} page={page} /> : <p className="muted">No books listed in this series.</p>}
      </section>}
  </div>
}
