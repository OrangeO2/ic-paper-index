/**
 * Dakota #1869 — CaseMetricCard (surgical adapter from 1869-casemetriccard.js)
 * Preserves 100% of original two-column responsive container-query layout, pure-white card + subtle
 * #F7F7F8 result panel, traveling progress sheen (`.cm-progressFill`), hover light sweep (`.cm-shine`),
 * growing CTA underline (`.cm-cta`), `prefers-reduced-motion` guard, and `<dl>` stat rows.
 * Surgical modifications:
 * - Pure-white light-only `mono` / `tech` default palette (#FFFFFF card, #F7F7F8 visual & metric stages, #E5E7EB hairlines)
 * - Dynamic `leftSlot` ReactNode replacing fake wireframe placeholder inside the left visual stage
 * - Live `metricValue` alias for `mainMetric` (number or string) + `stats: [{ label, value }]` array prop
 * - `onAction()` callback renders an accessible `<button type="button">` (zero `#` jump under `file:///`)
 * - Smooth previous→next count-up restricted to pure numeric metrics (leaves institution names & year ranges verbatim!)
 * - Immediate visibility (`entranceReveal = false` default) so switching tabs never flashes opacity:0
 * - Refined F4 typography (var(--font-sans) body + var(--font-mono) tabular-nums hero/stats, weights 500–600)
 */
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import * as React from "react";
import { addPropertyControls, ControlType, useIsStaticRenderer } from "framer";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

const componentStyles = `
.caseMetricCard {
  container-type: inline-size;
}
.caseMetricLayout[data-image-side="right"] .caseMetricPreview {
  order: 2;
}
.caseMetricLayout[data-image-side="right"] .caseMetricResults {
  order: 1;
}
@container (max-width: 640px) {
  .caseMetricLayout {
    grid-template-columns: 1fr !important;
  }
  .caseMetricLayout[data-image-side="right"] .caseMetricPreview,
  .caseMetricLayout[data-image-side="right"] .caseMetricResults {
    order: initial !important;
  }
}
.cm-armed .cm-item {
  opacity: 0;
  transform: translateY(10px);
}
.cm-armed.cm-inview .cm-item {
  opacity: 1;
  transform: none;
  transition:
    opacity 0.45s cubic-bezier(0.22, 0.7, 0.2, 1),
    transform 0.45s cubic-bezier(0.22, 0.7, 0.2, 1);
  transition-delay: calc(var(--cm-i, 0) * 50ms);
}
.cm-shine::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: 3;
  pointer-events: none;
  background: linear-gradient(
    105deg,
    transparent 32%,
    rgba(255, 255, 255, 0.28) 47%,
    rgba(255, 255, 255, 0.12) 54%,
    transparent 68%
  );
  transform: translateX(-130%);
}
.cm-hoverable:hover .cm-shine::after {
  transform: translateX(130%);
  transition: transform 0.85s cubic-bezier(0.4, 0.1, 0.2, 1);
}
.cm-progressFill {
  position: relative;
  overflow: hidden;
}
.cm-progressFill::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.55), transparent);
  transform: translateX(-100%);
  animation: cmProgressSheen 2.8s ease-in-out 1s infinite;
}
@keyframes cmProgressSheen {
  0% { transform: translateX(-100%); }
  50%, 100% { transform: translateX(340%); }
}
.cm-cta {
  position: relative;
}
.cm-cta::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: -2px;
  height: 1.5px;
  background: currentColor;
  transform: scaleX(0);
  transform-origin: left;
  transition: transform 0.25s cubic-bezier(0.2, 0.7, 0.2, 1);
}
.cm-hoverable:hover .cm-cta::after,
.cm-cta:hover::after,
.cm-cta:focus-visible::after {
  transform: scaleX(1);
}
@media (prefers-reduced-motion: reduce) {
  .cm-item { opacity: 1 !important; transform: none !important; transition: none !important; }
  .cm-shine::after { display: none !important; }
  .cm-progressFill::after, .cm-cta::after { animation: none !important; transition: none !important; }
}
`;

const presets = {
  mono: {
    background: "#FFFFFF",
    text: "#111827",
    muted: "#6B7280",
    accent: "#111827",
    progressAccent: "#2563EB",
    border: "#E5E7EB",
    resultBackground: "#F7F7F8",
    chipBackground: "#F3F4F6",
    chipText: "#4B5563",
    shadow: 1,
  },
  tech: {
    background: "#FFFFFF",
    text: "#111827",
    muted: "#6B7280",
    accent: "#2563EB",
    progressAccent: "#2563EB",
    border: "#E5E7EB",
    resultBackground: "#F7F7F8",
    chipBackground: "#EFF6FF",
    chipText: "#1D4ED8",
    shadow: 2,
  },
};

