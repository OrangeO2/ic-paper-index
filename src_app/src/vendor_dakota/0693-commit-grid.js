/**
 * Dakota #0693 — Commit Grid (Topic × Year Heatmap Matrix surgical adapter from 0693-commit-grid.js)
 * Preserves 100% of original rounded-square cell geometry (`fillCell`, `cellSize`, `gap`, `cornerRadius`),
 * `baseRGBA` color parsing, crisp light grid rhythm, and ambient canvas mode when `rows` is omitted.
 * Surgical additions (data-driven mode when `rows` is passed):
 * - Real 14 Topic × 27 Year (2000–2026) heatmap matrix (`rows: [{ id, label, shortLabel?, total?, values, shares? }]`)
 * - `mode: 'count' | 'share'` (computes per-year column share % safely with zero divide-by-zero)
 * - Refined cool-slate / soft-blue sequential 5-step ramp (cohesive w/ #3048 & #2861, NO acid green!)
 * - Interactive cell / row / column cross-filter callbacks: `onSelectCell(topic, year, meta)`,
 *   `onSelectRow(topic, row)`, `onSelectCol(year, colTotal)`
 * - Floating viewport-clamped portal tooltip (zero viewport overflow!)
 * - Subtle `16*` marker and legend note for `CICC 2016 未举办 (0)`
 * - Responsive horizontal scroll wrapper (0px page horizontal overflow on tablet/mobile)
 * - F4 var(--font-sans) + var(--font-mono) tabular-nums
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useRef, useMemo, useCallback, useState } from "react";
import { createPortal } from "react-dom";
import { addPropertyControls, ControlType } from "framer";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

const DEFAULT_YEARS = Array.from({ length: 27 }, (_, i) => 2000 + i);
const DEFAULT_RAMP = ["#F3F4F6", "#E6EEF9", "#C5D8F4", "#8DB3EB", "#4F83DC", "#1E4FA0"];

function parseColorRGBA(baseColor) {
  const fallback = { r: 37, g: 99, b: 235, a: 1 };
  if (!baseColor) return fallback;
  const rgbMatch = baseColor.match(
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)/i
  );
  if (rgbMatch) {
    return {
      r: parseFloat(rgbMatch[1]),
      g: parseFloat(rgbMatch[2]),
      b: parseFloat(rgbMatch[3]),
      a: rgbMatch[4] !== undefined ? parseFloat(rgbMatch[4]) : 1,
    };
  }
  let hex = String(baseColor).replace("#", "").trim();
  if (hex.length === 3) hex = hex.split("").map((c) => c + c).join("");
  if (hex.length >= 6) {
    const r = parseInt(hex.substring(0, 2), 16);
    const g = parseInt(hex.substring(2, 4), 16);
    const b = parseInt(hex.substring(4, 6), 16);
    const a = hex.length >= 8 ? parseInt(hex.substring(6, 8), 16) / 255 : 1;
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return { r, g, b, a };
  }
  return fallback;
}

function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function fillCell(ctx, x, y, size, radius, hasRoundRect) {
  if (radius <= 0) {
    ctx.fillRect(x, y, size, size);
    return;
  }
  ctx.beginPath();
  if (hasRoundRect) {
    ctx.roundRect(x, y, size, size, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + size, y, x + size, y + size, radius);
    ctx.arcTo(x + size, y + size, x, y + size, radius);
    ctx.arcTo(x, y + size, x, y, radius);
    ctx.arcTo(x, y, x + size, y, radius);
    ctx.closePath();
  }
  ctx.fill();
}

function mixWithWhite(rgb, t) {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(255 - (255 - rgb.r) * k);
  const g = Math.round(255 - (255 - rgb.g) * k);
  const b = Math.round(255 - (255 - rgb.b) * k);
  return `rgb(${r}, ${g}, ${b})`;
}

function buildRamp(baseColor, customRamp) {
  if (Array.isArray(customRamp) && customRamp.length >= 2) return customRamp;
  if (!baseColor || baseColor.toLowerCase() === "#2563eb") return DEFAULT_RAMP;
  const rgb = parseColorRGBA(baseColor);
  return [
    "#F3F4F6",
    mixWithWhite(rgb, 0.16),
    mixWithWhite(rgb, 0.34),
    mixWithWhite(rgb, 0.56),
    mixWithWhite(rgb, 0.78),
    mixWithWhite(rgb, 0.96),
  ];
}

function getBucket(val, maxVal, steps) {
  if (!Number.isFinite(val) || val <= 0 || !Number.isFinite(maxVal) || maxVal <= 0) return 0;
  // Gentle sqrt curve preserves contrast between moderate and peak cells
  const norm = Math.sqrt(Math.min(1, val / maxVal));
  const bucket = Math.ceil(norm * (steps - 1));
  return Math.max(1, Math.min(steps - 1, bucket));
}

function AmbientCommitGrid({ baseColor = "#2563EB", cellSize = 12, gap = 4, cornerRadius = 2, style }) {
  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const baseRGBA = useMemo(() => parseColorRGBA(baseColor), [baseColor]);

  const draw = useCallback(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const rect = container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const total = cellSize + gap;
    const cols = Math.max(0, Math.floor((rect.width + gap) / total));
    const rows = Math.max(0, Math.floor((rect.height + gap) / total));
    const radius = cellSize >= 3 ? Math.min(cornerRadius, cellSize / 2) : 0;
    const hasRoundRect = typeof ctx.roundRect === "function";
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.fillStyle = `rgb(${baseRGBA.r}, ${baseRGBA.g}, ${baseRGBA.b})`;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.globalAlpha = (0.06 + hash2(c + 0.5, r + 0.5) * 0.24) * baseRGBA.a;
        fillCell(ctx, c * total, r * total, cellSize, radius, hasRoundRect);
      }
    }
    ctx.globalAlpha = 1;
  }, [baseRGBA, cellSize, gap, cornerRadius]);

  useEffect(() => {
    draw();
    if (!containerRef.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(draw);
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [draw]);

  return /*#__PURE__*/_jsx("div", {
    ref: containerRef,
    style: { position: "relative", width: "100%", height: "100%", overflow: "hidden", ...style },
    children: /*#__PURE__*/_jsx("canvas", { ref: canvasRef, style: { display: "block", width: "100%", height: "100%" } }),
  });
}

