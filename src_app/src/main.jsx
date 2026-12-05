import React from 'react'
import { createRoot } from 'react-dom/client'
import './styles/fonts.css'
import './styles/app.css'
import App from './App.jsx'

// Safe history wrapper under file:// so third-party Framer components never throw SecurityError
if (typeof window !== 'undefined' && window.location.protocol === 'file:') {
  for (const method of ['replaceState', 'pushState']) {
    const orig = window.history[method]?.bind(window.history)
    if (orig) {
      window.history[method] = function safeHistory(state, title, url) {
        try {
          return orig(state, title, url)
        } catch {
          return undefined
        }
      }
    }
  }
}

createRoot(document.getElementById('root')).render(<App />)
