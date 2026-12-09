import { lazy, Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowDownToLine, ArrowLeft, ArrowRight, BookOpen, Bookmark, Check, ChevronDown, CircleAlert, Copy, Globe2, LibraryBig, LogOut, Pencil, RefreshCw, Settings, Star, X } from 'lucide-react'
import { api, bookURL, initialProgress, message } from './api'
import type { Book, Profile, Progress, ReadingStatus } from './api'
import { Brand, ServerFields } from './Entry'
import { BookOverview } from './BookOverview'
import { Cover } from './Cover'
import { BookSearch, CatalogBookPage, findOnlineDetails, localBookURL, OnlineBookPage, OnlineSeriesPage, RatingRow, RatingStars, readBookRoute } from './BookSearch'
import type { OnlineBookDetails } from './BookSearch'
import { LibrarySearch } from './LibrarySearch'

const Reader = lazy(() => import('./Reader'))
type Shelf = 'all' | 'reading' | 'read'

export function Modal({ title, children, onClose, className = '' }: { title: string; children: ReactNode; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return <dialog ref={ref} className={'modal ' + className} aria-label={title} onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="modal-body">
      <button className="icon-btn modal-close" type="button" aria-label="Close dialog" onClick={onClose}><X size={20} /></button>
      {children}
    </div>
  </dialog>
}

function ProgressBar({ progress }: { progress: Progress }) {
  return <div className="progress" role="progressbar" aria-label="Reading progress" aria-valuenow={progress.percent} title={`${progress.percent}%`}><span style={{ width: progress.percent + '%' }} /></div>
}

function BookGrid({ books, progress }: { books: Book[]; progress: Record<string, Progress> }) {
  return <div className="book-grid">
    {books.map(book => <a className="book-card" key={book.id} href={localBookURL(book.id)}>
      <div className="book-cover-wrap"><Cover book={book} />{progress[book.id]?.status === 'read' && <span className="read-badge" title="Read"><Check size={15} /></span>}</div>
      <strong>{book.title}</strong><span>{book.author || book.format?.toUpperCase()}</span>
      {Boolean(progress[book.id]?.rating) && <span className="book-rating"><Star size={13} fill="currentColor" /> {progress[book.id].rating}/5</span>}
      {progress[book.id]?.status === 'reading' && <ProgressBar progress={progress[book.id]} />}
    </a>)}
  </div>
}

function UpdateProgress({ book, progress, onClose, onSave }: {
  book: Book; progress: Progress; onClose: () => void; onSave: (value: Progress) => Promise<void>
}) {
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'pages' | 'percentage'>(progress.totalPages ? 'pages' : 'percentage')
  const [totalPages, setTotalPages] = useState(progress.totalPages?.toString() ?? '')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (working) return
    const fields = new FormData(event.currentTarget)
    const total = mode === 'pages' ? Number(totalPages) : undefined
    const pagesRead = total ? Number(fields.get('pagesRead')) : undefined
    const percent = total && pagesRead !== undefined
      ? pagesRead === total ? 100 : Math.min(99, Math.round(pagesRead / total * 100))
      : Number(fields.get('percent'))
    setWorking(true)
    setError('')
    try {
      await onSave({ ...progress, status: percent === 100 ? 'read' : 'reading', percent, pagesRead, totalPages: total })
      onClose()
    } catch (issue) {
      setError(message(issue))
      setWorking(false)
    }
  }
  return <Modal title="Update progress" className="progress-modal" onClose={() => { if (!working) onClose() }}>
    <h2>Update progress</h2>
    <p className="muted">{book.title}</p>
    <form className="progress-editor" onSubmit={submit}>
      <fieldset disabled={working}>
        <legend>Track progress by</legend>
        <label><input type="radio" name="progressMode" checked={mode === 'pages'} onChange={() => setMode('pages')} /> Pages</label>
        <label><input type="radio" name="progressMode" checked={mode === 'percentage'} onChange={() => setMode('percentage')} /> Percentage</label>
      </fieldset>
      <div className="manual-progress">
        {mode === 'pages' ? <>
          <label>Pages read <input type="number" name="pagesRead" min={0} max={Number(totalPages) || undefined} defaultValue={progress.totalPages ? progress.pagesRead ?? 0 : ''} required disabled={working} /></label>
          <label>Total pages <input type="number" min={1} max={2147483647} value={totalPages} onChange={event => setTotalPages(event.currentTarget.value)} required disabled={working} /></label>
        </> : <label>Percent read <input type="number" name="percent" min={0} max={100} defaultValue={progress.percent} required disabled={working} /></label>}
      </div>
      <button className="button secondary" disabled={working}>{working ? 'Saving…' : 'Save progress'}</button>
    </form>
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>
}

