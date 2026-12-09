import { createElement, Fragment, type ReactNode } from 'react'

const formatting = new Set([
  'b', 'blockquote', 'br', 'code', 'dd', 'div', 'dl', 'dt', 'em',
  'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'li', 'ol', 'p',
  'pre', 's', 'span', 'strong', 'sub', 'sup', 'u', 'ul',
])
const omitted = new Set(['embed', 'iframe', 'object', 'script', 'style', 'template'])

function webLink(value: string | null) {
  if (!value) return
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href
  } catch {
    // Only absolute web links are meaningful in a Jellyfin description.
  }
}

function renderNode(node: Node, key: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent
  if (!(node instanceof Element)) return null

  const tag = node.localName.toLowerCase()
  if (omitted.has(tag)) return null
  const children = Array.from(node.childNodes, renderNode)
  if (tag === 'a') {
    const href = webLink(node.getAttribute('href'))
    if (href) return <a key={key} href={href} target="_blank" rel="noopener noreferrer">{children}</a>
  }
  if (tag === 'br' || tag === 'hr') return createElement(tag, { key })
  if (formatting.has(tag)) return createElement(tag, { key }, children)
  return <Fragment key={key}>{children}</Fragment>
}

export default function OverviewText({ value }: { value: string }) {
  // Template contents are inert. Only the nodes recreated above enter the page.
  const template = document.createElement('template')
  template.innerHTML = value
  const structured = template.content.querySelector('*') !== null
  return <div className={structured ? 'overview-text' : 'overview-text plain'}>
    {Array.from(template.content.childNodes, renderNode)}
  </div>
}
