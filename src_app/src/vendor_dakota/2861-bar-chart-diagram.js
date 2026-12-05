/**
 * Dakota #2861 — Bar Chart Diagram (surgical adapter from 2861-bar-chart-diagram.js)
 * Preserves 100% of original minimalist pure-white rounded bar geometry, dashed light gridlines,
 * framer-motion smooth bar height/width transitions, centered legend, and portal hover tooltip.
 * Surgical extensions:
 * - Accepts `data` as real JS array OR JSON string
 * - Supports 1, 2, or 3+ dynamic `series: [{ key, label, color }]` (e.g. ISSCC #18181B, CICC #71717A, JSSC #2563EB)
 * - `mode: 'grouped' | 'stacked'` for vertical multi-series comparison
 * - `orientation: 'vertical' | 'horizontal'` for Top Institutions / Authors / Subtags / Process rankings
 * - `onBarClick(item, seriesKey, index)` cross-filter callback + `activeKey` / `activeLabel` highlight
 * - Smart nice-number Y-axis scaling + smart X-axis label thinning for 27-year series
 * - Safe empty / all-zero state (guaranteed 0 NaN SVG attributes!)
 * - Viewport-clamped portal tooltip + ResizeObserver responsive layout + F4 var(--font-sans) / var(--font-mono)
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useEffect, useMemo, useRef } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { addPropertyControls, ControlType } from "framer";
import { createPortal } from "react-dom";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

const DEFAULT_DATA = [];

function safeNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function niceMax(rawMax) {
  if (!Number.isFinite(rawMax) || rawMax <= 0) return 4;
  if (rawMax <= 4) return Math.max(4, Math.ceil(rawMax));
  const exp = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const frac = rawMax / exp;
  const nice =
    frac <= 1 ? 1 :
    frac <= 1.2 ? 1.2 :
    frac <= 1.5 ? 1.5 :
    frac <= 2 ? 2 :
    frac <= 2.5 ? 2.5 :
    frac <= 3 ? 3 :
    frac <= 4 ? 4 :
    frac <= 5 ? 5 :
    frac <= 6 ? 6 :
    frac <= 8 ? 8 : 10;
  return nice * exp;
}

function getItemLabel(item, labelKey) {
  if (!item || typeof item !== "object") return "";
  const v = item[labelKey] ?? item.label ?? item.year ?? item.month ?? item.name ?? item.id ?? "";
  return String(v);
}

function getItemId(item, labelKey) {
  if (!item || typeof item !== "object") return "";
  const v = item.value ?? item.id ?? item.key ?? item[labelKey] ?? item.label ?? item.year ?? item.name ?? "";
  return String(v);
}

function BarChart(props) {
  const {
    data = DEFAULT_DATA,
    series: seriesProp,
    labelKey = "label",
    orientation = "vertical",
    mode = "grouped",
    onBarClick,
    activeKey,
    activeLabel,
    showGrid = true,
    showXAxis = true,
    showYAxis = true,
    showTooltip = true,
    showLegend,
    showValues = true,
    barRadius = 3,
    barGap = 2,
    rowHeight = 28,
    labelWidth = 148,
    height = 240,
    animateOnLoad = true,
    borderless = false,
    title,
    subtitle,
    unit = "篇",
    emptyText = "暂无数据",
    valueFormatter,
    xAxisFormatter,
    primaryBarColor = "#18181B",
    secondaryBarColor = "#71717A",
    gridColor = "#E5E7EB",
    axisColor = "#6B7280",
    textColor = "#374151",
    backgroundColor = "#FFFFFF",
    tooltipBg = "#FFFFFF",
    tooltipBorder = "#E5E7EB",
    primaryLabel = "论文数",
    secondaryLabel = "对比",
    className,
    style,
  } = props;

  const [portalContainer, setPortalContainer] = useState(null);
  const [hovered, setHovered] = useState(null);
  const wrapRef = useRef(null);
  const [wrapW, setWrapW] = useState(520);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    setPortalContainer(document.body);
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setWrapW((prev) => (Math.abs(prev - w) > 1 ? w : prev));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const chartData = useMemo(() => {
    if (Array.isArray(data)) return data.filter((d) => d && typeof d === "object");
    if (typeof data === "string" && data.trim()) {
      try {
        const parsed = JSON.parse(data);
        if (Array.isArray(parsed)) return parsed.filter((d) => d && typeof d === "object");
      } catch {
        return [];
      }
    }
    return [];
  }, [data]);

  const series = useMemo(() => {
    if (Array.isArray(seriesProp) && seriesProp.length > 0) {
      return seriesProp.map((s, idx) => ({
        key: s.key,
        label: s.label ?? s.key,
        color: s.color ?? (idx === 0 ? primaryBarColor : idx === 1 ? secondaryBarColor : "#2563EB"),
      }));
    }
    const sample = chartData[0];
    if (sample && ("desktop" in sample || "mobile" in sample)) {
      const list = [];
      if ("desktop" in sample) list.push({ key: "desktop", label: primaryLabel, color: primaryBarColor });
      if ("mobile" in sample) list.push({ key: "mobile", label: secondaryLabel, color: secondaryBarColor });
      return list;
    }
    if (sample && "count" in sample) {
      return [{ key: "count", label: primaryLabel, color: primaryBarColor }];
    }
    return [{ key: "value", label: primaryLabel, color: primaryBarColor }];
  }, [seriesProp, chartData, primaryBarColor, secondaryBarColor, primaryLabel, secondaryLabel]);

  const activeSet = useMemo(() => {
    const out = new Set();
    const add = (v) => {
      if (Array.isArray(v)) v.forEach(add);
      else if (v !== undefined && v !== null && v !== "") out.add(String(v));
    };
    add(activeKey);
    add(activeLabel);
    return out;
  }, [activeKey, activeLabel]);

  const fmtVal = (n) => {
    if (typeof valueFormatter === "function") return valueFormatter(n);
    if (!Number.isFinite(n)) return "0";
    return Math.round(n).toLocaleString("en-US");
  };

  const legendVisible = showLegend !== undefined ? Boolean(showLegend) : series.length > 1;

  const isEmpty = chartData.length === 0;
  const maxRaw = useMemo(() => {
    if (isEmpty) return 0;
    let m = 0;
    for (const d of chartData) {
      if (mode === "stacked" && series.length > 1) {
        const sum = series.reduce((acc, s) => acc + safeNum(d[s.key]), 0);
        if (sum > m) m = sum;
      } else {
        for (const s of series) {
          const v = safeNum(d[s.key]);
          if (v > m) m = v;
        }
      }
    }
    return m;
  }, [chartData, series, mode, isEmpty]);

  const roundedMax = niceMax(maxRaw);

  const openTooltip = (e, item, activeSeriesKey) => {
    if (!showTooltip) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setHovered({
      cx: rect.left + rect.width / 2,
      top: rect.top,
      bottom: rect.bottom,
      item,
      activeSeriesKey,
    });
  };

  const tooltipNode = useMemo(() => {
    if (!portalContainer || !hovered || typeof window === "undefined") return null;
    const tipW = 190;
    const margin = 10;
    const left = Math.max(margin, Math.min(hovered.cx - tipW / 2, window.innerWidth - tipW - margin));
    const placeBelow = hovered.top < 110;
    const top = placeBelow ? hovered.bottom + 8 : hovered.top - 8;
    const lbl = getItemLabel(hovered.item, labelKey);
    const total = series.reduce((acc, s) => acc + safeNum(hovered.item[s.key]), 0);

    return /*#__PURE__*/_jsxs(motion.div, {
      initial: { opacity: 0, y: placeBelow ? -3 : 3 },
      animate: { opacity: 1, y: 0 },
      transition: { duration: 0.12 },
      style: {
        position: "fixed",
        left,
        top,
        minWidth: 148,
        maxWidth: 236,
        transform: placeBelow ? "none" : "translateY(-100%)",
        backgroundColor: tooltipBg,
        border: `1px solid ${tooltipBorder}`,
        borderRadius: 8,
        padding: "7px 10px",
        boxShadow: "0 8px 24px rgba(15, 23, 42, 0.12), 0 1px 2px rgba(15, 23, 42, 0.05)",
        pointerEvents: "none",
        zIndex: 1300,
        fontFamily: FONT_SANS,
        color: "#111827",
      },
      children: [
        /*#__PURE__*/_jsx("div", {
          style: {
            margin: "0 0 4px",
            fontWeight: 500,
            fontSize: 12,
            color: "#111827",
            overflowWrap: "break-word",
          },
          children: hovered.item.fullLabel || lbl,
        }),
        series.map((s) => {
          const val = safeNum(hovered.item[s.key]);
          const isFocus = hovered.activeSeriesKey === s.key;
          return /*#__PURE__*/_jsxs(
            "div",
            {
              style: {
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                fontSize: 11,
                lineHeight: 1.5,
                color: isFocus ? "#111827" : textColor,
                fontWeight: isFocus ? 500 : 400,
              },
              children: [
                /*#__PURE__*/_jsxs("span", {
                  style: { display: "inline-flex", alignItems: "center", gap: 6 },
                  children: [
                    /*#__PURE__*/_jsx("span", {
                      style: {
                        width: 7,
                        height: 7,
                        borderRadius: 2,
                        backgroundColor: s.color,
                        flexShrink: 0,
                      },
                    }),
                    s.label,
                  ],
                }),
                /*#__PURE__*/_jsx("span", {
                  style: { fontFamily: FONT_MONO, fontVariantNumeric: "tabular-nums" },
                  children: `${fmtVal(val)} ${unit}`,
                }),
              ],
            },
            s.key
          );
        }),
        series.length > 1 &&
          /*#__PURE__*/_jsxs("div", {
            style: {
              marginTop: 3,
              paddingTop: 3,
              borderTop: "1px solid #F3F4F6",
              display: "flex",
              justifyContent: "space-between",
              fontSize: 10.5,
              color: "#6B7280",
              fontFamily: FONT_MONO,
              fontVariantNumeric: "tabular-nums",
            },
            children: [
              /*#__PURE__*/_jsx("span", { style: { fontFamily: FONT_SANS }, children: "合计" }),
              /*#__PURE__*/_jsx("span", { children: `${fmtVal(total)} ${unit}` }),
            ],
          }),
        hovered.item.note &&
          /*#__PURE__*/_jsx("div", {
            style: {
              marginTop: 3,
              paddingTop: 3,
              borderTop: "1px solid #F3F4F6",
              fontSize: 10,
              color: "#6B7280",
            },
            children: hovered.item.note,
          }),
      ],
    });
  }, [portalContainer, hovered, labelKey, series, tooltipBg, tooltipBorder, textColor, unit]);

  const containerStyle = {
    width: "100%",
    backgroundColor: borderless ? "transparent" : backgroundColor,
    borderRadius: borderless ? 0 : 12,
    padding: borderless ? 0 : 16,
    boxSizing: "border-box",
    border: borderless ? "none" : `1px solid ${gridColor}`,
    fontFamily: FONT_SANS,
    position: "relative",
    display: "flex",
    flexDirection: "column",
    ...style,
  };

  if (isEmpty || maxRaw === 0) {
    return /*#__PURE__*/_jsxs("div", {
      ref: wrapRef,
      className,
      "data-bar-chart": "2861",
      style: containerStyle,
      children: [
        (title || subtitle) &&
          /*#__PURE__*/_jsxs("div", {
            style: { marginBottom: 8, display: "flex", alignItems: "baseline", gap: 8 },
            children: [
              title && /*#__PURE__*/_jsx("span", { style: { fontSize: 13.5, fontWeight: 500, color: "#111827" }, children: title }),
              subtitle && /*#__PURE__*/_jsx("span", { style: { fontSize: 11.5, color: axisColor }, children: subtitle }),
            ],
          }),
        /*#__PURE__*/_jsx("div", {
          style: {
            minHeight: Math.min(height, 140),
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 12.5,
            color: axisColor,
          },
          children: emptyText,
        }),
      ],
    });
  }

  // Horizontal orientation (crisp Top Institutions / Authors / Subtags / Process rankings)
  if (orientation === "horizontal") {
    const responsiveLabelW = Math.min(labelWidth, Math.max(96, Math.floor(wrapW * 0.42)));
    const primarySeries = series[0];
    const isMulti = series.length > 1;
    const clickable = typeof onBarClick === "function";

    return /*#__PURE__*/_jsxs("div", {
      ref: wrapRef,
      className,
      "data-bar-chart": "2861",
      "data-orientation": "horizontal",
      style: containerStyle,
      onMouseLeave: () => setHovered(null),
      children: [
        (title || subtitle) &&
          /*#__PURE__*/_jsxs("div", {
            style: { marginBottom: 10, display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 },
            children: [
              title && /*#__PURE__*/_jsx("span", { style: { fontSize: 13.5, fontWeight: 500, color: "#111827" }, children: title }),
              subtitle && /*#__PURE__*/_jsx("span", { style: { fontSize: 11.5, color: axisColor }, children: subtitle }),
            ],
          }),
        /*#__PURE__*/_jsx("div", {
          style: { display: "flex", flexDirection: "column", gap: 4, width: "100%" },
          children: chartData.map((item, idx) => {
            const lbl = getItemLabel(item, labelKey);
            const id = getItemId(item, labelKey);
            const isActive = activeSet.has(id) || activeSet.has(lbl);
            const dim = activeSet.size > 0 && !isActive;
            const total = isMulti
              ? series.reduce((acc, s) => acc + safeNum(item[s.key]), 0)
              : safeNum(item[primarySeries.key]);
            const pct = roundedMax > 0 ? Math.min(100, (total / maxRaw) * 100) : 0;
            const isRowHover = hovered && hovered.item === item;

            return /*#__PURE__*/_jsxs(
              "button",
              {
                type: "button",
                title: `${item.fullLabel || lbl}: ${fmtVal(total)} ${unit}`,
                onClick: () => clickable && onBarClick(item, primarySeries.key, idx),
                onMouseEnter: (e) => openTooltip(e, item, primarySeries.key),
                onFocus: (e) => openTooltip(e, item, primarySeries.key),
                onBlur: () => setHovered(null),
                style: {
                  all: "unset",
                  boxSizing: "border-box",
                  display: "grid",
                  gridTemplateColumns: `${responsiveLabelW}px minmax(0, 1fr)${showValues ? " 46px" : ""}`,
                  alignItems: "center",
                  gap: 10,
                  height: rowHeight,
                  padding: "0 6px",
                  margin: "0 -6px",
                  borderRadius: 6,
                  background: isActive ? "#F3F4F6" : isRowHover ? "#F7F7F8" : "transparent",
                  opacity: dim ? 0.4 : 1,
                  cursor: clickable ? "pointer" : "default",
                  transition: "background-color 0.12s ease, opacity 0.14s ease",
                },
                children: [
                  /*#__PURE__*/_jsx("span", {
                    style: {
                      fontSize: 12,
                      fontWeight: isActive ? 500 : 400,
                      color: isActive ? "#111827" : textColor,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      textAlign: "left",
                    },
                    children: lbl,
                  }),
                  /*#__PURE__*/_jsx("div", {
                    style: {
                      position: "relative",
                      width: "100%",
                      height: Math.max(8, Math.min(14, rowHeight - 14)),
                      borderRadius: barRadius,
                      background: "#F4F4F5",
                      overflow: "hidden",
                      display: "flex",
                    },
                    children: isMulti
                      ? series.map((s) => {
                          const segPct = maxRaw > 0 ? (safeNum(item[s.key]) / maxRaw) * 100 : 0;
                          return /*#__PURE__*/_jsx(
                            motion.span,
                            {
                              initial: animateOnLoad && !reducedMotion ? { width: "0%" } : false,
                              animate: { width: `${segPct.toFixed(2)}%` },
                              transition: reducedMotion ? { duration: 0 } : { duration: 0.35, ease: [0.22, 1, 0.36, 1] },
                              style: {
                                height: "100%",
                                backgroundColor: s.color,
                                display: "block",
                              },
                            },
                            s.key
                          );
                        })
                      : /*#__PURE__*/_jsx(motion.span, {
                          initial: animateOnLoad && !reducedMotion ? { width: "0%" } : false,
                          animate: { width: `${pct.toFixed(2)}%` },
                          transition: reducedMotion
                            ? { duration: 0 }
                            : { duration: 0.36, delay: Math.min(idx * 0.015, 0.2), ease: [0.22, 1, 0.36, 1] },
                          style: {
                            height: "100%",
                            borderRadius: barRadius,
                            backgroundColor: isActive ? "#2563EB" : primarySeries.color,
                            display: "block",
                          },
                        }),
                  }),
                  showValues &&
                    /*#__PURE__*/_jsx("span", {
                      style: {
                        fontFamily: FONT_MONO,
                        fontVariantNumeric: "tabular-nums",
                        fontSize: 11.5,
                        fontWeight: isActive ? 500 : 400,
                        color: isActive ? "#111827" : axisColor,
                        textAlign: "right",
                        whiteSpace: "nowrap",
                      },
                      children: fmtVal(total),
                    }),
                ],
              },
              `${id}-${idx}`
            );
          }),
        }),
        legendVisible &&
          /*#__PURE__*/_jsx("div", {
            style: { display: "flex", justifyContent: "center", gap: 18, paddingTop: 10, flexWrap: "wrap" },
            children: series.map((s) =>
              /*#__PURE__*/_jsxs(
                "div",
                {
                  style: { display: "flex", alignItems: "center", gap: 6 },
                  children: [
                    /*#__PURE__*/_jsx("span", {
                      style: { width: 10, height: 10, borderRadius: 2.5, backgroundColor: s.color, display: "inline-block" },
                    }),
                    /*#__PURE__*/_jsx("span", { style: { fontSize: 11.5, color: textColor, fontWeight: 500 }, children: s.label }),
                  ],
                },
                s.key
              )
            ),
          }),
        portalContainer && tooltipNode && /*#__PURE__*/createPortal(tooltipNode, portalContainer),
      ],
    });
  }

  // Vertical orientation (original Dakota #2861 SVG geometry, extended for 1–3+ series & grouped/stacked)
  const svgWidth = Math.max(280, Math.round(wrapW - (borderless ? 0 : 32)));
  const svgHeight = Math.max(120, Math.round(height));
  const padding = { top: 14, right: 12, bottom: showXAxis ? 28 : 8, left: showYAxis ? 42 : 10 };
  const chartAreaWidth = Math.max(40, svgWidth - padding.left - padding.right);
  const chartAreaHeight = Math.max(40, svgHeight - padding.top - padding.bottom);
  const baseY = padding.top + chartAreaHeight;

  const gridLines = 5;
  const gridValues = Array.from({ length: gridLines }, (_, i) => (roundedMax / (gridLines - 1)) * i);

  const n = chartData.length;
  const groupWidth = chartAreaWidth / n;
  const groupInnerPad = Math.max(1.5, Math.min(8, groupWidth * 0.14));
  const usableGroupW = Math.max(2, groupWidth - groupInnerPad * 2);
  const numS = series.length;
  const effGap = mode === "stacked" || numS === 1 ? 0 : Math.min(barGap, Math.max(0.5, usableGroupW * 0.12));
  const barWidth =
    mode === "stacked" || numS === 1
      ? Math.max(2, Math.min(44, usableGroupW))
      : Math.max(1.5, (usableGroupW - effGap * (numS - 1)) / numS);
  const totalBarsW = mode === "stacked" || numS === 1 ? barWidth : barWidth * numS + effGap * (numS - 1);
  const safeRx = Math.min(barRadius, barWidth / 2);

  const maxXLabels = Math.max(2, Math.floor(chartAreaWidth / 38));
  const xStep = Math.max(1, Math.ceil(n / maxXLabels));
  const clickable = typeof onBarClick === "function";

  return /*#__PURE__*/_jsxs("div", {
    ref: wrapRef,
    className,
    "data-bar-chart": "2861",
    "data-orientation": "vertical",
    style: containerStyle,
    onMouseLeave: () => setHovered(null),
    children: [
      (title || subtitle) &&
        /*#__PURE__*/_jsxs("div", {
          style: { marginBottom: 8, display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 },
          children: [
            title && /*#__PURE__*/_jsx("span", { style: { fontSize: 13.5, fontWeight: 500, color: "#111827" }, children: title }),
            subtitle && /*#__PURE__*/_jsx("span", { style: { fontSize: 11.5, color: axisColor }, children: subtitle }),
          ],
        }),
      /*#__PURE__*/_jsx("div", {
        style: { flex: 1, minHeight: 0, position: "relative" },
        children: /*#__PURE__*/_jsxs("svg", {
          width: "100%",
          height: svgHeight,
          viewBox: `0 0 ${svgWidth} ${svgHeight}`,
          style: { display: "block" },
          children: [
            showGrid &&
              gridValues.map((value, i) => {
                const y = padding.top + ((roundedMax - value) / roundedMax) * chartAreaHeight;
                return /*#__PURE__*/_jsx(
                  "line",
                  {
                    x1: padding.left,
                    y1: y,
                    x2: svgWidth - padding.right,
                    y2: y,
                    stroke: i === 0 ? "#D1D5DB" : gridColor,
                    strokeDasharray: i === 0 ? undefined : "4 4",
                    strokeWidth: 1,
                  },
                  `grid-${i}`
                );
              }),
            showYAxis &&
              gridValues.map((value, i) => {
                const y = padding.top + ((roundedMax - value) / roundedMax) * chartAreaHeight;
                return /*#__PURE__*/_jsx(
                  "text",
                  {
                    x: padding.left - 7,
                    y: y + 3.5,
                    textAnchor: "end",
                    fill: axisColor,
                    fontFamily: FONT_MONO,
                    fontSize: 10,
                    style: { fontVariantNumeric: "tabular-nums" },
                    children: fmtVal(value),
                  },
                  `yaxis-${i}`
                );
              }),
            chartData.map((item, index) => {
              const lbl = getItemLabel(item, labelKey);
              const id = getItemId(item, labelKey);
              const isActive = activeSet.has(id) || activeSet.has(lbl);
              const dim = activeSet.size > 0 && !isActive;
              const groupX = padding.left + index * groupWidth;
              const startX = groupX + (groupWidth - totalBarsW) / 2;
              const showTick =
                n <= 12 || index === 0 || index === n - 1 || index % xStep === 0 || isActive;
              const displayTick =
                typeof xAxisFormatter === "function"
                  ? xAxisFormatter(lbl, item, index)
                  : n > 16 && /^\d{4}$/.test(lbl)
                  ? lbl === "2016" && item.note
                    ? "16*"
                    : index === 0 || index === n - 1
                    ? lbl
                    : lbl.slice(2)
                  : lbl;

              let stackCursor = baseY;

              return /*#__PURE__*/_jsxs(
                "g",
                {
                  style: { opacity: dim ? 0.35 : 1, transition: "opacity 0.14s ease" },
                  children: [
                    /*#__PURE__*/_jsx("rect", {
                      x: groupX,
                      y: padding.top,
                      width: groupWidth,
                      height: chartAreaHeight,
                      fill: hovered && hovered.item === item ? "rgba(15, 23, 42, 0.03)" : "transparent",
                      style: { cursor: clickable ? "pointer" : showTooltip ? "default" : "default" },
                      onMouseEnter: (e) => openTooltip(e, item, series[0]?.key),
                      onClick: () => clickable && onBarClick(item, series[0]?.key, index),
                    }),
                    series.map((s, si) => {
                      const val = safeNum(item[s.key]);
                      const h = roundedMax > 0 ? Math.max(0, (val / roundedMax) * chartAreaHeight) : 0;
                      const rx = mode === "stacked" ? (si === numS - 1 ? safeRx : 0) : safeRx;
                      const bx = mode === "stacked" ? startX : startX + si * (barWidth + effGap);
                      const by = mode === "stacked" ? stackCursor - h : baseY - h;
                      if (mode === "stacked") stackCursor -= h;
                      if (h <= 0) return null;
                      return /*#__PURE__*/_jsx(
                        motion.rect,
                        {
                          x: bx,
                          width: barWidth,
                          fill: s.color,
                          rx,
                          initial:
                            animateOnLoad && !reducedMotion
                              ? { height: 0, y: baseY }
                              : { height: h, y: by },
                          animate: { height: h, y: by },
                          transition: reducedMotion
                            ? { duration: 0 }
                            : {
                                duration: 0.42,
                                delay: Math.min(index * 0.014 + si * 0.02, 0.28),
                                ease: [0.22, 1, 0.36, 1],
                              },
                          style: { cursor: clickable ? "pointer" : showTooltip ? "pointer" : "default" },
                          onMouseEnter: (e) => openTooltip(e, item, s.key),
                          onClick: (e) => {
                            e.stopPropagation();
                            if (clickable) onBarClick(item, s.key, index);
                          },
                        },
                        `${s.key}-${index}`
                      );
                    }),
                    showXAxis &&
                      showTick &&
                      /*#__PURE__*/_jsx("text", {
                        x: groupX + groupWidth / 2,
                        y: baseY + 17,
                        textAnchor: "middle",
                        fill: isActive ? "#111827" : axisColor,
                        fontWeight: isActive ? 500 : 400,
                        fontFamily: /^\d{2,4}\*?$/.test(displayTick) ? FONT_MONO : FONT_SANS,
                        fontSize: n > 18 ? 9.5 : 11,
                        style: { fontVariantNumeric: "tabular-nums" },
                        children: displayTick,
                      }),
                  ],
                },
                `bar-group-${id}-${index}`
              );
            }),
          ],
        }),
      }),
      legendVisible &&
        /*#__PURE__*/_jsx("div", {
          style: {
            display: "flex",
            justifyContent: "center",
            gap: 20,
            paddingTop: 10,
            flexShrink: 0,
            flexWrap: "wrap",
          },
          children: series.map((s) =>
            /*#__PURE__*/_jsxs(
              "div",
              {
                style: { display: "flex", alignItems: "center", gap: 6 },
                children: [
                  /*#__PURE__*/_jsx("div", {
                    style: { width: 10, height: 10, borderRadius: 2.5, backgroundColor: s.color },
                  }),
                  /*#__PURE__*/_jsx("span", {
                    style: { fontSize: 12, color: textColor, fontWeight: 500 },
                    children: s.label,
                  }),
                ],
              },
              s.key
            )
          ),
        }),
      portalContainer && tooltipNode && /*#__PURE__*/createPortal(tooltipNode, portalContainer),
    ],
  });
}

BarChart.displayName = "Bar Chart Diagram";
BarChart.__dakotaId = "2861";
BarChart.__dakotaMode = "surgical-adapter";

addPropertyControls(BarChart, {
  showGrid: { type: ControlType.Boolean, title: "Show Grid", defaultValue: true },
  showXAxis: { type: ControlType.Boolean, title: "Show X Axis", defaultValue: true },
  showYAxis: { type: ControlType.Boolean, title: "Show Y Axis", defaultValue: true },
  showTooltip: { type: ControlType.Boolean, title: "Show Tooltip", defaultValue: true },
  barRadius: { type: ControlType.Number, title: "Bar Radius", min: 0, max: 12, defaultValue: 3 },
  primaryBarColor: { type: ControlType.Color, title: "Primary Bar", defaultValue: "#18181B" },
  secondaryBarColor: { type: ControlType.Color, title: "Secondary Bar", defaultValue: "#71717A" },
});

export default BarChart;
