import { lazy, Suspense, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, BookCheck, BookOpen, BookmarkMinus, BookmarkPlus, ChartNoAxesColumn, Check, Download, LayoutGrid, List, Pencil, RotateCcw, Rows2, Rows3, Rows4, Search, SlidersHorizontal, Star, User } from 'lucide-react'
import {
  bookDownload, coverURL, formatOf, getBookDetails, listBooks, loadServer, loadSession, message, readingPercent, saveSession, setFavorite, setPlayed, setReadingProgress, signIn,
  type Book, type BookDetails, type BookUserData, type Session,
} from './api'
import Dropdown, { type DropdownOption } from './Dropdown'
import OverviewText from './OverviewText'
import Profile from './Profile'
import '@fontsource-variable/inter'
import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
import WebBookSearch, { webBookSearchFromURL, webBookSearchHref } from './WebBookSearch'
import './styles.css'

const Reader = lazy(() => import('./Reader'))

function Brand() {
  return <div className="brand">
    <svg xmlns="http://www.w3.org/2000/svg" width="22" height="20" viewBox="54 60 148 136" aria-hidden="true">
      <path fill="#f8e9ba" d="M56 62 120 96V194L56 160Z M200 62 136 96V194L200 160Z" />
    </svg>
    Pagefin
  </div>
}

const destinations = [
  { id: 'library', label: 'My books', href: '#library', icon: BookOpen },
  { id: 'stats', label: 'Stats', href: '#stats', icon: ChartNoAxesColumn },
  { id: 'finder', label: 'Finder', href: '#web-search', icon: Search },
  { id: 'profile', label: 'Profile', href: '#profile', icon: User },
] as const

function LibraryPage({ section = 'library', finderHref, children }: {
  section?: typeof destinations[number]['id']
  finderHref?: string
  children: ReactNode
}) {
  return <div className="shell signed-in-shell">
    <header className="topbar">
      <Brand />
      <nav className="site-menu" aria-label="Pagefin menu">
        {destinations.map(({ id, label, href, icon: Icon }) =>
          <a key={id} href={id === 'finder' ? finderHref ?? href : href}
            aria-current={section === id ? 'page' : undefined}>
            <span className="site-menu-icon"><Icon size={20} aria-hidden="true" /></span>
            <span>{label}</span>
          </a>
        )}
      </nav>
    </header>
    {children}
  </div>
}

