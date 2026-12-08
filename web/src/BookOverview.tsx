import { createElement, useMemo } from 'react'
import type { ReactNode } from 'react'

const formatting = new Set([
  'p', 'div', 'br', 'b', 'strong', 'i', 'em', 'u', 's', 'del',
  'small', 'sup', 'sub', 'blockquote', 'ul', 'ol', 'li', 'hr',
])

const omitted = new Set(['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template'])

function formatOverview(overview: string): ReactNode {
  // Parse in an inert template and recreate only text and known formatting elements.
  const template = document.createElement('template')
  template.innerHTML = overview

  function render(node: Node, key: number): ReactNode {
    if (node.nodeType === Node.TEXT_NODE) return node.textContent
    if (!(node instanceof Element) || omitted.has(node.localName)) return null

    const children = Array.from(node.childNodes, render)
    if (!formatting.has(node.localName)) return children
    if (node.localName === 'br' || node.localName === 'hr') return createElement(node.localName, { key })
    return createElement(node.localName, { key }, children)
  }

  return Array.from(template.content.childNodes, render)
}

export function BookOverview({ overview }: { overview: string }) {
  const content = useMemo(() => formatOverview(overview), [overview])
  return <div className="book-overview">{content}</div>
}
