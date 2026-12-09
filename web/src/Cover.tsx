import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import { bookURL } from './api'
import type { Book } from './api'

export function Cover({ book }: { book: Book }) {
  const [failed, setFailed] = useState(false)
  const tone = Array.from(book.title).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 6
  return <div className={`cover cover-tone-${tone}`}>
    <div className="cover-placeholder" aria-hidden="true"><BookOpen size={29} strokeWidth={1.35} /><span>{book.title}</span></div>
    {book.cover && !failed && <img src={bookURL(book.id, 'cover')} alt="" loading="lazy" onError={() => setFailed(true)} />}
  </div>
}
