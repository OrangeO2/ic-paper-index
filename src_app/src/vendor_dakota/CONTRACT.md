# Dakota Vendor Component Contract (`src/vendor_dakota/`)

Unified entry point: `import { ... } from './vendor_dakota'` (or `./vendor_dakota/index.js`).

All 15 user-locked Dakota components use pure-white `#FFFFFF` / subtle cool-gray `#F7F7F8` surfaces, `#E5E7EB` hairlines, `#111827` monochrome active controls, single engineering accent `#2563EB`, zero external CDN/Google Fonts, and `F4` CSS font variables (`--font-sans`, `--font-serif`, `--font-mono`, with literal `@fontsource` fallbacks built in).

**Excluded by user decision (NOT exported or imported):** `#0180`, `#0519`, `#0543`, `#1157`.

**Required Vite aliases (`vite.config.js`):**
- `'@dakota'`: `'./src/vendor_dakota/upstream'` (used by direct re-exports `#0007` and `#0035`)
- `'framer'`: `path.resolve(__dirname, 'src/shims/framer.jsx')`

---

## Export Summary

| # | Export | File | Mode | Key Role |
|---|---|---|---|---|
| `#0007` | `DotGridBackground` (+ `RawDotGridBackground`) | `0007-dot-grid-background.js` | `direct-reexport` | Subtle fixed/header dot grid backdrop |
| `#0035` | `StatsSection` (+ `RawStatsSection`) | `0035-stats-section.js` | `direct-reexport` | Live reactive numeric KPI row |
| `#0974` | `MorphingDockNavbar` | `0974-morphing-dock-navbar.js` | `surgical-adapter` | Primary 3-view gooey morphing dock navbar |
| `#2583` | `TypewriterSearch` | `2583-typewriter-search.js` | `surgical-adapter` | Main search input w/ animated placeholder hints |
| `#0941` | `SmartToggleSwitch` | `0941-smart-toggle-switch.js` | `surgical-adapter` | Gliding segmented pill switch |
| `#2782` | `CMSFilterTabs` | `2782-cms-filter-tabs.js` | `surgical-adapter` | Monochrome pill filter bar (single or multi-select) |
| `#2266` | `MultiSelectCombobox` | `2266-multiselectcombobox.js` | `surgical-adapter` | Searchable multi-select w/ Backspace chips |
| `#0373` | `PaperRow0373` (+ `AKFaq`) | `0373-ak-faq.js` | `surgical-adapter` | Virtualizer-friendly paper row + inline expand |
| `#2321` | `DrawerPopup` | `2321-drawer-popup.js` | `surgical-adapter` | Minimalist pure-white slide-over detail drawer |
| `#1821` | `CopyField` (+ `copyTextToClipboard`) | `1821-copy-field.js` | `surgical-adapter` | **Unmasked plaintext** DOI copy pill w/ `file:///` fallback |
| `#1007` | `DownloadPicker` | `1007-download-picker.js` | `surgical-adapter` | Split monochrome export picker w/ JS callbacks |
| `#3048` | `RangeNavigator` | `3048-range-navigator.js` | `surgical-adapter` | Light-mode dual-handle year scrubber (`2000–2026`) |
| `#0693` | `CommitGrid` | `0693-commit-grid.js` | `surgical-adapter` | `14 × 27` Topic × Year sequential heatmap matrix |
| `#2861` | `BarChartDiagram` | `2861-bar-chart-diagram.js` | `surgical-adapter` | Rounded bar chart (1–3+ series, vertical/horizontal) |
| `#1869` | `CaseMetricCard` | `1869-casemetriccard.js` | `surgical-adapter` | Insights overview two-column hero metric card |

Metadata exports: `DAKOTA_COMPONENT_IDS` (15 IDs), `EXCLUDED_DAKOTA_IDS` (`['0180','0519','0543','1157']`).

---

## Component Props & Callbacks

### 1. `DotGridBackground` (`#0007`, direct re-export)
- Wraps `@dakota/0007-dot-grid-background.js` via `withFramerDefaults`.
- Defaults: `dotColor="#CBD5E1"`, `dotSize={2}`, `dotSpacing={28}`, `orbitSpeed={0.9}`, `impactRadius={96}`, `scaleOnHover={1.5}`, `enableRevolve={true}`, `style={{ pointerEvents: 'none' }}` (always preserves `pointerEvents: 'none'`).

