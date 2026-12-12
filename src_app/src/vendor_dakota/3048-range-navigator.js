/**
 * Dakota #3048 — Range Navigator (LIGHT-MODE surgical adapter from 3048-range-navigator.js)
 * Preserves 100% of original TOKENS.light palette (#ffffff, subtle gradient, rgba(0,0,0,0.09) hairlines,
 * dashed grid 2 5, crosshair 3 3, bottom miniature scrubber w/ dimmed mask bands, accent window frame,
 * 3×16 rx=1.5 pill drag handles, and motion.path area reveal).
 * Surgical modifications:
 * - Default `theme = "light"`, single refined engineering accent `#2563EB`
 * - Replaces hardcoded random currency walk with real `years: number[]` (2000–2026), `series: number[]`,
 *   and optional `venueBreakdown` (`{ isscc, cicc, jssc, note }`) for hover tooltip w/ YoY Δ
 * - Explicit subtle marker for `CICC 2016 未举办 (0)` when 2016 is in view
 * - Controlled `range: [y0, y1]` + `onChange(next)` + `onCommit(next)`
 * - Drag left handle, right handle, window band, click outside band to jump,
 *   keyboard ArrowLeft/ArrowRight (+Shift 5y)/Home/End, and dblclick reset to full range
 * - Sharp ResizeObserver vector layout (removes blurry CSS `zoom`) + safe 0 / flat / 1-point guards (0 NaN SVG attrs!)
 * - F4 var(--font-sans) + var(--font-mono) tabular-nums; unique React.useId() gradient ID
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { addPropertyControls, ControlType, useIsStaticRenderer } from "framer";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

const TOKENS = {
  light: {
    surface: "#f8fafc",
    card: "#ffffff",
    cardRaised: "linear-gradient(180deg, #ffffff 0%, #f7f9fb 100%)",
    hairline: "rgba(0, 0, 0, 0.09)",
    text: "#111827",
    textMuted: "#6B7280",
    grid: "rgba(15, 23, 42, 0.06)",
    axis: "#6B7280",
    navLine: "rgba(15, 23, 42, 0.34)",
    crosshair: "rgba(15, 23, 42, 0.24)",
    mask: "rgba(255, 255, 255, 0.72)",
    dotRing: "#ffffff",
  },
};

const DEFAULT_YEARS = Array.from({ length: 27 }, (_, i) => 2000 + i);
const AXIS_TICKS = [0, 0.25, 0.5, 0.75, 1];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function fmtCount(n) {
  if (!Number.isFinite(n)) return "0";
  return Math.round(n).toLocaleString("en-US");
}

function safeNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function niceUpperBound(maxVal) {
  if (!Number.isFinite(maxVal) || maxVal <= 0) return 4;
  if (maxVal <= 4) return 4;
  const exp = Math.pow(10, Math.floor(Math.log10(maxVal)));
  const frac = maxVal / exp;
  const nice = frac <= 1 ? 1 : frac <= 1.2 ? 1.2 : frac <= 1.6 ? 1.6 : frac <= 2 ? 2 : frac <= 2.4 ? 2.4 : frac <= 3 ? 3 : frac <= 4 ? 4 : frac <= 5 ? 5 : frac <= 6 ? 6 : frac <= 8 ? 8 : 10;
  return nice * exp;
}

/**
 * Range Navigator (Light Mode)
 *
 * @framerIntrinsicWidth 560
 * @framerIntrinsicHeight 254
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight auto
 */
