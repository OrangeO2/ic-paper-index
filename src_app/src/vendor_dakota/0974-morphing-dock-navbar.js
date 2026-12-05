/**
 * Dakota #0974 — Morphing Dock Navbar (surgical adapter from 0974-morphing-dock-navbar.js)
 * Preserves 100% of original SVG gooey filter (feGaussianBlur + feColorMatrix + feComposite),
 * Bubble expanding circles, sliding reverse-masked active icon tile, spring physics, and Lucide SVGs.
 * Surgical additions:
 * - Controlled activeIndex (0-based) / activeId + onSelect(id, item, index) callback
 * - Pure cool-light "Slate" default palette for #FFFFFF canvas (keeps original Porcelain/Ink)
 * - Optional per-item badge count chip (e.g. 297 on Tutorial, saved count on Bookmarks)
 * - Default visible compact labels ("All") with clean F4 var(--font-sans) & single-line slot width
 * - Compact mobile row sizing (keeps tabs aligned cleanly in a single row without horizontal overflow)
 * - Extra Lucide BookOpen & GraduationCap paths for academic Tutorial navigation
 */
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import * as React from "react";
import { addPropertyControls, ControlType, useIsStaticRenderer } from "framer";
import { motion, animate, useMotionValue, useTransform, useReducedMotion } from "framer-motion";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

const defaults = [
  { id: "explore", label: "论文", icon: "Search", link: "", newTab: false },
  { id: "insights", label: "统计", icon: "Chart", link: "", newTab: false },
  { id: "saved", label: "收藏", icon: "Bookmark", link: "", newTab: false },
];

const palettes = {
  Slate: {
    shell: "#F1F2F4",
    active: "#FFFFFF",
    ink: "#111827",
    muted: "#6B7280",
    focus: "#2563EB",
    activeInk: "#111827",
  },
  Porcelain: {
    shell: "#E9EBE8",
    active: "#FFFFFF",
    ink: "#252923",
    muted: "#636B60",
    focus: "#3E6245",
    activeInk: "#252923",
  },
  Ink: {
    shell: "#343A35",
    active: "#E4ECDD",
    ink: "#F0F3ED",
    muted: "#B9C2B4",
    focus: "#A5CEA8",
    activeInk: "#252923",
  },
};

/** Apply these attributes to the outer SVG, plus aria-hidden/focusable as appropriate. */
const lucideSvgDefaults = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};

