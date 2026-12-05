/**
 * Dakota #0373 — AK FAQ & Reusable PaperRow0373 (surgical adapter from 0373-ak-faq.js)
 * Preserves 100% of original #0373 accordion row geometry:
 * - Pure white card, 1px solid #E5E7EB hairline border, 10px radius, quiet hover border highlight
 * - Left monospace index column ("01", "02", ...)
 * - Right 22×22 circular `+` icon rotating 45deg to `×` with dark monochrome active fill
 * - Smooth framer-motion height reveal on expand (virtualizer-friendly!)
 * Surgical additions:
 * - Named export `PaperRow0373` (forwardRef for virtualized dynamic row measurement)
 * - 100% pure monochrome quiet light palette (removes bright #1D9E75 green default & external Space Grotesk)
 * - F4 typography: var(--font-serif) STIX Two Text (weight 500) for paper titles,
 *   var(--font-sans) for metadata, var(--font-mono) tabular-nums for index/year/pages
 * - Supports `density: 'comfortable' | 'compact'`, optional batch checkbox, bookmark toggle,
 *   quick BibTeX copy / DOI link, keyboard focus highlight, and custom `expandedContent` slot
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { forwardRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { addPropertyControls, ControlType } from "framer";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_SERIF = "var(--font-serif, 'STIX Two Text Variable', 'CleanCJKSans', Georgia, serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

const defaultItems = [
  {
    question: "How is this index organized?",
    answer: "Covers ISSCC, CICC, and JSSC publications from 2000–2026 with normalized institutions and IC topic tags.",
    category: "General",
  },
];

function BookmarkIcon({ filled }) {
  return /*#__PURE__*/_jsx("svg", {
    width: 14,
    height: 14,
    viewBox: "0 0 24 24",
    fill: filled ? "currentColor" : "none",
    stroke: "currentColor",
    strokeWidth: "1.85",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    children: /*#__PURE__*/_jsx("path", {
      d: "M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z",
    }),
  });
}

function PlusCircleIcon({ isOpen, accentColor, borderColor, textColor, dur, ease }) {
  return /*#__PURE__*/_jsx("span", {
    "aria-hidden": "true",
    style: {
      width: 22,
      height: 22,
      borderRadius: "50%",
      border: `1px solid ${isOpen ? accentColor : borderColor}`,
      background: isOpen ? accentColor : "transparent",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0,
      transform: isOpen ? "rotate(45deg)" : "rotate(0deg)",
      transition: `transform ${dur}ms ${ease}, background-color ${dur}ms ${ease}, border-color ${dur}ms ${ease}`,
    },
    children: /*#__PURE__*/_jsxs("svg", {
      width: 10,
      height: 10,
      viewBox: "0 0 10 10",
      fill: "none",
      children: [
        /*#__PURE__*/_jsx("line", {
          x1: "5",
          y1: "1",
          x2: "5",
          y2: "9",
          stroke: isOpen ? "#FFFFFF" : textColor,
          strokeWidth: "1.35",
          strokeLinecap: "round",
        }),
        /*#__PURE__*/_jsx("line", {
          x1: "1",
          y1: "5",
          x2: "9",
          y2: "5",
          stroke: isOpen ? "#FFFFFF" : textColor,
          strokeWidth: "1.35",
          strokeLinecap: "round",
        }),
      ],
    }),
  });
}

/**
 * Reusable single paper row derived faithfully from Dakota #0373 AK FAQ row geometry.
 * Pure monochrome light mode; forwardRef enables dynamic height tracking inside virtual lists.
 */
