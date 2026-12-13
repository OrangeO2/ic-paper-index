import React, { useEffect, useRef, useState } from 'react'
import './OpeningFilm.css'

// Reuse the video started in the document head. Playback never gates the index.
export function OpeningFilm({ loaded, total }) {
  const [player, setPlayer] = useState(() => window.__ORANGEO2_INTRO__)
  const [playing, setPlaying] = useState(false)
  const slot = useRef(null)

  useEffect(() => {
    if (!player) return
    delete window.__ORANGEO2_INTRO__
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const stop = () => setPlayer(null)
    const events = ['pointerdown', 'keydown', 'focusin', 'input', 'wheel', 'touchstart', 'pagehide', 'hashchange']
    for (const type of events) window.addEventListener(type, stop, { capture: true, passive: true })
    document.addEventListener('visibilitychange', stop)
    motion.addEventListener('change', stop)
    slot.current.append(player)
    player.onplaying = () => setPlaying(true)
    player.onended = player.onerror = stop
    if (document.hidden || motion.matches || player.error) stop()
    else player.play().catch(stop)
    return () => {
      for (const type of events) window.removeEventListener(type, stop, true)
      document.removeEventListener('visibilitychange', stop)
      motion.removeEventListener('change', stop)
      player.onplaying = player.onended = player.onerror = null
      player.pause()
      player.remove()
      player.removeAttribute('src')
      player.load()
    }
  }, [player])

  if (!player) return null
  return (
    <div className="ex-intro" data-playing={playing} aria-hidden="true"
      onAnimationEnd={() => setPlayer(null)}>
      <div ref={slot} />
      <div className="ex-intro-caption">
        <span>正在载入论文库</span>
        <span>{Math.floor(100 * loaded / total)}%</span>
      </div>
      <div className="ex-intro-progress" style={{ transform: 'scaleX(' + loaded / total + ')' }} />
    </div>
  )
}
