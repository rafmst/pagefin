import { api } from './api'

const fonts = {
  literata: { name: 'Literata', stack: '"Literata Variable", Georgia, serif' },
  bookerly: { name: 'Bookerly (local)', stack: 'Bookerly, "Source Serif 4 Variable", Georgia, serif' },
  baskerville: { name: 'Libre Baskerville', stack: '"Libre Baskerville Variable", Georgia, serif' },
  lora: { name: 'Lora', stack: '"Lora Variable", Georgia, serif' },
  merriweather: { name: 'Merriweather', stack: '"Merriweather Variable", Georgia, serif' },
  newsreader: { name: 'Newsreader', stack: '"Newsreader Variable", Georgia, serif' },
  crimson: { name: 'Crimson Pro', stack: '"Crimson Pro Variable", Georgia, serif' },
  atkinson: { name: 'Atkinson Hyperlegible Next', stack: '"Atkinson Hyperlegible Next Variable", system-ui, sans-serif' },
  inter: { name: 'Inter', stack: '"Inter Variable", system-ui, sans-serif' },
  mono: { name: 'IBM Plex Mono', stack: '"IBM Plex Mono", monospace' },
}

const modes = {
  light: { name: 'Light', foreground: '#222823', background: '#fffdf6', link: '#245840' },
  sepia: { name: 'Sepia', foreground: '#443420', background: '#f4e5c7', link: '#684b2d' },
  dark: { name: 'Dark', foreground: '#e5e9e4', background: '#202620', link: '#afd1b2' },
}

export type Preferences = { font: keyof typeof fonts; size: number; mode: keyof typeof modes; zoom: number }

const defaultPreferences: Preferences = { font: 'literata', size: 18, mode: 'light', zoom: 100 }
const storageKey = (user: string) => 'pagefin.reader.' + user.toLowerCase()

export function readPreferences(user: string): Preferences {
  try {
    const saved: Partial<Preferences> = JSON.parse(localStorage.getItem(storageKey(user)) ?? '{}') ?? {}
    return {
      font: String(saved.font) === 'sans' ? 'inter' : saved.font && Object.hasOwn(fonts, saved.font) ? saved.font : defaultPreferences.font,
      size: typeof saved.size === 'number' && saved.size >= 12 && saved.size <= 32 ? saved.size : defaultPreferences.size,
      mode: saved.mode && Object.hasOwn(modes, saved.mode) ? saved.mode : defaultPreferences.mode,
      zoom: typeof saved.zoom === 'number' && saved.zoom >= 75 && saved.zoom <= 200 ? saved.zoom : defaultPreferences.zoom,
    }
  } catch {
    return defaultPreferences
  }
}

const pendingWrites = new Map<string, Promise<void>>()

function storedPreferences(user: string): string | null {
  try { return localStorage.getItem(storageKey(user)) } catch { return null }
}

function storePreferences(user: string, value: Preferences, pending = false) {
  try { localStorage.setItem(storageKey(user), JSON.stringify({ ...value, ...(pending ? { pending: true } : {}) })) }
  catch { /* The account still stores preferences when browser storage is unavailable. */ }
}

export function savePreferences(user: string, value: Preferences) {
  const key = storageKey(user)
  storePreferences(user, value, true)
  const queued = (pendingWrites.get(key) ?? Promise.resolve())
    .then(() => api<void>('/reader-preferences', 'PUT', { ...value, username: user }))
    .then(() => {
      if (pendingWrites.get(key) === queued) storePreferences(user, value)
    })
    .catch(() => { /* Keep the browser copy pending and retry on the next open. */ })
  pendingWrites.set(key, queued)
  void queued.then(() => {
    if (pendingWrites.get(key) === queued) pendingWrites.delete(key)
  })
}

export async function restorePreferences(user: string, signal: AbortSignal) {
  const key = storageKey(user)
  const stored = storedPreferences(user)
  const pending = pendingWrites.get(key)
  if (pending) await pending
  if (signal.aborted) return undefined
  if (stored) {
    try {
      if (JSON.parse(stored)?.pending === true) {
        const preferences = readPreferences(user)
        if (!pending) savePreferences(user, preferences)
        return preferences
      }
    } catch { /* Ignore invalid browser storage. */ }
  }
  const preferences = await api<Preferences | null>('/reader-preferences', 'GET', undefined, signal)
  if (signal.aborted || storedPreferences(user) !== stored) return undefined
  if (preferences) {
    storePreferences(user, preferences)
    return preferences
  }
  if (stored) savePreferences(user, readPreferences(user))
  return undefined
}

export function applyEpubPreferences(themes: import('epubjs').Rendition['themes'], preferences: Preferences, previous?: Preferences) {
  if (preferences.mode !== previous?.mode) themes.select(preferences.mode)
  if (preferences.font !== previous?.font) themes.font(fonts[preferences.font].stack)
  if (preferences.size !== previous?.size) themes.fontSize(preferences.size + 'px')
}

export function registerEpubModes(themes: import('epubjs').Rendition['themes']) {
  for (const [name, palette] of Object.entries(modes)) {
    themes.register(name, {
      [`body.${name}`]: { 'line-height': '1.65', padding: '0 20px', background: palette.background + ' !important', color: palette.foreground + ' !important' },
      ['p li blockquote h1 h2 h3 h4 h5 h6'.split(' ').map(tag => `body.${name} ${tag}`).join(', ')]: { color: palette.foreground + ' !important' },
      [`body.${name} a`]: { color: palette.link + ' !important' },
    })
  }
}

export function ReaderSettings({ value, pdf, onChange }: { value: Preferences; pdf: boolean; onChange: (value: Preferences) => void }) {
  return <aside className="reader-settings" id="reader-settings" aria-label="Reader settings">
    <h2>Reader settings</h2>
    {!pdf && <label className="field">Font family
      <select value={value.font} onChange={event => onChange({ ...value, font: event.currentTarget.value as Preferences['font'] })}>
        {Object.entries(fonts).map(([id, font]) => <option value={id} key={id}>{font.name}</option>)}
      </select>
    </label>}
    <label className="field"><span>{pdf ? 'Page zoom' : 'Font size'} <output>{pdf ? value.zoom + '%' : value.size + ' px'}</output></span>
      <input type="range" min={pdf ? 75 : 12} max={pdf ? 200 : 32} step={pdf ? 5 : 1} value={pdf ? value.zoom : value.size} onChange={event => onChange({ ...value, [pdf ? 'zoom' : 'size']: event.currentTarget.valueAsNumber })} />
    </label>
    <div className="field"><span id="reader-color-label">Color mode</span>
      <div className="reader-mode-options" role="group" aria-labelledby="reader-color-label">
        {Object.entries(modes).map(([id, mode]) => <button key={id} type="button" className={'reader-mode-option ' + id} aria-pressed={value.mode === id} onClick={() => onChange({ ...value, mode: id as Preferences['mode'] })}>{mode.name}</button>)}
      </div>
    </div>
  </aside>
}
