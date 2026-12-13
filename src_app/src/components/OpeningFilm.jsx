import React, { useLayoutEffect, useRef, useState } from 'react'
import './OpeningFilm.css'

// The first visit starts downloading the film in the document head, alongside the index.
export function OpeningFilm({ loading, loaded, total }) {
  const [player, setPlayer] = useState(() => window.__ORANGEO2_INTRO__)
  const [skipped, setSkipped] = useState(false)
  const slot = useRef(null)
  const leaving = !loading || skipped

  useLayoutEffect(() => {
    if (!player) return
    delete window.__ORANGEO2_INTRO__
    delete document.documentElement.dataset.opening
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const skip = () => setSkipped(true)
    const stop = () => setPlayer(null)
    const events = ['keydown', 'wheel', 'touchmove', 'hashchange']
    for (const type of events) window.addEventListener(type, skip, { capture: true, passive: true })
    document.addEventListener('visibilitychange', stop)
    motion.addEventListener('change', stop)
    slot.current.append(player)
    // Hold the final wordmark on slow connections. Only the index determines readiness.
    player.onerror = stop
    if (document.hidden || motion.matches || player.error) stop()
    else player.play().catch(stop)
    return () => {
      for (const type of events) window.removeEventListener(type, skip, true)
      document.removeEventListener('visibilitychange', stop)
      motion.removeEventListener('change', stop)
      player.onerror = null
      player.pause()
      player.remove()
      player.removeAttribute('src')
      player.load()
    }
  }, [player])

  if (!player) return null
  const progress = loaded / total
  return (
    <button type="button" className="ex-intro" data-leaving={leaving}
      aria-label="跳过动画，进入首页" tabIndex={leaving ? -1 : 0}
      onClick={() => setSkipped(true)} onAnimationEnd={() => setPlayer(null)}>
      <span ref={slot} aria-hidden="true" />
      <span className="ex-intro-skip">跳过</span>
      <span className="ex-intro-caption" aria-hidden="true">
        <span>正在载入论文库</span>
        <span>{Math.floor(100 * progress)}%</span>
        <span className="ex-intro-track">
          <span style={{ transform: 'scaleX(' + progress + ')' }} />
        </span>
      </span>
    </button>
  )
}
