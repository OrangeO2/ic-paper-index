import React, { startTransition, useLayoutEffect, useRef, useState } from 'react'
import './OpeningFilm.css'

export function OpeningFilm({ loading, loaded, total, onSkip, onPrepare }) {
  const [player, setPlayer] = useState(() => window.__ORANGEO2_INTRO__)
  const slot = useRef(null)

  useLayoutEffect(() => {
    if (!player) return
    delete window.__ORANGEO2_INTRO__
    delete document.documentElement.dataset.opening
    slot.current.append(player)
    return () => {
      player.remove()
      player.removeAttribute('src')
      player.load()
    }
  }, [player])

  useLayoutEffect(() => {
    if (!player || !loading) return
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const stop = () => {
      setPlayer(null)
      onSkip()
    }
    const events = ['keydown', 'wheel', 'touchmove', 'hashchange']
    for (const type of events) window.addEventListener(type, onSkip, { capture: true, passive: true })
    document.addEventListener('visibilitychange', stop)
    motion.addEventListener('change', stop)
    // Only prepare charts behind the film when the wordmark has stopped moving.
    player.onended = () => startTransition(onPrepare)
    player.onerror = stop
    // Paint the first frame before starting the clock. Loading the index never waits for this.
    let frame
    const start = () => {
      player.onloadeddata = player.onsuspend = null
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => player.play().catch(stop))
      })
    }
    if (document.hidden || motion.matches || player.error) stop()
    else if (player.readyState >= player.HAVE_CURRENT_DATA || player.networkState === player.NETWORK_IDLE) start()
    else player.onloadeddata = player.onsuspend = start
    return () => {
      cancelAnimationFrame(frame)
      for (const type of events) window.removeEventListener(type, onSkip, true)
      document.removeEventListener('visibilitychange', stop)
      motion.removeEventListener('change', stop)
      player.onloadeddata = player.onsuspend = player.onended = player.onerror = null
      // Fade the current frame over the interactive page without decoding more video.
      player.pause()
    }
  }, [player, loading, onSkip, onPrepare])

  if (!player) return null
  const progress = loaded / total
  return (
    <button type="button" className="ex-intro" data-leaving={!loading}
      aria-label="跳过动画，进入首页" tabIndex={loading ? 0 : -1}
      onClick={onSkip} onAnimationEnd={() => setPlayer(null)}>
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
