export type Session = { server: string; token: string; userId: string }

export type Book = {
  Id: string
  Name: string
  Path?: string
  ImageTags?: { Primary?: string }
  UserData?: { Played?: boolean }
  Genres?: string[]
  People?: { Name: string; Type: string }[]
  MediaSources?: { Container?: string; Path?: string }[]
}

export type BookDetails = Book & {
  Type: string
  Overview?: string | null
  OriginalTitle?: string | null
  Taglines?: string[]
  Tags?: string[]
  Studios?: { Name: string }[]
  PremiereDate?: string | null
  ProductionYear?: number | null
  CommunityRating?: number | null
  OfficialRating?: string | null
  ProviderIds?: Record<string, string>
}

const sessionKey = 'pagefin-session-v1'
const serverKey = 'pagefin-server-v1'

export function loadServer(): string {
  try {
    return localStorage.getItem(serverKey) ?? ''
  } catch {
    return ''
  }
}

export function loadSession(): Session | null {
  try {
    const stored = localStorage.getItem(sessionKey)
    const value = JSON.parse(stored ?? sessionStorage.getItem(sessionKey) ?? 'null')
    if (!value?.server || !value.token || !value.userId) return null
    if (stored === null) saveSession(value)
    return value
  } catch {
    return null
  }
}

export function saveSession(session: Session | null) {
  try {
    if (session) {
      localStorage.setItem(serverKey, session.server)
      localStorage.setItem(sessionKey, JSON.stringify(session))
    } else {
      localStorage.removeItem(sessionKey)
    }
    sessionStorage.removeItem(sessionKey)
  } catch {
    // The current tab can still use the session in memory.
  }
}

function serverAddress(input: string) {
  let address: URL
  try { address = new URL(input.trim()) }
  catch { throw new Error('Enter a complete Jellyfin URL, including https:// or http://.') }
  if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password || address.search || address.hash) {
    throw new Error('Enter the Jellyfin server URL, including its base path if configured.')
  }
  if (location.protocol === 'https:' && address.protocol === 'http:' &&
      !['localhost', '127.0.0.1', '[::1]'].includes(address.hostname)) {
    throw new Error('Use an HTTPS Jellyfin URL to connect from this HTTPS app.')
  }
  return address.href.replace(/\/+$/, '')
}

let deviceId: string | undefined

function authorization(token?: string) {
  if (!deviceId) {
    deviceId = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
    try {
      const stored = localStorage.getItem('pagefin-device-v1')
      if (stored && /^[a-f0-9]{32}$/.test(stored)) deviceId = stored
      else localStorage.setItem('pagefin-device-v1', deviceId)
    } catch {
      // A temporary identifier is sufficient when storage is unavailable.
    }
  }
  return `MediaBrowser Client="Pagefin", Device="Browser", DeviceId="${deviceId}", Version="1.0.0"` +
    (token ? `, Token="${encodeURIComponent(token)}"` : '')
}

async function request(server: string, path: string, token?: string, options: RequestInit = {}) {
  const headers = new Headers(options.headers)
  headers.set('Authorization', authorization(token))
  let response: Response
  try {
    response = await fetch(server + path, { ...options, headers, cache: 'no-store', credentials: 'omit', redirect: 'error' })
  } catch (error) {
    if (options.signal?.aborted) throw error
    throw new Error('Could not reach Jellyfin. Check the server URL, network, and cross-origin access.')
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error(token ? 'Jellyfin denied access. Check your session and library permissions.' : 'Jellyfin rejected the username or password.')
  }
  if (!response.ok) throw new Error(`Jellyfin returned HTTP ${response.status}.`)
  return response
}

export async function signIn(url: string, username: string, password: string, signal: AbortSignal): Promise<Session> {
  const server = serverAddress(url)
  const response = await request(server, '/Users/AuthenticateByName', undefined, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ Username: username.trim(), Pw: password }),
    signal,
  })
  const data = await response.json()
  if (!data.AccessToken || !data.User?.Id) throw new Error('Jellyfin did not return a user session.')
  return { server, token: data.AccessToken, userId: data.User.Id }
}

export async function listBooks(session: Session, signal: AbortSignal) {
  const books = new Map<string, Book>()
  let start = 0
  for (;;) {
    const query = new URLSearchParams({
      userId: session.userId, includeItemTypes: 'Book', recursive: 'true',
      fields: 'Path,MediaSources,People,Genres', sortBy: 'SortName', enableUserData: 'true',
      enableTotalRecordCount: 'true', startIndex: String(start), limit: '200',
    })
    const response = await request(session.server, '/Items?' + query, session.token, { signal })
    const page: { Items: Book[]; TotalRecordCount?: number } = await response.json()
    const previous = books.size
    for (const book of page.Items) books.set(book.Id, book)
    start += page.Items.length
    if (books.size === previous || (page.TotalRecordCount === undefined ? page.Items.length < 200 : start >= page.TotalRecordCount)) {
      return [...books.values()]
    }
  }
}

export async function getBookDetails(session: Session, id: string, signal: AbortSignal): Promise<BookDetails> {
  const query = new URLSearchParams({ userId: session.userId })
  const response = await request(session.server, `/Items/${encodeURIComponent(id)}?${query}`, session.token, { signal })
  const book: BookDetails = await response.json()
  if (book.Type !== 'Book') throw new Error('Jellyfin did not return a book for this link.')
  return book
}

export function coverURL(session: Session, book: Book) {
  const query = new URLSearchParams({ tag: book.ImageTags?.Primary ?? '', maxWidth: '360' })
  return `${session.server}/Items/${encodeURIComponent(book.Id)}/Images/Primary?${query}`
}

export function formatOf(book: Book) {
  const source = book.MediaSources?.[0]
  const path = book.Path || source?.Path || ''
  return (path.match(/\.([a-z0-9]{1,12})$/i)?.[1] || source?.Container || '').toLowerCase()
}

export function bookDownload(session: Session, book: Book, signal: AbortSignal) {
  return request(session.server, `/Items/${encodeURIComponent(book.Id)}/Download`, session.token, { signal })
}

export async function setPlayed(session: Session, book: Book, played: boolean, signal: AbortSignal) {
  const item = encodeURIComponent(book.Id)
  const options = { method: played ? 'POST' : 'DELETE', signal }
  const path = `/UserPlayedItems/${item}?userId=${encodeURIComponent(session.userId)}`
  try {
    const response = await request(session.server, path, session.token, options)
    return (await response.json() as { Played: boolean }).Played
  } catch (error) {
    if (!(error instanceof Error) || !/HTTP (404|405)\.$/.test(error.message)) throw error
    const response = await request(session.server, `/Users/${encodeURIComponent(session.userId)}/PlayedItems/${item}`, session.token, options)
    return (await response.json() as { Played: boolean }).Played
  }
}

export function message(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}
