import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Check, ChevronLeft, ChevronRight, List, SlidersHorizontal } from 'lucide-react'
import { bookURL, message } from './api'
import type { Book, Progress } from './api'
import { applyEpubPreferences, readPreferences, ReaderSettings, registerEpubModes, restorePreferences, savePreferences } from './ReaderSettings'
import type { Preferences } from './ReaderSettings'

type Controls = { previous: () => void; next: () => void }
type Location = { position: string; percent: number; label: string; chapterPercent?: number; start: boolean; end: boolean }
type Chapter = { id: string; href: string; label: string; subitems?: Chapter[] }

export default function Reader({ book, saved, owner, onSave, onClose }: {
  book: Book; saved: Progress; owner: string; onSave: (value: Progress) => Promise<void>; onClose: () => void
}) {
  const view = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const controls = useRef<Controls | undefined>(undefined)
  const latest = useRef<Progress>(saved)
  const pending = useRef<Progress | null>(null)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const saveRef = useRef(onSave)
  const timer = useRef<number | undefined>(undefined)
  const initial = useRef(saved)
  const [location, setLocation] = useState<Location>()
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [contents, setContents] = useState(false)
  const [settings, setSettings] = useState(false)
  const [preferences, setPreferences] = useState(() => readPreferences(owner))
  const preferencesRef = useRef(preferences)
  const applyPreferences = useRef<(value: Preferences, previous: Preferences) => void>(() => {})
  const [loading, setLoading] = useState(true)
  const [fatal, setFatal] = useState('')
  const [saveError, setSaveError] = useState('')
  const [closing, setClosing] = useState(false)
  const jump = useRef<(href: string) => void>(() => {})
  controls.current ??= { previous: () => {}, next: () => {} }
  saveRef.current = onSave

  useEffect(() => {
    const controller = new AbortController()
    const initialPreferences = preferencesRef.current
    void restorePreferences(owner, controller.signal).then(value => {
      if (!value || controller.signal.aborted || preferencesRef.current !== initialPreferences) return
      preferencesRef.current = value
      setPreferences(value)
      applyPreferences.current(value, initialPreferences)
    }).catch(() => {})
    return () => controller.abort()
  }, [owner])

  function changePreferences(value: Preferences) {
    const previous = preferencesRef.current
    preferencesRef.current = value
    setPreferences(value)
    savePreferences(owner, value)
    applyPreferences.current(value, previous)
  }

  function flush() {
    window.clearTimeout(timer.current)
    const value = pending.current
    if (value) {
      pending.current = null
      const result = queue.current.catch(() => {}).then(() => saveRef.current(value))
      queue.current = result
      void result.then(() => setSaveError(''), error => {
        pending.current ??= value
        setSaveError(message(error))
      })
    }
    return queue.current
  }

  function report(next: Location) {
    setLocation(next)
    const status = latest.current.status === 'read' ? 'read' : 'reading'
    const value: Progress = { status, percent: status === 'read' ? 100 : next.percent, position: next.position }
    if (latest.current.position === value.position && latest.current.percent === value.percent && latest.current.status === value.status) return
    latest.current = value
    pending.current = value
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { void flush().catch(() => {}) }, 350)
  }

  async function close(markRead = false) {
    setClosing(true)
    if (markRead) pending.current = { ...latest.current, status: 'read', percent: 100 }
    try { await flush(); onClose() }
    catch { setClosing(false) }
  }

  useEffect(() => {
    const controller = new AbortController()
    let cleanup = () => {}
    const openingDeadline = window.setTimeout(() => {
      controller.abort()
      cleanup()
      setFatal('This book took too long to open.')
      setLoading(false)
    }, 30_000)
    const start = initial.current
    const container = view.current!
    const url = bookURL(book.id, 'file')
    async function epub() {
      const { default: createBook } = await import('epubjs')
      const response = await fetch(url, { signal: controller.signal })
      if (!response.ok) throw new Error('Jellyfin could not deliver this EPUB. Check download permissions.')
      const bytes = await response.arrayBuffer()
      if (controller.signal.aborted) return
      const publication = createBook(bytes, { replacements: 'blobUrl' })
      let rendition: ReturnType<typeof publication.renderTo> | undefined
      cleanup = () => publication.destroy()
      await publication.opened
      await publication.ready
      if (controller.signal.aborted) return
      rendition = publication.renderTo(container, {
        width: '100%', height: '100%', flow: 'paginated', spread: 'none', allowScriptedContent: false,
        stylesheet: new URL('/reader-fonts/fonts.css', window.location.origin).href,
      })
      const activeRendition = rendition
      registerEpubModes(activeRendition.themes)
      applyEpubPreferences(activeRendition.themes, preferencesRef.current)
      applyPreferences.current = (value, previous) => {
        const position = latest.current.position
        applyEpubPreferences(activeRendition.themes, value, previous)
        if ((value.size !== previous.size || value.font !== previous.font) && position) {
          void activeRendition.display(position).catch(fail)
        }
      }
      controls.current = {
        previous: () => { void activeRendition.prev().catch(fail) },
        next: () => { void activeRendition.next().catch(fail) },
      }
      jump.current = href => { void activeRendition.display(href).catch(fail) }
      let sectionCount = 0
      publication.spine.each(() => { sectionCount++ })
      let last: import('epubjs').Location | undefined
      let mapReady = false
      const relocate = (place: import('epubjs').Location) => {
        if (controller.signal.aborted || !place.start?.cfi) return
        last = place
        const knownPosition = publication.locations.percentageFromCfi(place.start.cfi)
        const { index, displayed } = place.start
        const estimate = (index + (displayed.page - 1) / Math.max(1, displayed.total)) / Math.max(1, sectionCount)
        const fraction = mapReady && Number.isFinite(knownPosition) ? knownPosition : estimate
        const percent = place.atEnd ? 100 : Math.min(99, Math.max(0, Math.round(fraction * 100)))
        const pages = Math.max(1, displayed.total)
        const chapterPage = Math.min(pages, Math.max(1, displayed.page))
        const chapterPercent = Math.round(chapterPage / pages * 100)
        report({ position: place.start.cfi, percent, label: `Chapter ${index + 1} · Page ${chapterPage} of ${pages}`, chapterPercent, start: Boolean(place.atStart), end: Boolean(place.atEnd) })
      }
      activeRendition.on('relocated', relocate)
      activeRendition.on('keydown', (event: KeyboardEvent) => {
        if (event.key === 'ArrowLeft') controls.current?.previous()
        if (event.key === 'ArrowRight') controls.current?.next()
      })
      const position = start.position?.startsWith('epubcfi(') ? start.position : undefined
      try { await activeRendition.display(position) }
      catch (error) {
        if (!position || controller.signal.aborted) throw error
        await activeRendition.display()
      }
      if (controller.signal.aborted) return
      window.clearTimeout(openingDeadline)
      setLoading(false)
      void publication.loaded.navigation.then(navigation => {
        if (!controller.signal.aborted) setChapters(navigation.toc)
      }).catch(() => {})
      void publication.locations.generate(1000).then(() => {
        mapReady = true
        if (last) relocate(last)
      }).catch(() => {})
    }
    async function pdf() {
      const [{ getDocument, GlobalWorkerOptions }, { default: worker }] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
      ])
      if (controller.signal.aborted) return
      GlobalWorkerOptions.workerSrc = worker
      const task = getDocument({ url, standardFontDataUrl: '/pdf/standard_fonts/', cMapUrl: '/pdf/cmaps/', cMapPacked: true, wasmUrl: '/pdf/wasm/' })
      let rendering: import('pdfjs-dist').RenderTask | undefined
      let observer: ResizeObserver | undefined
      cleanup = () => { observer?.disconnect(); rendering?.cancel(); void task.destroy().catch(() => {}) }
      const pdf = await task.promise
      if (controller.signal.aborted) return
      const total = pdf.numPages
      let pageNumber = /^page:\d+$/.test(start.position ?? '') ? Number(start.position?.split(':')[1]) : 1
      pageNumber = Math.max(1, Math.min(total, pageNumber))
      let drawVersion = 0

      async function draw() {
        const version = ++drawVersion
        rendering?.cancel()
        try {
          const page = await pdf.getPage(pageNumber)
          if (controller.signal.aborted || version !== drawVersion || !canvas.current) return
          const surface = canvas.current
          const base = page.getViewport({ scale: 1 })
          const scale = Math.min(1.7, Math.max(0.1, (container.clientWidth - 36) / base.width))
          const viewport = page.getViewport({ scale: scale * preferencesRef.current.zoom / 100 })
          const density = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(viewport.width, viewport.height))
          surface.width = Math.floor(viewport.width * density)
          surface.height = Math.floor(viewport.height * density)
          surface.style.width = viewport.width + 'px'
          surface.style.height = viewport.height + 'px'
          rendering = page.render({ canvas: surface, viewport, transform: [density, 0, 0, density, 0, 0] })
          await rendering.promise
          if (version === drawVersion && !controller.signal.aborted) {
            report({ position: 'page:' + pageNumber, percent: Math.round(100 * pageNumber / total), label: `Page ${pageNumber} of ${total}`, start: pageNumber === 1, end: pageNumber === total })
            window.clearTimeout(openingDeadline)
            setLoading(false)
          }
        } catch (issue) { if (version === drawVersion && !controller.signal.aborted) fail(issue) }
      }
      function move(delta: number) {
        const next = Math.max(1, Math.min(total, pageNumber + delta))
        if (next === pageNumber) return
        pageNumber = next
        container.scrollTop = 0
        void draw()
      }
      controls.current = { previous: () => move(-1), next: () => move(1) }
      applyPreferences.current = (value, previous) => { if (value.zoom !== previous.zoom) void draw() }
      observer = new ResizeObserver(() => { void draw() })
      observer.observe(container)
      await draw()
    }
    function fail(issue: unknown) {
      window.clearTimeout(openingDeadline)
      if (!controller.signal.aborted) { setFatal(message(issue)); setLoading(false) }
    }
    void (book.format === 'epub' ? epub() : pdf()).catch(fail)

    function persistOnExit() {
      if (!pending.current) return
      void fetch('/api/progress/' + encodeURIComponent(book.id), {
        method: 'PUT', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pending.current),
      }).catch(() => {})
    }
    window.addEventListener('pagehide', persistOnExit)
    return () => {
      controller.abort()
      window.clearTimeout(openingDeadline)
      window.clearTimeout(timer.current)
      window.removeEventListener('pagehide', persistOnExit)
      cleanup()
    }
    // A reader instance owns one opening location until it closes.
  }, [book.id, book.format])

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    document.getElementById('reader-back')?.focus()
    return () => previous?.focus()
  }, [])

  function chapterList(items: Chapter[]) {
    return <ul>{items.map(chapter => <li key={chapter.id}><button onClick={() => { jump.current(chapter.href); setContents(false) }}>{chapter.label.trim()}</button>{chapter.subitems?.length ? chapterList(chapter.subitems) : null}</li>)}</ul>
  }

  return <section className={`reader reader-mode-${preferences.mode}`} aria-label={book.title} onKeyDown={event => {
    if (event.key === 'Escape') { if (settings) setSettings(false); else if (contents) setContents(false); else if (!closing) void close() }
    if (event.target instanceof HTMLElement && (event.target.closest('.reader-settings') || event.target.closest('.reader-contents'))) return
    if (event.key === 'ArrowLeft') controls.current?.previous()
    if (event.key === 'ArrowRight') controls.current?.next()
  }}>
    <header className="reader-top"><button className="button secondary" id="reader-back" onClick={() => void close()} disabled={closing}><ArrowLeft size={17} />Library</button>
      <strong title={book.title}>{book.title}</strong>
      <div className="reader-tools">
        {chapters.length > 0 && <button className="button secondary" aria-label="Contents" aria-expanded={contents} onClick={() => { setSettings(false); setContents(!contents) }}><List size={18} /><span>Contents</span></button>}
        <button className="button secondary" aria-label="Reader settings" title="Reader settings" aria-controls="reader-settings" aria-expanded={settings} disabled={loading || !!fatal} onClick={() => { setContents(false); setSettings(!settings) }}><SlidersHorizontal size={18} /></button>
      </div>
    </header>
    {settings && <ReaderSettings value={preferences} pdf={book.format === 'pdf'} onChange={changePreferences} />}
    {contents && <aside className="reader-contents"><h2>Contents</h2>{chapterList(chapters)}</aside>}
    {loading && <div className="reader-notice" role="status"><BookOpen size={24} /> Opening book…</div>}
    {fatal && <div className="reader-notice" role="alert"><p>{fatal}</p><a className="button secondary" href={bookURL(book.id, 'file')} download>Download file</a></div>}
    <div ref={view} className={'reader-view ' + (book.format === 'pdf' ? 'pdf-view' : 'reader-epub')} hidden={!!fatal}>
      {book.format === 'pdf' && <canvas ref={canvas} aria-label={location?.label ?? 'PDF page'} />}
    </div>
    {saveError && <p className="reader-save-error" role="alert">{saveError} <button className="text-button" onClick={() => void flush().catch(() => {})}>Retry save</button> <button className="text-button" onClick={onClose}>Close without saving</button></p>}
    <footer className="reader-footer">
      <button className="icon-btn" title="Previous page" aria-label="Previous page" disabled={loading || !!fatal || !location || location.start} onClick={() => controls.current?.previous()}><ChevronLeft size={22} /></button>
      <div className="reader-meter">
        <div className="reader-meter-heading" aria-live="polite"><span>{location?.label ?? '—'}</span>{location && <strong>{location.percent}% of book</strong>}</div>
        {location && <progress aria-label={location.chapterPercent === undefined ? 'Book progress' : 'Chapter progress'} value={location.chapterPercent ?? location.percent} max={100} />}
      </div>
      <button className="icon-btn" title="Next page" aria-label="Next page" disabled={loading || !!fatal || !location || location.end} onClick={() => controls.current?.next()}><ChevronRight size={22} /></button>
      {location && <button className="button secondary mark-read" disabled={closing} onClick={() => void close(true)}><Check size={17} />Mark as read</button>}
    </footer>
  </section>
}