function SignIn({ onConnect }: { onConnect: (session: Session) => void }) {
  const [server] = useState(loadServer)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setError('')
    setBusy(true)
    try {
      onConnect(await signIn(String(data.get('server')), String(data.get('username')),
        String(data.get('password')), AbortSignal.timeout(20_000)))
    } catch (failure) {
      setError(message(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="shell">
      <header className="topbar"><Brand /></header>
      <main className="signin-layout">
        <section className="signin">
          <h1>Connect to Jellyfin</h1>
          <p>Sign in to browse and read the books on your server.</p>
          <form onSubmit={submit}>
            <label>Server URL<input name="server" type="url" defaultValue={server} placeholder="https://jellyfin.example.com" required /></label>
            <label>Username<input name="username" autoComplete="username" required /></label>
            <label>Password<input name="password" type="password" autoComplete="current-password" /></label>
            {error && <p className="notice error" role="alert">{error}</p>}
            <button className="primary" disabled={busy}>{busy ? 'Connecting…' : 'Connect'}</button>
          </form>
        </section>
      </main>
    </div>
  )
}

function Cover({ session, book }: { session: Session; book: Book }) {
  const [failed, setFailed] = useState(false)
  const image = book.ImageTags?.Primary ? coverURL(session, book) : undefined

  return <div className="cover">
    <div className="cover-placeholder" aria-hidden="true">
      <BookOpen size={29} strokeWidth={1.35} />
      <span>{book.Name}</span>
    </div>
    {image && !failed && <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />}
  </div>
}

function bookIdFromURL() {
  const match = /^#book\/([a-f0-9-]+)$/i.exec(location.hash)
  return match?.[1]
}

function authorFromURL() {
  const match = /^#author\/(.+)$/.exec(location.hash)
  if (!match) return undefined
  try {
    return decodeURIComponent(match[1])
  } catch {
    return undefined
  }
}

function AuthorLinks({ names }: { names: string[] }) {
  return names.map((name, index) => <span key={name}>
    {index > 0 && ', '}
    <a className="author-link" href={`#author/${encodeURIComponent(name)}`}>{name}</a>
  </span>)
}

function BookOverview({ book }: { book: BookDetails }) {
  const publication = book.PremiereDate ? new Date(book.PremiereDate) : null
  const published = publication && Number.isFinite(publication.getTime())
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(publication)
    : book.ProductionYear
  const isbn = Object.entries(book.ProviderIds ?? {}).find(([name]) => name.toLowerCase() === 'isbn')?.[1]
  const metadata = [
    ['Original title', book.OriginalTitle !== book.Name && book.OriginalTitle],
    ['Published', published],
    ['Publisher', book.Studios?.map(studio => studio.Name).join(', ')],
    ['Genres', book.Genres?.join(', ')],
    ['Tags', book.Tags?.join(', ')],
    ['Community rating', book.CommunityRating],
    ['Content rating', book.OfficialRating],
    ['ISBN', isbn],
  ].filter(([, value]) => value !== null && value !== undefined && value !== false && value !== '')
  return <>
    {book.Taglines?.filter(Boolean).map((tagline, index) => <p className="book-tagline" key={index}>{tagline}</p>)}
    {book.Overview?.trim() && <section className="book-overview">
      <h2>Overview</h2>
      <OverviewText value={book.Overview.trim()} />
    </section>}
    {metadata.length > 0 && <table className="book-metadata" aria-label="Book metadata">
      <tbody>
        {metadata.map(([label, value]) => <tr key={String(label)}><th scope="row">{label}</th><td>{value}</td></tr>)}
      </tbody>
    </table>}
  </>
}

const defaultFilters = { status: '', author: '', genre: '', favorites: false }

const tableDensities = {
  spacious: { label: 'Spacious rows', icon: Rows2 },
  normal: { label: 'Normal rows', icon: Rows3 },
  compact: { label: 'Compact rows', icon: Rows4 },
}
type TableDensity = keyof typeof tableDensities
const densityOptions = Object.keys(tableDensities) as TableDensity[]
const statusOptions: DropdownOption[] = [
  { value: '', label: 'All statuses' },
  { value: 'unread', label: 'Unread' },
  { value: 'read', label: 'Read' },
]
const tableDensityKey = 'pagefin-table-density-v1'

function loadTableDensity(): TableDensity {
  try {
    const saved = localStorage.getItem(tableDensityKey)
    if (saved && Object.hasOwn(tableDensities, saved)) return saved as TableDensity
  } catch {
    // The default still works when browser storage is unavailable.
  }
  return 'normal'
}

function LibraryStatistics({ books }: { books: Book[] }) {
  const { read, favorites, authorCount, genreCount, formats } = useMemo(() => {
    let read = 0
    let favorites = 0
    const authorNames = new Set<string>()
    const genres = new Set<string>()
    const formats = new Map<string, number>()
    for (const book of books) {
      if (book.UserData?.Played === true) read++
      if (book.UserData?.IsFavorite === true) favorites++
      for (const author of authors(book).filter(Boolean)) authorNames.add(author)
      for (const genre of (book.Genres ?? []).filter(Boolean)) genres.add(genre)
      const format = formatOf(book).toUpperCase() || 'Unknown'
      formats.set(format, (formats.get(format) ?? 0) + 1)
    }
    return { read, favorites, authorCount: authorNames.size, genreCount: genres.size, formats }
  }, [books])
  const total = books.length
  const percent = total ? Math.round(read / total * 100) : 0

  return <div className="statistics-content">
    <dl className="statistics-totals">
      <div><dt>Books</dt><dd>{total.toLocaleString()}</dd></div>
      <div><dt>Read</dt><dd>{read.toLocaleString()}</dd></div>
      <div><dt>Unread</dt><dd>{(total - read).toLocaleString()}</dd></div>
      <div><dt>Favorites</dt><dd>{favorites.toLocaleString()}</dd></div>
      <div><dt>Authors</dt><dd>{authorCount.toLocaleString()}</dd></div>
      <div><dt>Genres</dt><dd>{genreCount.toLocaleString()}</dd></div>
    </dl>
    {total > 0 && <div className="statistics-progress">
      <label htmlFor="library-read-progress">{percent}% of books read</label>
      <progress id="library-read-progress" max={total} value={read} />
    </div>}
    {formats.size > 0 && <div>
      <h2>File formats</h2>
      <dl className="statistics-formats">
        {[...formats].sort(([a, aCount], [b, bCount]) => bCount - aCount || a.localeCompare(b)).map(([format, count]) =>
          <div key={format}><dt>{format}</dt><dd>{count.toLocaleString()}</dd></div>
        )}
      </dl>
    </div>}
  </div>
}

function ReadingProgressBar({ book, percent, showPercent = false }: { book: Book; percent: number; showPercent?: boolean }) {
  return <div className="current-read-progress">
    <progress value={percent} max={100} aria-label={`Reading progress for ${book.Name}`} />
    {showPercent && <span>{Number(percent.toFixed(2))}%</span>}
  </div>
}

function ProgressEditor({ book, disabled, onSave }: { book: Book; disabled: boolean; onSave: (percent: number) => Promise<boolean> }) {
  const percent = readingPercent(book)
  if (percent === undefined) return formatOf(book) === 'pdf' ? <p>Percentage editing requires a page count from Jellyfin.</p> : null
  return <form className="progress-editor" onSubmit={async event => {
    event.preventDefault()
    const form = event.currentTarget
    const value = new FormData(form).get('percent')
    if (typeof value !== 'string' || !value.trim()) return
    const disclosure = form.closest<HTMLDetailsElement>('.current-read-edit')
    if (await onSave(Number(value)) && disclosure?.isConnected) {
      if (form.contains(document.activeElement)) disclosure.querySelector('summary')?.focus()
      disclosure.open = false
    }
  }}>
    <label>Progress <input key={percent} type="number" name="percent" min={0} max={100} step="any"
      required defaultValue={Number(percent.toFixed(2))} aria-label={`Reading progress for ${book.Name} in percent`} disabled={disabled} />%</label>
    <button disabled={disabled}>Save progress</button>
  </form>
}

function CurrentReadingProgress({ book, disabled, onSave }: Parameters<typeof ProgressEditor>[0]) {
  const percent = readingPercent(book)
  if (percent === undefined) {
    return <p>{book.UserData?.PlaybackPositionTicks ? 'Reading position saved in Jellyfin' : '0% read'}</p>
  }
  return <>
    <ReadingProgressBar book={book} percent={percent} showPercent />
    <details className="current-read-edit">
      <summary><Pencil size={14} aria-hidden="true" /> Edit progress</summary>
      <ProgressEditor book={book} disabled={disabled} onSave={onSave} />
    </details>
  </>
}

function Library({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const startedBooksKey = `pagefin-started-books-v1:${JSON.stringify([session.server, session.userId])}`
  const [startedBooks, setStartedBooks] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(startedBooksKey) ?? '[]')
      return Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []
    } catch {
      return []
    }
  })
  const [books, setBooks] = useState<Book[]>([])
  const [reader, setReader] = useState<Book>()
  const [detailId, setDetailId] = useState(bookIdFromURL)
  const [webSearch, setWebSearch] = useState(() => webBookSearchFromURL(location.hash))
  const [accountPage, setAccountPage] = useState(() => location.hash.slice(1))
  const [authorPage, setAuthorPage] = useState(authorFromURL)
  const [detail, setDetail] = useState<{ id: string; book?: BookDetails; error?: string }>()
  const [librarySearch, setLibrarySearch] = useState('')
  const [libraryFilters, setLibraryFilters] = useState(defaultFilters)
  const [authorSearch, setAuthorSearch] = useState('')
  const [authorFilters, setAuthorFilters] = useState(defaultFilters)
  const [search, setSearch] = authorPage ? [authorSearch, setAuthorSearch] : [librarySearch, setLibrarySearch]
  const [filters, setFilters] = authorPage ? [authorFilters, setAuthorFilters] : [libraryFilters, setLibraryFilters]
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [view, setView] = useState<'table' | 'grid'>('table')
  const [density, setDensity] = useState(loadTableDensity)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionStatus, setActionStatus] = useState('')
  const [active, setActive] = useState<string>()
  const [lifetime] = useState(() => new AbortController())

  useEffect(() => () => lifetime.abort(), [lifetime])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setLoadError('')
    void listBooks(session, controller.signal).then(result => {
      if (!controller.signal.aborted) setBooks(result)
    }).catch(error => {
      if (!controller.signal.aborted) setLoadError(message(error))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [session])

  useEffect(() => {
    function route() {
      const nextAuthor = authorFromURL()
      const nextWebSearch = webBookSearchFromURL(location.hash)
      setWebSearch(nextWebSearch)
      const nextPage = location.hash.slice(1)
      setAccountPage(nextPage)
      if (nextWebSearch !== undefined || ['library', 'stats', 'profile'].includes(nextPage)) window.scrollTo(0, 0)
      setDetailId(bookIdFromURL())
      setAuthorPage(nextAuthor)
      if (nextAuthor) {
        setAuthorSearch('')
        setAuthorFilters(defaultFilters)
        window.scrollTo(0, 0)
      }
      setReader(undefined)
      setActionError('')
      setActionStatus('')
    }
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [])

  useEffect(() => {
    if (!detailId) return
    const controller = new AbortController()
    window.scrollTo(0, 0)
    setDetail(undefined)
    void getBookDetails(session, detailId, controller.signal).then(book => {
      if (!controller.signal.aborted) setDetail({ id: detailId, book })
    }).catch(error => {
      if (!controller.signal.aborted) setDetail({ id: detailId, error: message(error) })
    })
    return () => controller.abort()
  }, [session, detailId])

  function changeDensity(value: TableDensity) {
    setDensity(value)
    try { localStorage.setItem(tableDensityKey, value) }
    catch { /* Keep the selected density for this session. */ }
  }

  function updateBookUserData(book: Book, userData: BookUserData) {
    setBooks(current => current.map(item => item.Id === book.Id ? { ...item, UserData: userData } : item))
    setDetail(current => current?.book?.Id === book.Id
      ? { ...current, book: { ...current.book, UserData: userData } }
      : current)
  }

  function rememberStartedBook(id: string, started: boolean) {
    if (startedBooks.includes(id) === started) return
    const next = started ? [...startedBooks, id] : startedBooks.filter(saved => saved !== id)
    setStartedBooks(next)
    try { localStorage.setItem(startedBooksKey, JSON.stringify(next)) }
    catch { /* Keep the marker in memory when storage is unavailable. */ }
  }

  function isCurrentlyReading(book: Book) {
    return !book.UserData?.Played
      && ((book.UserData?.PlaybackPositionTicks ?? 0) > 0 || startedBooks.includes(book.Id))
  }

  async function saveProgress(book: Book, percent: number, action?: 'start' | 'reset') {
    setActionError('')
    setActionStatus('')
    setActive(book.Id + 'progress')
    try {
      const userData = await setReadingProgress(session, book, percent, lifetime.signal)
      if (!lifetime.signal.aborted) {
        updateBookUserData(book, userData)
        rememberStartedBook(book.Id, action === 'start' || (startedBooks.includes(book.Id) && percent > 0 && percent < 100))
        const saved = readingPercent({ ...book, UserData: userData })
        if (action === 'start') setActionStatus(`Marked ${book.Name} as currently reading at 0%.`)
        else if (action === 'reset') setActionStatus(`Reset reading progress for ${book.Name}.`)
        else if (saved !== undefined) setActionStatus(`Saved ${book.Name} at ${Number(saved.toFixed(2))}%.`)
        return true
      }
    } catch (failure) {
      if (!lifetime.signal.aborted) setActionError(`${book.Name}: ${message(failure)}`)
    } finally {
      if (!lifetime.signal.aborted) setActive(undefined)
    }
    return false
  }

  async function act(book: Book, action: 'download' | 'played' | 'favorite') {
    setActionError('')
    setActionStatus('')
    setActive(book.Id + action)
    try {
      if (action === 'played') {
        const userData = await setPlayed(session, book, !book.UserData?.Played, lifetime.signal)
        if (!lifetime.signal.aborted) {
          updateBookUserData(book, userData)
          rememberStartedBook(book.Id, false)
        }
      } else if (action === 'favorite') {
        const userData = await setFavorite(session, book, !book.UserData?.IsFavorite, lifetime.signal)
        if (!lifetime.signal.aborted) {
          updateBookUserData(book, userData)
          setActionStatus(userData.IsFavorite ? `Added ${book.Name} to favorites.` : `Removed ${book.Name} from favorites.`)
        }
      } else {
        const response = await bookDownload(session, book, lifetime.signal)
        const blob = await response.blob()
        if (lifetime.signal.aborted) return
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        const format = formatOf(book)
        const originalName = book.Path?.split(/[\\/]/).pop() || book.MediaSources?.[0]?.Path?.split(/[\\/]/).pop()
        link.href = url
        link.download = (originalName || book.Name + (format ? '.' + format : '')).replace(/[\\/\r\n]/g, '-')
        document.body.append(link)
        link.click()
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      }
    } catch (failure) {
      if (!lifetime.signal.aborted) setActionError(`${book.Name}: ${message(failure)}`)
    } finally {
      if (!lifetime.signal.aborted) setActive(undefined)
    }
  }

  if (reader) return <Suspense fallback={<p className="notice" role="status">Loading reader…</p>}>
    <Reader session={session} book={reader} onClose={() => setReader(undefined)} />
  </Suspense>

  function bookActions(book: Book, expanded = false, pending = false) {
    const format = formatOf(book)
    const readable = format === 'epub' || format === 'pdf'
    const played = book.UserData?.Played === true
    const downloadLabel = active === book.Id + 'download' ? 'Downloading…' : 'Download'
    const playedLabel = active === book.Id + 'played' ? 'Updating…' : played ? 'Mark as unfinished' : 'Mark as finished'
    const PlayedIcon = played ? RotateCcw : BookCheck
    const favorite = book.UserData?.IsFavorite === true
    const favoriteLabel = favorite ? 'Remove from favorites' : 'Add to favorites'
    const currentlyReading = isCurrentlyReading(book)
    const readingLabel = currentlyReading ? 'Stop reading/reset' : 'Mark as currently reading'
    const ReadingIcon = currentlyReading ? BookmarkMinus : BookmarkPlus
    return <div className={expanded ? "book-actions expanded" : "book-actions"}>
      <button disabled={pending || loading || !!active}
        onClick={() => void saveProgress(book, 0, currentlyReading ? 'reset' : 'start')}
        aria-label={`${readingLabel} · ${book.Name}`} data-tooltip={readingLabel}>
        <ReadingIcon size={16} aria-hidden="true" /><span>{readingLabel}</span>
      </button>
      <button className="played" disabled={pending || loading || !!active} onClick={() => void act(book, 'played')}
        aria-label={`${playedLabel} · ${book.Name}`} data-tooltip={playedLabel}>
        <PlayedIcon size={16} aria-hidden="true" /><span>{playedLabel}</span>
      </button>
      {readable && <button className="primary" onClick={() => setReader(book)} aria-label={`Read ${book.Name}`} data-tooltip="Read">
        <BookOpen size={16} aria-hidden="true" /><span>Read</span>
      </button>}
      <button disabled={!!active} onClick={() => void act(book, 'download')}
        aria-label={`${downloadLabel} ${book.Name}`} data-tooltip={downloadLabel}>
        <Download size={16} aria-hidden="true" /><span>{downloadLabel}</span>
      </button>
      <button disabled={pending || loading || !!active} onClick={() => void act(book, 'favorite')}
        aria-label={`Favorite · ${book.Name}`} aria-pressed={favorite} data-tooltip={favoriteLabel}>
        <Star size={16} fill={favorite ? 'currentColor' : 'none'} aria-hidden="true" /><span>{favoriteLabel}</span>
      </button>
    </div>
  }

  if (webSearch !== undefined) return <LibraryPage section="finder">
    <WebBookSearch key={webSearch} initialQuery={webSearch} books={books} libraryLoading={loading} libraryError={loadError} />
  </LibraryPage>

  if (accountPage === 'stats' || accountPage === 'profile') {
    const stats = accountPage === 'stats'
    return <LibraryPage section={accountPage}>
      <main className="library mobile-destination">
        <h1>{stats ? 'Library statistics' : 'Profile'}</h1>
        {stats ? <>
          {loading && <p className="notice" role="status">Loading books…</p>}
          {loadError && <p className="notice error" role="alert">{loadError}</p>}
          {!loading && !loadError && <LibraryStatistics books={books} />}
        </> : <Profile session={session} onSignOut={onSignOut} />}
      </main>
    </LibraryPage>
  }

  if (detailId) {
    const result = detail?.id === detailId ? detail : undefined
    const listed = books.find(book => book.Id === detailId)
    const book = result?.book ? { ...listed, ...result.book, Path: result.book.Path || listed?.Path } : listed
    const names = book ? authors(book) : []

    const finderHref = webBookSearchHref(book ? [book.Name, ...names].join(' ') : '')
    return <LibraryPage finderHref={finderHref}>
      <main className="library detail-page">
        <a className="library-back" href="#library"><ArrowLeft size={15} /> Library</a>
        {!result && <p className="notice" role="status">Loading book details…</p>}
        {result?.error && <p className="notice error" role="alert">{result.error}</p>}
        {actionError && <p className="notice error" role="alert">{actionError}</p>}
        {actionStatus && <p className="notice" role="status">{actionStatus}</p>}
        {book && <article className="book-detail">
          <div className="detail-sidebar">
            <div className="detail-jacket"><Cover key={book.Id} session={session} book={book} /></div>
            {result?.book && isCurrentlyReading(book) && <div className="detail-progress">
              <CurrentReadingProgress key={book.Id} book={book} disabled={loading || !!active}
                onSave={percent => saveProgress(book, percent)} />
            </div>}
          </div>
          <div className="detail-copy">
            <h1>{book.Name}</h1>
            {names.length > 0 && <p className="detail-author"><AuthorLinks names={names} /></p>}
            {book.UserData?.Played && <span className="read-label"><Check size={14} /> Read</span>}
            {bookActions(book, true, !result)}
            {result?.book && <BookOverview book={result.book} />}
          </div>
        </article>}
      </main>
    </LibraryPage>
  }

  const authorBooks = authorPage ? books.filter(book => authors(book).includes(authorPage)) : books
  const filter = search.trim().toLocaleLowerCase()
  const filtering = Boolean(filter || filters.status || filters.genre || filters.favorites || (!authorPage && filters.author))
  const filterOptions = [
    { key: 'author', label: 'Author', options: books.flatMap(authors) },
    { key: 'genre', label: 'Genre', options: authorBooks.flatMap(book => book.Genres ?? []) },
  ] as const
  function updateFilter(key: 'status' | 'author' | 'genre', value: string) {
    setFilters(current => ({ ...current, [key]: value }))
  }
  const visible = authorBooks
    .filter(book => {
      const played = book.UserData?.Played === true
      return [book.Name, ...authors(book)].some(value => value.toLocaleLowerCase().includes(filter))
        && (!filters.status || played === (filters.status === 'read'))
        && (authorPage || !filters.author || authors(book).includes(filters.author))
        && (!filters.genre || book.Genres?.includes(filters.genre))
        && (!filters.favorites || book.UserData?.IsFavorite === true)
    })
    .sort((a, b) => Number(a.UserData?.Played === true) - Number(b.UserData?.Played === true))

  const currentlyReading = books.filter(isCurrentlyReading)
  const entries = visible.map(book => {
    const played = book.UserData?.Played === true
    const names = authors(book)
    const href = `#book/${encodeURIComponent(book.Id)}`
    const cover = <a className="book-link book-cover-link" href={href} aria-label={`View ${book.Name}`} tabIndex={-1}>
      <Cover session={session} book={book} />
    </a>
    const percent = readingPercent(book) ?? (book.UserData?.PlaybackPositionTicks ? undefined : 0)
    const status = played
      ? <span className="read-badge"><Check size={13} aria-hidden="true" /> Read</span>
      : isCurrentlyReading(book) && (percent === undefined
        ? <span className="read-label">Currently reading</span>
        : <ReadingProgressBar book={book} percent={percent} />)
    const info = <div className="book-info">
      <h2><a className="book-link" href={href}>{book.Name}</a></h2>
      {names.length > 0 && <p><AuthorLinks names={names} /></p>}
      {view === 'grid' && status}
    </div>
    return view === 'table'
      ? <tr role="row" key={book.Id}>
          <td role="cell"><div className="table-book">{cover}{info}</div></td>
          <td role="cell" className="table-status">{status}</td>
          <td role="cell" className="table-actions">{bookActions(book)}</td>
        </tr>
      : <li className="book" key={book.Id}>{cover}{info}{bookActions(book)}</li>
  })

  return (
    <LibraryPage>
      <main className="library">
        {authorPage && <div className="author-heading">
          <a className="library-back" href="#library"><ArrowLeft size={15} /> Library</a>
          <h1>{authorPage}</h1>
          {!loading && !loadError && <p>{authorBooks.length} {authorBooks.length === 1 ? 'book' : 'books'}</p>}
        </div>}
        {!authorPage && (books.length > 0 || (!loading && !loadError)) && <section className="currently-reading" aria-labelledby="currently-reading-title">
          <h2 id="currently-reading-title">Currently reading <span className="reading-count">{currentlyReading.length}</span></h2>
          {currentlyReading.length ? <ul>
            {currentlyReading.map(book => {
              const names = authors(book)
              const href = `#book/${encodeURIComponent(book.Id)}`
              return <li key={book.Id}>
                <a className="current-read-cover" href={href} tabIndex={-1} aria-label={`View ${book.Name}`}>
                  <Cover session={session} book={book} />
                </a>
                <div className="current-read-book">
                  <a href={href}>{book.Name}</a>
                  {names.length > 0 && <p><AuthorLinks names={names} /></p>}
                  <CurrentReadingProgress book={book} disabled={loading || !!active} onSave={percent => saveProgress(book, percent)} />
                </div>
              </li>
            })}
          </ul> : <p>Mark a book as currently reading to add it here.</p>}
        </section>}
        <div className="library-toolbar">
          <label className="search"><Search size={17} /><input type="search" aria-label="Search books" placeholder="Search books" value={search} onChange={event => setSearch(event.target.value)} /></label>
          {books.length > 0 && <button className="filter-toggle" aria-expanded={filtersOpen} aria-controls="library-filters" onClick={() => setFiltersOpen(value => !value)}>
            <SlidersHorizontal size={16} /> Filters{Object.values(filters).some(Boolean) && ` (${Object.values(filters).filter(Boolean).length})`}
          </button>}
          {books.length > 0 && <div id="library-filters" className={filtersOpen ? 'library-filters open' : 'library-filters'} aria-label="Book filters" role="group">
            <Dropdown label="Read status" value={filters.status} options={statusOptions} onChange={value => updateFilter('status', value)} />
            {filterOptions.filter(({ key }) => !authorPage || key !== 'author').map(({ key, label, options }) => {
              const values = [...new Set(options.filter(Boolean))].sort((a, b) => a.localeCompare(b))
              return <Dropdown key={key} label={label} value={filters[key]} disabled={!values.length}
                options={[
                  { value: '', label: `All ${label.toLowerCase()}s` },
                  ...values.map(value => ({ value, label: value })),
                ]}
                onChange={value => updateFilter(key, value)} />
            })}
            <button className="favorites-filter" aria-pressed={filters.favorites}
              onClick={() => setFilters(current => ({ ...current, favorites: !current.favorites }))}>
              <Star size={14} fill={filters.favorites ? 'currentColor' : 'none'} aria-hidden="true" /> Favorites
            </button>
            {filtering && <button onClick={() => { setFilters(defaultFilters); setSearch('') }}>Clear filters</button>}
          </div>}
          <div className="library-controls">
            {view === 'table' && <div className="view-switch" role="group" aria-label="Row size">
              {densityOptions.map(value => {
                const { label, icon: Icon } = tableDensities[value]
                return <button key={value} aria-label={label} title={label} aria-pressed={density === value} onClick={() => changeDensity(value)}>
                  <Icon size={17} aria-hidden="true" />
                </button>
              })}
            </div>}
            <nav className="view-switch" aria-label="Library view">
              <button aria-label="Table view" title="Table view" aria-pressed={view === 'table'} onClick={() => setView('table')}><List size={17} /></button>
              <button aria-label="Cover grid" title="Cover grid" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid size={17} /></button>
            </nav>
          </div>
        </div>
        {loadError && <p className="notice error" role="alert">{loadError}</p>}
        {actionError && <p className="notice error" role="alert">{actionError}</p>}
        {actionStatus && <p className="notice" role="status">{actionStatus}</p>}
        {loading && <p className="notice" role="status">Loading books…</p>}
        {!loading && !loadError && !visible.length && <p className="notice">{filtering ? 'No books match your filters.'
          : authorPage ? 'No books by this author in your library.' : 'Jellyfin returned no books for this account.'}</p>}
        {entries.length > 0 && (view === 'table'
          ? <table className="book-table" data-density={density} role="table" aria-label="Books">
              <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">Book</th><th role="columnheader" className="table-status" scope="col">Status</th><th role="columnheader" className="table-actions" scope="col">Actions</th></tr></thead>
              <tbody role="rowgroup">{entries}</tbody>
            </table>
          : <ul className="books">{entries}</ul>)}
      </main>
    </LibraryPage>
  )
}

function authors(book: Book) {
  return [...new Set(book.People?.filter(person => person.Name && ['Author', 'Writer'].includes(person.Type)).map(person => person.Name))]
}

function App() {
  const [session, setSession] = useState(loadSession)
  function changeSession(value: Session | null) {
    saveSession(value)
    setSession(value)
  }
  return session
    ? <Library session={session} onSignOut={() => changeSession(null)} />
    : <SignIn onConnect={changeSession} />
}

import { createRoot } from 'react-dom/client'

createRoot(document.getElementById('root')!).render(<App />)
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(console.error)
}
