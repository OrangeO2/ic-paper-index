/**
 * Dakota #0035 — Stats Section (direct re-export from @dakota/0035-stats-section.js)
 * Zero source modifications; sets triggerOnView=false and snappy duration so KPI counts
 * update live on filter changes without getting stuck on initial IntersectionObserver.
 * Uses literal @fontsource family strings because #0035 measures widths on a 2D canvas.
 */
import RawStatsSection from '@dakota/0035-stats-section.js'
import { withFramerDefaults } from 'framer'

export { RawStatsSection }

export const StatsSection = withFramerDefaults(
  RawStatsSection,
  {
    stats: [],
    duration: 0.24,
    separator: true,
    triggerOnView: false,
    font: {
      fontSize: 26,
      fontWeight: 500,
      fontFamily: "'JetBrains Mono Variable', ui-monospace, monospace",
    },
    numberColor: '#111827',
    labelFont: {
      fontSize: 12,
      fontWeight: 400,
      fontFamily: "'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif",
    },
    labelColor: '#6B7280',
    labelTextTransform: 'none',
    itemGap: 4,
    columnGap: 20,
    rowGap: 12,
    minItemWidth: 128,
    divider: true,
    dividerColor: '#E5E7EB',
    paddingTop: 12,
    paddingRight: 16,
    paddingBottom: 12,
    paddingLeft: 16,
    background: 'transparent',
    borderRadius: 0,
  },
  (merged) => ({
    ...merged,
    stats: Array.isArray(merged.stats) ? merged.stats : [],
    duration: Math.max(0.05, Number(merged.duration) || 0.24),
  })
)

StatsSection.__dakotaId = '0035'
StatsSection.__dakotaMode = 'direct-reexport'

export default StatsSection
