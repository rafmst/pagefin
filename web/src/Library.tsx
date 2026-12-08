import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowDownToLine, ArrowRight, BookOpen, Bookmark, Check, ChevronDown, CircleAlert, Copy, Globe2, LibraryBig, LogOut, RefreshCw, Search, Settings, Star, X } from 'lucide-react'
import { api, bookURL, initialProgress, message } from './api'
import type { Book, Profile, Progress, ReadingStatus } from './api'
import { Brand, ServerFields } from './Entry'
import { BookOverview } from './BookOverview'
import { BookSearch, onlineSearchURL, readOnlineSearch } from './BookSearch'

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

export function Cover({ book }: { book: Book }) {
  const [failed, setFailed] = useState(false)
  const tone = Array.from(book.title).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6
  return <div className={`cover cover-tone-${tone}`}>
    <div className="cover-placeholder" aria-hidden="true"><BookOpen size={29} strokeWidth={1.35} /><span>{book.title}</span></div>
    {book.cover && !failed && <img src={bookURL(book.id, 'cover')} alt="" loading="lazy" onError={() => setFailed(true)} />}
  </div>
}

function ProgressBar({ progress }: { progress: Progress }) {
  return <div className="progress" title={`${progress.percent}%`}><span style={{ width: progress.percent + '%' }} /></div>
}