### 2. `StatsSection` (`#0035`, direct re-export)
- Wraps `@dakota/0035-stats-section.js` via `withFramerDefaults`.
- Defaults: `triggerOnView={false}` (never stuck on `IntersectionObserver`!), `duration={0.24}` (clamped `>= 0.05` to avoid `0/0` NaN), `separator={true}`, literal `JetBrains Mono Variable` / `Inter Variable` font strings (because `#0035` measures column width via Canvas 2D `ctx.measureText`).
- `stats`: `Array<{ value: number, label: string, prefix?: string, suffix?: string, decimals?: number }>`
- Optional layout overrides: `font`, `labelFont`, `numberColor`, `labelColor`, `divider`, `dividerColor`, `minItemWidth`, `columnGap`, `rowGap`, `itemGap`, `paddingTop/Right/Bottom/Left`, `background`, `borderRadius`.

### 3. `MorphingDockNavbar` (`#0974`)
- `items`: `Array<{ id?: string, label: string, icon: LucideName, badge?: number | string, showZeroBadge?: boolean, tooltip?: string }>`
  - Built-in icons include: `Search`, `Chart`, `BookOpen`, `GraduationCap`, `Bookmark`, `FileText`, `Compass`, `Grid`, `Star`, `Home`, `Folder`, `Settings`, `Calendar`, `Globe`, `Plus`.
- `activeId?: string` (matches `item.id`) **or** `activeIndex?: number` (0-based) **or** `activeItem?: number` (legacy 1-based).
- `onSelect?: (idOrIndex, item, index) => void` (`onChange` alias supported). Calls `e.preventDefault()`.
- `theme`: `'Slate'` (default cool `#F1F2F4` shell, `#FFFFFF` bubble, `#111827` ink, `#2563EB` focus) | `'Porcelain'` | `'Ink'` | `'Custom'`.
- `labels`: `'All'` (default crisp compact labels visible under every icon) | `'Hover'` | `'Active'` | `'Off'`.
- `iconSize?: number` (`18`), `expansion?: number` (`6`), `baseRadius?: number` (`19`), `gap?: string` (`'10px'`), `slotWidth?: number` (`58` when `labels='All'`).
- Automatically collapses to a tight single-row grid on narrow viewports (`< fullWidth`, e.g. `390px` phone) with zero horizontal overflow.

### 4. `TypewriterSearch` (`#2583`, `forwardRef`)
- `value?: string` (controlled), `defaultValue?: string`
- `onChange?: (nextVal: string) => void`
- `onSubmit?: (trimmedQuery: string, rawQuery: string) => void`
- `onClear?: () => void` (clears value synchronously while playing the 200ms spin-out `X` SVG animation)
- `ref` or `inputRef`: attaches to underlying `<input>` (for `/` and `Ctrl+K` focus shortcuts)
- `phrases?: string[]` (default `['WPT OR rectifier', '65nm SAR ADC', '"active rectifier" -SRAM', 'TU Delft']`)
- `focusedPlaceholder?: string` (optional hint while focused and empty)
- `rightSlot?: ReactNode` (subtle scope/regex toggles inside right edge of pill; clicks inside do not hijack focus)
- Safe under `file:///`: never triggers `window.location.assign`.
- Styling: `radius={12}`, `borderColor="#E5E7EB"`, `focusBorderColor="#2563EB"`, `background="#FFFFFF"`, `paddingX={14}`, `font`, `ariaLabel`, `className`, `style`.

### 5. `SmartToggleSwitch` (`#0941`)
- `options`: `Array<string | { label: string, value?: string, count?: number | string, title?: string, disabled?: boolean }>`
- `value?: string` **or** `activeIndex?: number` (0-based), `defaultActiveIndex?: number`
- `onChange?: (value: string, index: number, item: object) => void`
- `size?: 'xs' | 'sm' | 'md'` (default `'md'`)
- `interaction?: 'click' | 'hover'`
- `ariaLabel?: string`, `track?`, `glide?`, `itemSpacing?`, `textColors?`, `font?`, `transition?`, `style?`, `className?`.
- Re-measures gliding pill automatically on `ResizeObserver` and `document.fonts.ready`. Keyboard `ArrowLeft`/`ArrowRight`/`Home`/`End`.

