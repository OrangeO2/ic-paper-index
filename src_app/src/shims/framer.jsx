import * as React from 'react'

export {
  AnimatePresence,
  LayoutGroup,
  animate,
  motion,
  useInView,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion'

export const ControlType = Object.freeze({
  Array: 'array',
  Boolean: 'boolean',
  Border: 'border',
  BorderRadius: 'borderradius',
  BoxShadow: 'boxshadow',
  Color: 'color',
  ComponentInstance: 'componentinstance',
  Date: 'date',
  Enum: 'enum',
  EventHandler: 'eventhandler',
  File: 'file',
  Font: 'font',
  FusedNumber: 'fusednumber',
  Gap: 'gap',
  Image: 'image',
  Link: 'link',
  Number: 'number',
  Object: 'object',
  Padding: 'padding',
  ResponsiveImage: 'responsiveimage',
  Reveal: 'reveal',
  String: 'string',
  Tracking: 'tracking',
  Transition: 'transition',
})

export const RenderTarget = Object.freeze({
  canvas: 'canvas',
  preview: 'preview',
  export: 'export',
  thumbnail: 'thumbnail',
  current() {
    return 'preview'
  },
  hasRestrictions() {
    return false
  },
})

/**
 * Store property controls on the component itself so default-prop helpers
 * can deterministically reconstruct defaults (safe across React 18 & 19).
 */
export function addPropertyControls(Component, controls) {
  if (Component && (typeof Component === 'function' || typeof Component === 'object') && controls) {
    try {
      Component.__framerControls = controls
    } catch {
      // Frozen object; ignore safely
    }
  }
}

/**
 * Intentionally a no-op to block external fonts.gstatic.com / CDN requests.
 */
export function addFonts() {}

export function useIsStaticRenderer() {
  return false
}

export function useIsOnFramerCanvas() {
  return false
}

export function withCSS(Component) {
  return Component
}

export function FontControls() {
  return null
}

export function Color(input) {
  if (typeof input === 'string') return input
  if (input && typeof input === 'object') {
    const r = Math.round(input.r ?? 0)
    const g = Math.round(input.g ?? 0)
    const b = Math.round(input.b ?? 0)
    const a = input.a ?? 1
    return a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a})`
  }
  return '#000000'
}
Color.toRgbString = (c) => Color(c)
Color.toHexString = (c) => (typeof c === 'string' ? c : '#000000')
Color.alpha = (c, a) => {
  if (typeof c === 'string' && c.startsWith('#') && c.length === 7) {
    const r = parseInt(c.slice(1, 3), 16)
    const g = parseInt(c.slice(3, 5), 16)
    const b = parseInt(c.slice(5, 7), 16)
    return `rgba(${r}, ${g}, ${b}, ${a})`
  }
  return c
}

function isPlainObject(val) {
  if (!val || typeof val !== 'object') return false
  if (Array.isArray(val) || React.isValidElement(val)) return false
  const proto = Object.getPrototypeOf(val)
  return proto === Object.prototype || proto === null
}

/**
 * Recursively extract defaultValue entries from a Framer propertyControls map.
 */
export function extractControlDefaults(controls) {
  const result = {}
  if (!controls || typeof controls !== 'object') return result

  for (const [key, spec] of Object.entries(controls)) {
    if (!spec || typeof spec !== 'object') continue

    if (spec.type === ControlType.Object && spec.controls) {
      const nested = extractControlDefaults(spec.controls)
      if (isPlainObject(spec.defaultValue)) {
        result[key] = deepMergeProps(nested, spec.defaultValue)
      } else if (Object.keys(nested).length > 0) {
        result[key] = nested
      }
      continue
    }

    if (spec.defaultValue !== undefined) {
      if (spec.type === ControlType.Array && Array.isArray(spec.defaultValue)) {
        result[key] = spec.defaultValue.map((item) =>
          isPlainObject(item) ? { ...item } : item
        )
      } else if (isPlainObject(spec.defaultValue)) {
        result[key] = { ...spec.defaultValue }
      } else {
        result[key] = spec.defaultValue
      }
      continue
    }

    if (spec.type === ControlType.Enum && Array.isArray(spec.options) && spec.options.length > 0) {
      result[key] = spec.options[0]
    }
  }
  return result
}

/**
 * Deep-merge plain objects while replacing arrays, primitives, functions, and React elements.
 */
export function deepMergeProps(base, override) {
  const out = isPlainObject(base) ? { ...base } : {}
  if (!isPlainObject(override)) return out
  for (const [key, val] of Object.entries(override)) {
    if (val === undefined) continue
    if (isPlainObject(val) && isPlainObject(out[key])) {
      out[key] = deepMergeProps(out[key], val)
    } else {
      out[key] = val
    }
  }
  return out
}

export function buildFramerProps(Component, overrides = {}) {
  const controlDefaults = extractControlDefaults(Component?.__framerControls)
  const componentDefaults = isPlainObject(Component?.defaultProps) ? Component.defaultProps : {}
  return deepMergeProps(deepMergeProps(controlDefaults, componentDefaults), overrides)
}

/**
 * Wrap a Framer component so its propertyControls/defaultProps and preset defaults
 * are deterministically applied before caller props (safe in React 18 & 19).
 */
export function withFramerDefaults(Component, presetDefaults = {}, transformProps) {
  const baseDefaults = buildFramerProps(Component, presetDefaults)
  function FramerWrapped(props) {
    const merged = deepMergeProps(baseDefaults, props)
    const finalProps = typeof transformProps === 'function' ? transformProps(merged, props) : merged
    return React.createElement(Component, finalProps)
  }
  FramerWrapped.displayName = Component?.displayName || Component?.name || 'FramerComponent'
  FramerWrapped.__framerControls = Component?.__framerControls
  FramerWrapped.__rawComponent = Component
  return FramerWrapped
}