/** Existing MorphingDockNavbar names are retained so saved selections migrate without remapping. */
const lucideIcons = {
  Home: [["path", { d: "M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" }], ["path", { d: "M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" }]],
  Grid: [["rect", { width: "7", height: "7", x: "3", y: "3", rx: "1" }], ["rect", { width: "7", height: "7", x: "14", y: "3", rx: "1" }], ["rect", { width: "7", height: "7", x: "14", y: "14", rx: "1" }], ["rect", { width: "7", height: "7", x: "3", y: "14", rx: "1" }]],
  Person: [["circle", { cx: "12", cy: "8", r: "5" }], ["path", { d: "M20 21a8 8 0 0 0-16 0" }]],
  Mail: [["path", { d: "m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7" }], ["rect", { x: "2", y: "4", width: "20", height: "16", rx: "2" }]],
  Briefcase: [["path", { d: "M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16" }], ["rect", { width: "20", height: "14", x: "2", y: "6", rx: "2" }]],
  Folder: [["path", { d: "M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" }]],
  Star: [["path", { d: "M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z" }]],
  Heart: [["path", { d: "M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5" }]],
  Search: [["path", { d: "m21 21-4.34-4.34" }], ["circle", { cx: "11", cy: "11", r: "8" }]],
  Settings: [["path", { d: "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915" }], ["circle", { cx: "12", cy: "12", r: "3" }]],
  Bell: [["path", { d: "M10.268 21a2 2 0 0 0 3.464 0" }], ["path", { d: "M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326" }]],
  Calendar: [["path", { d: "M8 2v3" }], ["path", { d: "M16 2v3" }], ["rect", { x: "3", y: "3", width: "18", height: "18", rx: "2" }], ["path", { d: "M3 9h18" }]],
  Compass: [["circle", { cx: "12", cy: "12", r: "10" }], ["path", { d: "m16.24 7.76-1.804 5.411a2 2 0 0 1-1.265 1.265L7.76 16.24l1.804-5.411a2 2 0 0 1 1.265-1.265z" }]],
  Bookmark: [["path", { d: "M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z" }]],
  ShoppingBag: [["path", { d: "M16 10a4 4 0 0 1-8 0" }], ["path", { d: "M3.103 6.034h17.794" }], ["path", { d: "M3.4 5.467a2 2 0 0 0-.4 1.2V20a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.667a2 2 0 0 0-.4-1.2l-2-2.667A2 2 0 0 0 17 2H7a2 2 0 0 0-1.6.8z" }]],
  Chart: [["path", { d: "M3 3v16a2 2 0 0 0 2 2h16" }], ["path", { d: "M18 17V9" }], ["path", { d: "M13 17V5" }], ["path", { d: "M8 17v-3" }]],
  Globe: [["circle", { cx: "12", cy: "12", r: "10" }], ["path", { d: "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" }], ["path", { d: "M2 12h20" }]],
  Camera: [["path", { d: "M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z" }], ["circle", { cx: "12", cy: "13", r: "3" }]],
  Music: [["path", { d: "M9 18V5l12-2v13" }], ["circle", { cx: "6", cy: "18", r: "3" }], ["circle", { cx: "18", cy: "16", r: "3" }]],
  FileText: [["path", { d: "M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z" }], ["path", { d: "M14 2v5a1 1 0 0 0 1 1h5" }], ["path", { d: "M10 9H8" }], ["path", { d: "M16 13H8" }], ["path", { d: "M16 17H8" }]],
  MessageCircle: [["path", { d: "M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719" }]],
  Plus: [["path", { d: "M5 12h14" }], ["path", { d: "M12 5v14" }]],
  BookOpen: [["path", { d: "M12 7v14" }], ["path", { d: "M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z" }]],
  GraduationCap: [["path", { d: "M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0z" }], ["path", { d: "M22 10v6" }], ["path", { d: "M6 12.5V16a6 3 0 0 0 12 0v-3.5" }]],
};

const lucideIconNames = Object.keys(lucideIcons);

function Glyph({ item, size, stroke }) {
  const upload = item.source === "Upload" || item.icon === "Custom";
  const iconSize = Math.min(32, size * Math.max(0.5, Math.min(1.5, item.iconScale ?? 1)));
  if (upload && item.image?.src) {
    if (item.imageStyle === "Monochrome")
      return /*#__PURE__*/_jsx("span", {
        "aria-hidden": "true",
        style: {
          width: iconSize,
          height: iconSize,
          display: "block",
          background: "currentColor",
          maskImage: `url(${JSON.stringify(item.image.src)})`,
          WebkitMaskImage: `url(${JSON.stringify(item.image.src)})`,
          maskSize: "contain",
          WebkitMaskSize: "contain",
          maskRepeat: "no-repeat",
          WebkitMaskRepeat: "no-repeat",
          maskPosition: "center",
          WebkitMaskPosition: "center",
        },
      });
    return /*#__PURE__*/_jsx("img", {
      src: item.image.src,
      alt: "",
      draggable: false,
      style: { width: iconSize, height: iconSize, objectFit: "contain", display: "block" },
    });
  }
  return /*#__PURE__*/_jsx("svg", {
    "aria-hidden": "true",
    focusable: "false",
    width: iconSize,
    height: iconSize,
    ...lucideSvgDefaults,
    strokeWidth: stroke,
    children: (lucideIcons[item.icon] || lucideIcons.Grid).map(([tag, attributes], i) =>
      /*#__PURE__*/React.createElement(tag, { ...attributes, key: i })
    ),
  });
}