### 6. `CMSFilterTabs` (`#2782`)
- `items`: `Array<string | { value: string, label?: string, count?: number | string, title?: string, disabled?: boolean }>` (legacy `alwaysShow: string[]` also supported)
- `selected?: string | null | string[]` (passing an array auto-enables multi-select, or set `multiple={true}`)
- `multiple?: boolean`
- `onToggle?: (value: string | null, nextSelected: string | null | string[], item: object) => void` (`onChange` alias supported)
- `showAll?: boolean` (`true`), `allLabel?: string` (`'全部'`), `allCount?: number | string`
- `overflowMode?: 'wrap' | 'scroll'` (`'wrap'`), `alignment?: 'flex-start' | 'center' | 'flex-end'`
- `animate?: boolean` (`true`; sliding `layoutId` spring runs in single-select mode)
- `syncUrl?: boolean` (`false`; automatically no-op under `file://`).
- Styling: `pillPaddingX={12}`, `pillPaddingY={5}`, `pillGap="6px"`, `pillRadius="999px"`, `fill`, `hoverFill`, `activeFill`, `border`, `activeBorder`, `textColor`, `activeTextColor`, `font`, `style`.

### 7. `MultiSelectCombobox` (`#2266`)
- `items`: `Array<string | { value: string, label?: string, count?: number | string }>` (or comma-separated `string`)
- `selected?: string[]` (controlled), `defaultSelected?: string[] | string`
- `onChange?: (nextSelected: string[]) => void`
- `label?: string`, `placeholder?: string`, `emptyText?: string`, `showClearAll?: boolean` (`true`)
- `maxRendered?: number` (`80` — keeps 1,399 institutions silky at 60fps; displays truncation hint footer)
- `maxHeight?: number` (`256`), `accentColor?: string` (`'#2563EB'`), `borderRadius?: number` (`9`)
- Portaled to `document.body` at `zIndex: 1200` with auto flip-up, horizontal viewport clamping, live scroll/resize tracking, scoped outside-click ID, and `ArrowUp`/`ArrowDown`/`Enter`/`Backspace`/`Escape` keyboard support.

### 8. `PaperRow0373` & `AKFaq` (`#0373`, `forwardRef`)
- `indexLabel?: string | number | null` (e.g. `'01'` or `'128'`, rendered right-aligned in `JetBrains Mono`)
- `titleNode: ReactNode` (rendered in `STIX Two Text Variable`, `fontWeight: 500`)
- `metaLine?: ReactNode` (authors, affiliation, italic venue, year, pages)
- `rightMeta?: ReactNode` (tabular year/pages/type note on right)
- `expanded?: boolean`, `onToggleExpand?: (e) => void` (drives the rotating `22×22` circular `+` → `×` button & `framer-motion` height reveal)
- `onOpenDetail?: (e) => void` (clicking title/body opens `#2321` drawer)
- `bookmarked?: boolean`, `onToggleBookmark?: (e) => void`
- `selected?: boolean`, `onToggleSelect?: (checked: boolean, e) => void`, `showCheckbox?: boolean`
- `onCopyBib?: () => void`, `doiUrl?: string` (used as fallback actions when `expandedContent` is omitted)
- `expandedContent?: ReactNode` (custom inline expanded details block)
- `focused?: boolean` (keyboard `j`/`k` highlight), `density?: 'comfortable' | 'compact'`, `dataIndex?: number`
- Forward `ref` directly into virtualizer `measureElement`.

### 9. `DrawerPopup` (`#2321`)
- `open?: boolean` (`isOpen` alias), `onClose?: () => void`
- `side?: 'right' | 'left' | 'top' | 'bottom'` (default `'right'`; `direction` alias)
- `drawerWidth?: string | number` (default `'min(580px, 92vw)'`)
- `headerSlot?: ReactNode`, `children?: ReactNode`, `footerSlot?: ReactNode` (or `title` + `description` fallback header with close `×` button)
- `closeOnBackdrop?: boolean` (`true`), `closeOnEscape?: boolean` (`true`), `lockScroll?: boolean` (`true`)
- `overlayOpacity?: number` (`0.24`), `backdropBlur?: number` (`3`), `zIndex?: number` (`1000`), `ariaLabel?: string`
- Automatically captures previously focused element on open and restores focus on close.

