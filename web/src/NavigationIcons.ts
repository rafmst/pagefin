import { createLucideIcon } from 'lucide-react'

export const StatsIcon = createLucideIcon('SquareStats', [
  ['path', { d: 'M3 20h18M5 20v-7h3v7m3 0V9h3v11m3 0V4h3v16', key: 'bars' }],
])

export const FinderIcon = createLucideIcon('SquareFinder', [
  ['path', { d: 'M4 4h12v12H4zm12 12 5 5', key: 'magnifier' }],
])

export const ProfileIcon = createLucideIcon('SquareProfile', [
  ['path', { d: 'M8 3h8v8H8zm-4 18v-4l4-3h8l4 3v4z', key: 'person' }],
])