export const PaperRow0373 = forwardRef(function PaperRow0373(props, ref) {
  const {
    indexLabel,
    titleNode,
    metaLine,
    rightMeta,
    expanded = false,
    onToggleExpand,
    onOpenDetail,
    bookmarked = false,
    onToggleBookmark,
    selected = false,
    onToggleSelect,
    showCheckbox,
    onCopyBib,
    doiUrl,
    expandedContent,
    focused = false,
    density = "comfortable",
    borderRadius = 10,
    accentColor = "#111827",
    borderColor = "#E5E7EB",
    hoverBorderColor = "#CBD5E1",
    background = "#FFFFFF",
    animationDuration = 240,
    animationEasing = "cubic-bezier(0.4, 0, 0.2, 1)",
    dataIndex,
    className,
    style,
  } = props;

  const [hovered, setHovered] = useState(false);
  const reducedMotion = useReducedMotion();
  const isCompact = density === "compact";
  const hasCheckbox = showCheckbox !== undefined ? Boolean(showCheckbox) : typeof onToggleSelect === "function";
  const dur = reducedMotion ? 0 : animationDuration;

  const resolvedBorder = focused
    ? "#2563EB"
    : expanded
    ? "rgba(17, 24, 39, 0.28)"
    : selected
    ? "#111827"
    : hovered
    ? hoverBorderColor
    : borderColor;

  const padY = isCompact ? 10 : 14;
  const padX = isCompact ? 14 : 16;
  const indentLeft = padX + (hasCheckbox ? 24 : 0) + (indexLabel !== undefined && indexLabel !== null ? 38 : 0);

  return /*#__PURE__*/_jsxs("article", {
    ref,
    "data-index": dataIndex,
    "data-paper-row": "0373",
    "data-expanded": expanded ? "true" : "false",
    className,
    onMouseEnter: () => setHovered(true),
    onMouseLeave: () => setHovered(false),
    style: {
      borderRadius,
      border: `1px solid ${resolvedBorder}`,
      background: selected ? "#FAFAFB" : background,
      boxShadow: focused
        ? "0 0 0 2px rgba(37, 99, 235, 0.14)"
        : hovered || expanded
        ? "0 1px 4px rgba(15, 23, 42, 0.04)"
        : "none",
      overflow: "hidden",
      boxSizing: "border-box",
      transition: `border-color ${dur}ms ${animationEasing}, box-shadow ${dur}ms ${animationEasing}, background-color ${dur}ms ${animationEasing}`,
      ...style,
    },
    children: [
      /*#__PURE__*/_jsxs("div", {
        style: {
          width: "100%",
          display: "flex",
          alignItems: isCompact ? "center" : "flex-start",
          justifyContent: "space-between",
          gap: isCompact ? 10 : 14,
          padding: `${padY}px ${padX}px`,
          boxSizing: "border-box",
        },
        children: [
          /*#__PURE__*/_jsxs("div", {
            style: {
              display: "flex",
              alignItems: isCompact ? "center" : "flex-start",
              gap: 10,
              flex: 1,
              minWidth: 0,
            },
            children: [
              hasCheckbox &&
                /*#__PURE__*/_jsx("input", {
                  type: "checkbox",
                  checked: Boolean(selected),
                  "aria-label": "选择论文用于批量导出",
                  onChange: (e) => {
                    e.stopPropagation();
                    if (onToggleSelect) onToggleSelect(e.target.checked, e);
                  },
                  onClick: (e) => e.stopPropagation(),
                  style: {
                    width: 14,
                    height: 14,
                    margin: isCompact ? 0 : "4px 0 0 0",
                    accentColor: "#111827",
                    cursor: "pointer",
                    flexShrink: 0,
                    opacity: selected || hovered ? 1 : 0.48,
                    transition: "opacity 0.15s ease",
                  },
                }),
              indexLabel !== undefined &&
                indexLabel !== null &&
                /*#__PURE__*/_jsx("span", {
                  style: {
                    fontFamily: FONT_MONO,
                    fontVariantNumeric: "tabular-nums lining-nums",
                    fontSize: 11,
                    fontWeight: 400,
                    color: expanded ? "#4B5563" : "#9CA3AF",
                    minWidth: 28,
                    paddingTop: isCompact ? 0 : 3,
                    textAlign: "right",
                    flexShrink: 0,
                    userSelect: "none",
                    transition: "color 0.16s ease",
                  },
                  children: indexLabel,
                }),
              /*#__PURE__*/_jsxs("div", {
                onClick: (e) => {
                  if (e.target.closest("a, button, input")) return;
                  if (onOpenDetail) onOpenDetail(e);
                  else if (onToggleExpand) onToggleExpand(e);
                },
                style: {
                  flex: 1,
                  minWidth: 0,
                  cursor: onOpenDetail || onToggleExpand ? "pointer" : "default",
                },
                children: [
                  /*#__PURE__*/_jsx("div", {
                    style: {
                      fontFamily: FONT_SERIF,
                      fontSize: isCompact ? 14.5 : 16,
                      fontWeight: 500,
                      lineHeight: isCompact ? 1.35 : 1.42,
                      color: "#111827",
                      letterSpacing: "-0.005em",
                      overflowWrap: "break-word",
                    },
                    children: onOpenDetail
                      ? /*#__PURE__*/_jsx("button", {
                          type: "button",
                          onClick: (e) => {
                            e.stopPropagation();
                            onOpenDetail(e);
                          },
                          style: {
                            all: "unset",
                            display: "inline",
                            cursor: "pointer",
                            fontFamily: "inherit",
                            fontSize: "inherit",
                            fontWeight: "inherit",
                            lineHeight: "inherit",
                            color: "inherit",
                            textAlign: "left",
                          },
                          children: titleNode,
                        })
                      : titleNode,
                  }),
                  metaLine &&
                    /*#__PURE__*/_jsx("div", {
                      style: {
                        marginTop: isCompact ? 2 : 5,
                        fontFamily: FONT_SANS,
                        fontSize: isCompact ? 12 : 12.5,
                        fontWeight: 400,
                        lineHeight: 1.48,
                        color: "#4B5563",
                        overflowWrap: "break-word",
                      },
                      children: metaLine,
                    }),
                ],
              }),
            ],
          }),
          /*#__PURE__*/_jsxs("div", {
            style: {
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexShrink: 0,
              paddingTop: isCompact ? 0 : 1,
            },
            children: [
              rightMeta &&
                /*#__PURE__*/_jsx("div", {
                  style: {
                    fontFamily: FONT_MONO,
                    fontVariantNumeric: "tabular-nums lining-nums",
                    fontSize: 11.5,
                    fontWeight: 400,
                    color: "#6B7280",
                    whiteSpace: "nowrap",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  },
                  children: rightMeta,
                }),
              typeof onToggleBookmark === "function" &&
                /*#__PURE__*/_jsx("button", {
                  type: "button",
                  "aria-label": bookmarked ? "取消收藏" : "收藏论文",
                  "aria-pressed": Boolean(bookmarked),
                  title: bookmarked ? "取消收藏" : "收藏 (b)",
                  onClick: (e) => {
                    e.stopPropagation();
                    onToggleBookmark(e);
                  },
                  style: {
                    width: 26,
                    height: 26,
                    padding: 0,
                    border: "1px solid transparent",
                    borderRadius: 6,
                    background: "transparent",
                    color: bookmarked ? "#111827" : hovered ? "#4B5563" : "#9CA3AF",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    transition: "color 0.15s ease, background-color 0.15s ease",
                  },
                  children: /*#__PURE__*/_jsx(BookmarkIcon, { filled: Boolean(bookmarked) }),
                }),
              typeof onToggleExpand === "function" &&
                /*#__PURE__*/_jsx("button", {
                  type: "button",
                  "aria-expanded": Boolean(expanded),
                  "aria-label": expanded ? "收起信息" : "展开信息",
                  title: expanded ? "收起" : "展开信息",
                  onClick: (e) => {
                    e.stopPropagation();
                    onToggleExpand(e);
                  },
                  style: {
                    padding: 2,
                    margin: -2,
                    border: "none",
                    background: "transparent",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  },
                  children: /*#__PURE__*/_jsx(PlusCircleIcon, {
                    isOpen: Boolean(expanded),
                    accentColor,
                    borderColor: hovered ? "#9CA3AF" : borderColor,
                    textColor: "#374151",
                    dur,
                    ease: animationEasing,
                  }),
                }),
            ],
          }),
        ],
      }),
      /*#__PURE__*/_jsx(AnimatePresence, {
        initial: false,
        children:
          expanded &&
          /*#__PURE__*/_jsx(motion.div, {
            initial: reducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 },
            animate: { height: "auto", opacity: 1 },
            exit: reducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 },
            transition: reducedMotion
              ? { duration: 0.05 }
              : { duration: animationDuration / 1000, ease: [0.4, 0, 0.2, 1] },
            style: { overflow: "hidden" },
            children: /*#__PURE__*/_jsxs("div", {
              style: {
                padding: `10px ${padX}px 14px ${Math.min(indentLeft, 78)}px`,
                borderTop: "1px solid #F1F2F4",
                background: "#FAFAFB",
                fontFamily: FONT_SANS,
                fontSize: 12.5,
                lineHeight: 1.62,
                color: "#4B5563",
              },
              children: [
                expandedContent,
                !expandedContent &&
                  (onCopyBib || doiUrl || onOpenDetail) &&
                  /*#__PURE__*/_jsxs("div", {
                    style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" },
                    children: [
                      onCopyBib &&
                        /*#__PURE__*/_jsx("button", {
                          type: "button",
                          onClick: onCopyBib,
                          style: {
                            padding: "4px 10px",
                            borderRadius: 6,
                            border: "1px solid #E5E7EB",
                            background: "#FFFFFF",
                            color: "#111827",
                            fontSize: 12,
                            cursor: "pointer",
                            fontFamily: FONT_SANS,
                          },
                          children: "复制 BibTeX",
                        }),
                      doiUrl &&
                        /*#__PURE__*/_jsx("a", {
                          href: doiUrl,
                          target: "_blank",
                          rel: "noopener noreferrer",
                          style: {
                            padding: "4px 10px",
                            borderRadius: 6,
                            border: "1px solid #E5E7EB",
                            background: "#FFFFFF",
                            color: "#2563EB",
                            fontSize: 12,
                            textDecoration: "none",
                          },
                          children: "IEEE Xplore ↗",
                        }),
                      onOpenDetail &&
                        /*#__PURE__*/_jsx("button", {
                          type: "button",
                          onClick: onOpenDetail,
                          style: {
                            padding: "4px 10px",
                            borderRadius: 6,
                            border: "1px solid #111827",
                            background: "#111827",
                            color: "#FFFFFF",
                            fontSize: 12,
                            cursor: "pointer",
                            fontFamily: FONT_SANS,
                          },
                          children: "查看详情",
                        }),
                    ],
                  }),
              ],
            }),
          }),
      }),
    ],
  });
});