function BookDetails({ book, progress, onClose, onRead, onSave, onRate, onSearch }: {
  book: Book; progress: Progress; onClose: () => void; onRead: () => void; onSave: (value: Progress) => Promise<void>; onRate: (rating: number) => Promise<void>; onSearch: () => void
}) {
  const [manual, setManual] = useState(progress.percent)
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const readable = book.format === 'epub' || book.format === 'pdf'
  async function save(status: ReadingStatus, percent: number) {
    setWorking(true)
    setError('')
    try { await onSave({ ...progress, status, percent }); setManual(status === 'read' ? 100 : status === 'unread' ? 0 : percent) }
    catch (issue) { setError(message(issue)) }
    finally { setWorking(false) }
  }
  async function rate(rating: number) {
    setWorking(true)
    setError('')
    try { await onRate(rating) }
    catch (issue) { setError(message(issue)) }
    finally { setWorking(false) }
  }
  return <Modal title={book.title} onClose={onClose} className="book-modal">
    <div className="book-detail">
      <Cover book={book} />
      <div>
        <div className="tags">{[book.format?.toUpperCase(), book.year, ...(book.genres ?? []).slice(0, 3)].filter(Boolean).map(tag => <span className="tag" key={tag}>{tag}</span>)}</div>
        <h2>{book.title}</h2>
        {book.author && <p className="muted">{book.author}</p>}
        {book.overview && <BookOverview overview={book.overview} />}
        <div className="button-row">
          {readable && <button className="button primary" onClick={onRead}><BookOpen size={17} />{progress.position && progress.status !== 'read' ? 'Resume reading' : 'Open book'}</button>}
          <a className="button secondary" href={bookURL(book.id, 'file')} download><ArrowDownToLine size={17} />Download</a>
        </div>
        <button type="button" className="text-button" onClick={onSearch}><Globe2 size={16} /> Search for this book online</button>
        {!readable && <p className="small muted">Read this format in an external app and update your progress here.</p>}
      </div>
    </div>
    <div className="detail-progress">
      <h3>Reading progress</h3>
      <div className="segmented" aria-label="Reading status">
        {([['unread', 'Unread'], ['reading', 'Reading'], ['read', 'Read']] as const).map(([id, label]) =>
          <button key={id} type="button" disabled={working} aria-pressed={progress.status === id} onClick={() => void save(id, progress.percent)}>{label}</button>)}
      </div>
      {(progress.status === 'reading' || !readable && progress.status !== 'read') && <form className="manual-progress" onSubmit={event => { event.preventDefault(); void save(manual === 100 ? 'read' : 'reading', manual) }}>
        <label>Percent read <input type="number" min={0} max={100} value={manual} onChange={event => setManual(Number(event.currentTarget.value))} required /></label>
        <button className="button secondary" disabled={working}>Save progress</button>
      </form>}
    </div>
    <div className="detail-progress">
      <h3>Your rating</h3>
      <div className="rating-stars" role="group" aria-label="Rate this book">
        {[1, 2, 3, 4, 5].map(star => <button key={star} type="button" className="icon-btn rating-star"
          aria-label={`Rate ${star} out of 5`} aria-pressed={progress.rating === star} disabled={working} onClick={() => void rate(star)}>
          <Star size={23} fill={(progress.rating ?? 0) >= star ? 'currentColor' : 'none'} />
        </button>)}
        {Boolean(progress.rating) && <button className="text-button" type="button" disabled={working} onClick={() => void rate(0)}>Clear rating</button>}
      </div>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>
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
  const [selected, setSelected] = useState<Book>()
  const [reading, setReading] = useState<Book>()
  const [settings, setSettings] = useState(false)
  const [online, setOnline] = useState(readOnlineSearch)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    const navigate = () => {
      setOnline(readOnlineSearch())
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
    const term = search.trim().toLocaleLowerCase()
    return books.filter(book => (shelf === 'all' || progress[book.id]?.status === shelf) && [book.title, book.author, ...(book.genres ?? [])].some(value => value?.toLocaleLowerCase().includes(term)))
      .sort((a, b) => sort === 'recent' ? (b.added ?? '').localeCompare(a.added ?? '') || a.title.localeCompare(b.title) :
        sort === 'author' ? (a.author ?? '\uffff').localeCompare(b.author ?? '\uffff') || a.title.localeCompare(b.title) : a.title.localeCompare(b.title))
  }, [books, progress, shelf, search, sort])
  const resume = books.filter(book => progress[book.id]?.status === 'reading').sort((a, b) => (progress[b.id]?.updated ?? '').localeCompare(progress[a.id]?.updated ?? ''))[0]

  return <div className="app-shell">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Shelves">
        <p className="nav-heading">LIBRARY</p>
        {sections.map(({ id, label, icon: Icon }) => <button key={id} aria-current={!online && shelf === id ? 'page' : undefined} onClick={() => { if (online) window.location.hash = ''; setShelf(id); setSearch('') }}><Icon size={18} /><span>{label}</span><small>{counts[id]}</small></button>)}
        <a className="sidebar-link" aria-current={online ? 'page' : undefined} href={onlineSearchURL(online?.term ?? search, online?.page)}><Globe2 size={18} /><span>Search online</span></a>
      </nav>
      <div className="sidebar-bottom">
        <button className="settings-link" onClick={() => setSettings(true)}><Settings size={18} /> Settings</button>
        <div className="sidebar-user"><span>{user.username.slice(0, 1).toUpperCase()}</span><div><strong>{user.username}</strong><small>{user.serverName}</small></div></div>
      </div>
    </aside>
    <main className="library">
      <header className="library-top">{online ? <span><Globe2 size={16} /> Open Library</span> : <><span><span className="connection-dot" />{user.serverName}</span><button className="icon-btn" aria-label="Refresh library" title="Refresh library" onClick={() => setRefresh(value => value + 1)} disabled={busy}><RefreshCw size={17} /></button></>}</header>
      {online ? <BookSearch key={JSON.stringify([online.term, online.page])} term={online.term} page={online.page} /> : <div className="library-content">
        <div className="library-heading"><div><h1>{sections.find(section => section.id === shelf)?.title}</h1><p className="muted">{shelf === 'all' ? 'Browse and read books from Jellyfin.' : shelf === 'reading' ? 'Pick up where you left off.' : 'The books you’ve marked as read.'}</p></div></div>
        {!busy && !error && shelf === 'all' && resume && !search && <section className="resume-card">
          <div className="resume-cover"><Cover key={resume.id} book={resume} /></div><div><span className="resume-label">CONTINUE READING</span><h2>{resume.title}</h2><p>{progress[resume.id].percent}% read</p></div>
          <button className="button light" onClick={() => resume.format === 'epub' || resume.format === 'pdf' ? setReading(resume) : setSelected(resume)}>Continue <ArrowRight size={17} /></button>
        </section>}
        <div className="library-tools">
          <label className="search"><Search size={18} /><input type="search" placeholder="Search title, author, or genre" aria-label="Search books" value={search} onChange={event => setSearch(event.currentTarget.value)} /></label>
          <label className="select-wrap"><select aria-label="Sort books" value={sort} onChange={event => setSort(event.currentTarget.value)}><option value="title">Title A–Z</option><option value="author">Author A–Z</option><option value="recent">Recently added</option></select><ChevronDown size={16} /></label>
        </div>
        {busy ? <div className="library-state" role="status"><RefreshCw className="spin" size={27} /><h2>Loading your library</h2></div> :
          error ? <div className="library-state" role="alert"><CircleAlert size={28} /><h2>Couldn’t load your library</h2><p>{error}</p><button className="button secondary" onClick={() => setRefresh(value => value + 1)}>Try again</button></div> :
          !visible.length ? <div className="library-state"><BookOpen size={30} /><h2>{search ? 'No matching books' : shelf === 'all' ? 'Your shelves are empty' : 'No books on this shelf'}</h2><p>{search ? 'Try another title, author, or genre.' : shelf === 'all' ? 'Add books to Jellyfin and make sure the connected account can access them.' : 'Your books will appear here as you update their reading status.'}</p></div> :
          <><p className="book-count">{visible.length} {visible.length === 1 ? 'book' : 'books'}</p><div className="book-grid">
            {visible.map(book => <button className="book-card" key={book.id} onClick={() => setSelected(book)}>
              <div className="book-cover-wrap"><Cover book={book} />{progress[book.id]?.status === 'read' && <span className="read-badge" title="Read"><Check size={15} /></span>}</div>
              <strong>{book.title}</strong><span>{book.author || book.format?.toUpperCase()}</span>
              {Boolean(progress[book.id]?.rating) && <span className="book-rating"><Star size={13} fill="currentColor" /> {progress[book.id].rating}/5</span>}
              {progress[book.id]?.status === 'reading' && <ProgressBar progress={progress[book.id]} />}
            </button>)}
          </div></>}
      </div>}
    </main>
    {selected && <BookDetails book={selected} progress={progress[selected.id] ?? initialProgress} onClose={() => setSelected(undefined)} onRead={() => { setReading(selected); setSelected(undefined) }} onSave={value => save(selected.id, value)} onRate={rating => rate(selected.id, rating)}
      onSearch={() => { window.location.hash = onlineSearchURL([selected.title, selected.author].filter(Boolean).join(' ')); setSelected(undefined) }} />}
    {settings && <SettingsPanel user={user} onUser={updated => { if (updated.serverUrl !== user.serverUrl) { setBooks([]); setProgress({}) }; onUser(updated); setRefresh(value => value + 1) }} onClose={() => setSettings(false)} onLogout={onLogout} />}
    {reading && <Suspense fallback={<div className="reader-loading" role="status">Opening reader…</div>}><Reader key={reading.id} book={reading} saved={progress[reading.id] ?? initialProgress} owner={user.username} onSave={value => save(reading.id, value)} onClose={() => setReading(undefined)} /></Suspense>}
  </div>
}
