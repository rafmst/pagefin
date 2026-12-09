import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown } from 'lucide-react'

export type DropdownOption<T extends string = string> = { value: T; label: string }

export default function Dropdown<T extends string>({
  label, value, options, onChange, disabled = false,
}: {
  label: string
  value: T
  options: readonly DropdownOption<T>[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  const id = useId()
  const root = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const search = useRef({ text: '', time: 0 })
  const [menu, setMenu] = useState<{ above: boolean; alignEnd: boolean; height: number }>()
  const [active, setActive] = useState(0)
  const selected = options.findIndex(option => option.value === value)
  const open = Boolean(menu && !disabled)

  function show(index: number) {
    const rect = root.current?.getBoundingClientRect()
    if (!rect || !options.length) return
    const { clientHeight: viewportHeight, clientWidth: viewportWidth } = document.documentElement
    const below = viewportHeight - rect.bottom - 12
    const above = rect.top - 12
    const placeAbove = below < Math.min(256, options.length * 36 + 8) && above > below
    setActive(Math.max(0, index))
    setMenu({
      above: placeAbove,
      alignEnd: rect.left + Math.max(rect.width, Math.min(240, viewportWidth * .42)) > viewportWidth - 8,
      height: Math.max(40, Math.min(256, placeAbove ? above : below)),
    })
  }

  function close() {
    setMenu(undefined)
    search.current = { text: '', time: 0 }
  }

  function select(index: number) {
    const option = options[index]
    if (option) onChange(option.value)
    close()
  }

  useEffect(() => {
    if (!open) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) close()
    }
    document.addEventListener('pointerdown', dismiss)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('resize', close)
    }
  }, [open])

  useEffect(() => {
    const panel = list.current
    const option = panel?.children[active] as HTMLElement | undefined
    if (!panel || !option) return
    if (option.offsetTop < panel.scrollTop) panel.scrollTop = option.offsetTop
    else if (option.offsetTop + option.offsetHeight > panel.scrollTop + panel.clientHeight) {
      panel.scrollTop = option.offsetTop + option.offsetHeight - panel.clientHeight
    }
  }, [open, active])

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const last = options.length - 1
    const { key } = event
    if (key === 'Escape' && open) {
      event.preventDefault()
      close()
    } else if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Home' || key === 'End') {
      event.preventDefault()
      const index = key === 'Home' ? 0 : key === 'End' ? last
        : open ? Math.max(0, Math.min(last, active + (key === 'ArrowDown' ? 1 : -1)))
          : selected >= 0 ? selected : key === 'ArrowDown' ? 0 : last
      if (open) setActive(index)
      else show(index)
    } else if (open && (key === 'Enter' || key === ' ')) {
      event.preventDefault()
      select(active)
    } else if (key.length === 1 && key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      const time = Date.now()
      const letter = key.toLocaleLowerCase()
      const prefix = time - search.current.time < 600 ? search.current.text + letter : letter
      const match = (text: string, start: number) => {
        for (let offset = 0; offset < options.length; offset++) {
          const index = (start + offset) % options.length
          if (options[index].label.toLocaleLowerCase().startsWith(text)) return index
        }
        return -1
      }
      const index = match(prefix, Math.max(0, open ? active : selected))
      const next = index >= 0 ? index : match(letter, (Math.max(-1, open ? active : selected) + 1) % Math.max(1, options.length))
      search.current = { text: index >= 0 ? prefix : letter, time }
      if (next >= 0) {
        if (open) setActive(next)
        else show(next)
      }
    }
  }

  return <div className={menu?.alignEnd ? 'dropdown align-end' : 'dropdown'} ref={root}>
    <button
      className="dropdown-trigger"
      type="button"
      role="combobox"
      aria-label={label}
      aria-expanded={open}
      aria-controls={open ? id : undefined}
      aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
      disabled={disabled}
      onClick={() => { if (open) close(); else show(selected) }}
      onBlur={close}
      onKeyDown={keyDown}
    >
      <span>{options[selected]?.label ?? options[0]?.label}</span>
      <ChevronDown className="dropdown-chevron" size={16} aria-hidden="true" />
    </button>
    {open && menu && <ul className={menu.above ? 'dropdown-menu above' : 'dropdown-menu'} style={{ maxHeight: menu.height }}
      id={id} ref={list} role="listbox" aria-label={label}>
      {options.map((option, index) => (
        <li key={option.value} role="option" id={`${id}-${index}`} aria-selected={index === selected}
          className={index === active ? 'dropdown-option active' : 'dropdown-option'}
          onMouseDown={event => event.preventDefault()}
          onClick={() => select(index)}
          onPointerMove={event => { if (event.pointerType === 'mouse') setActive(index) }}>
          <span>{option.label}</span>
          {index === selected && <Check size={15} aria-hidden="true" />}
        </li>
      ))}
    </ul>}
  </div>
}
