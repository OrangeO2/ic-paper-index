/**
 * Dakota #0007 — Dot Grid Background (direct re-export from @dakota/0007-dot-grid-background.js)
 * Zero source modifications; applies pure-white cool-slate defaults and pointer-events: none.
 */
import RawDotGridBackground from '@dakota/0007-dot-grid-background.js'
import { withFramerDefaults } from 'framer'

export { RawDotGridBackground }

export const DotGridBackground = withFramerDefaults(
  RawDotGridBackground,
  {
    dotColor: '#CBD5E1',
    dotSize: 2,
    dotSpacing: 28,
    orbitSpeed: 0.9,
    impactRadius: 96,
    scaleOnHover: 1.5,
    enableRevolve: true,
    width: '100%',
    height: '100%',
    style: { pointerEvents: 'none' },
  },
  (merged, callerProps) => ({
    ...merged,
    style: {
      pointerEvents: 'none',
      ...(merged.style || {}),
      ...(callerProps?.style || {}),
    },
  })
)

DotGridBackground.__dakotaId = '0007'
DotGridBackground.__dakotaMode = 'direct-reexport'

export default DotGridBackground