### 10. `CopyField` (`#1821`) + `copyTextToClipboard(text)`
- **Unmasked plaintext by default!** `masked={false}`, `unmaskedOnly={true}`.
- `value: string` (full verbatim plaintext DOI e.g. `'10.1109/ISSCC49663.2026.11409287'`; non-digits are NEVER stripped unless `digitsOnly={true}`)
- `label?: string` (e.g. `'DOI'`), `href?: string` (optional link on DOI text), `compact?: boolean`
- `copyLabel?: string` (`'复制'`), `toastLabel?: string` / `copiedLabel?: string` (`'已复制'`)
- `onCopy?: (value: string, ok: boolean) => void`
- `accent?: string` (`'#111827'`), `emptyPlaceholder?: string` (`'—'`), `font?`, `appearance?`, `button?`, `style?`.
- Also exports `copyTextToClipboard(text: string): Promise<boolean>` for BibTeX / IEEE citation copy buttons under `file:///`.

### 11. `DownloadPicker` (`#1007`)
- `trigger?: 'split' | 'single'` (`'split'`), `label?: string` (`'Export CSV'`), `icon?: boolean` (`true`)
- `onPrimaryClick?: () => void | Promise<void>` (main left half of split button)
- `items: Array<{ id?: string, label: string, info?: string, badge?: string, lineAbove?: boolean, disabled?: boolean, onSelect?: (item, index) => void | Promise<void> }>`
- `onSelect?: (item, index) => void | Promise<void>` (optional fallback handler)
- `disabled?: boolean`, `button?`, `menu?` (`align: 'right' | 'left'`, `direction: 'down' | 'up'`, `minWidth: 220`, `infoLayout: 'right' | 'inline'`, `zIndex: 900`), `badge?`, `style?`.

### 12. `RangeNavigator` (`#3048`, light-mode)
- `years?: number[]` (default `2000..2026`)
- `series: number[]` (counts aligned 1:1 with `years`)
- `venueBreakdown?: Array<{ year?: number, isscc?: number, cicc?: number, jssc?: number, note?: string }> | Record<number, object>`
- `range?: [number, number]` (controlled `[startYear, endYear]`), `defaultRange?: [number, number]`
- `onChange?: (nextRange: [number, number]) => void` (live during drag/keyboard)
- `onCommit?: (nextRange: [number, number]) => void` (on pointerup/keyboard/dblclick reset)
- `onPointClick?: (year: number, value: number, breakdown: object | null) => void`
- `minSpan?: number` (`0`, allows single-year `[y, y]` safely with zero `NaN` SVG attrs)
- `showCicc2016Marker?: boolean` (`true`), `cicc2016Note?: string` (`'CICC 2016 未举办 (0)'`)
- `title?: string`, `subtitle?: string`, `unit?: string` (`'篇'`), `compact?: boolean`, `framed?: boolean`, `height?: number`, `navHeight?: number`, `accent?: string` (`'#2563EB'`), `showAxis?: boolean`, `showCrosshair?: boolean`, `showResetButton?: boolean`.

### 13. `CommitGrid` (`#0693`, Topic × Year Heatmap)
- `rows: Array<{ id: string, label: string, shortLabel?: string, total?: number, values: number[], shares?: number[] }>`
- `years?: number[]` (default `2000..2026`)
- `mode?: 'count' | 'share'` (default `'count'`; computes column share % automatically if `shares` omitted)
- `activeTopic?: string | string[] | null`, `activeYear?: number | null`, `activeCell?: { topic: string, year: number } | null`
- `onSelectCell?: (topicId: string, year: number, meta: { count, share, label, rowTotal }) => void`
- `onSelectRow?: (topicId: string, row: object) => void`
- `onSelectCol?: (year: number, colTotal: number) => void`
- `baseColor?: string` (`'#2563EB'`, uses refined 6-stop cool-slate/soft-blue ramp), `colorRamp?: string[]`
- `cellSize?: number` (`18`), `gap?: number` (`3`), `cornerRadius?: number` (`3`), `labelWidth?: number` (`148`), `showRowTotals?: boolean` (`true`), `showLegend?: boolean` (`true`), `highlightYear?: number` (`2016`), `highlightNote?: string`.

