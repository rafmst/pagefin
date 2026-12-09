import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import Markdown from 'react-markdown'
import { ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, CircleAlert, Globe2, RefreshCw, Search, Star } from 'lucide-react'
import { api, message } from './api'
import type { Book } from './api'

export type OnlineBook = { key: string; title: string; author_name?: string[]; first_publish_year?: number; cover_url?: string; slug?: string; alternative_titles?: string[] }
type Rating = { average: number; count?: number }
export type OnlineBookDetails = OnlineBook & {
  pages?: number
  hardcover_rating?: Rating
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

export function localBookURL(id: string) {
  return `#/books/${encodeURIComponent(id)}`
}

function matchWords(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

export async function findOnlineDetails(bookTitle: string, bookAuthor: string | undefined, signal: AbortSignal) {
  if (!bookAuthor?.trim()) return undefined
  const title = matchWords(bookTitle)
  const author = matchWords(bookAuthor)
  if (!title || !author) return undefined

  const query = [bookTitle, bookAuthor].join(' ').trim().slice(0, 160)
  if (query.length < 2) return undefined
  const params = new URLSearchParams({ q: query })
  const results = await api<Results>('/online-search?' + params, 'GET', undefined, signal)
  const match = results.books.find(result => [result.title, ...(result.alternative_titles ?? [])].some(value => matchWords(value) === title) &&
    result.author_name?.some(name => matchWords(name) === author))
  return match ? api<OnlineBookDetails>(`/online-books/${match.key}`, 'GET', undefined, signal) : undefined
}

export function readBookRoute() {
  const [path, query] = window.location.hash.slice(1).split('?', 2)
  const params = new URLSearchParams(query)
  const local = /^\/books\/([a-zA-Z0-9-]{1,80})$/.exec(path)?.[1]
  const series = /^\/online-series\/([1-9][0-9]*)$/.exec(path)?.[1]
  const fromLocal = series ? /^[a-zA-Z0-9-]{1,80}$/.exec(params.get('local') ?? '')?.[0] : undefined
  const work = /^\/online-books\/([1-9][0-9]*|OL[0-9]+W)$/.exec(path)?.[1] ??
    (series ? /^(?:[1-9][0-9]*|OL[0-9]+W)$/.exec(params.get('from') ?? '')?.[0] : undefined)
  if (path !== '/search' && !work && !series && !local) return undefined
  const term = (params.get('q') ?? '').trim().slice(0, 160)
  const page = Number(params.get('page'))
  return { work, series, local, fromLocal, term, page: Number.isInteger(page) && page >= 1 && page <= 100 ? page : 1 }
}

export function OnlineCover({ book, large = false, fallback }: { book: OnlineBook; large?: boolean; fallback?: ReactNode }) {
  const [failed, setFailed] = useState(false)
  const cover = book.cover_url
  if (fallback && (!cover || failed)) return fallback
  return <div className={large ? 'cover' : 'online-cover'} aria-hidden="true">
    <BookOpen size={24} strokeWidth={1.4} />
    {cover && !failed ? <img src={cover} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : null}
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
      <p className="muted">Find books by title, author, or ISBN in the Hardcover catalog.</p>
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
      !results ? <div className="library-state" role="status"><RefreshCw className="spin" size={27} /><h2>Searching Hardcover</h2></div> :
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

export function RatingStars({ value, size = 17 }: { value: number; size?: number }) {
  return <span className="online-stars" aria-hidden="true">{[0, 1, 2, 3, 4].map(index => <span key={index}>
      <Star size={size} />
      <span style={{ width: `${Math.min(1, Math.max(0, value - index)) * 100}%` }}><Star size={size} fill="currentColor" /></span>
    </span>)}</span>
}

export function RatingRow({ source, rating, onEdit, disabled }: {
  source: string; rating?: Rating; onEdit?: () => void; disabled?: boolean
}) {
  const count = rating?.count
  const score = rating && count !== 0 ? <>
    <RatingStars value={rating.average} size={onEdit ? 17 : 14} />
    <span>{onEdit ? rating.average : rating.average.toFixed(1)} / 5</span>
    {count !== undefined && <span className="online-rating-count">({count.toLocaleString()} {count === 1 ? 'rating' : 'ratings'})</span>}
  </> : null

  return <div className={onEdit ? undefined : 'hardcover-rating'}><dt>{source}</dt><dd className="online-rating">
    {onEdit ? <button type="button" className={score ? 'online-rating personal-rating-score' : 'text-button personal-rating-prompt'}
      aria-haspopup="dialog" aria-label={score ? `Edit your rating, ${rating?.average} out of 5` : undefined}
      disabled={disabled} onClick={onEdit}>{score || 'Rate now'}</button> :
      score || (rating ? 'No public ratings yet' : 'Unavailable')}
  </dd></div>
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

function BookSkeleton({ shape = '' }: { shape?: string }) {
  return <span className={`book-skeleton ${shape}`} aria-hidden="true" />
}

function BookDetailPage({ title, author, cover, coverFooter, series, facts, actions, synopsis, similar, loading }: {
  title: ReactNode; author?: ReactNode; cover: ReactNode; coverFooter?: ReactNode; loading: boolean
  series?: ReactNode; facts?: ReactNode; actions?: ReactNode; synopsis?: ReactNode; similar?: ReactNode
}) {
  return <div className="library-content online-page">
    <a className="text-button" href="#"><ArrowLeft size={16} /> Back to library</a>
    {loading && <span className="book-loading-status" role="status">Loading book details…</span>}
    <article className="online-book-detail" aria-labelledby="online-book-title">
      {coverFooter ? <div>{cover}{coverFooter}</div> : cover}
      <div>
        {series}
        <h1 id="online-book-title">{title}</h1>
        <p className="muted">{author || 'Unknown author'}</p>
        {facts && <dl className="online-book-facts">{facts}</dl>}
        {actions && <div className="online-book-links">{actions}</div>}
      </div>
    </article>
    <section className="online-book-section" aria-labelledby="synopsis-heading">
      <h2 id="synopsis-heading">Synopsis</h2>
      <div className="online-synopsis-box">
        <Synopsis>{synopsis || <p>No synopsis available.</p>}</Synopsis>
      </div>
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

  if (error) return <div className="library-content online-page">
    <a className="text-button" href="#"><ArrowLeft size={16} /> Back to library</a>
    <div className="library-state" role="alert">
      <CircleAlert size={28} /><h2>Couldn’t load book details</h2><p>{error}</p>
      <button className="button secondary" onClick={() => { setError(''); setRetry(value => value + 1) }}>Try again</button>
    </div>
  </div>

  return <CatalogBookPage book={book} term={term} page={page} loading={!book} />
}

export function CatalogBookPage({ book, term = '', page = 1, local, fallbackCover, coverFooter, fallbackSynopsis, personalRating, loading = false }: {
  book?: OnlineBookDetails; term?: string; page?: number; local?: Book; loading?: boolean
  fallbackCover?: ReactNode; coverFooter?: ReactNode; fallbackSynopsis?: ReactNode; personalRating?: ReactNode
}) {
  const title = book?.title ?? local?.title ?? ''
  const author = book?.author_name?.join(', ') || local?.author
  const pages = book?.pages
  const seriesQuery = new URLSearchParams(onlineSearchQuery(term, page))
  if (book) seriesQuery.set('from', book.key)
  if (local) seriesQuery.set('local', local.id)
  const archiveQuery = new URLSearchParams({
    q: [title, book?.author_name?.[0] || local?.author].filter(Boolean).join(' '),
    ext: 'epub',
    lang: 'en',
  })

  return <BookDetailPage title={title || (loading && <BookSkeleton shape="book-skeleton-title" />)}
    author={author || (loading && <BookSkeleton shape="book-skeleton-author" />)} loading={loading} coverFooter={coverFooter}
    cover={local?.cover || !book ? fallbackCover ?? <BookSkeleton shape="book-skeleton-cover" /> : <OnlineCover key={book.key} book={book} large fallback={fallbackCover} />}
    series={book?.series?.length ? <div className="online-series-links">
      {book.series.map(series => <a key={series.id} className="text-button online-series-link" href={`#/online-series/${series.id}?${seriesQuery}`}>
        {series.name}{series.position ? ` #${series.position}` : ''}
      </a>)}
    </div> : null}
    facts={<>
      <div><dt>Pages</dt><dd>{pages && pages > 0 ? pages.toLocaleString() : loading ? <BookSkeleton shape="book-skeleton-pages" /> : 'Unavailable'}</dd></div>
      {loading ? <div className="hardcover-rating"><dt>Hardcover rating</dt><dd><BookSkeleton shape="book-skeleton-rating" /></dd></div>
        : <RatingRow source="Hardcover rating" rating={book?.hardcover_rating} />}
      {personalRating}
    </>}
    actions={!loading && (!local || book) ? <>
      {!local && <a className="button primary" href={`https://annasarchive.io/search?${archiveQuery}`} target="_blank" rel="noopener noreferrer">Search Anna’s Archive <ArrowUpRight size={16} /></a>}
      {book?.slug && <a className="text-button" href={`https://hardcover.app/books/${encodeURIComponent(book.slug)}`} target="_blank" rel="noopener noreferrer">View on Hardcover <ArrowUpRight size={15} /></a>}
    </> : null}
    synopsis={book?.description?.trim() ? <Markdown skipHtml disallowedElements={['img']}>{book.description.trim()}</Markdown> : fallbackSynopsis ?? (loading ? <div className="book-skeleton-synopsis">
      <BookSkeleton /><BookSkeleton /><BookSkeleton />
    </div> : null)}
    similar={book?.similar?.length ? <CatalogCards books={book.similar} term={term} page={page} /> : loading ? <div className="catalog-cards">
      {[0, 1, 2, 3, 4].map(index => <BookSkeleton key={index} shape="book-skeleton-cover" />)}
    </div> : <p className="muted">No similar books available.</p>}
  />
}

type SeriesDetails = { name: string; books: (OnlineBook & { position: number })[] }

export function OnlineSeriesPage({ series, work, fromLocal, term, page }: { series: string; work?: string; fromLocal?: string; term: string; page: number }) {
  const [result, setResult] = useState<SeriesDetails>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api<SeriesDetails>(`/online-series/${series}`, 'GET', undefined, controller.signal)
      .then(value => { if (!controller.signal.aborted) setResult(value) })
      .catch(issue => { if (!controller.signal.aborted) setError(message(issue)) })
    return () => controller.abort()
  }, [series, retry])

  return <div className="library-content online-page">
    <a className="text-button" href={fromLocal ? localBookURL(fromLocal) : work ? `#/online-books/${work}${onlineSearchQuery(term, page)}` : onlineSearchURL(term, page)}>
      <ArrowLeft size={16} /> {fromLocal || work ? 'Back to book' : 'Back to search'}
    </a>
    {error ? <div className="library-state" role="alert"><CircleAlert size={28} /><h2>Couldn’t load the series</h2><p>{error}</p>
      <button className="button secondary" onClick={() => { setError(''); setRetry(value => value + 1) }}>Try again</button>
    </div> : !result ? <div className="library-state" role="status"><RefreshCw size={27} className="spin" /><h2>Loading series</h2></div> :
      <section className="online-book-section" aria-labelledby="series-heading">
        <h1 id="series-heading">{result.name}</h1>
        {result.books.length ? <ol className="series-book-list">
          {result.books.map(book => <li key={book.key}>
            <a href={`#/online-books/${book.key}${onlineSearchQuery(term, page)}`}>
              <span className="series-book-number">#{book.position}</span>
              <OnlineCover book={book} />
              <div className="series-book-label">
                <strong>{book.title}</strong>
                {book.author_name?.length ? <span className="muted">{book.author_name.join(', ')}</span> : null}
              </div>
            </a>
          </li>)}
        </ol> : <p className="muted">No numbered books listed in this series.</p>}
      </section>}
  </div>
}