function LibraryHeader({ serverName, onRefresh, busy, children }: {
  serverName?: string; onRefresh: () => void; busy: boolean; children?: ReactNode
}) {
  return <header className={children ? 'library-top local-book-header' : 'library-top'}>
    {serverName !== undefined ? <>
      <span><span className="connection-dot" />{serverName}</span>
      {children}
      <button className="icon-btn library-refresh" aria-label="Refresh library" title="Refresh library" onClick={onRefresh} disabled={busy}><RefreshCw size={17} /></button>
    </> : <span><Globe2 size={16} /> Hardcover</span>}
  </header>
}

const readingStatuses = { unread: 'Unread', reading: 'Reading', read: 'Read' } as const
const libraryGroups = [
  { status: 'reading', title: 'Reading' },
  { status: 'unread', title: 'To read' },
  { status: 'read', title: 'Read' },
] as const

function ReadingStatusMenu({ status, disabled, onChange }: {
  status: ReadingStatus; disabled: boolean; onChange: (status: ReadingStatus) => void
}) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menuID = useId()
  return <div className="reading-status-menu"
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}
    onKeyDown={event => {
      if (open && event.key === 'Escape') {
        event.stopPropagation()
        trigger.current?.focus()
        setOpen(false)
      }
    }}>
    <button ref={trigger} type="button" className={`button secondary${status === 'read' ? ' reading-status-complete' : ''}`} disabled={disabled}
      aria-label={`Reading status: ${readingStatuses[status]}`} aria-expanded={open}
      aria-controls={open ? menuID : undefined} onClick={() => setOpen(value => !value)}>
      {status === 'read' && <Check size={15} aria-hidden="true" />}{readingStatuses[status]} <ChevronDown size={15} />
    </button>
    {open && <div id={menuID} className="reading-status-options" role="group" aria-label="Reading status options">
      {(Object.keys(readingStatuses) as ReadingStatus[]).map(option => <button key={option} type="button"
        aria-pressed={option === status} onClick={() => {
          trigger.current?.focus()
          setOpen(false)
          if (option !== status) onChange(option)
        }}>
        <span>{readingStatuses[option]}</span>{option === status && <Check size={15} aria-hidden="true" />}
      </button>)}
    </div>}
  </div>
}

