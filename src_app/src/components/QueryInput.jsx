import React, { forwardRef, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { TypewriterSearch } from '../vendor_dakota/index.js'

// The text field paints independently of the result list. Commit once after IME selection.
export const QueryInput = forwardRef(function QueryInput({ value, onChange, phrases, ...props }, ref) {
  const [text, setText] = useState(value)
  const composing = useRef(false)
  const timer = useRef()
  const reduced = useReducedMotion()
  useEffect(() => {
    setText(value)
    return () => clearTimeout(timer.current)
  }, [value])

  function edit(next) {
    setText(next)
    clearTimeout(timer.current)
    if (composing.current) return
    if (!next) onChange('')
    else timer.current = setTimeout(() => onChange(next), 110)
  }

  return <div className="ex-query-input" onCompositionStart={() => {
    clearTimeout(timer.current)
    composing.current = true
  }} onCompositionEnd={event => {
    composing.current = false
    edit(event.target.value)
  }}>
    <TypewriterSearch {...props} ref={ref} value={text} onChange={edit}
      phrases={reduced ? [] : phrases} placeholderColor="#626d7e"
      onSubmit={() => {
        if (composing.current) return
        clearTimeout(timer.current)
        onChange(text)
      }} />
  </div>
})