function Bubble({ index, position, center, centerY, baseRadius, expansion, quiet, staticIndex }) {
  const radiusAt = (p) =>
    quiet ? baseRadius + 2 : baseRadius + expansion * Math.pow(Math.max(0, 1 - Math.abs(p - index)), 1.1);
  const radius = useTransform(position, radiusAt);
  return /*#__PURE__*/_jsx(motion.circle, {
    cx: center,
    cy: centerY,
    r: staticIndex === undefined ? radius : radiusAt(staticIndex),
  });
}

function IconContent({ item, index, position, color, quiet, size, stroke, staticIndex }) {
  const scaleAt = (p) => (quiet ? 1 : 0.94 + 0.12 * Math.max(0, 1 - Math.abs(p - index)));
  const scale = useTransform(position, scaleAt);
  return /*#__PURE__*/_jsx(motion.span, {
    style: {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      scale: staticIndex === undefined ? scale : scaleAt(staticIndex),
      color,
      pointerEvents: "none",
    },
    children: /*#__PURE__*/_jsx(Glyph, { item, size, stroke }),
  });
}

function formatBadge(badge, showZeroBadge) {
  if (badge === null || badge === undefined || badge === "") return null;
  if (typeof badge === "number") {
    if (badge === 0 && !showZeroBadge) return null;
    return badge > 999 ? "999+" : String(badge);
  }
  return String(badge);
}

/**
 * @framerIntrinsicWidth 216
 * @framerIntrinsicHeight 68
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 * @framerDisableUnlink
 */