/**
 * Commit Grid — Topic × Year Heatmap Matrix
 *
 * @framerSupportedLayoutWidth any
 * @framerSupportedLayoutHeight any
 */
export default function CommitGrid(props) {
  if (!Array.isArray(props.rows)) {
    return /*#__PURE__*/_jsx(AmbientCommitGrid, {
      baseColor: props.baseColor ?? "#2563EB",
      cellSize: props.cellSize ?? 12,
      gap: props.gap ?? 4,
      cornerRadius: props.cornerRadius ?? 2,
      style: props.style,
    });
  }
  return /*#__PURE__*/_jsx(HeatmapCommitGrid, { ...props });
}

function HeatmapCommitGrid(props) {
  const {
    rows,
    years: yearsProp = DEFAULT_YEARS,
    mode = "count",
    activeTopic = null,
    activeYear = null,
    activeCell = null,
    onSelectCell,
    onSelectRow,
    onSelectCol,
    baseColor = "#2563EB",
    colorRamp,
    cellSize = 18,
    gap = 3,
    cornerRadius = 3,
    labelWidth = 148,
    showRowTotals = true,
    showLegend = true,
    highlightYear = 2016,
    highlightNote = "16* · 2016 年 CICC 未举办",
    emptyText = "暂无数据",
    className,
    style,
  } = props;

  const [hovered, setHovered] = useState(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const years = useMemo(
    () => (Array.isArray(yearsProp) && yearsProp.length > 0 ? yearsProp : DEFAULT_YEARS),
    [yearsProp]
  );

  const ramp = useMemo(() => buildRamp(baseColor, colorRamp), [baseColor, colorRamp]);

  const activeTopicSet = useMemo(() => {
    if (Array.isArray(activeTopic)) return new Set(activeTopic.filter(Boolean));
    if (activeTopic) return new Set([activeTopic]);
    return new Set();
  }, [activeTopic]);

  const { colTotals, maxMetric, normalizedRows } = useMemo(() => {
    const totals = years.map(() => 0);
    const norm = rows.map((row) => {
      const vals = years.map((_, c) => {
        const v = Number(row.values?.[c] ?? 0);
        const safe = Number.isFinite(v) && v > 0 ? v : 0;
        totals[c] += safe;
        return safe;
      });
      const total =
        typeof row.total === "number" && Number.isFinite(row.total)
          ? row.total
          : vals.reduce((a, b) => a + b, 0);
      return { ...row, _vals: vals, _total: total };
    });

    let maxVal = 0;
    for (const r of norm) {
      for (let c = 0; c < years.length; c++) {
        const metric =
          mode === "share"
            ? r.shares && Number.isFinite(Number(r.shares[c]))
              ? Number(r.shares[c])
              : totals[c] > 0
              ? (r._vals[c] / totals[c]) * 100
              : 0
            : r._vals[c];
        if (metric > maxVal) maxVal = metric;
      }
    }
    return { colTotals: totals, maxMetric: maxVal, normalizedRows: norm };
  }, [rows, years, mode]);

  const handleCellEnter = (e, row, colIdx, count, share) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHovered({
      topicId: row.id ?? row.label,
      label: row.label,
      rowTotal: row._total,
      year: years[colIdx],
      colTotal: colTotals[colIdx],
      count,
      share,
      cx: rect.left + rect.width / 2,
      top: rect.top,
      bottom: rect.bottom,
    });
  };

  const tooltipNode = useMemo(() => {
    if (!mounted || !hovered || typeof window === "undefined") return null;
    const tipW = 196;
    const margin = 10;
    const left = Math.max(margin, Math.min(hovered.cx - tipW / 2, window.innerWidth - tipW - margin));
    const placeBelow = hovered.top < 96;
    const top = placeBelow ? hovered.bottom + 8 : hovered.top - 8;

    return /*#__PURE__*/_jsxs("div", {
      role: "tooltip",
      style: {
        position: "fixed",
        left,
        top,
        width: tipW,
        transform: placeBelow ? "none" : "translateY(-100%)",
        background: "#FFFFFF",
        border: "1px solid #E5E7EB",
        borderRadius: 8,
        padding: "7px 10px",
        boxShadow: "0 8px 24px rgba(15, 23, 42, 0.12), 0 1px 2px rgba(15, 23, 42, 0.05)",
        pointerEvents: "none",
        zIndex: 1300,
        fontFamily: FONT_SANS,
        fontSize: 11.5,
        lineHeight: 1.45,
        color: "#111827",
        boxSizing: "border-box",
      },
      children: [
        /*#__PURE__*/_jsx("div", {
          style: { fontWeight: 500, color: "#111827", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
          children: hovered.label,
        }),
        /*#__PURE__*/_jsxs("div", {
          style: {
            marginTop: 2,
            display: "flex",
            justifyContent: "space-between",
            fontFamily: FONT_MONO,
            fontVariantNumeric: "tabular-nums",
            fontSize: 11,
            color: "#374151",
          },
          children: [
            /*#__PURE__*/_jsx("span", { children: `${hovered.year} 年` }),
            /*#__PURE__*/_jsx("span", {
              style: { fontWeight: 500 },
              children: `${hovered.count.toLocaleString("en-US")} 篇 (${hovered.share.toFixed(1)}%)`,
            }),
          ],
        }),
        /*#__PURE__*/_jsxs("div", {
          style: {
            marginTop: 1,
            fontSize: 10,
            color: "#6B7280",
            fontFamily: FONT_MONO,
            fontVariantNumeric: "tabular-nums",
          },
          children: [
            `该年总计 ${hovered.colTotal.toLocaleString("en-US")} · 主题累计 ${hovered.rowTotal.toLocaleString("en-US")}`,
          ],
        }),
        hovered.year === highlightYear &&
          /*#__PURE__*/_jsx("div", {
            style: {
              marginTop: 3,
              paddingTop: 3,
              borderTop: "1px solid #F3F4F6",
              fontSize: 10,
              color: "#6B7280",
            },
            children: "注：2016 年 CICC 未举办",
          }),
      ],
    });
  }, [mounted, hovered, highlightYear]);

  if (normalizedRows.length === 0) {
    return /*#__PURE__*/_jsx("div", {
      className,
      "data-commit-grid": "0693",
      style: {
        padding: "32px 16px",
        textAlign: "center",
        fontSize: 13,
        color: "#6B7280",
        fontFamily: FONT_SANS,
        ...style,
      },
      children: emptyText,
    });
  }

  const gridTemplateCols = `minmax(${Math.min(labelWidth, 124)}px, ${labelWidth}px) repeat(${years.length}, minmax(${cellSize}px, 1fr))${
    showRowTotals ? " 46px" : ""
  }`;
  const minInnerWidth =
    labelWidth + years.length * (cellSize + gap) + (showRowTotals ? 50 : 0);

  return /*#__PURE__*/_jsxs("div", {
    className,
    "data-commit-grid": "0693",
    style: {
      position: "relative",
      width: "100%",
      fontFamily: FONT_SANS,
      boxSizing: "border-box",
      ...style,
    },
    children: [
      /*#__PURE__*/_jsx("div", {
        style: {
          width: "100%",
          overflowX: "auto",
          WebkitOverflowScrolling: "touch",
          paddingBottom: 4,
        },
        onMouseLeave: () => setHovered(null),
        children: /*#__PURE__*/_jsxs("div", {
          style: { minWidth: minInnerWidth, display: "flex", flexDirection: "column", gap },
          children: [
            /*#__PURE__*/_jsxs("div", {
              style: {
                display: "grid",
                gridTemplateColumns: gridTemplateCols,
                gap,
                alignItems: "end",
                paddingBottom: 3,
              },
              children: [
                /*#__PURE__*/_jsx("span", {
                  style: { fontSize: 10.5, color: "#9CA3AF", paddingRight: 6 },
                  children: "主题 / 年份",
                }),
                years.map((yr, c) => {
                  const isActiveCol = activeYear === yr;
                  const isHiatus = yr === highlightYear;
                  const shortYr = String(yr).slice(-2);
                  const showLabel =
                    years.length <= 16 ||
                    c === 0 ||
                    c === years.length - 1 ||
                    yr % 2 === 0 ||
                    isHiatus ||
                    isActiveCol;
                  return /*#__PURE__*/_jsx(
                    "button",
                    {
                      type: "button",
                      title: isHiatus ? `${yr}（CICC 2016 未举办）· 共 ${colTotals[c]} 篇` : `${yr} 年 · 共 ${colTotals[c]} 篇`,
                      onClick: () => onSelectCol && onSelectCol(yr, colTotals[c]),
                      style: {
                        all: "unset",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        height: 18,
                        fontFamily: FONT_MONO,
                        fontVariantNumeric: "tabular-nums",
                        fontSize: 9.5,
                        fontWeight: isActiveCol || isHiatus ? 500 : 400,
                        color: isActiveCol ? "#111827" : isHiatus ? "#374151" : "#6B7280",
                        borderBottom: isActiveCol
                          ? "1.5px solid #111827"
                          : isHiatus
                          ? "1px dashed #9CA3AF"
                          : "1px solid transparent",
                        cursor: onSelectCol ? "pointer" : "default",
                        userSelect: "none",
                        whiteSpace: "nowrap",
                      },
                      children: showLabel ? (isHiatus ? `${shortYr}*` : shortYr) : "",
                    },
                    yr
                  );
                }),
                showRowTotals &&
                  /*#__PURE__*/_jsx("span", {
                    style: {
                      fontSize: 10,
                      color: "#9CA3AF",
                      textAlign: "right",
                      fontFamily: FONT_SANS,
                      paddingLeft: 4,
                    },
                    children: "合计",
                  }),
              ],
            }),
            normalizedRows.map((row) => {
              const rowId = row.id ?? row.label;
              const isRowActive = activeTopicSet.has(rowId) || activeTopicSet.has(row.label);
              const dimRow = activeTopicSet.size > 0 && !isRowActive;
              return /*#__PURE__*/_jsxs(
                "div",
                {
                  style: {
                    display: "grid",
                    gridTemplateColumns: gridTemplateCols,
                    gap,
                    alignItems: "center",
                    opacity: dimRow ? 0.36 : 1,
                    transition: "opacity 0.16s ease",
                  },
                  children: [
                    /*#__PURE__*/_jsx("button", {
                      type: "button",
                      title: `${row.label} (${row._total.toLocaleString("en-US")} 篇)`,
                      onClick: () => onSelectRow && onSelectRow(rowId, row),
                      style: {
                        all: "unset",
                        display: "block",
                        paddingRight: 8,
                        fontSize: 11.5,
                        fontWeight: isRowActive ? 500 : 400,
                        color: isRowActive ? "#111827" : "#374151",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        cursor: onSelectRow ? "pointer" : "default",
                        lineHeight: `${cellSize}px`,
                      },
                      children: row.shortLabel || row.label,
                    }),
                    years.map((yr, c) => {
                      const count = row._vals[c];
                      const share =
                        row.shares && Number.isFinite(Number(row.shares[c]))
                          ? Number(row.shares[c])
                          : colTotals[c] > 0
                          ? (count / colTotals[c]) * 100
                          : 0;
                      const metric = mode === "share" ? share : count;
                      const bucket = getBucket(metric, maxMetric, ramp.length);
                      const bg = ramp[bucket];
                      const isSelectedCell =
                        (activeCell && (activeCell.topic === rowId || activeCell.topic === row.label) && activeCell.year === yr) ||
                        (isRowActive && activeYear === yr);
                      const isColDim = activeYear !== null && activeYear !== yr && !isSelectedCell;
                      const isHoveredCell = hovered && hovered.topicId === rowId && hovered.year === yr;

                      return /*#__PURE__*/_jsx(
                        "button",
                        {
                          type: "button",
                          "data-topic": rowId,
                          "data-year": yr,
                          "aria-label": `${row.label} ${yr} 年：${count} 篇 (${share.toFixed(1)}%)`,
                          onMouseEnter: (e) => handleCellEnter(e, row, c, count, share),
                          onFocus: (e) => handleCellEnter(e, row, c, count, share),
                          onBlur: () => setHovered(null),
                          onClick: () =>
                            onSelectCell &&
                            onSelectCell(rowId, yr, { count, share, label: row.label, rowTotal: row._total }),
                          style: {
                            all: "unset",
                            display: "block",
                            width: "100%",
                            height: cellSize,
                            minWidth: cellSize,
                            borderRadius: cornerRadius,
                            backgroundColor: bg,
                            opacity: isColDim ? 0.42 : 1,
                            boxSizing: "border-box",
                            border: isSelectedCell
                              ? "1.5px solid #111827"
                              : isHoveredCell
                              ? "1px solid #374151"
                              : "1px solid rgba(15, 23, 42, 0.04)",
                            transform: isHoveredCell ? "scale(1.12)" : "scale(1)",
                            position: "relative",
                            zIndex: isHoveredCell ? 3 : isSelectedCell ? 2 : 0,
                            cursor: onSelectCell ? "pointer" : "default",
                            transition: "transform 0.12s ease, opacity 0.14s ease, border-color 0.12s ease",
                          },
                        },
                        yr
                      );
                    }),
                    showRowTotals &&
                      /*#__PURE__*/_jsx("span", {
                        style: {
                          fontFamily: FONT_MONO,
                          fontVariantNumeric: "tabular-nums",
                          fontSize: 10.5,
                          color: isRowActive ? "#111827" : "#6B7280",
                          fontWeight: isRowActive ? 500 : 400,
                          textAlign: "right",
                          paddingLeft: 4,
                          whiteSpace: "nowrap",
                        },
                        children: row._total.toLocaleString("en-US"),
                      }),
                  ],
                },
                rowId
              );
            }),
          ],
        }),
      }),
      showLegend &&
        /*#__PURE__*/_jsxs("div", {
          style: {
            marginTop: 10,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
            fontSize: 11,
            color: "#6B7280",
          },
          children: [
            /*#__PURE__*/_jsx("span", { children: highlightNote }),
            /*#__PURE__*/_jsxs("div", {
              style: { display: "flex", alignItems: "center", gap: 4 },
              children: [
                /*#__PURE__*/_jsx("span", { children: "少" }),
                ramp.map((col, idx) =>
                  /*#__PURE__*/_jsx(
                    "span",
                    {
                      style: {
                        width: 11,
                        height: 11,
                        borderRadius: 2.5,
                        backgroundColor: col,
                        border: "1px solid rgba(15, 23, 42, 0.06)",
                        display: "inline-block",
                      },
                    },
                    idx
                  )
                ),
                /*#__PURE__*/_jsx("span", { children: "多" }),
                /*#__PURE__*/_jsx("span", {
                  style: {
                    marginLeft: 6,
                    fontFamily: FONT_MONO,
                    fontVariantNumeric: "tabular-nums",
                    fontSize: 10.5,
                    color: "#9CA3AF",
                  },
                  children:
                    mode === "share"
                      ? `峰值 ${maxMetric.toFixed(1)}%`
                      : `峰值 ${Math.round(maxMetric).toLocaleString("en-US")} 篇`,
                }),
              ],
            }),
          ],
        }),
      mounted && typeof document !== "undefined" && tooltipNode && /*#__PURE__*/createPortal(tooltipNode, document.body),
    ],
  });
}

CommitGrid.displayName = "Commit Grid";
CommitGrid.__dakotaId = "0693";
CommitGrid.__dakotaMode = "surgical-adapter";

addPropertyControls(CommitGrid, {
  baseColor: { type: ControlType.Color, title: "Base Color", defaultValue: "#2563EB" },
  cellSize: { type: ControlType.Number, title: "Cell Size", defaultValue: 18, min: 8, max: 32 },
  gap: { type: ControlType.Number, title: "Gap", defaultValue: 3, min: 1, max: 12 },
  cornerRadius: { type: ControlType.Number, title: "Corner Radius", defaultValue: 3, min: 0, max: 8 },
});