function LocalBookPage({ book, progress, onRead, onSave, onRate, onEditProgress, serverName, onRefresh, busy }: {
  serverName: string; onRefresh: () => void; busy: boolean
  book: Book; progress: Progress; onRead: () => void; onSave: (value: Progress) => Promise<void>; onRate: (rating: number) => Promise<void>; onEditProgress: () => void
}) {
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const [ratingOpen, setRatingOpen] = useState(false)
  const [draftRating, setDraftRating] = useState(0)
  const [catalogResult, setCatalogResult] = useState<{ title: string; author?: string; book?: OnlineBookDetails }>()
  const { title, author } = book
  const result = catalogResult?.title === title && catalogResult.author === author ? catalogResult : undefined
  const loadingCatalog = Boolean(author?.trim()) && !result

  useEffect(() => {
    if (!author?.trim()) return
    const controller = new AbortController()
    findOnlineDetails(title, author, controller.signal)
      .then(details => { if (!controller.signal.aborted) setCatalogResult({ title, author, book: details }) })
      .catch(() => { if (!controller.signal.aborted) setCatalogResult({ title, author }) })
    return () => controller.abort()
  }, [title, author])

  const readable = book.format === 'epub' || book.format === 'pdf'
  async function save(status: ReadingStatus) {
    setWorking(true)
    setError('')
    try {
      const next = { ...progress, status }
      if (status === 'reading' && progress.status === 'read') {
        delete next.pagesRead
        delete next.totalPages
      }
      await onSave(next)
    }
    catch (issue) { setError(message(issue)) }
    finally { setWorking(false) }
  }
  async function rate(rating: number) {
    setWorking(true)
    setError('')
    try { await onRate(rating); setRatingOpen(false) }
    catch (issue) { setError(message(issue)) }
    finally { setWorking(false) }
  }
  return <>
    <LibraryHeader serverName={serverName} onRefresh={onRefresh} busy={busy}>
      <div className="local-book-toolbar" role="group" aria-label="Book actions">
        {readable && <button className="button primary" onClick={onRead}><BookOpen size={17} />{progress.position && progress.status !== 'read' ? 'Resume reading' : 'Open book'}</button>}
        <a className="button secondary" href={bookURL(book.id, 'file')} download><ArrowDownToLine size={17} />Download</a>
        <ReadingStatusMenu status={progress.status} disabled={working} onChange={status => void save(status)} />
      </div>
      {error && !ratingOpen && <p className="error local-book-action-error" role="alert">{error}</p>}
    </LibraryHeader>
    <CatalogBookPage book={result?.book} loading={loadingCatalog} local={book} fallbackCover={<Cover book={book} />}
      coverFooter={<div className="local-detail-progress">
        <ProgressBar progress={progress} />
        <div className="local-detail-progress-label">
          <p>{progress.totalPages ? `${progress.pagesRead ?? 0} of ${progress.totalPages} pages read` : `${progress.percent}% read`}</p>
          <button className="icon-btn" type="button" disabled={working} onClick={onEditProgress} aria-label="Update progress" title="Update progress"><Pencil size={14} aria-hidden="true" /></button>
        </div>
      </div>}
      fallbackSynopsis={book.overview?.trim() ? <BookOverview overview={book.overview} /> : null}
      personalRating={<RatingRow source="Your rating" rating={progress.rating ? { average: progress.rating } : undefined}
        disabled={working} onEdit={() => { setError(''); setDraftRating(progress.rating ?? 0); setRatingOpen(true) }} />} />
    {ratingOpen && <Modal title="Your rating" onClose={() => { if (!working) setRatingOpen(false) }}>
      <h2>Your rating</h2>
      <p className="muted">{book.title}</p>
      <form className="personal-rating-editor" onSubmit={event => {
        event.preventDefault()
        if (draftRating > 0 && !working) void rate(draftRating)
      }}>
        <label className="field">
          <span>Stars <output>{draftRating > 0 ? `${draftRating} / 5` : 'Choose a rating'}</output></span>
          <RatingStars value={draftRating} size={23} />
          <input type="range" aria-label="Stars" aria-valuetext={draftRating ? `${draftRating} out of 5 stars` : 'No rating selected'}
            min={0} max={5} step={0.25} value={draftRating} disabled={working}
            onChange={event => setDraftRating(event.currentTarget.valueAsNumber)} />
        </label>
        <div className="button-row">
          <button className="button primary" disabled={working || draftRating === 0}>Save rating</button>
          {Boolean(progress.rating) && <button className="text-button" type="button" disabled={working} onClick={() => void rate(0)}>Clear rating</button>}
        </div>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>}
  </>
}

function SettingsPanel({ user, onUser, onClose, onLogout }: { user: Profile; onUser: (user: Profile) => void; onClose: () => void; onLogout: () => Promise<void> }) {
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')
  async function run(task: () => Promise<void>) {
    setBusy(true); setError('')
    try { await task() }
    catch (issue) { setError(message(issue)) }
    finally { setBusy(false) }
  }
  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    void run(async () => { onUser(await api<Profile>('/server', 'PUT', values)); setEditing(false) })
  }
  return <Modal title="Settings" onClose={onClose}>
    <h2>Settings</h2>
    <div className="setting-item"><h3>Reader account</h3><p className="muted">Signed in as {user.username}.</p>
      <button className="button secondary" onClick={() => void run(onLogout)} disabled={busy}><LogOut size={17} /> Sign out</button>
    </div>
    <div className="setting-item"><h3>Jellyfin connection</h3><p className="muted server-address">{user.serverName} · {user.serverUrl}</p>
      {user.admin && (editing ? <form className="form" onSubmit={change}><ServerFields url={user.serverUrl} /><div className="button-row"><button className="button primary" disabled={busy}>Save connection</button><button type="button" className="button secondary" onClick={() => setEditing(false)}>Cancel</button></div></form> : <button className="button secondary" onClick={() => setEditing(true)}>Edit connection</button>)}
    </div>
    {user.admin && <div className="setting-item"><h3>Invite a reader</h3><p className="muted">Share a one-time code. It expires in 24 hours.</p>
      {code && <div className="invite-code"><input value={code} readOnly aria-label="Invite code" onFocus={event => event.currentTarget.select()} /><button className="icon-btn" aria-label="Copy invite" onClick={() => void run(async () => { await navigator.clipboard.writeText(code); setCopied(true) })}>{copied ? <Check size={18} /> : <Copy size={18} />}</button></div>}
      <button className="button secondary" disabled={busy} onClick={() => void run(async () => { setCode((await api<{ code: string }>('/invites', 'POST')).code); setCopied(false) })}>{code ? 'Generate another code' : 'Generate invite code'}</button>
    </div>}
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>
}