### 14. `BarChartDiagram` (`#2861`)
- `data: Array<Record<string, any>> | string` (array or JSON string; optional `item.fullLabel` & `item.note` shown in tooltip)
- `series?: Array<{ key: string, label: string, color: string }>` (1, 2, or 3+ series, e.g. `ISSCC` `#18181B`, `CICC` `#71717A`, `JSSC` `#2563EB`)
- `labelKey?: string` (`'label'`)
- `orientation?: 'vertical' | 'horizontal'` (`'vertical'`)
- `mode?: 'grouped' | 'stacked'` (`'grouped'`, vertical multi-series)
- `onBarClick?: (item: object, seriesKey: string, index: number) => void`
- `activeKey?: string | string[] | null`, `activeLabel?: string | string[] | null`
- `height?: number` (`240`), `rowHeight?: number` (`28`, horizontal), `labelWidth?: number` (`148`, horizontal), `barRadius?: number` (`3`), `barGap?: number` (`2`), `borderless?: boolean` (`false`), `showGrid`, `showXAxis`, `showYAxis`, `showTooltip`, `showLegend`, `showValues`, `title`, `subtitle`, `unit` (`'篇'`), `emptyText`, `valueFormatter`, `xAxisFormatter`, `animateOnLoad`.

### 15. `CaseMetricCard` (`#1869`)
- Layout: full-width header row (`title` + `description` left, optional `ctaText`/`onAction` button right-aligned) rendered **above** the 2-column `.caseMetricLayout` grid (`1.15fr 1fr`, `1fr` below `640px`, `align-items: stretch`). Both inner `#F7F7F8` panels (`[data-case-panel="left"]` and `[data-case-panel="right"]`) share exact matching top/bottom Y (`0 px` delta), `padding`, `border-radius`, and `1px solid #ECEEEF` border.
- `leftSlot?: ReactNode` (renders inside the `#F7F7F8` left panel, replacing the demo placeholder)
- `metricValue?: number | string` (alias for `mainMetric`), `metricLabel?: string` (default `'全部论文'`)
- `progressValue?: number` (`0..100`), `progressLabel?: string`, `showProgressBar?: boolean`
- `stats?: Array<{ label: string, value: string | number, raw?: boolean }>` (pure numeric metrics animate smoothly; institution names / year spans stay verbatim)
- `category?: string` (`''`, omitted when empty), `categoryStyle?: 'label' | 'pill' | 'hidden'`, `title?: string`, `description?: string`, `resultBadge?: string` / `metricEyebrow?: string` (default `''`, omitted when empty)
- `ctaText?: string`, `onAction?: () => void`, `showCTA?: boolean`
- `preset?: 'mono' | 'tech'`, `size?: 'compact' | 'default' | 'large'`, `panelWidth?: 'balanced' | 'contentFirst' | 'metricFirst'`, `imageSide?: 'left' | 'right'`, `hover?: 'none' | 'subtle'`, `accentColor`, `progressColor`, `countUpMetrics?: boolean` (`true`), `entranceReveal?: boolean` (`false`).

---

## Framer Shim (`src/shims/framer.jsx`)
Exports: `addPropertyControls`, `ControlType`, `RenderTarget`, `useIsStaticRenderer`, `useIsOnFramerCanvas`, `addFonts` (no-op blocking external font fetches), `withCSS`, `FontControls`, `Color`, `extractControlDefaults`, `deepMergeProps`, `buildFramerProps`, `withFramerDefaults`, plus `framer-motion` runtime re-exports (`motion`, `AnimatePresence`, `LayoutGroup`, `animate`, `useMotionValue`, `useTransform`, `useSpring`, `useScroll`, `useMotionTemplate`, `useInView`, `useReducedMotion`).