const sizes = {
  compact: { padding: 18, gap: 14, titleSize: 16, metricSize: 32, bodySize: 12.5, minHeight: 168, panelPadding: 16, chipSize: 10.5 },
  default: { padding: 20, gap: 16, titleSize: 18, metricSize: 38, bodySize: 13, minHeight: 196, panelPadding: 18, chipSize: 10.5 },
  large: { padding: 22, gap: 20, titleSize: 21, metricSize: 44, bodySize: 13.5, minHeight: 228, panelPadding: 20, chipSize: 11 },
};

function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(Math.max(n, min), max);
}

function alpha(color, opacity) {
  if (!color) return `rgba(17, 24, 39, ${opacity})`;
  if (color === "transparent") return "rgba(0, 0, 0, 0)";
  if (color.startsWith("#")) {
    const raw = color.replace("#", "");
    const hex = raw.length === 3 ? raw.split("").map((p) => p + p).join("") : raw;
    if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${opacity})`;
    }
  }
  return color;
}

function getPanelColumns(panelWidth) {
  if (panelWidth === "contentFirst") return "minmax(0, 1.35fr) minmax(0, 1fr)";
  if (panelWidth === "metricFirst") return "minmax(0, 0.9fr) minmax(0, 1.1fr)";
  return "minmax(0, 1.15fr) minmax(0, 1fr)";
}

function useReducedMotionLocal(isStatic) {
  const [reduced, setReduced] = React.useState(isStatic);
  React.useEffect(() => {
    if (isStatic || typeof window === "undefined" || !window.matchMedia) {
      setReduced(isStatic);
      return;
    }
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(query.matches);
    const update = () => setReduced(query.matches);
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, [isStatic]);
  return reduced;
}

// Strict pure-metric matcher so institution names or year spans like "2024–2026" stay verbatim
const PURE_METRIC_RE = /^([+\-−~≈<>]*\s*)(\d[\d,]*(?:\.\d+)?)(\s*[%×x篇项条个万kKmM]*)$/;

function parsePureMetric(input) {
  if (typeof input === "number" && Number.isFinite(input)) {
    const isInt = Math.abs(input - Math.round(input)) < 1e-9;
    return { value: input, decimals: isInt ? 0 : 1, grouped: true, prefix: "", suffix: "" };
  }
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  const m = trimmed.match(PURE_METRIC_RE);
  if (!m) return null;
  const raw = m[2];
  const normalized = raw.replace(/,/g, "");
  const value = parseFloat(normalized);
  if (!Number.isFinite(value)) return null;
  const decimals = normalized.includes(".") ? normalized.split(".")[1].length : 0;
  const grouped = raw.includes(",") || Math.abs(value) >= 1000;
  return { value, decimals, grouped, prefix: m[1], suffix: m[3] };
}

function formatMetric(value, parsed) {
  const fixed = value.toFixed(parsed.decimals);
  if (!parsed.grouped) return fixed;
  const [intPart, decPart] = fixed.split(".");
  const withSep = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart ? `${withSep}.${decPart}` : withSep;
}

function AnimatedValue({ text, animate, duration = 260 }) {
  const parsed = React.useMemo(() => parsePureMetric(text), [text]);
  const [display, setDisplay] = React.useState(() => (parsed ? parsed.value : 0));
  const prevRef = React.useRef(parsed ? parsed.value : 0);
  const frameRef = React.useRef(0);

  React.useEffect(() => {
    if (!parsed) return;
    if (!animate) {
      prevRef.current = parsed.value;
      setDisplay(parsed.value);
      return;
    }
    const from = prevRef.current;
    const to = parsed.value;
    if (Math.abs(to - from) < 1e-6) {
      setDisplay(to);
      return;
    }
    const start = typeof performance !== "undefined" ? performance.now() : Date.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = from + (to - from) * eased;
      prevRef.current = cur;
      setDisplay(cur);
      if (t < 1) frameRef.current = requestAnimationFrame(tick);
      else prevRef.current = to;
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameRef.current);
  }, [animate, parsed?.value, parsed?.decimals, duration]);

  if (!parsed) return /*#__PURE__*/_jsx(_Fragment, { children: text });
  return /*#__PURE__*/_jsxs(_Fragment, { children: [parsed.prefix, formatMetric(display, parsed), parsed.suffix] });
}

function Arrow({ color, active, transition }) {
  return /*#__PURE__*/_jsx("span", {
    "aria-hidden": "true",
    style: {
      display: "inline-flex",
      transform: active ? "translateX(2px)" : "translateX(0)",
      transition,
      color,
    },
    children: "→",
  });
}

/**
 * Case Metric Card — Insights Overview Hero
 *
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 * @framerIntrinsicWidth 720
 * @framerIntrinsicHeight 220
 */
export default function CaseMetricCard(props) {
  const {
    style,
    className,
    leftSlot,
    category = "",
    categoryStyle = "label",
    title = "",
    description = "",
    clientName = "",
    mainMetric: mainMetricProp,
    metricValue,
    metricLabel = "全部论文",
    metricEyebrow,
    progressValue = 100,
    progressLabel,
    stats: statsProp,
    stat1Value = "",
    stat1Label = "",
    stat2Value = "",
    stat2Label = "",
    stat3Value = "",
    stat3Label = "",
    ctaText = "",
    ctaUrl = "",
    ctaNewTab = false,
    onAction,
    showCategory = true,
    showClient = false,
    showCTA = Boolean(ctaText && (onAction || ctaUrl)),
    showProgressBar = true,
    showThirdStat = true,
    showResultBadge = true,
    resultBadge = "",
    size = "default",
    imageSide = "left",
    panelWidth = "balanced",
    preset = "mono",
    accentColor,
    progressColor,
    backgroundColor,
    textColor,
    mutedTextColor,
    borderColor,
    resultPanelBackground,
    chipBackgroundColor,
    chipTextColor,
    borderRadius = 14,
    hover = "none",
    motionStrength = 35,
    entranceReveal = false,
    countUpMetrics = true,
    imageShine = false,
    bodyFont,
    headingFont,
  } = props;

  const isStatic = typeof useIsStaticRenderer === "function" ? useIsStaticRenderer() : false;
  const prefersReducedMotion = useReducedMotionLocal(isStatic);
  const [hovered, setHovered] = React.useState(false);
  const [ctaFocused, setCtaFocused] = React.useState(false);
  const cardRef = React.useRef(null);

  const animationsOn = !isStatic && !prefersReducedMotion;
  const presetValues = presets[preset] || presets.mono;
  const sizeValues = sizes[size] || sizes.default;
  const innerRadius = Math.max(8, borderRadius - 4);

  const bodyFontFamily = bodyFont?.fontFamily || FONT_SANS;
  const headingFontFamily = headingFont?.fontFamily || FONT_SANS;

  const colors = {
    background: backgroundColor || presetValues.background,
    text: textColor || presetValues.text,
    muted: mutedTextColor || presetValues.muted,
    accent: accentColor || presetValues.accent,
    progress: progressColor || accentColor || presetValues.progressAccent,
    border: borderColor || presetValues.border,
    result: resultPanelBackground || presetValues.resultBackground,
    chipBackground: chipBackgroundColor || presetValues.chipBackground,
    chipText: chipTextColor || presetValues.chipText,
  };

  const motionAmount = !animationsOn ? 0 : clamp(motionStrength, 0, 100) / 100;
  const canMove = hover === "subtle" && motionAmount > 0;
  const transition = animationsOn
    ? "transform 200ms cubic-bezier(.2,.8,.2,1), border-color 180ms ease, box-shadow 220ms ease, color 180ms ease"
    : "none";
  const lift = hovered && canMove ? -2 * motionAmount : 0;

  const resolvedMetric =
    metricValue !== undefined
      ? typeof metricValue === "number"
        ? metricValue.toLocaleString("en-US")
        : String(metricValue)
      : mainMetricProp !== undefined
      ? typeof mainMetricProp === "number"
        ? mainMetricProp.toLocaleString("en-US")
        : String(mainMetricProp)
      : "0";

  const stats = React.useMemo(() => {
    if (Array.isArray(statsProp)) {
      return statsProp
        .filter((s) => s && (s.label || s.value !== undefined))
        .map((s) => ({
          value: s.value !== undefined ? s.value : "—",
          label: s.label ?? "",
          raw: Boolean(s.raw),
        }));
    }
    const list = [];
    if (stat1Label || stat1Value) list.push({ value: stat1Value, label: stat1Label });
    if (stat2Label || stat2Value) list.push({ value: stat2Value, label: stat2Label });
    if (showThirdStat && (stat3Label || stat3Value)) list.push({ value: stat3Value, label: stat3Label });
    return list;
  }, [statsProp, stat1Label, stat1Value, stat2Label, stat2Value, showThirdStat, stat3Label, stat3Value]);

  const targetProgress = clamp(progressValue, 0, 100);
  const doCountUp = animationsOn && countUpMetrics;
  const resolvedBadge = metricEyebrow !== undefined ? metricEyebrow : resultBadge;
  const shouldShowCategory = showCategory && categoryStyle !== "hidden" && Boolean(category && String(category).trim());
  const hasHeaderMeta = shouldShowCategory || Boolean(title) || Boolean(description) || (showClient && Boolean(clientName));

  const cta =
    showCTA && ctaText
      ? typeof onAction === "function"
        ? /*#__PURE__*/_jsxs("button", {
            type: "button",
            className: "cm-cta",
            onClick: onAction,
            onFocus: () => setCtaFocused(true),
            onBlur: () => setCtaFocused(false),
            style: {
              all: "unset",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              width: "fit-content",
              color: "#2563EB",
              fontSize: 12.5,
              fontWeight: 500,
              lineHeight: 1.2,
              cursor: "pointer",
              borderRadius: 4,
              boxShadow: ctaFocused ? "0 0 0 2px rgba(37, 99, 235, 0.25)" : undefined,
            },
            children: [
              /*#__PURE__*/_jsx("span", { children: ctaText }),
              /*#__PURE__*/_jsx(Arrow, { color: "#2563EB", active: hovered && canMove, transition }),
            ],
          })
        : ctaUrl && ctaUrl !== "#"
        ? /*#__PURE__*/_jsxs("a", {
            href: ctaUrl,
            target: ctaNewTab ? "_blank" : undefined,
            rel: ctaNewTab ? "noopener noreferrer" : undefined,
            className: "cm-cta",
            style: {
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              width: "fit-content",
              color: "#2563EB",
              fontSize: 12.5,
              fontWeight: 500,
              lineHeight: 1.2,
              textDecoration: "none",
            },
            children: [
              /*#__PURE__*/_jsx("span", { children: ctaText }),
              /*#__PURE__*/_jsx(Arrow, { color: "#2563EB", active: hovered && canMove, transition }),
            ],
          })
        : null
      : null;

  const categoryNode =
    shouldShowCategory && categoryStyle === "pill"
      ? /*#__PURE__*/_jsx("span", {
          className: "cm-item",
          style: {
            display: "inline-flex",
            width: "fit-content",
            padding: "2px 8px",
            borderRadius: 999,
            background: colors.chipBackground,
            color: colors.chipText,
            fontSize: sizeValues.chipSize,
            lineHeight: 1.4,
            fontWeight: 500,
          },
          children: category,
        })
      : shouldShowCategory
      ? /*#__PURE__*/_jsx("span", {
          className: "cm-item",
          style: {
            display: "inline-flex",
            width: "fit-content",
            color: colors.muted,
            fontSize: sizeValues.chipSize,
            lineHeight: 1.2,
            fontWeight: 500,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
          },
          children: category,
        })
      : null;

  const headerRow =
    (hasHeaderMeta || cta) &&
    /*#__PURE__*/_jsxs("header", {
      className: "caseMetricHeader",
      style: {
        position: "relative",
        zIndex: 1,
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "space-between",
        gap: 16,
        flexWrap: "wrap",
        marginBottom: sizeValues.gap,
      },
      children: [
        hasHeaderMeta &&
          /*#__PURE__*/_jsxs("div", {
            style: { display: "grid", gap: 4, alignContent: "start", minWidth: 0, flex: "1 1 280px" },
            children: [
              categoryNode,
              title &&
                /*#__PURE__*/_jsx("h3", {
                  style: {
                    margin: 0,
                    color: colors.text,
                    fontFamily: headingFontFamily,
                    fontSize: sizeValues.titleSize,
                    lineHeight: 1.3,
                    letterSpacing: "-0.015em",
                    fontWeight: 500,
                  },
                  children: title,
                }),
              description &&
                /*#__PURE__*/_jsx("p", {
                  style: { margin: 0, color: colors.muted, fontSize: sizeValues.bodySize, lineHeight: 1.5 },
                  children: description,
                }),
              showClient &&
                clientName &&
                /*#__PURE__*/_jsx("p", {
                  style: { margin: 0, color: colors.muted, fontSize: 11.5 },
                  children: clientName,
                }),
            ],
          }),
        cta &&
          /*#__PURE__*/_jsx("div", {
            className: "cm-item",
            style: {
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              paddingTop: title ? 2 : 0,
              marginLeft: "auto",
            },
            children: cta,
          }),
      ],
    });

  const sharedInnerPanelStyle = {
    position: "relative",
    zIndex: 1,
    minWidth: 0,
    margin: 0,
    height: "100%",
    padding: sizeValues.panelPadding,
    borderRadius: innerRadius,
    border: "1px solid #ECEEEF",
    background: colors.result,
    boxSizing: "border-box",
    overflow: "hidden",
  };

  const previewSide = /*#__PURE__*/_jsx("section", {
    className: `caseMetricPreview cm-item cm-media${imageShine && hover !== "none" ? " cm-shine" : ""}`,
    "data-case-panel": "left",
    style: {
      ...sharedInnerPanelStyle,
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      minHeight: leftSlot ? undefined : 120,
    },
    children:
      leftSlot ||
      /*#__PURE__*/_jsxs("div", {
        "aria-hidden": "true",
        style: {
          padding: 12,
          display: "grid",
          gap: 8,
          alignContent: "center",
          color: colors.muted,
          fontSize: 12,
        },
        children: [
          /*#__PURE__*/_jsx("div", { style: { height: 6, width: "58%", borderRadius: 999, background: "#E5E7EB" } }),
          /*#__PURE__*/_jsx("div", { style: { height: 6, width: "38%", borderRadius: 999, background: alpha(colors.progress, 0.25) } }),
        ],
      }),
  });

  const resultSide = /*#__PURE__*/_jsxs("section", {
    className: "caseMetricResults",
    "data-case-panel": "right",
    "aria-label": "统计概览",
    style: {
      ...sharedInnerPanelStyle,
      display: "grid",
      alignContent: "center",
      gap: size === "compact" ? 8 : 10,
    },
    children: [
      showResultBadge &&
        resolvedBadge &&
        /*#__PURE__*/_jsx("span", {
          className: "cm-item",
          style: {
            display: "inline-flex",
            width: "fit-content",
            color: colors.muted,
            fontSize: 10,
            lineHeight: 1,
            fontWeight: 500,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            fontFamily: FONT_MONO,
          },
          children: resolvedBadge,
        }),
      /*#__PURE__*/_jsxs("div", {
        className: "cm-item",
        style: { display: "grid", gap: 4 },
        children: [
          /*#__PURE__*/_jsx("div", {
            style: {
              color: colors.accent,
              fontFamily: FONT_MONO,
              fontSize: sizeValues.metricSize,
              lineHeight: 1.02,
              letterSpacing: "-0.03em",
              fontWeight: 500,
              fontVariantNumeric: "tabular-nums lining-nums",
            },
            children: /*#__PURE__*/_jsx(AnimatedValue, { text: resolvedMetric, animate: doCountUp, duration: 280 }),
          }),
          /*#__PURE__*/_jsxs("div", {
            style: {
              display: "flex",
              alignItems: "baseline",
              justifyContent: "space-between",
              gap: 8,
            },
            children: [
              /*#__PURE__*/_jsx("p", {
                style: { margin: 0, color: colors.muted, fontSize: sizeValues.bodySize, lineHeight: 1.3, fontWeight: 400 },
                children: metricLabel,
              }),
              progressLabel &&
                /*#__PURE__*/_jsx("span", {
                  style: {
                    fontFamily: FONT_MONO,
                    fontVariantNumeric: "tabular-nums",
                    fontSize: 11.5,
                    color: "#374151",
                    fontWeight: 500,
                  },
                  children: progressLabel,
                }),
            ],
          }),
        ],
      }),
      showProgressBar &&
        /*#__PURE__*/_jsx("div", {
          className: "cm-item",
          role: "progressbar",
          "aria-label": "筛选结果占出版题录的比例",
          "aria-valuenow": Math.round(targetProgress * 10) / 10,
          "aria-valuemin": 0,
          "aria-valuemax": 100,
          style: {
            width: "100%",
            height: 4,
            borderRadius: 999,
            overflow: "hidden",
            background: "rgba(15, 23, 42, 0.08)",
          },
          children: /*#__PURE__*/_jsx("div", {
            className: animationsOn ? "cm-progressFill" : undefined,
            style: {
              width: `${targetProgress}%`,
              height: "100%",
              borderRadius: 999,
              background: colors.progress,
              transition: animationsOn ? "width 0.45s cubic-bezier(.2,.7,.2,1)" : "none",
            },
          }),
        }),
      stats.length > 0 &&
        /*#__PURE__*/_jsx("dl", {
          style: { display: "grid", gap: 0, margin: "2px 0 0" },
          children: stats.map((stat, index) =>
            /*#__PURE__*/_jsxs(
              "div",
              {
                className: "cm-item",
                style: {
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) auto",
                  alignItems: "baseline",
                  gap: 12,
                  padding: index === 0 ? "4px 0 7px" : index === stats.length - 1 ? "7px 0 0" : "7px 0",
                  borderTop: index === 0 ? undefined : "1px solid #E5E7EB",
                },
                children: [
                  /*#__PURE__*/_jsx("dt", {
                    style: {
                      margin: 0,
                      color: colors.muted,
                      fontSize: 12,
                      lineHeight: 1.3,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    },
                    children: stat.label,
                  }),
                  /*#__PURE__*/_jsx("dd", {
                    title: String(stat.value ?? ""),
                    style: {
                      margin: 0,
                      color: colors.text,
                      fontFamily: parsePureMetric(stat.value) ? FONT_MONO : FONT_SANS,
                      fontSize: 12.5,
                      lineHeight: 1.3,
                      fontWeight: 500,
                      textAlign: "right",
                      whiteSpace: "nowrap",
                      maxWidth: 220,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      fontVariantNumeric: "tabular-nums lining-nums",
                    },
                    children: stat.raw
                      ? String(stat.value)
                      : /*#__PURE__*/_jsx(AnimatedValue, { text: stat.value, animate: doCountUp, duration: 240 }),
                  }),
                ],
              },
              `${stat.label}-${index}`
            )
          ),
        }),
    ],
  });

  return /*#__PURE__*/_jsxs("article", {
    ref: cardRef,
    "data-case-metric-card": "1869",
    className: `caseMetricCard${hover !== "none" ? " cm-hoverable" : ""}${entranceReveal && animationsOn ? " cm-armed cm-inview" : ""}`,
    onMouseEnter: () => {
      if (!isStatic) setHovered(true);
    },
    onMouseLeave: () => {
      if (!isStatic) setHovered(false);
    },
    style: {
      position: "relative",
      width: "100%",
      minHeight: sizeValues.minHeight,
      boxSizing: "border-box",
      overflow: "hidden",
      padding: sizeValues.padding,
      borderRadius,
      border: `1px solid ${hovered && hover !== "none" ? "#CBD5E1" : colors.border}`,
      background: colors.background,
      color: colors.text,
      boxShadow:
        hovered && canMove
          ? "0 8px 24px rgba(15, 23, 42, 0.06)"
          : "0 1px 2px rgba(15, 23, 42, 0.03)",
      transform: lift ? `translateY(${lift}px)` : undefined,
      transition,
      fontFamily: bodyFontFamily,
      ...style,
    },
    children: [
      /*#__PURE__*/_jsx("style", { children: componentStyles }),
      headerRow,
      /*#__PURE__*/_jsxs("div", {
        className: "caseMetricLayout",
        "data-image-side": imageSide,
        style: {
          position: "relative",
          zIndex: 1,
          width: "100%",
          display: "grid",
          gridTemplateColumns: getPanelColumns(panelWidth),
          gap: sizeValues.gap,
          alignItems: "stretch",
        },
        children: [previewSide, resultSide],
      }),
    ],
  });
}

CaseMetricCard.displayName = "Case Metric Card";
CaseMetricCard.__dakotaId = "1869";
CaseMetricCard.__dakotaMode = "surgical-adapter";

addPropertyControls(CaseMetricCard, {
  title: { type: ControlType.String, title: "Title", defaultValue: "" },
  description: { type: ControlType.String, title: "Description", defaultValue: "" },
  metricLabel: { type: ControlType.String, title: "Metric Label", defaultValue: "全部论文" },
  progressValue: { type: ControlType.Number, title: "Progress", min: 0, max: 100, defaultValue: 100 },
  preset: { type: ControlType.Enum, title: "Preset", options: ["mono", "tech"], defaultValue: "mono" },
  size: { type: ControlType.Enum, title: "Size", options: ["compact", "default", "large"], defaultValue: "default" },
  panelWidth: { type: ControlType.Enum, title: "Panel Width", options: ["balanced", "contentFirst", "metricFirst"], defaultValue: "balanced" },
});
