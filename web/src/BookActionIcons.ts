import { createLucideIcon } from 'lucide-react'

export const ReadIcon = createLucideIcon('ReadBook', [
  ['path', { d: 'M12 6 9 4H3v14h6l3 2 3-2h6V4h-6l-3 2v14', key: 'pages' }],
])

export const DownloadIcon = createLucideIcon('DownloadBook', [
  ['path', { d: 'M3 15v5h18v-5M12 3v12m-4-4 4 4 4-4', key: 'download' }],
])

export const MarkReadIcon = createLucideIcon('MarkBookRead', [
  ['path', { d: 'M5 20V4h14v16H5zm0-4h14M9 10l2 2 4-4', key: 'checked-book' }],
])

export const MarkUnreadIcon = createLucideIcon('MarkBookUnread', [
  ['path', { d: 'M4 3v6h6M4 9l5-5h7l4 4v8l-4 4H9l-4-4', key: 'reset' }],
])

export const StartReadingIcon = createLucideIcon('StartReading', [
  ['path', { d: 'M6 4h12v16l-6-4-6 4V4zm3 6h6m-3-3v6', key: 'bookmark-plus' }],
])

export const StopReadingIcon = createLucideIcon('StopReading', [
  ['path', { d: 'M6 4h12v16l-6-4-6 4V4zm3 6h6', key: 'bookmark-minus' }],
])
