import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'

// The same short scale/fade and rotating chevron as the export picker.
export function ChoiceMenu({ label, value, options, onChange, testId, compact = false }) {
  const id = useId()
  const trigger = useRef(null)
  const list = useRef(null)
  const reduced = useReducedMotion()
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [position, setPosition] = useState({})
  const selected = options.findIndex(o => o.value === value)
  const active = options[selected]

  function reveal() {
    setCursor(Math.max(0, selected))
    setOpen(true)
  }

  function choose(item) {
    if (!item || item.disabled) return
    onChange(item.value)
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    if (!open) return
    const update = () => {
      const rect = trigger.current.getBoundingClientRect()
      const width = Math.min(innerWidth - 24, Math.max(188, rect.width))
      const up = innerHeight - rect.bottom < Math.min(options.length * 35 + 22, 288) && rect.top > innerHeight - rect.bottom
      setPosition({
        width, left: Math.max(12, Math.min(rect.right - width, innerWidth - width - 12)),
        ...(up ? { bottom: innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
        transformOrigin: up ? 'bottom right' : 'top right',
        maxHeight: Math.min(288, (up ? rect.top : innerHeight - rect.bottom) - 18),
      })
    }
    update()
    const dismiss = e => {
      if (!trigger.current?.contains(e.target) && !list.current?.contains(e.target)) setOpen(false)
    }
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    document.addEventListener('pointerdown', dismiss)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      document.removeEventListener('pointerdown', dismiss)
    }
  }, [open, options.length])

  useEffect(() => {
    if (open) list.current?.children[cursor]?.scrollIntoView({ block: 'nearest' })
  }, [open, cursor])

  function onKey(e) {
    if (e.key === 'Tab') { setOpen(false); return }
    if (!['Escape', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter', ' '].includes(e.key)) return
    if (e.key === 'Escape' && !open) return
    e.preventDefault()
    e.stopPropagation()
    if (e.key === 'Escape') { setOpen(false); return }
    if (!open) { reveal(); return }
    if (e.key === 'Enter' || e.key === ' ') { choose(options[cursor]); return }
    const step = e.key === 'ArrowUp' || e.key === 'End' ? -1 : 1
    let next = e.key === 'Home' ? -1 : e.key === 'End' ? options.length : cursor
    for (let i = 0; i < options.length; i++) {
      next = (next + step + options.length) % options.length
      if (!options[next].disabled) break
    }
    setCursor(next)
  }

  return <>
    <button ref={trigger} type="button" className={'ex-choice' + (compact ? ' is-compact' : '')}
      role="combobox" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
      aria-activedescendant={open ? id + '-' + cursor : undefined} data-testid={testId}
      onKeyDown={onKey} onBlur={() => setOpen(false)}
      onClick={e => {
        e.stopPropagation()
        if (open) setOpen(false)
        else reveal()
      }}>
      <span>{active?.label ?? value}</span>
      <Chevron open={open} />
    </button>
    {createPortal(
      <AnimatePresence>
        {open && <motion.div ref={list} role="listbox" id={id} aria-label={label}
          className="ex-options" style={position}
          initial={{ opacity: 0, y: -4, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -4, scale: .98, pointerEvents: 'none' }}
          transition={{ duration: reduced ? 0 : .16, ease: [.2, 0, 0, 1] }}
          onMouseDown={e => e.preventDefault()}>
          {options.map((item, i) => (
            <div key={item.value} id={id + '-' + i} role="option" aria-selected={i === selected}
              aria-disabled={item.disabled || undefined} className={cursor === i ? 'is-current' : ''}
              onPointerMove={() => !item.disabled && setCursor(i)}
              onClick={e => { e.stopPropagation(); choose(item) }}>
              <span>{item.label}</span>
              {i === selected && <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24">
                <path d="m5 12 4 4L19 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none" />
              </svg>}
            </div>
          ))}
        </motion.div>}
      </AnimatePresence>,
      trigger.current?.closest('dialog') || document.body
    )}
  </>
}

export function Chevron({ open }) {
  return <svg width="14" height="14" viewBox="0 0 20 20" fill="none" aria-hidden="true"
    className={'ex-chevron' + (open ? ' is-open' : '')}>
    <path d="m5 8 5 5 5-5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}
