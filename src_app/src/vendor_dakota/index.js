/**
 * Unified exports for all 15 user-locked Dakota source components.
 * Excluded by design: #0180, #0519, #0543, #1157.
 */
export { default as DotGridBackground, RawDotGridBackground } from './0007-dot-grid-background.js'
export { default as StatsSection, RawStatsSection } from './0035-stats-section.js'
export { default as MorphingDockNavbar } from './0974-morphing-dock-navbar.js'
export { default as TypewriterSearch } from './2583-typewriter-search.js'
export { default as SmartToggleSwitch } from './0941-smart-toggle-switch.js'
export { default as CMSFilterTabs } from './2782-cms-filter-tabs.js'
export { default as MultiSelectCombobox } from './2266-multiselectcombobox.js'
export { default as AKFaq, PaperRow0373 } from './0373-ak-faq.js'
export { default as DrawerPopup } from './2321-drawer-popup.js'
export { default as CopyField, copyTextToClipboard } from './1821-copy-field.js'
export { default as DownloadPicker } from './1007-download-picker.js'
export { default as RangeNavigator } from './3048-range-navigator.js'
export { default as CommitGrid } from './0693-commit-grid.js'
export { default as BarChartDiagram } from './2861-bar-chart-diagram.js'
export { default as CaseMetricCard } from './1869-casemetriccard.js'

export const DAKOTA_COMPONENT_IDS = Object.freeze([
  '0007',
  '0035',
  '0974',
  '2583',
  '0941',
  '2782',
  '2266',
  '0373',
  '2321',
  '1821',
  '1007',
  '3048',
  '0693',
  '2861',
  '1869',
])

export const EXCLUDED_DAKOTA_IDS = Object.freeze(['0180', '0519', '0543', '1157'])
