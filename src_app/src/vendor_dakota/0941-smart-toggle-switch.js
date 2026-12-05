/**
 * Dakota #0941 — Smart Toggle Switch (surgical adapter from 0941-smart-toggle-switch.js)
 * Preserves 100% of original motion.div gliding pill measured relative to container padding box
 * and smooth cubic-bezier tween curve.
 * Surgical additions:
 * - Controlled activeIndex (0-based) or controlled value + onChange(value, index, item)
 * - Accepts option objects ({ label, value, count?, title?, disabled? }) or plain strings
 * - Prevents accidental URL reload under file:/// when onChange is wired
 * - Re-measures glide rect on ResizeObserver & document.fonts.ready (never misaligned!)
 * - Pure cool-light monochrome palette (#F1F2F4 track, #FFFFFF glide, #111827 active ink)
 * - F4 var(--font-sans) + keyboard ArrowLeft / ArrowRight navigation
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo } from "react";
import { motion } from "framer-motion";
import { addPropertyControls, ControlType, useIsStaticRenderer } from "framer";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

const DEFAULT_OPTIONS = [
  { label: "全部", value: "ALL" },
  { label: "ISSCC", value: "ISSCC" },
  { label: "CICC", value: "CICC" },
  { label: "JSSC", value: "JSSC" },
];

const DEFAULT_TRACK = {
  color: "#F1F2F4",
  borderColor: "#E5E7EB",
  borderWidth: 1,
  radius: "999px",
  padding: "3px",
  shadow: "none",
};

const DEFAULT_ITEM_SPACING = {
  paddingX: 12,
  paddingY: 5,
  gap: 0,
  radius: "999px",
};

const DEFAULT_GLIDE = {
  color: "#FFFFFF",
  radius: "999px",
  shadow: "0 1px 2px rgba(17, 24, 39, 0.08), 0 1px 1px rgba(17, 24, 39, 0.04)",
  inset: 0,
};

const DEFAULT_TEXT_COLORS = {
  active: "#111827",
  inactive: "#6B7280",
};

const DEFAULT_TRANSITION = {
  type: "tween",
  duration: 0.28,
  ease: [0.65, 0, 0.35, 1],
};

export default function SmartToggleSwitch(props) {
  const {
    options = DEFAULT_OPTIONS,
    defaultActiveIndex = 0,
    activeIndex: controlledIndex,
    value: controlledValue,
    onChange,
    interaction = "click",
    size = "md",
    track: trackProp,
    itemSpacing: spacingProp,
    glide: glideProp,
    textColors: textColorsProp,
    font = {},
    transition = DEFAULT_TRANSITION,
    ariaLabel = "分段切换",
    className,
    style,
  } = props;

  const isStatic = useIsStaticRenderer();

  const list = useMemo(() => {
    if (!Array.isArray(options) || !options.length) return [];
    return options.map((opt) =>
      typeof opt === "string"
        ? { label: opt, value: opt }
        : { ...opt, value: opt.value !== undefined && opt.value !== "" ? opt.value : opt.label }
    );
  }, [options]);

  const track = { ...DEFAULT_TRACK, ...(trackProp || {}) };
  const baseSpacing =
    size === "sm"
      ? { paddingX: 9, paddingY: 3.5, gap: 0, radius: "999px" }
      : size === "xs"
      ? { paddingX: 8, paddingY: 2.5, gap: 0, radius: "999px" }
      : DEFAULT_ITEM_SPACING;
  const itemSpacing = { ...baseSpacing, ...(spacingProp || {}) };
  const glide = { ...DEFAULT_GLIDE, ...(glideProp || {}) };
  const textColors = { ...DEFAULT_TEXT_COLORS, ...(textColorsProp || {}) };

  const resolvedControlled = useMemo(() => {
    if (controlledValue !== undefined) {
      const idx = list.findIndex((it) => it.value === controlledValue || it.label === controlledValue);
      if (idx >= 0) return idx;
    }
    if (typeof controlledIndex === "number" && Number.isFinite(controlledIndex)) {
      return Math.max(0, Math.min(Math.max(list.length - 1, 0), Math.round(controlledIndex)));
    }
    return null;
  }, [controlledValue, controlledIndex, list]);

  const isControlled = resolvedControlled !== null;
  const [innerIndex, setInnerIndex] = useState(
    Math.min(defaultActiveIndex, Math.max(list.length - 1, 0))
  );
  const activeIndex = isControlled ? resolvedControlled : Math.min(innerIndex, Math.max(list.length - 1, 0));

  const [glideRect, setGlideRect] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const containerRef = useRef(null);
  const btnRefs = useRef([]);

  useEffect(() => {
    if (!isControlled) {
      setInnerIndex(Math.min(defaultActiveIndex, Math.max(list.length - 1, 0)));
    }
  }, [defaultActiveIndex, list.length, isControlled]);

  const measureGlide = useCallback(
    (index) => {
      const btn = btnRefs.current[index];
      const container = containerRef.current;
      if (!btn || !container) return;
      const containerRect = container.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      const originX = containerRect.left + container.clientLeft;
      const originY = containerRect.top + container.clientTop;
      const inset = glide?.inset ?? 0;
      const next = {
        x: btnRect.left - originX + inset,
        y: btnRect.top - originY + inset,
        width: Math.max(0, btnRect.width - inset * 2),
        height: Math.max(0, btnRect.height - inset * 2),
      };
      setGlideRect((prev) =>
        Math.abs(prev.x - next.x) < 0.25 &&
        Math.abs(prev.y - next.y) < 0.25 &&
        Math.abs(prev.width - next.width) < 0.25 &&
        Math.abs(prev.height - next.height) < 0.25
          ? prev
          : next
      );
    },
    [glide?.inset]
  );

  useLayoutEffect(() => {
    measureGlide(activeIndex);
  }, [activeIndex, list, itemSpacing.paddingX, itemSpacing.paddingY, itemSpacing.gap, track.padding, measureGlide]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measureGlide(activeIndex));
    ro.observe(el);
    let active = true;
    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (active) measureGlide(activeIndex);
      });
    }
    return () => {
      active = false;
      ro.disconnect();
    };
  }, [activeIndex, measureGlide]);

  const selectIndex = (i, item) => {
    if (!item || item.disabled) return;
    if (!isControlled) setInnerIndex(i);
    if (onChange) {
      onChange(item.value, i, item);
      return;
    }
    if (item.url && typeof window !== "undefined" && window.location?.protocol !== "file:") {
      window.open(item.url, item.newTab ? "_blank" : "_self");
    }
  };

  const handleKeyDown = (e, i) => {
    if (!list.length) return;
    let next = i;
    if (e.key === "ArrowRight") next = (i + 1) % list.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + list.length) % list.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = list.length - 1;
    else return;
    e.preventDefault();
    btnRefs.current[next]?.focus();
    selectIndex(next, list[next]);
  };

  const glideStyle = {
    position: "absolute",
    top: 0,
    left: 0,
    background: glide.color,
    borderRadius: glide.radius,
    boxShadow: glide.shadow,
    zIndex: 0,
    pointerEvents: "none",
  };

  const resolvedFont = {
    fontFamily: FONT_SANS,
    fontSize: size === "xs" ? 11.5 : size === "sm" ? 12 : 12.5,
    fontWeight: 500,
    lineHeight: "1.25",
    ...(font || {}),
  };

  return /*#__PURE__*/_jsxs("div", {
    ref: containerRef,
    role: "tablist",
    "aria-label": ariaLabel,
    className,
    style: {
      position: "relative",
      display: "inline-flex",
      alignItems: "center",
      maxWidth: "100%",
      gap: itemSpacing.gap ?? 0,
      background: track.color,
      border: `${track.borderWidth ?? 0}px solid ${track.borderColor ?? "transparent"}`,
      borderRadius: track.radius,
      padding: track.padding,
      boxShadow: track.shadow,
      boxSizing: "border-box",
      fontFamily: FONT_SANS,
      ...style,
    },
    children: [
      list.length > 0 &&
        glideRect.width > 0 &&
        (isStatic
          ? /*#__PURE__*/_jsx("div", {
              style: {
                ...glideStyle,
                width: glideRect.width,
                height: glideRect.height,
                transform: `translate(${glideRect.x}px, ${glideRect.y}px)`,
              },
            })
          : /*#__PURE__*/_jsx(motion.div, {
              initial: false,
              animate: {
                x: glideRect.x,
                y: glideRect.y,
                width: glideRect.width,
                height: glideRect.height,
              },
              transition,
              style: glideStyle,
            })),
      list.map((item, i) => {
        const isActive = i === activeIndex;
        return /*#__PURE__*/_jsxs(
          "button",
          {
            ref: (el) => {
              btnRefs.current[i] = el;
            },
            type: "button",
            role: "tab",
            title: item.title,
            disabled: Boolean(item.disabled),
            "aria-selected": isActive,
            tabIndex: isActive ? 0 : -1,
            onClick: () => selectIndex(i, item),
            onMouseEnter: () => {
              if (interaction === "hover") selectIndex(i, item);
            },
            onKeyDown: (e) => handleKeyDown(e, i),
            style: {
              position: "relative",
              zIndex: 1,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 4,
              border: "none",
              background: "transparent",
              cursor: item.disabled ? "not-allowed" : "pointer",
              opacity: item.disabled ? 0.45 : 1,
              paddingLeft: itemSpacing.paddingX,
              paddingRight: itemSpacing.paddingX,
              paddingTop: itemSpacing.paddingY,
              paddingBottom: itemSpacing.paddingY,
              borderRadius: itemSpacing.radius,
              whiteSpace: "nowrap",
              margin: 0,
              ...resolvedFont,
              color: isActive ? textColors.active : textColors.inactive,
              transition: isStatic ? "none" : "color 0.22s ease",
              WebkitTapHighlightColor: "transparent",
            },
            children: [
              /*#__PURE__*/_jsx("span", { children: item.label }),
              item.count !== undefined &&
                item.count !== null &&
                /*#__PURE__*/_jsx("span", {
                  style: {
                    fontFamily: FONT_MONO,
                    fontVariantNumeric: "tabular-nums",
                    fontSize: "0.86em",
                    fontWeight: 400,
                    opacity: isActive ? 0.65 : 0.6,
                  },
                  children: item.count,
                }),
            ],
          },
          String(item.value) + "-" + i
        );
      }),
    ],
  });
}

SmartToggleSwitch.displayName = "Smart Toggle Switch";
SmartToggleSwitch.__dakotaId = "0941";
SmartToggleSwitch.__dakotaMode = "surgical-adapter";

addPropertyControls(SmartToggleSwitch, {
  options: { type: ControlType.Array, title: "Options", defaultValue: DEFAULT_OPTIONS },
  defaultActiveIndex: { type: ControlType.Number, title: "Default Active", min: 0, step: 1, defaultValue: 0 },
  interaction: { type: ControlType.Enum, title: "Interaction", options: ["click", "hover"], defaultValue: "click" },
  track: { type: ControlType.Object, title: "Track", defaultValue: DEFAULT_TRACK },
  itemSpacing: { type: ControlType.Object, title: "Item Spacing", defaultValue: DEFAULT_ITEM_SPACING },
  glide: { type: ControlType.Object, title: "Glide", defaultValue: DEFAULT_GLIDE },
  textColors: { type: ControlType.Object, title: "Text Colors", defaultValue: DEFAULT_TEXT_COLORS },
  transition: { type: ControlType.Transition, title: "Transition", defaultValue: DEFAULT_TRANSITION },
});