const sections = [
  { id: 'all', label: 'All books', title: 'Your library', icon: LibraryBig },
  { id: 'reading', label: 'Reading', title: 'Currently reading', icon: Bookmark },
  { id: 'read', label: 'Read', title: 'Finished books', icon: Check },
] as const

export function Library({ user, onUser, onLogout }: { user: Profile; onUser: (user: Profile) => void; onLogout: () => Promise<void> }) {
  const [books, setBooks] = useState<Book[]>([])
  const [progress, setProgress] = useState<Record<string, Progress>>({})
  const [shelf, setShelf] = useState<Shelf>('all')
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState('title')
  const [editingProgress, setEditingProgress] = useState<Book>()
  const [reading, setReading] = useState<Book>()
  const [settings, setSettings] = useState(false)
  const [route, setRoute] = useState(readBookRoute)
  const online = route?.local ? undefined : route
  const local = route?.local ? books.find(book => book.id === route.local) : undefined
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const navigate = () => {
      setRoute(readBookRoute())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    return () => window.removeEventListener('hashchange', navigate)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setBusy(true); setError('')
    Promise.all([api<Book[]>('/books', 'GET', undefined, controller.signal), api<Record<string, Progress>>('/progress', 'GET', undefined, controller.signal)])
      .then(([catalog, saved]) => { if (!controller.signal.aborted) { setBooks(catalog); setProgress(saved) } })
      .catch(issue => { if (!controller.signal.aborted) setError(message(issue)) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [user.serverUrl, refresh])

  const save = useCallback(async (id: string, value: Progress) => {
    const saved = await api<Progress>('/progress/' + encodeURIComponent(id), 'PUT', value)
    setProgress(current => ({ ...current, [id]: saved }))
  }, [])
  async function rate(id: string, rating: number) {
    const saved = await api<Progress>('/ratings/' + encodeURIComponent(id), 'PUT', { rating })
    setProgress(current => ({ ...current, [id]: saved }))
  }
  const counts = { all: books.length, reading: books.filter(book => progress[book.id]?.status === 'reading').length, read: books.filter(book => progress[book.id]?.status === 'read').length }
  const visible = useMemo(() => {
    return books.filter(book => shelf === 'all' || progress[book.id]?.status === shelf)
      .sort((a, b) => {
        const byTitle = a.title.localeCompare(b.title)
        if (sort === 'recent') return (b.added ?? '').localeCompare(a.added ?? '') || byTitle
        if (sort === 'author') return (a.author ?? '\uffff').localeCompare(b.author ?? '\uffff') || byTitle
        return byTitle
      })
  }, [books, progress, shelf, sort])
  const inProgress = books.filter(book => progress[book.id]?.status === 'reading').sort((a, b) => (progress[b.id]?.updated ?? '').localeCompare(progress[a.id]?.updated ?? ''))

  return <div className="app-shell">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Library navigation">
        <p className="nav-heading">LIBRARY</p>
        {sections.map(({ id, label, icon: Icon }) => <button key={id} aria-current={!settings && !route && shelf === id ? 'page' : undefined} onClick={() => { if (route) window.location.hash = ''; setShelf(id); setSearch('') }}><Icon size={18} /><span>{label}</span><small>{counts[id]}</small></button>)}
        <button type="button" aria-haspopup="dialog" aria-expanded={settings} onClick={() => setSettings(true)}><Settings size={18} /><span>Settings</span></button>
      </nav>
      <div className="sidebar-bottom">
        <div className="sidebar-user"><span>{user.username.slice(0, 1).toUpperCase()}</span><div><strong>{user.username}</strong><small>{user.serverName}</small></div></div>
      </div>
    </aside>
    <main className="library">
      {!local && <LibraryHeader serverName={online ? undefined : user.serverName} onRefresh={() => setRefresh(value => value + 1)} busy={busy} />}
      {online?.series ? <OnlineSeriesPage key={online.series} series={online.series} work={online.work} fromLocal={online.fromLocal} term={online.term} page={online.page} /> : online?.work ? <OnlineBookPage key={online.work} work={online.work} term={online.term} page={online.page} /> : online ? <BookSearch key={JSON.stringify([online.term, online.page])} term={online.term} page={online.page} /> : route?.local ? local ?
        <LocalBookPage key={local.id} book={local} serverName={user.serverName} onRefresh={() => setRefresh(value => value + 1)} busy={busy} progress={progress[local.id] ?? initialProgress} onRead={() => setReading(local)}
          onSave={value => save(local.id, value)} onRate={rating => rate(local.id, rating)} onEditProgress={() => setEditingProgress(local)} />
        : <div className="library-content">
          <a className="text-button" href="#"><ArrowLeft size={16} /> Back to library</a>
          <div className="library-state" role={busy ? 'status' : 'alert'}>
            <h2>{busy ? 'Loading your library' : error ? 'Couldn’t load your library' : 'Book not found'}</h2>
            {error && <><p>{error}</p><button className="button secondary" onClick={() => setRefresh(value => value + 1)}>Try again</button></>}
          </div>
        </div> : <div className="library-content">
        <div className="library-heading"><div><h1>{sections.find(section => section.id === shelf)?.title}</h1><p className="muted">{shelf === 'all' ? 'Browse and read books from Jellyfin.' : shelf === 'reading' ? 'Pick up where you left off.' : 'The books you’ve marked as read.'}</p></div></div>
        {!busy && !error && shelf === 'all' && inProgress.length > 0 && <section className="resume-section" aria-labelledby="resume-heading">
          <h2 id="resume-heading">Continue reading</h2>
          {inProgress.map(book => <article className="resume-card" key={book.id}>
            <div className="resume-cover"><Cover book={book} /></div>
            <div><h3>{book.title}</h3><p>{progress[book.id].totalPages
              ? `${progress[book.id].pagesRead ?? 0} of ${progress[book.id].totalPages} pages read`
              : `${progress[book.id].percent}% read`}</p></div>
            <div className="resume-actions">
              <button className="button secondary" aria-label={`Update progress for ${book.title}`} onClick={() => setEditingProgress(book)}>Update progress</button>
              <button className="button light" aria-label={`Continue reading ${book.title}`} onClick={() => book.format === 'epub' || book.format === 'pdf' ? setReading(book) : window.location.hash = localBookURL(book.id)}>Continue <ArrowRight size={17} /></button>
            </div>
          </article>)}
        </section>}
        <div className="library-tools">
          <LibrarySearch books={books} query={search} onQuery={setSearch} />
          <label className="select-wrap"><select aria-label="Sort books" value={sort} onChange={event => setSort(event.currentTarget.value)}><option value="title">Title A–Z</option><option value="author">Author A–Z</option><option value="recent">Recently added</option></select><ChevronDown size={16} /></label>
        </div>
        {busy ? <div className="library-state" role="status"><RefreshCw className="spin" size={27} /><h2>Loading your library</h2></div> :
          error ? <div className="library-state" role="alert"><CircleAlert size={28} /><h2>Couldn’t load your library</h2><p>{error}</p><button className="button secondary" onClick={() => setRefresh(value => value + 1)}>Try again</button></div> :
          !visible.length ? <div className="library-state"><BookOpen size={30} /><h2>{shelf === 'all' ? 'Your shelves are empty' : 'No books on this shelf'}</h2><p>{shelf === 'all' ? 'Add books to Jellyfin and make sure the connected account can access them.' : 'Your books will appear here as you update their reading status.'}</p></div> :
          <><p className="book-count">{visible.length} {visible.length === 1 ? 'book' : 'books'}</p>{shelf === 'all' ? libraryGroups.map(({ status, title }) => {
            const group = visible.filter(book => (progress[book.id]?.status ?? 'unread') === status)
            if (!group.length) return null
            return <section className="library-book-section" key={status} aria-labelledby={`library-section-${status}`}>
              <h2 id={`library-section-${status}`}>{title}</h2>
              <BookGrid books={group} progress={progress} />
            </section>
          }) : <BookGrid books={visible} progress={progress} />}</>}
      </div>}
    </main>
    {editingProgress && <UpdateProgress book={editingProgress} progress={progress[editingProgress.id] ?? initialProgress}
      onClose={() => setEditingProgress(undefined)} onSave={value => save(editingProgress.id, value)} />}
    {settings && <SettingsPanel user={user} onUser={updated => { if (updated.serverUrl !== user.serverUrl) { setBooks([]); setProgress({}) }; onUser(updated); setRefresh(value => value + 1) }} onClose={() => setSettings(false)} onLogout={onLogout} />}
    {reading && <Suspense fallback={<div className="reader-loading" role="status">Opening reader…</div>}><Reader key={reading.id} book={reading} saved={progress[reading.id] ?? initialProgress} owner={user.username} onSave={value => save(reading.id, value)} onClose={() => setReading(undefined)} /></Suspense>}
  </div>
}