export default function RangeNavigator(props) {
  const {
    years: yearsProp = DEFAULT_YEARS,
    series: seriesProp,
    venueBreakdown,
    range: controlledRange,
    defaultRange,
    onChange,
    onCommit,
    onPointClick,
    minSpan = 0,
    title = "",
    subtitle = "",
    unit = "篇",
    showAxis = true,
    showCrosshair = true,
    showCicc2016Marker = true,
    cicc2016Note = "CICC 2016 未举办 (0)",
    showResetButton = true,
    compact = false,
    height,
    navHeight,
    accent = "#2563EB",
    framed = false,
    className,
    style,
  } = props;

  const t = TOKENS.light;
  const uid = useId().replace(/:/g, "");
  const reducedMotion = useReducedMotion();
  const isStatic = useIsStaticRenderer();
  const reduced = Boolean(reducedMotion || isStatic);

  const years = useMemo(() => {
    if (Array.isArray(yearsProp) && yearsProp.length > 0) {
      return yearsProp.map((y) => Math.round(safeNum(y)));
    }
    return DEFAULT_YEARS;
  }, [yearsProp]);

  const len = years.length;
  const series = useMemo(() => {
    if (Array.isArray(seriesProp) && seriesProp.length > 0) {
      return years.map((_, i) => safeNum(seriesProp[i]));
    }
    return years.map(() => 0);
  }, [years, seriesProp]);

  const breakdownByYear = useMemo(() => {
    const map = new Map();
    if (!venueBreakdown) return map;
    if (Array.isArray(venueBreakdown)) {
      venueBreakdown.forEach((entry, i) => {
        if (!entry) return;
        const yr = entry.year !== undefined ? Number(entry.year) : years[i];
        if (Number.isFinite(yr)) map.set(yr, entry);
      });
    } else if (typeof venueBreakdown === "object") {
      for (const [k, v] of Object.entries(venueBreakdown)) {
        const yr = Number(k);
        if (Number.isFinite(yr) && v) map.set(yr, v);
      }
    }
    return map;
  }, [venueBreakdown, years]);

  const safeMinSpan = clamp(Math.round(safeNum(minSpan)), 0, Math.max(0, len - 1));

  const yearToIdx = useCallback(
    (y, fallback) => {
      if (len <= 0) return 0;
      const target = Number(y);
      if (!Number.isFinite(target)) return fallback;
      const exact = years.indexOf(target);
      if (exact >= 0) return exact;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < len; i++) {
        const d = Math.abs(years[i] - target);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      return best;
    },
    [years, len]
  );

  const rangeToWin = useCallback(
    (rng) => {
      if (!Array.isArray(rng) || rng.length < 2) {
        return { start: 0, end: Math.max(0, len - 1) };
      }
      let s = yearToIdx(rng[0], 0);
      let e = yearToIdx(rng[1], Math.max(0, len - 1));
      if (s > e) [s, e] = [e, s];
      if (e - s < safeMinSpan) {
        e = Math.min(len - 1, s + safeMinSpan);
        s = Math.max(0, e - safeMinSpan);
      }
      return { start: s, end: e };
    },
    [len, safeMinSpan, yearToIdx]
  );

  const isControlled = Array.isArray(controlledRange) && controlledRange.length >= 2;
  const [innerWin, setInnerWin] = useState(() => rangeToWin(defaultRange));
  const [dragWin, setDragWin] = useState(null);
  const win = dragWin ?? (isControlled ? rangeToWin(controlledRange) : innerWin);

  const [hover, setHover] = useState(null);
  const [draggingMode, setDraggingMode] = useState(null);

  const rootRef = useRef(null);
  const navRef = useRef(null);
  const mainRef = useRef(null);
  const dragRef = useRef(null);
  const latestWinRef = useRef(win);
  latestWinRef.current = win;

  const [rootW, setRootW] = useState(560);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setRootW((prev) => (Math.abs(prev - w) > 1 ? w : prev));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = Math.max(260, Math.round(rootW));
  const MAIN_H = height ?? (compact ? 98 : 164);
  const NAV_H = navHeight ?? (compact ? 34 : 44);
  const PAD = {
    l: 10,
    r: showAxis ? (compact ? 42 : 48) : 10,
    t: compact ? 14 : 18,
    b: compact ? 18 : 22,
  };
  const plotW = Math.max(40, W - PAD.l - PAD.r);
  const plotH = Math.max(24, MAIN_H - PAD.t - PAD.b);

  const emitChange = useCallback(
    (next) => {
      if (!isControlled) setInnerWin(next);
      if (onChange && len > 0) {
        onChange([years[next.start], years[next.end]]);
      }
    },
    [isControlled, onChange, years, len]
  );

  const emitCommit = useCallback(
    (next) => {
      if (onCommit && len > 0) {
        onCommit([years[next.start], years[next.end]]);
      }
    },
    [onCommit, years, len]
  );

  const resetRange = useCallback(() => {
    const full = { start: 0, end: Math.max(0, len - 1) };
    setDragWin(null);
    emitChange(full);
    emitCommit(full);
  }, [len, emitChange, emitCommit]);

  const pxToIdx = useCallback(
    (clientX) => {
      const r = navRef.current?.getBoundingClientRect();
      if (!r || r.width <= 0 || len <= 1) return 0;
      const svgX = ((clientX - r.left) / r.width) * W;
      return ((svgX - PAD.l) / plotW) * (len - 1);
    },
    [len, W, PAD.l, plotW]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onMove = (e) => {
      const d = dragRef.current;
      if (!d || len <= 1) return;
      const delta = Math.round(pxToIdx(e.clientX) - d.startIdx);
      let next;
      if (d.mode === "move") {
        const span = d.e - d.s;
        const start = clamp(d.s + delta, 0, len - 1 - span);
        next = { start, end: start + span };
      } else if (d.mode === "left") {
        next = { start: clamp(d.s + delta, 0, d.e - safeMinSpan), end: d.e };
      } else {
        next = { start: d.s, end: clamp(d.e + delta, d.s + safeMinSpan, len - 1) };
      }
      if (next.start !== d.lastS || next.end !== d.lastE) {
        d.lastS = next.start;
        d.lastE = next.end;
        setDragWin(next);
        emitChange(next);
      }
    };
    const onUp = () => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;
      setDraggingMode(null);
      setDragWin(null);
      emitCommit({ start: d.lastS, end: d.lastE });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [len, safeMinSpan, pxToIdx, emitChange, emitCommit]);

  const startDrag = (mode) => (e) => {
    if (len <= 1) return;
    e.preventDefault();
    e.stopPropagation();
    const cur = latestWinRef.current;
    dragRef.current = {
      mode,
      startIdx: pxToIdx(e.clientX),
      s: cur.start,
      e: cur.end,
      lastS: cur.start,
      lastE: cur.end,
    };
    setDraggingMode(mode);
  };

  const handleTrackPointerDown = (e) => {
    if (len <= 1 || dragRef.current) return;
    const idx = clamp(Math.round(pxToIdx(e.clientX)), 0, len - 1);
    const cur = latestWinRef.current;
    if (idx >= cur.start && idx <= cur.end) return;
    const span = cur.end - cur.start;
    const start = clamp(idx - Math.floor(span / 2), 0, len - 1 - span);
    const next = { start, end: start + span };
    emitChange(next);
    emitCommit(next);
  };

  const handleHandleKey = (mode) => (e) => {
    if (len <= 1) return;
    const step = e.shiftKey ? 5 : 1;
    const cur = latestWinRef.current;
    let next = null;
    if (e.key === "ArrowLeft") {
      if (mode === "left") next = { start: clamp(cur.start - step, 0, cur.end - safeMinSpan), end: cur.end };
      else if (mode === "right") next = { start: cur.start, end: clamp(cur.end - step, cur.start + safeMinSpan, len - 1) };
      else {
        const s = clamp(cur.start - step, 0, len - 1 - (cur.end - cur.start));
        next = { start: s, end: s + (cur.end - cur.start) };
      }
    } else if (e.key === "ArrowRight") {
      if (mode === "left") next = { start: clamp(cur.start + step, 0, cur.end - safeMinSpan), end: cur.end };
      else if (mode === "right") next = { start: cur.start, end: clamp(cur.end + step, cur.start + safeMinSpan, len - 1) };
      else {
        const s = clamp(cur.start + step, 0, len - 1 - (cur.end - cur.start));
        next = { start: s, end: s + (cur.end - cur.start) };
      }
    } else if (e.key === "Home") {
      if (mode === "left") next = { start: 0, end: cur.end };
      else if (mode === "right") next = { start: cur.start, end: Math.min(len - 1, cur.start + safeMinSpan) };
      else next = { start: 0, end: cur.end - cur.start };
    } else if (e.key === "End") {
      if (mode === "left") next = { start: Math.max(0, cur.end - safeMinSpan), end: cur.end };
      else if (mode === "right") next = { start: cur.start, end: len - 1 };
      else next = { start: len - 1 - (cur.end - cur.start), end: len - 1 };
    } else {
      return;
    }
    e.preventDefault();
    emitChange(next);
    emitCommit(next);
  };

  // Detail chart geometry over selected window (guaranteed 0 NaN)
  const detail = useMemo(() => {
    const s = clamp(win.start, 0, Math.max(0, len - 1));
    const e = clamp(win.end, s, Math.max(0, len - 1));
    const slice = series.slice(s, e + 1);
    const sliceYears = years.slice(s, e + 1);
    const hi = slice.length ? Math.max(...slice) : 0;
    const min = 0;
    const max = niceUpperBound(hi);
    const spanY = max - min || 1;
    const n = slice.length;
    const x = (i) => (n <= 1 ? PAD.l + plotW / 2 : PAD.l + (i / (n - 1)) * plotW);
    const y = (v) => PAD.t + (1 - (safeNum(v) - min) / spanY) * plotH;
    const baseY = PAD.t + plotH;

    let line = "";
    let area = "";
    if (n === 1) {
      const cx = x(0);
      const cy = y(slice[0]);
      const bw = Math.min(36, plotW * 0.25);
      line = `M${(cx - bw / 2).toFixed(1)},${cy.toFixed(1)} L${(cx + bw / 2).toFixed(1)},${cy.toFixed(1)}`;
      area = `${line} L${(cx + bw / 2).toFixed(1)},${baseY.toFixed(1)} L${(cx - bw / 2).toFixed(1)},${baseY.toFixed(1)} Z`;
    } else if (n > 1) {
      line = slice.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
      area = `${line} L${x(n - 1).toFixed(1)},${baseY.toFixed(1)} L${x(0).toFixed(1)},${baseY.toFixed(1)} Z`;
    }

    const maxTicks = Math.max(2, Math.floor(plotW / (compact ? 58 : 64)));
    const tickStep = Math.max(1, Math.ceil(n / maxTicks));
    const xTickIndices = [];
    for (let i = 0; i < n; i += tickStep) xTickIndices.push(i);
    if (n > 1 && xTickIndices[xTickIndices.length - 1] !== n - 1) {
      if (n - 1 - xTickIndices[xTickIndices.length - 1] < tickStep * 0.5) {
        xTickIndices[xTickIndices.length - 1] = n - 1;
      } else {
        xTickIndices.push(n - 1);
      }
    }

    const idx2016 = sliceYears.indexOf(2016);
    const totalInWin = slice.reduce((acc, v) => acc + v, 0);

    return { line, area, min, max, slice, sliceYears, n, s, e, x, y, baseY, xTickIndices, idx2016, totalInWin };
  }, [win.start, win.end, series, years, len, PAD.l, PAD.t, plotW, plotH, compact]);

  // Navigator miniature full-series geometry (guaranteed 0 NaN)
  const nav = useMemo(() => {
    const hi = series.length ? Math.max(...series) : 0;
    const spanY = hi > 0 ? hi : 1;
    const nx = (i) => (len <= 1 ? PAD.l + plotW / 2 : PAD.l + (i / (len - 1)) * plotW);
    const ny = (v) => 5 + (1 - safeNum(v) / spanY) * Math.max(4, NAV_H - 10);
    const line =
      len > 1
        ? series.map((v, i) => `${i === 0 ? "M" : "L"}${nx(i).toFixed(1)},${ny(v).toFixed(1)}`).join(" ")
        : `M${PAD.l.toFixed(1)},${(NAV_H - 5).toFixed(1)} L${(PAD.l + plotW).toFixed(1)},${(NAV_H - 5).toFixed(1)}`;
    const area =
      len > 1
        ? `${line} L${nx(len - 1).toFixed(1)},${(NAV_H - 2).toFixed(1)} L${nx(0).toFixed(1)},${(NAV_H - 2).toFixed(1)} Z`
        : "";
    return { line, area, nx };
  }, [series, len, PAD.l, plotW, NAV_H]);

  const onMainMove = (e) => {
    if (!showCrosshair || detail.n <= 0) return;
    const r = mainRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return;
    const px = ((e.clientX - r.left) / r.width) * W;
    const idx =
      detail.n <= 1 ? 0 : clamp(Math.round(((px - PAD.l) / plotW) * (detail.n - 1)), 0, detail.n - 1);
    setHover(idx);
  };

  const hv =
    showCrosshair && hover != null && hover >= 0 && hover < detail.n
      ? (() => {
          const globalIdx = detail.s + hover;
          const yr = detail.sliceYears[hover];
          const val = detail.slice[hover];
          const prevVal = globalIdx > 0 ? series[globalIdx - 1] : null;
          const delta = prevVal !== null ? val - prevVal : null;
          let yoy = null;
          if (prevVal !== null && prevVal > 0) {
            yoy = ((val - prevVal) / prevVal) * 100;
          }
          const bd = breakdownByYear.get(yr) || null;
          return {
            i: hover,
            yr,
            v: val,
            delta,
            yoy,
            bd,
            x: detail.x(hover),
            y: detail.y(val),
          };
        })()
      : null;

  const wx0 = nav.nx(clamp(win.start, 0, Math.max(0, len - 1)));
  const wx1 = nav.nx(clamp(win.end, 0, Math.max(0, len - 1)));
  const bandX = Math.min(wx0, wx1);
  const bandW = Math.max(6, Math.abs(wx1 - wx0));
  const isFiltered = win.start > 0 || win.end < len - 1;
  const gradientId = `rn-fill-${uid}`;
  const startYr = years[clamp(win.start, 0, Math.max(0, len - 1))] ?? 2000;
  const endYr = years[clamp(win.end, 0, Math.max(0, len - 1))] ?? 2026;
  const show2016 = showCicc2016Marker && detail.idx2016 >= 0;
  const x2016 = show2016 ? detail.x(detail.idx2016) : 0;
  const y2016 = show2016 ? detail.y(detail.slice[detail.idx2016]) : 0;

  return /*#__PURE__*/_jsxs("div", {
    ref: rootRef,
    className,
    "data-range-navigator": "3048",
    style: {
      position: "relative",
      width: "100%",
      boxSizing: "border-box",
      fontFamily: FONT_SANS,
      background: framed ? t.cardRaised : "transparent",
      border: framed ? `1px solid ${t.hairline}` : undefined,
      borderRadius: framed ? 12 : undefined,
      padding: framed ? (compact ? "12px 14px" : "16px 18px") : 0,
      ...style,
    },
    children: [
      (title || subtitle || isFiltered || show2016) &&
        /*#__PURE__*/_jsxs("div", {
          style: {
            marginBottom: compact ? 4 : 8,
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
            padding: "0 2px",
          },
          children: [
            /*#__PURE__*/_jsxs("div", {
              style: { display: "flex", alignItems: "baseline", gap: 8, minWidth: 0, flexWrap: "wrap" },
              children: [
                title &&
                  /*#__PURE__*/_jsx("span", {
                    style: { fontSize: compact ? 12.5 : 13.5, fontWeight: 500, color: t.text },
                    children: title,
                  }),
                /*#__PURE__*/_jsx("span", {
                  style: {
                    fontFamily: FONT_MONO,
                    fontVariantNumeric: "tabular-nums lining-nums",
                    fontSize: 11.5,
                    color: isFiltered ? accent : t.textMuted,
                    fontWeight: isFiltered ? 500 : 400,
                  },
                  children:
                    startYr === endYr
                      ? `${startYr} · ${fmtCount(detail.totalInWin)} ${unit}`
                      : `${startYr}–${endYr} · ${fmtCount(detail.totalInWin)} ${unit}`,
                }),
                subtitle &&
                  /*#__PURE__*/_jsx("span", {
                    style: { fontSize: 11.5, color: t.textMuted },
                    children: subtitle,
                  }),
              ],
            }),
            /*#__PURE__*/_jsxs("div", {
              style: { display: "flex", alignItems: "center", gap: 8, flexShrink: 0 },
              children: [
                show2016 &&
                  /*#__PURE__*/_jsxs("span", {
                    title: cicc2016Note,
                    style: {
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 4,
                      fontSize: 10.5,
                      color: "#6B7280",
                      background: "#F7F7F8",
                      border: "1px solid #E5E7EB",
                      borderRadius: 999,
                      padding: "1px 7px",
                      fontVariantNumeric: "tabular-nums",
                      whiteSpace: "nowrap",
                    },
                    children: [
                      /*#__PURE__*/_jsx("span", {
                        style: {
                          width: 5,
                          height: 5,
                          borderRadius: "50%",
                          border: "1.2px solid #6B7280",
                          background: "#FFFFFF",
                          display: "inline-block",
                        },
                      }),
                      cicc2016Note,
                    ],
                  }),
                showResetButton &&
                  isFiltered &&
                  /*#__PURE__*/_jsx("button", {
                    type: "button",
                    onClick: resetRange,
                    style: {
                      border: "1px solid #E5E7EB",
                      background: "#FFFFFF",
                      color: "#374151",
                      borderRadius: 6,
                      padding: "2px 7px",
                      fontSize: 11,
                      fontFamily: FONT_SANS,
                      cursor: "pointer",
                    },
                    children: "重置年份",
                  }),
              ],
            }),
          ],
        }),
      /*#__PURE__*/_jsxs("div", {
        style: { position: "relative", width: "100%" },
        children: [
          /*#__PURE__*/_jsxs("svg", {
            ref: mainRef,
            width: "100%",
            height: MAIN_H,
            viewBox: `0 0 ${W} ${MAIN_H}`,
            style: {
              display: "block",
              cursor: showCrosshair ? (onPointClick ? "pointer" : "crosshair") : "default",
              touchAction: "none",
              overflow: "visible",
            },
            onPointerMove: onMainMove,
            onPointerLeave: () => setHover(null),
            onClick: () => {
              if (onPointClick && hv) onPointClick(hv.yr, hv.v, hv.bd);
            },
            children: [
              /*#__PURE__*/_jsx("defs", {
                children: /*#__PURE__*/_jsxs("linearGradient", {
                  id: gradientId,
                  x1: "0",
                  y1: "0",
                  x2: "0",
                  y2: "1",
                  children: [
                    /*#__PURE__*/_jsx("stop", { offset: "0%", stopColor: accent, stopOpacity: "0.14" }),
                    /*#__PURE__*/_jsx("stop", { offset: "100%", stopColor: accent, stopOpacity: "0.01" }),
                  ],
                }),
              }),
              AXIS_TICKS.map((f) => {
                const ty = PAD.t + f * plotH;
                const val = detail.max - f * (detail.max - detail.min);
                return /*#__PURE__*/_jsxs(
                  "g",
                  {
                    children: [
                      /*#__PURE__*/_jsx("line", {
                        x1: PAD.l,
                        y1: ty,
                        x2: W - PAD.r,
                        y2: ty,
                        stroke: f === 1 ? t.hairline : t.grid,
                        strokeDasharray: f === 1 ? undefined : "2 5",
                      }),
                      showAxis &&
                        (!compact || f === 0 || f === 0.5 || f === 1) &&
                        /*#__PURE__*/_jsx("text", {
                          x: W - PAD.r + 7,
                          y: ty + (f === 0 ? 4 : f === 1 ? 0 : 3),
                          fontSize: 9.5,
                          fontFamily: FONT_MONO,
                          fill: t.axis,
                          style: { fontVariantNumeric: "tabular-nums" },
                          children: fmtCount(val),
                        }),
                    ],
                  },
                  f
                );
              }),
              show2016 &&
                /*#__PURE__*/_jsxs("g", {
                  pointerEvents: "none",
                  children: [
                    /*#__PURE__*/_jsx("line", {
                      x1: x2016,
                      y1: PAD.t,
                      x2: x2016,
                      y2: detail.baseY,
                      stroke: "rgba(107, 114, 128, 0.35)",
                      strokeDasharray: "2 3",
                      strokeWidth: 1,
                    }),
                    /*#__PURE__*/_jsx("circle", {
                      cx: x2016,
                      cy: y2016,
                      r: 3,
                      fill: "#FFFFFF",
                      stroke: "#6B7280",
                      strokeWidth: 1.4,
                    }),
                  ],
                }),
              detail.area &&
                /*#__PURE__*/_jsx(
                  motion.path,
                  {
                    d: detail.area,
                    fill: `url(#${gradientId})`,
                    initial: { opacity: reduced ? 1 : 0.45 },
                    animate: { opacity: 1 },
                    transition: reduced ? { duration: 0 } : { duration: 0.18 },
                  },
                  `${detail.s}-${detail.e}`
                ),
              detail.line &&
                /*#__PURE__*/_jsx("path", {
                  d: detail.line,
                  fill: "none",
                  stroke: accent,
                  strokeWidth: 1.75,
                  strokeLinejoin: "round",
                  strokeLinecap: "round",
                }),
              detail.n <= 27 &&
                detail.slice.map((v, i) =>
                  /*#__PURE__*/_jsx(
                    "circle",
                    {
                      cx: detail.x(i),
                      cy: detail.y(v),
                      r: hv && hv.i === i ? 4 : detail.sliceYears[i] === 2016 && show2016 ? 3 : detail.n <= 8 ? 2.5 : 0,
                      fill: detail.sliceYears[i] === 2016 && show2016 && !(hv && hv.i === i) ? "#FFFFFF" : accent,
                      stroke: detail.sliceYears[i] === 2016 && show2016 && !(hv && hv.i === i) ? "#6B7280" : t.dotRing,
                      strokeWidth: 1.4,
                      pointerEvents: "none",
                    },
                    detail.sliceYears[i]
                  )
                ),
              detail.xTickIndices.map((idx) => {
                const yr = detail.sliceYears[idx];
                const tx = detail.x(idx);
                const anchor =
                  idx === 0 && detail.n > 1 ? "start" : idx === detail.n - 1 && detail.n > 1 ? "end" : "middle";
                return /*#__PURE__*/_jsx(
                  "text",
                  {
                    x: tx,
                    y: MAIN_H - 3,
                    textAnchor: anchor,
                    fontSize: 9.5,
                    fontFamily: FONT_MONO,
                    fill: yr === 2016 && show2016 ? "#374151" : t.axis,
                    style: { fontVariantNumeric: "tabular-nums" },
                    children: yr === 2016 && show2016 ? "2016*" : String(yr),
                  },
                  yr
                );
              }),
              hv &&
                /*#__PURE__*/_jsxs("g", {
                  pointerEvents: "none",
                  children: [
                    /*#__PURE__*/_jsx("line", {
                      x1: hv.x,
                      y1: PAD.t,
                      x2: hv.x,
                      y2: detail.baseY,
                      stroke: t.crosshair,
                      strokeDasharray: "3 3",
                    }),
                    /*#__PURE__*/_jsx("circle", {
                      cx: hv.x,
                      cy: hv.y,
                      r: 4,
                      fill: accent,
                      stroke: t.dotRing,
                      strokeWidth: 1.75,
                    }),
                  ],
                }),
            ],
          }),
          hv &&
            /*#__PURE__*/_jsxs("div", {
              "aria-hidden": "true",
              style: {
                position: "absolute",
                top: 4,
                left: clamp(hv.x - 108, 4, Math.max(4, W - 240)),
                minWidth: 168,
                maxWidth: 244,
                padding: "6px 9px",
                borderRadius: 8,
                background: "#FFFFFF",
                border: "1px solid #E5E7EB",
                boxShadow: "0 6px 18px rgba(15, 23, 42, 0.09)",
                pointerEvents: "none",
                zIndex: 10,
                fontSize: 11,
                lineHeight: 1.4,
                color: t.text,
              },
              children: [
                /*#__PURE__*/_jsxs("div", {
                  style: {
                    display: "flex",
                    alignItems: "baseline",
                    justifyContent: "space-between",
                    gap: 8,
                    fontFamily: FONT_MONO,
                    fontVariantNumeric: "tabular-nums",
                  },
                  children: [
                    /*#__PURE__*/_jsxs("span", {
                      style: { fontWeight: 500, color: "#111827", whiteSpace: "nowrap" },
                      children: [hv.yr, " · ", fmtCount(hv.v), " ", unit],
                    }),
                    hv.delta !== null &&
                      /*#__PURE__*/_jsx("span", {
                        style: {
                          fontSize: 10,
                          color: hv.delta > 0 ? "#2563EB" : "#6B7280",
                          whiteSpace: "nowrap",
                        },
                        children:
                          hv.delta === 0
                            ? "较上年 0"
                            : `较上年 ${hv.delta > 0 ? "+" : "−"}${fmtCount(Math.abs(hv.delta))}${
                                hv.yoy !== null ? ` (${hv.yoy > 0 ? "+" : "−"}${Math.abs(hv.yoy).toFixed(1)}%)` : ""
                              }`,
                      }),
                  ],
                }),
                hv.bd &&
                  /*#__PURE__*/_jsxs("div", {
                    style: {
                      marginTop: 2,
                      display: "flex",
                      gap: 7,
                      flexWrap: "wrap",
                      fontFamily: FONT_MONO,
                      fontVariantNumeric: "tabular-nums",
                      fontSize: 10,
                      color: "#4B5563",
                    },
                    children: Array.isArray(hv.bd.items)
                      ? hv.bd.items.map((it) =>
                          /*#__PURE__*/_jsx("span", { children: `${it.label} ${fmtCount(it.value)}` }, it.label)
                        )
                      : [
                          hv.bd.isscc !== undefined && /*#__PURE__*/_jsx("span", { children: `ISSCC ${fmtCount(hv.bd.isscc)}` }),
                          hv.bd.cicc !== undefined && /*#__PURE__*/_jsx("span", { children: `CICC ${fmtCount(hv.bd.cicc)}` }),
                          hv.bd.jssc !== undefined && /*#__PURE__*/_jsx("span", { children: `JSSC ${fmtCount(hv.bd.jssc)}` }),
                        ],
                  }),
                (hv.yr === 2016 && showCicc2016Marker) || hv.bd?.note
                  ? /*#__PURE__*/_jsx("div", {
                      style: {
                        marginTop: 2,
                        fontSize: 10,
                        color: "#6B7280",
                        borderTop: "1px solid #F3F4F6",
                        paddingTop: 2,
                      },
                      children: hv.bd?.note || cicc2016Note,
                    })
                  : null,
              ],
            }),
        ],
      }),
      /*#__PURE__*/_jsxs("svg", {
        ref: navRef,
        width: "100%",
        height: NAV_H,
        viewBox: `0 0 ${W} ${NAV_H}`,
        onPointerDown: handleTrackPointerDown,
        onDoubleClick: resetRange,
        style: {
          marginTop: 4,
          display: "block",
          touchAction: "none",
          userSelect: "none",
          cursor: "pointer",
          borderRadius: 6,
          background: "#F7F7F8",
        },
        children: [
          /*#__PURE__*/_jsx("title", { children: "拖动两端筛选年份，双击重置" }),
          nav.area &&
            /*#__PURE__*/_jsx("path", {
              d: nav.area,
              fill: "rgba(15, 23, 42, 0.05)",
              pointerEvents: "none",
            }),
          /*#__PURE__*/_jsx("path", {
            d: nav.line,
            fill: "none",
            stroke: t.navLine,
            strokeWidth: 1.1,
            pointerEvents: "none",
          }),
          /*#__PURE__*/_jsx("rect", {
            x: PAD.l,
            y: 0,
            width: Math.max(0, bandX - PAD.l),
            height: NAV_H,
            fill: t.mask,
            pointerEvents: "none",
          }),
          /*#__PURE__*/_jsx("rect", {
            x: bandX + bandW,
            y: 0,
            width: Math.max(0, PAD.l + plotW - (bandX + bandW)),
            height: NAV_H,
            fill: t.mask,
            pointerEvents: "none",
          }),
          /*#__PURE__*/_jsx("rect", {
            role: "slider",
            tabIndex: 0,
            "aria-label": "平移年份窗口",
            "aria-valuemin": years[0],
            "aria-valuemax": years[len - 1],
            "aria-valuenow": startYr,
            "aria-valuetext": `${startYr}–${endYr}`,
            x: bandX,
            y: 1,
            width: bandW,
            height: Math.max(4, NAV_H - 2),
            rx: 4,
            fill: accent,
            fillOpacity: 0.09,
            stroke: accent,
            strokeOpacity: 0.65,
            strokeWidth: 1.1,
            onPointerDown: startDrag("move"),
            onKeyDown: handleHandleKey("move"),
            style: { cursor: draggingMode === "move" ? "grabbing" : "grab", outline: "none" },
          }),
          [
            { x: wx0, mode: "left", label: "起始年份手柄", val: startYr },
            { x: wx1, mode: "right", label: "结束年份手柄", val: endYr },
          ].map(({ x, mode, label, val }) =>
            /*#__PURE__*/_jsxs(
              "g",
              {
                role: "slider",
                tabIndex: 0,
                "aria-label": label,
                "aria-valuemin": years[0],
                "aria-valuemax": years[len - 1],
                "aria-valuenow": val,
                "data-handle": mode,
                onPointerDown: startDrag(mode),
                onKeyDown: handleHandleKey(mode),
                style: { cursor: "ew-resize", outline: "none" },
                children: [
                  /*#__PURE__*/_jsx("rect", {
                    x: x - 8,
                    y: 0,
                    width: 16,
                    height: NAV_H,
                    fill: "transparent",
                  }),
                  /*#__PURE__*/_jsx("rect", {
                    x: x - 2,
                    y: Math.max(4, NAV_H / 2 - 8),
                    width: 4,
                    height: Math.min(16, NAV_H - 8),
                    rx: 2,
                    fill: accent,
                  }),
                ],
              },
              mode
            )
          ),
        ],
      }),
      /*#__PURE__*/_jsxs("div", {
        style: {
          marginTop: 4,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: `0 ${PAD.r > 20 ? PAD.r - 4 : 4}px 0 ${PAD.l}px`,
          fontFamily: FONT_MONO,
          fontSize: 10,
          fontVariantNumeric: "tabular-nums",
          color: t.textMuted,
        },
        children: [
          /*#__PURE__*/_jsx("span", { children: years[0] }),
          /*#__PURE__*/_jsx("span", {
            style: { fontFamily: FONT_SANS, fontSize: 10, color: "#5c687a" },
            children: "拖动两端筛选年份，双击重置",
          }),
          /*#__PURE__*/_jsx("span", { children: years[len - 1] }),
        ],
      }),
    ],
  });
}

RangeNavigator.displayName = "Range Navigator";
RangeNavigator.__dakotaId = "3048";
RangeNavigator.__dakotaMode = "surgical-adapter";

addPropertyControls(RangeNavigator, {
  title: { type: ControlType.String, title: "Title", defaultValue: "" },
  showAxis: { type: ControlType.Boolean, title: "Axis", defaultValue: true },
  showCrosshair: { type: ControlType.Boolean, title: "Crosshair", defaultValue: true },
  accent: { type: ControlType.Color, title: "Accent", defaultValue: "#2563EB" },
});
