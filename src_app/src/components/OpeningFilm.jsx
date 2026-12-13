import React, { useEffect, useRef, useState } from 'react'
import './OpeningFilm.css'

const seenKey = 'ic-paper-index:orangeo2-intro'
const reducedMotion = '(prefers-reduced-motion: reduce)'

function firstVisit() {
  if (location.hash || document.hidden || matchMedia(reducedMotion).matches || navigator.connection?.saveData) return false
  try {
    return !localStorage.getItem(seenKey)
  } catch {
    return false
  }
}

// The film occupies an existing panel. Search and data loading never depend on playback.
export function OpeningFilm({ loaded, total }) {
  const [active, setActive] = useState(firstVisit)
  const [playing, setPlaying] = useState(false)
  const video = useRef(null)

  useEffect(() => {
    if (!active) return
    try { localStorage.setItem(seenKey, '1') } catch { setActive(false); return }
    const player = video.current
    const motion = matchMedia(reducedMotion)
    const stop = () => setActive(false)
    const events = ['pointerdown', 'keydown', 'focusin', 'input', 'wheel', 'touchstart', 'pagehide', 'hashchange']
    for (const type of events) window.addEventListener(type, stop, { capture: true, passive: true })
    document.addEventListener('visibilitychange', stop)
    motion.addEventListener('change', stop)
    player.muted = true
    player.src = './data/brand/OrangeO2-Intro.mp4'
    player.play().catch(stop)
    return () => {
      for (const type of events) window.removeEventListener(type, stop, true)
      document.removeEventListener('visibilitychange', stop)
      motion.removeEventListener('change', stop)
      player.pause()
      player.removeAttribute('src')
      player.load()
    }
  }, [active])

  if (!active) return null
  return (
    <div className="ex-intro" data-playing={playing} aria-hidden="true"
      onAnimationEnd={() => setActive(false)}>
      <video ref={video} muted playsInline disablePictureInPicture
        width="704" height="396"
        onPlaying={() => setPlaying(true)} onEnded={() => setActive(false)}
        onError={() => setActive(false)} />
      <div className="ex-intro-caption">
        <span>正在载入论文库</span>
        <span>{Math.floor(100 * loaded / total)}%</span>
      </div>
      <div className="ex-intro-progress" style={{ transform: 'scaleX(' + loaded / total + ')' }} />
    </div>
  )
}