export default function MorphingDockNavbar(props) {
  const {
    items = defaults,
    activeItem = 1,
    activeIndex,
    activeId,
    onSelect,
    onChange,
    theme = "Slate",
    colors = palettes.Slate,
    expansion = 6,
    baseRadius = 19,
    gap = "10px",
    slotWidth,
    labels = "All",
    font = {},
    padding = "0px",
    cornerRadius = "14px",
    iconSize = 18,
    iconStroke = 1.85,
    transition = { type: "spring", stiffness: 420, damping: 34, mass: 0.7 },
    ariaLabel = "主导航",
    style,
  } = props;

  const list = items.length ? items.slice(0, 6) : defaults;

  // Resolve controlled active index: activeId > activeIndex (0-based) > activeItem (1-based)
  const resolvedControlled = React.useMemo(() => {
    if (activeId !== undefined && activeId !== null) {
      const idx = list.findIndex((it, i) => (it.id ?? String(i)) === String(activeId));
      if (idx >= 0) return idx;
    }
    if (typeof activeIndex === "number" && Number.isFinite(activeIndex)) {
      return Math.max(0, Math.min(list.length - 1, Math.round(activeIndex)));
    }
    return null;
  }, [activeId, activeIndex, list]);

  const isControlled = resolvedControlled !== null;
  const safeActive = isControlled
    ? resolvedControlled
    : Math.max(0, Math.min(list.length - 1, activeItem - 1));

  const [selected, setSelected] = React.useState(safeActive);
  const [hovered, setHovered] = React.useState(null);
  const [focused, setFocused] = React.useState(null);
  const [touch, setTouch] = React.useState(false);
  const [available, setAvailable] = React.useState(1e4);
  const [labelWidth, setLabelWidth] = React.useState(60);

  const root = React.useRef(null);
  const labelRef = React.useRef(null);
  const controls = React.useRef([]);
  const unique = React.useId().replace(/:/g, "");
  const isStatic = useIsStaticRenderer();
  const reduce = !!useReducedMotion();
  const quiet = reduce || touch;

  const position = useMotionValue(safeActive);
  const gapPx = Math.max(0, Math.min(20, parseFloat(String(gap)) || 0));
  const labelsOff = labels === "Off";
  const baseSlot = typeof slotWidth === "number" ? slotWidth : labels === "All" ? 58 : 46;
  const slot = baseSlot + gapPx;
  const fullWidth = slot * list.length + 12;
  const compact = available < fullWidth - 1;
  const columns = compact
    ? Math.min(list.length, Math.max(2, Math.floor((available + 6) / 68)))
    : list.length;

  const selectedSafe = isStatic || isControlled ? safeActive : Math.min(selected, list.length - 1);
  const current = isStatic ? safeActive : Math.min(hovered ?? focused ?? selectedSafe, list.length - 1);
  const palette = theme === "Custom" ? { ...palettes.Slate, ...colors } : palettes[theme] || palettes.Slate;
  const activeInk = palette.activeInk;

  const showAll = !labelsOff && (labels === "All" || touch || compact);
  const showSingle =
    !labelsOff && !showAll && (labels === "Active" || (!isStatic && (focused !== null || hovered !== null)));

  const centerX = 6 + slot * (current + 0.5);
  const x = useTransform(position, (p) => 6 + slot * (p + 0.5));
  const rowHeight = Math.max(48, (baseRadius + expansion + 3) * 2);
  const centerY = rowHeight / 2;
  const tileSize = quiet ? (baseRadius - 2) * 2 : (baseRadius - 3 + expansion) * 2;
  const tileX = useTransform(position, (p) => 6 + slot * (p + 0.5) - tileSize / 2);
  const reverseTileX = useTransform(tileX, (value) => -value);

  React.useEffect(() => {
    setSelected(safeActive);
  }, [safeActive]);

  React.useEffect(() => {
    const playback = animate(position, current, quiet || isStatic ? { duration: 0 } : transition);
    return () => playback.stop();
  }, [current, position, quiet, isStatic, transition]);

  React.useEffect(() => {
    const label = labelRef.current;
    if (!label) return;
    const measure = () => setLabelWidth(label.offsetWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(label);
    return () => observer.disconnect();
  }, [current, fullWidth, showAll, labels, font]);

  React.useEffect(() => {
    const query = window.matchMedia("(hover: none), (pointer: coarse)");
    const update = () => setTouch(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  React.useEffect(() => {
    const el = root.current;
    if (!el) return;
    const resize = () => {
      const computed = getComputedStyle(el);
      const width =
        el.clientWidth - parseFloat(computed.paddingLeft || "0") - parseFloat(computed.paddingRight || "0");
      if (width > 0) {
        setAvailable((previous) => (Math.abs(previous - width) > 0.5 ? width : previous));
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  function keyDown(event, index) {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % list.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + list.length) % list.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = list.length - 1;
    else if (event.key === "Escape") {
      setHovered(null);
      return;
    } else return;
    event.preventDefault();
    controls.current[next]?.focus();
  }

  const fireSelect = onSelect || onChange;
  const labelX = Math.max(0, Math.min(fullWidth - labelWidth, centerX - labelWidth / 2));
  const textStyle = {
    fontFamily: FONT_SANS,
    fontSize: 11,
    fontWeight: 500,
    letterSpacing: "-0.01em",
    lineHeight: "1.25em",
    ...font,
  };

  return /*#__PURE__*/_jsxs("div", {
    ref: root,
    className: `morph-dock-${unique}`,
    style: {
      position: "relative",
      display: "flex",
      justifyContent: "center",
      alignItems: "center",
      boxSizing: "border-box",
      padding,
      maxWidth: "100%",
      overflow: "visible",
      ...style,
    },
    children: [
      /*#__PURE__*/_jsx("style", {
        children: `
          .morph-dock-${unique} a, .morph-dock-${unique} button { -webkit-tap-highlight-color: transparent; }
          .morph-dock-${unique} .morph-link:focus-visible { outline: 2px solid var(--dock-focus); outline-offset: -2px; border-radius: 14px; box-shadow: 0 0 0 1px ${palette.active}; }
          @media (forced-colors: active) { .morph-dock-${unique} .morph-link { border: 1px solid ButtonText !important; color: ButtonText !important; } }
        `,
      }),
      /*#__PURE__*/_jsxs("nav", {
        "aria-label": ariaLabel,
        onPointerLeave: () => setHovered(null),
        onBlur: (e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setFocused(null);
        },
        style: {
          position: "relative",
          width: compact ? "100%" : fullWidth,
          flexShrink: 0,
          maxWidth: "100%",
        },
        children: [
          !compact &&
            /*#__PURE__*/_jsxs(_Fragment, {
              children: [
                /*#__PURE__*/_jsxs("svg", {
                  "aria-hidden": "true",
                  focusable: "false",
                  width: fullWidth,
                  height: rowHeight,
                  viewBox: `0 0 ${fullWidth} ${rowHeight}`,
                  style: {
                    position: "absolute",
                    left: 0,
                    top: 0,
                    overflow: "visible",
                    pointerEvents: "none",
                  },
                  children: [
                    /*#__PURE__*/_jsx("defs", {
                      children: /*#__PURE__*/_jsxs("filter", {
                        id: `goo-${unique}`,
                        x: "-20%",
                        y: "-50%",
                        width: "140%",
                        height: "200%",
                        colorInterpolationFilters: "sRGB",
                        children: [
                          /*#__PURE__*/_jsx("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "7.5", result: "blur" }),
                          /*#__PURE__*/_jsx("feColorMatrix", {
                            in: "blur",
                            mode: "matrix",
                            values: "1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9",
                            result: "goo",
                          }),
                          /*#__PURE__*/_jsx("feComposite", { in: "SourceGraphic", in2: "goo", operator: "atop" }),
                        ],
                      }),
                    }),
                    /*#__PURE__*/_jsxs("g", {
                      fill: palette.shell,
                      filter: `url(#goo-${unique})`,
                      children: [
                        list.length > 1 &&
                          /*#__PURE__*/_jsx("rect", {
                            x: 6 + slot / 2,
                            y: centerY - 6,
                            width: slot * (list.length - 1),
                            height: "12",
                            rx: "6",
                          }),
                        list.map((_, i) =>
                          /*#__PURE__*/_jsx(
                            Bubble,
                            {
                              index: i,
                              position,
                              center: 6 + slot * (i + 0.5),
                              centerY,
                              baseRadius,
                              expansion,
                              quiet,
                              staticIndex: isStatic ? current : undefined,
                            },
                            i
                          )
                        ),
                        /*#__PURE__*/_jsx(motion.circle, {
                          cx: isStatic ? centerX : x,
                          cy: centerY,
                          r: quiet ? baseRadius + 2 : baseRadius + expansion,
                        }),
                      ],
                    }),
                  ],
                }),
                /*#__PURE__*/_jsx(motion.div, {
                  "aria-hidden": "true",
                  style: {
                    position: "absolute",
                    left: 0,
                    top: centerY - tileSize / 2,
                    width: tileSize,
                    height: tileSize,
                    x: isStatic ? centerX - tileSize / 2 : tileX,
                    borderRadius: "50%",
                    background: palette.active,
                    boxShadow: "0 1px 3px rgba(17, 24, 39, 0.09), 0 0 0 1px rgba(17, 24, 39, 0.05)",
                    pointerEvents: "none",
                    zIndex: 2,
                    overflow: "hidden",
                  },
                  children: /*#__PURE__*/_jsx(motion.div, {
                    style: {
                      position: "absolute",
                      left: 0,
                      top: -(centerY - tileSize / 2),
                      width: fullWidth,
                      height: rowHeight,
                      x: isStatic ? -(centerX - tileSize / 2) : reverseTileX,
                      display: "grid",
                      gridTemplateColumns: `repeat(${list.length}, minmax(0, 1fr))`,
                      padding: "0 6px",
                      boxSizing: "border-box",
                    },
                    children: list.map((item, i) =>
                      /*#__PURE__*/_jsx(
                        "div",
                        {
                          style: { display: "flex", alignItems: "center", justifyContent: "center" },
                          children: /*#__PURE__*/_jsx(IconContent, {
                            item,
                            index: i,
                            position,
                            color: activeInk,
                            quiet,
                            size: iconSize,
                            stroke: iconStroke,
                            staticIndex: isStatic ? current : undefined,
                          }),
                        },
                        i
                      )
                    ),
                  }),
                }),
              ],
            }),
          /*#__PURE__*/_jsx("div", {
            style: {
              position: "relative",
              display: "grid",
              gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
              padding: compact ? 0 : "0 6px",
              gap: compact ? "6px" : 0,
              minHeight: compact ? undefined : rowHeight,
            },
            children: list.map((item, i) => {
              const isSelected = i === selectedSafe;
              const useLink = Boolean(item.link) && !fireSelect;
              const Tag = useLink ? "a" : "button";
              const linkProps = useLink
                ? {
                    href: item.link,
                    target: item.newTab ? "_blank" : undefined,
                    rel: item.newTab ? "noopener noreferrer" : undefined,
                  }
                : { type: "button", "aria-pressed": isSelected, "aria-current": isSelected ? "page" : undefined };
              const badgeText = formatBadge(item.badge, item.showZeroBadge);

              return /*#__PURE__*/_jsxs(
                Tag,
                {
                  ...linkProps,
                  ref: (el) => {
                    controls.current[i] = el;
                  },
                  className: "morph-link",
                  "data-dock-id": item.id ?? String(i),
                  title: item.tooltip || item.label,
                  "aria-label": badgeText ? `${item.label} (${badgeText})` : item.label || `Page ${i + 1}`,
                  onPointerEnter: (e) => {
                    if (e.pointerType !== "touch") setHovered(i);
                  },
                  onFocus: () => {
                    setHovered(null);
                    setFocused(i);
                  },
                  onKeyDown: (e) => keyDown(e, i),
                  onClick: (e) => {
                    if (fireSelect) {
                      e.preventDefault();
                      if (!isControlled) setSelected(i);
                      fireSelect(item.id ?? i, item, i);
                      return;
                    }
                    if (!item.newTab && !e.metaKey && !e.ctrlKey) setSelected(i);
                  },
                  style: {
                    "--dock-focus": compact && isSelected ? activeInk : palette.focus,
                    position: "relative",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    minWidth: 0,
                    minHeight: 40,
                    height: showAll || compact ? "auto" : rowHeight,
                    padding: compact ? "7px 4px 6px" : showAll ? "0 0 2px" : 0,
                    border: compact ? `1px solid ${isSelected ? "#D1D5DB" : "transparent"}` : "none",
                    background: compact ? (isSelected ? palette.active : palette.shell) : "transparent",
                    boxShadow: compact && isSelected ? "0 1px 2px rgba(17,24,39,0.06)" : "none",
                    borderRadius: compact ? cornerRadius : 0,
                    cursor: "pointer",
                    color: palette.ink,
                    textDecoration: "none",
                    userSelect: "none",
                    touchAction: "manipulation",
                    boxSizing: "border-box",
                  },
                  children: [
                    /*#__PURE__*/_jsxs("span", {
                      style: {
                        position: "relative",
                        height: compact ? 24 : rowHeight,
                        width: "100%",
                        flexShrink: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      },
                      children: [
                        /*#__PURE__*/_jsx(IconContent, {
                          item,
                          index: i,
                          position,
                          color: compact && isSelected ? activeInk : palette.muted,
                          quiet: quiet || compact,
                          size: compact ? Math.max(15, iconSize - 2) : iconSize,
                          stroke: iconStroke,
                          staticIndex: isStatic ? current : undefined,
                        }),
                        badgeText &&
                          /*#__PURE__*/_jsx("span", {
                            "aria-hidden": "true",
                            style: {
                              position: "absolute",
                              top: compact ? -4 : 3,
                              right: compact ? "calc(50% - 22px)" : 2,
                              zIndex: 3,
                              minWidth: 16,
                              height: 15,
                              padding: "0 4px",
                              borderRadius: 999,
                              background: isSelected ? "#111827" : "#FFFFFF",
                              color: isSelected ? "#FFFFFF" : "#4B5563",
                              border: `1px solid ${isSelected ? "#111827" : "#D1D5DB"}`,
                              fontFamily: FONT_MONO,
                              fontVariantNumeric: "tabular-nums",
                              fontSize: 9.5,
                              fontWeight: 500,
                              lineHeight: "13px",
                              textAlign: "center",
                              pointerEvents: "none",
                              boxSizing: "border-box",
                            },
                            children: badgeText,
                          }),
                      ],
                    }),
                    showAll &&
                      /*#__PURE__*/_jsx("span", {
                        "aria-hidden": "true",
                        style: {
                          ...textStyle,
                          marginTop: compact ? 3 : 2,
                          padding: "0 2px",
                          color: isSelected ? palette.ink : palette.muted,
                          fontWeight: isSelected ? 500 : 400,
                          maxWidth: "100%",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          textAlign: "center",
                          transition: isStatic ? "none" : "color 0.2s ease",
                        },
                        children: item.label,
                      }),
                  ],
                },
                item.id ?? i
              );
            }),
          }),
          !labelsOff &&
            !showAll &&
            /*#__PURE__*/_jsx("div", {
              "aria-hidden": "true",
              style: {
                position: labels === "Hover" ? "absolute" : "relative",
                top: labels === "Hover" ? "100%" : undefined,
                left: 0,
                width: "100%",
                paddingTop: 4,
                pointerEvents: "none",
                zIndex: 20,
              },
              children: /*#__PURE__*/_jsx(motion.div, {
                initial: false,
                animate: isStatic ? undefined : { opacity: showSingle ? 1 : 0, x: labelX, y: showSingle ? 0 : -3 },
                transition: quiet || isStatic ? { duration: 0 } : transition,
                style: {
                  position: "relative",
                  top: 0,
                  left: 0,
                  width: "max-content",
                  maxWidth: fullWidth,
                  ...(isStatic ? { x: labelX, opacity: showSingle ? 1 : 0, y: showSingle ? 0 : -3 } : {}),
                },
                children: /*#__PURE__*/_jsx("span", {
                  ref: labelRef,
                  style: {
                    ...textStyle,
                    display: "inline-block",
                    boxSizing: "border-box",
                    maxWidth: fullWidth,
                    padding: "3px 9px",
                    borderRadius: 999,
                    background: "#FFFFFF",
                    border: "1px solid #E5E7EB",
                    boxShadow: "0 2px 8px rgba(17, 24, 39, 0.08)",
                    color: palette.ink,
                    textAlign: "center",
                    whiteSpace: "nowrap",
                  },
                  children: list[current]?.label,
                }),
              }),
            }),
        ],
      }),
    ],
  });
}

MorphingDockNavbar.displayName = "Morphing Dock Navbar";
MorphingDockNavbar.__dakotaId = "0974";
MorphingDockNavbar.__dakotaMode = "surgical-adapter";

addPropertyControls(MorphingDockNavbar, {
  items: {
    type: ControlType.Array,
    title: "Items",
    maxCount: 6,
    defaultValue: defaults,
    control: {
      type: ControlType.Object,
      controls: {
        label: { type: ControlType.String, title: "Label", defaultValue: "Page" },
        icon: { type: ControlType.Enum, title: "Lucide Icon", options: [...lucideIconNames], defaultValue: "Grid" },
        link: { type: ControlType.Link, title: "Link", defaultValue: "" },
        newTab: { type: ControlType.Boolean, title: "New Tab", defaultValue: false },
      },
    },
  },
  activeItem: { type: ControlType.Number, title: "Active Item", defaultValue: 1, min: 1, max: 6, step: 1 },
  theme: { type: ControlType.Enum, title: "Theme", options: ["Slate", "Porcelain", "Ink", "Custom"], defaultValue: "Slate" },
  labels: { type: ControlType.Enum, title: "Labels", options: ["Hover", "Active", "All", "Off"], defaultValue: "All" },
  iconSize: { type: ControlType.Number, title: "Icon Size", defaultValue: 18, min: 14, max: 30, step: 1 },
  iconStroke: { type: ControlType.Number, title: "Icon Stroke", defaultValue: 1.85, min: 1, max: 3, step: 0.25 },
  expansion: { type: ControlType.Number, title: "Expansion", defaultValue: 6, min: 3, max: 16, step: 1 },
  gap: { type: ControlType.Gap, title: "Gap", defaultValue: "10px" },
});
