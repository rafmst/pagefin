export type Profile = {
  username: string
  admin: boolean
  serverName: string
  serverUrl: string
}

export type AppState = { configured: boolean; user?: Profile }

export type Book = {
  id: string
  title: string
  author?: string
  overview?: string
  year?: number
  added?: string
  genres?: string[]
  format?: string
  cover: boolean
}

export type ReadingStatus = 'unread' | 'reading' | 'read'

export type Progress = {
  status: ReadingStatus
  percent: number
  pagesRead?: number
  totalPages?: number
  position?: string
  rating?: number
  updated?: string
}

export const initialProgress: Progress = { status: 'unread', percent: 0 }

export function bookURL(id: string, type: 'file' | 'cover') {
  return `/api/books/${encodeURIComponent(id)}/${type}`
}

export async function api<T>(url: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api' + url, {
    method,
    signal,
    ...(method !== 'GET' ? {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body ?? {}),
    } : {}),
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new Error(data?.error ?? `Pagefin returned HTTP ${response.status}.`)
  }
  return response.status === 204 ? undefined as T : response.json()
}

export const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.'
