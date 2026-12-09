import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react'
import type { Location } from 'epubjs'
import type { RenderTask } from 'pdfjs-dist'
import { bookDownload, formatOf, message, type Book, type Session } from './api'

import { applyEpubPreferences, readPreferences, ReaderSettings, registerEpubModes, savePreferences, type Preferences } from './ReaderSettings'

type Navigation = { previous: () => void; next: () => void }

export default function Reader({ session, book, onClose }: { session: Session; book: Book; onClose: () => void }) {
  const view = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const navigation = useRef<Navigation>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [epubProgress, setEpubProgress] = useState<{ chapter: number; book: number }>()
  const [pdfChapters, setPdfChapters] = useState<number[]>([])
  const [pages, setPages] = useState({ current: 0, total: 0 })
  const [ends, setEnds] = useState({ start: true, end: false })
  const format = formatOf(book)
  const owner = `${session.server}|${session.userId}`
  const [preferences, setPreferences] = useState(() => readPreferences(owner))
  const preferencesRef = useRef(preferences)
  const [settings, setSettings] = useState(false)
  const applyPreferences = useRef<(value: Preferences, previous: Preferences) => void>(() => {})

  function changePreferences(value: Preferences) {
    const previous = preferencesRef.current
    preferencesRef.current = value
    setPreferences(value)
    savePreferences(owner, value)
    applyPreferences.current(value, previous)
  }

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    let dispose = () => {}
    const report = (failure: unknown) => { if (!signal.aborted) setError(message(failure)) }

    async function open() {
      const response = await bookDownload(session, book, signal)
      const data = await response.arrayBuffer()
      if (signal.aborted) return

      if (format === 'epub') {
        const { default: epub } = await import('epubjs')
        if (signal.aborted || !view.current) return
        const publication = epub()
        try {
          await publication.open(data, 'binary')
          await publication.opened
        } catch (failure) {
          publication.destroy()
          throw failure
        }
        if (signal.aborted || !view.current) {
          publication.destroy()
          return
        }
        dispose = () => publication.destroy()
        const rendition = publication.renderTo(view.current, {
          width: '100%', height: '100%', spread: 'none', allowScriptedContent: false,
          stylesheet: new URL('./reader-fonts/fonts.css', document.baseURI).href,
        })
        registerEpubModes(rendition.themes)
        applyEpubPreferences(rendition.themes, preferencesRef.current)
        let currentLocation: Location | undefined
        let locationsReady = false
        let sections = 0
        publication.spine.each(() => { sections++ })

        function relocate(location: Location) {
          if (signal.aborted || !location.start?.cfi) return
          currentLocation = location
          setEnds({ start: location.atStart, end: location.atEnd })
          const { cfi, index, displayed } = location.start
          if (!displayed?.total) return
          const estimate = (index + (displayed.page - 1) / displayed.total) / Math.max(1, sections)
          const mapped = locationsReady ? publication.locations.percentageFromCfi(cfi) : estimate
          const fraction = Number.isFinite(mapped) ? mapped : estimate
          setEpubProgress({
            chapter: Math.min(100, Math.round(100 * displayed.page / displayed.total)),
            book: location.atEnd ? 100 : Math.min(99, Math.max(0, Math.round(fraction * 100))),
          })
        }

        rendition.on('relocated', relocate)
        applyPreferences.current = (value, previous) => {
          applyEpubPreferences(rendition.themes, value, previous)
          const currentCfi = currentLocation?.start.cfi
          if (currentCfi && (value.size !== previous.size || value.font !== previous.font)) {
            void rendition.display(currentCfi).catch(report)
          }
        }
        navigation.current = {
          previous: () => { void rendition.prev().catch(report) },
          next: () => { void rendition.next().catch(report) },
        }
        await rendition.display()
        if (signal.aborted) return
        void publication.locations.generate(1000).then(locations => {
          if (signal.aborted) return
          locationsReady = locations.length > 0
          if (currentLocation) relocate(currentLocation)
        }).catch(() => {})
      } else {
        const [{ getDocument, GlobalWorkerOptions }, { default: worker }] = await Promise.all([
          import('pdfjs-dist/legacy/build/pdf.mjs'),
          import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
        ])
        if (signal.aborted) return
        GlobalWorkerOptions.workerSrc = worker
        const resources = new URL('./pdf/', document.baseURI).href
        const task = getDocument({
          data, cMapUrl: resources + 'cmaps/', cMapPacked: true,
          standardFontDataUrl: resources + 'standard_fonts/', wasmUrl: resources + 'wasm/',
        })
        let render: RenderTask | undefined
        let observer: ResizeObserver | undefined
        dispose = () => { observer?.disconnect(); render?.cancel(); void task.destroy().catch(() => {}) }
        const pdf = await task.promise
        if (signal.aborted || !view.current) return
        void pdf.getOutline().then(async outline => {
          if (signal.aborted || !outline?.length) return
          const markers = await Promise.all(outline.map(async entry => {
            try {
              const destination = typeof entry.dest === 'string' ? await pdf.getDestination(entry.dest) : entry.dest
              const page = destination?.[0]
              if (Number.isInteger(page)) return page + 1
              if (page && typeof page === 'object') return 1 + await pdf.getPageIndex(page)
            } catch {
              // A broken bookmark does not prevent the rest from being used.
            }
            return 0
          }))
          if (!signal.aborted) setPdfChapters([...new Set(markers.filter(page => page >= 1 && page <= pdf.numPages))].sort((a, b) => a - b))
        }).catch(() => {})
        let pageNumber = 1
        let revision = 0
        let renderedWidth = 0

        async function draw() {
          const turn = ++revision
          render?.cancel()
          const page = await pdf.getPage(pageNumber)
          if (signal.aborted || turn !== revision || !canvas.current || !view.current) return
          const width = Math.min(view.current.clientWidth, 1000)
          if (!width) return
          renderedWidth = width
          const scale = width / page.getViewport({ scale: 1 }).width
          const viewport = page.getViewport({ scale: scale * preferencesRef.current.zoom / 100 })
          const ratio = Math.min(window.devicePixelRatio || 1, 2, 4096 / Math.max(viewport.width, viewport.height))
          const target = canvas.current
          target.width = Math.ceil(viewport.width * ratio)
          target.height = Math.ceil(viewport.height * ratio)
          target.style.width = viewport.width + 'px'
          const current = pageNumber
          render = page.render({ canvas: target, viewport, transform: [ratio, 0, 0, ratio, 0, 0] })
          try { await render.promise }
          catch (failure) {
            if (failure instanceof Error && failure.name === 'RenderingCancelledException') return
            throw failure
          }
          if (signal.aborted || turn !== revision) return
          setPages({ current, total: pdf.numPages })
          setEnds({ start: current === 1, end: current === pdf.numPages })
          setLoading(false)
        }

        function turn(offset: number) {
          const next = Math.max(1, Math.min(pdf.numPages, pageNumber + offset))
          if (next === pageNumber) return
          pageNumber = next
          view.current?.scrollTo(0, 0)
          void draw().catch(report)
        }

        navigation.current = { previous: () => turn(-1), next: () => turn(1) }
        applyPreferences.current = (value, previous) => {
          if (value.zoom !== previous.zoom) void draw().catch(report)
        }
        observer = new ResizeObserver(() => {
          if (view.current && Math.min(view.current.clientWidth, 1000) !== renderedWidth) void draw().catch(report)
        })
        observer.observe(view.current)
        await draw()
      }
      if (!signal.aborted) setLoading(false)
    }

    void open().catch(report)
    return () => {
      controller.abort()
      navigation.current = null
      applyPreferences.current = () => {}
      dispose()
    }
  }, [session, book, format])

  const nextChapter = pdfChapters.findIndex(page => page > pages.current)
  const chapterIndex = (nextChapter < 0 ? pdfChapters.length : nextChapter) - 1
  const chapterStart = pdfChapters[chapterIndex]
  const chapterEnd = pdfChapters[chapterIndex + 1] ?? pages.total + 1
  const pdfChapter = chapterIndex < 0 ? undefined
    : Math.round(100 * (pages.current - chapterStart + 1) / (chapterEnd - chapterStart))
  const chapterPercent = epubProgress?.chapter ?? pdfChapter
  const bookPercent = epubProgress?.book ?? (pages.total > 0
    ? Math.min(pages.current === pages.total ? 100 : 99, Math.round(100 * pages.current / pages.total))
    : undefined)

  return (
    <main className={`reader reader-mode-${preferences.mode}`} aria-label={`Reading ${book.Name}`}>
      <header className="reader-bar">
        <button onClick={onClose}><ArrowLeft size={18} /> Library</button>
        <h1>{book.Name}</h1>
        <div className="reader-nav">
          <button aria-label="Reader settings" title="Reader settings" aria-expanded={settings}
            aria-controls={settings ? 'reader-settings' : undefined} onClick={() => setSettings(value => !value)}>
            <SlidersHorizontal size={16} />
          </button>
          <button aria-label="Previous page" disabled={loading || !!error || ends.start} onClick={() => navigation.current?.previous()}><ChevronLeft size={20} /></button>
          {pages.total > 0 && <span>{pages.current} / {pages.total}</span>}
          <button aria-label="Next page" disabled={loading || !!error || ends.end} onClick={() => navigation.current?.next()}><ChevronRight size={20} /></button>
        </div>
      </header>
      {settings && <ReaderSettings value={preferences} pdf={format === 'pdf'} onChange={changePreferences} />}
      {error ? <p className="notice error" role="alert">{error}</p> : loading && <p className="reader-loading" role="status">Opening book…</p>}
      <div ref={view} className={`reader-view ${format}`}>
        {format === 'pdf' && <canvas ref={canvas} aria-label="PDF page" />}
      </div>
      {!error && !loading && bookPercent !== undefined && <footer className="reader-progress">
        {chapterPercent !== undefined && <div className="chapter-progress">
          <label htmlFor="chapter-progress">Chapter</label>
          <progress id="chapter-progress" value={chapterPercent} max={100} />
        </div>}
        <span className="book-percentage">{bookPercent}% of book</span>
      </footer>}
    </main>
  )
}