PaperRow0373.displayName = "PaperRow0373 (Dakota #0373)";
PaperRow0373.__dakotaId = "0373";
PaperRow0373.__dakotaMode = "surgical-adapter";

/**
 * Original #0373 AKFaq accordion (quiet pure-white monochrome defaults, zero external fonts).
 */
export default function AKFaq(props) {
  const {
    badge = "FAQ",
    heading = "",
    subheading = "",
    items = defaultItems,
    maxWidth = 960,
    itemGap = 6,
    paddingTop = 0,
    paddingBottom = 0,
    paddingHorizontal = 0,
    borderRadius = 10,
    accentColor = "#111827",
    questionColor = "#111827",
    answerColor = "#4B5563",
    itemBackground = "#FFFFFF",
    itemBorderColor = "#E5E7EB",
    numberColor = "#9CA3AF",
    showNumbers = true,
    showBadge = false,
    allowMultipleOpen = true,
    animationDuration = 240,
    animationEasing = "cubic-bezier(0.4, 0, 0.2, 1)",
  } = props;

  const [openItems, setOpenItems] = useState(() => new Set());
  const toggle = (idx) => {
    setOpenItems((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else {
        if (!allowMultipleOpen) next.clear();
        next.add(idx);
      }
      return next;
    });
  };

  return /*#__PURE__*/_jsx("div", {
    style: {
      background: "transparent",
      paddingTop,
      paddingBottom,
      paddingLeft: paddingHorizontal,
      paddingRight: paddingHorizontal,
      width: "100%",
      boxSizing: "border-box",
      fontFamily: FONT_SANS,
    },
    children: /*#__PURE__*/_jsxs("div", {
      style: { maxWidth, margin: "0 auto" },
      children: [
        showBadge &&
          badge &&
          /*#__PURE__*/_jsx("div", {
            style: {
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              fontSize: 11,
              fontWeight: 500,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#6B7280",
              background: "#F7F7F8",
              border: `1px solid ${itemBorderColor}`,
              borderRadius: 999,
              padding: "3px 10px",
              marginBottom: 12,
            },
            children: badge,
          }),
        heading &&
          /*#__PURE__*/_jsx("h2", {
            style: { fontSize: 22, fontWeight: 500, color: questionColor, margin: "0 0 6px" },
            children: heading,
          }),
        subheading &&
          /*#__PURE__*/_jsx("p", {
            style: { fontSize: 13.5, color: answerColor, margin: "0 0 18px", lineHeight: 1.6 },
            children: subheading,
          }),
        /*#__PURE__*/_jsx("div", {
          style: { display: "flex", flexDirection: "column", gap: itemGap },
          children: items.map((item, i) =>
            /*#__PURE__*/_jsx(
              PaperRow0373,
              {
                indexLabel: showNumbers ? String(i + 1).padStart(2, "0") : null,
                titleNode: item.question,
                expanded: openItems.has(i),
                onToggleExpand: () => toggle(i),
                expandedContent: item.answer,
                borderRadius,
                accentColor,
                borderColor: itemBorderColor,
                background: itemBackground,
                animationDuration,
                animationEasing,
                style: { "--ak-num-color": numberColor },
              },
              item.id ?? i
            )
          ),
        }),
      ],
    }),
  });
}

AKFaq.PaperRow = PaperRow0373;
AKFaq.displayName = "AK FAQ";
AKFaq.__dakotaId = "0373";
AKFaq.__dakotaMode = "surgical-adapter";

addPropertyControls(AKFaq, {
  borderRadius: { title: "Border Radius", type: ControlType.Number, defaultValue: 10, min: 0, max: 24 },
  itemGap: { title: "Item Gap", type: ControlType.Number, defaultValue: 6, min: 0, max: 24 },
  accentColor: { title: "Accent Color", type: ControlType.Color, defaultValue: "#111827" },
  showNumbers: { title: "Numbers", type: ControlType.Boolean, defaultValue: true },
  allowMultipleOpen: { title: "Multi-expand", type: ControlType.Boolean, defaultValue: true },
});
