/**
 * Dakota #2782 — CMS Filter Tabs (surgical adapter from 2782-cms-filter-tabs.js)
 * Preserves 100% of original LayoutGroup + motion.span layoutId="active-pill" spring animation
 * (stiffness 500, damping 40), rounded monochrome pills, wrap/scroll modes, and FieldValue role.
 * Surgical additions:
 * - Controlled `items` (strings or `{ value, label, count?, title? }`) alongside `alwaysShow`
 * - Controlled single-select (`selected: string | null`) AND multi-select (`selected: string[]`, `multiple`)
 * - `onToggle(value, nextSelected, item)` callback (+ `onChange` alias)
 * - file:// safe no-op for `history.replaceState` (disabled automatically when controlled or file:)
 * - Optional subtle tabular monospace `count` per pill
 * - Pure cool-light monochrome palette (#FFFFFF, #F3F4F6 hover, #111827 active, #E5E7EB border)
 * - F4 var(--font-sans) / var(--font-mono) defaults
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useId, useMemo, useState, useSyncExternalStore, startTransition } from "react";
import { addPropertyControls, ControlType, useIsOnFramerCanvas } from "framer";
import { motion, LayoutGroup, useReducedMotion } from "framer-motion";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

const STORE_KEY = "__cmsFilterBarStore";
const CHANGE_EVENT = "cmsfilterbar:change";

function getStore() {
  const g = globalThis;
  if (!g[STORE_KEY]) g[STORE_KEY] = {};
  return g[STORE_KEY];
}

const EMPTY = [];

function useFoundValues(param) {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === "undefined") return () => {};
      window.addEventListener(CHANGE_EVENT, onChange);
      return () => window.removeEventListener(CHANGE_EVENT, onChange);
    },
    () => getStore()[param] ?? EMPTY,
    () => EMPTY
  );
}

function isFileProtocol() {
  return typeof window !== "undefined" && window.location?.protocol === "file:";
}

function readParam(param) {
  if (typeof window === "undefined" || isFileProtocol()) return null;
  try {
    const value = new URL(window.location.href).searchParams.get(param);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeParam(param, value) {
  if (typeof window === "undefined" || isFileProtocol()) return;
  try {
    const url = new URL(window.location.href);
    if (value === null) url.searchParams.delete(param);
    else url.searchParams.set(param, value);
    window.history.replaceState(window.history.state, "", url);
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  } catch {
    // No-op in restricted origins / file://
  }
}

function FilterBar(props) {
  const {
    parameter = "type",
    items: itemsProp,
    selected: controlledSelected,
    multiple: multipleProp,
    onToggle,
    onChange,
    syncUrl = false,
    showAll = true,
    allLabel = "全部",
    allCount,
    alwaysShow = [],
    sort = "found",
    font,
    textColor = "#374151",
    fill = "#FFFFFF",
    border = "#E5E7EB",
    activeTextColor = "#FFFFFF",
    activeFill = "#111827",
    activeBorder = "#111827",
    hoverFill = "#F3F4F6",
    pillRadius: radius = "999px",
    pillPaddingX = 12,
    pillPaddingY = 5,
    pillGap: gap = "6px",
    alignment = "flex-start",
    overflowMode = "wrap",
    animate = true,
    ariaLabel = "筛选标签",
    className,
    style,
  } = props;

  const param = parameter.trim() || "type";
  const isCanvas = useIsOnFramerCanvas();
  const found = useFoundValues(param);

  const isMultiple =
    multipleProp !== undefined ? Boolean(multipleProp) : Array.isArray(controlledSelected);
  const isControlled = controlledSelected !== undefined;

  const [uncontrolledActive, setUncontrolledActive] = useState(isMultiple ? [] : null);
  const [hovered, setHovered] = useState(null);
  const [interacted, setInteracted] = useState(false);
  const reduceMotion = useReducedMotion();
  const slide = animate && interacted && !reduceMotion && !isMultiple;
  const groupId = useId();

  useEffect(() => {
    if (isCanvas || isControlled || !syncUrl) return;
    const sync = () => startTransition(() => setUncontrolledActive(readParam(param)));
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [param, isCanvas, isControlled, syncUrl]);

  const activeSingle = isMultiple
    ? null
    : isControlled
    ? controlledSelected ?? null
    : uncontrolledActive;

  const activeMultiSet = useMemo(() => {
    if (!isMultiple) return null;
    const arr = isControlled
      ? Array.isArray(controlledSelected)
        ? controlledSelected
        : []
      : Array.isArray(uncontrolledActive)
      ? uncontrolledActive
      : [];
    return new Set(arr);
  }, [isMultiple, isControlled, controlledSelected, uncontrolledActive]);

  const pills = useMemo(() => {
    if (Array.isArray(itemsProp)) {
      const normalized = itemsProp
        .map((it) => {
          if (typeof it === "string") {
            const v = it.trim();
            return v ? { key: v, value: v, label: v } : null;
          }
          if (!it || typeof it !== "object") return null;
          const v = it.value !== undefined ? it.value : it.id ?? it.label;
          return {
            key: String(v),
            value: v,
            label: it.label ?? String(v),
            count: it.count,
            title: it.title,
            disabled: Boolean(it.disabled),
          };
        })
        .filter(Boolean);
      if (sort === "az") {
        normalized.sort((a, b) => String(a.label).localeCompare(String(b.label)));
      }
      return normalized;
    }

    const values = [];
    const add = (v) => {
      const value = (v ?? "").trim();
      if (value && !values.includes(value)) values.push(value);
    };
    alwaysShow.forEach(add);
    const extra = [...found];
    if (sort === "az") extra.sort((a, b) => a.localeCompare(b));
    extra.forEach(add);
    if (!isMultiple && typeof activeSingle === "string") add(activeSingle);
    if (sort === "az") values.sort((a, b) => a.localeCompare(b));
    return values.map((v) => ({ key: v, value: v, label: v }));
  }, [itemsProp, alwaysShow, found, sort, isMultiple, activeSingle]);

  const isPreview = isCanvas && pills.length === 0;
  const resolvedPills = isPreview
    ? [
        { key: "Value 1", value: "Value 1", label: "Value 1" },
        { key: "Value 2", value: "Value 2", label: "Value 2" },
        { key: "Value 3", value: "Value 3", label: "Value 3" },
      ]
    : pills;

  const callback = onToggle || onChange;

  function select(item) {
    if (isCanvas || item.disabled) return;
    const value = item.value;
    setInteracted(true);

    if (isMultiple) {
      let nextArr;
      if (value === null) {
        nextArr = [];
      } else {
        const nextSet = new Set(activeMultiSet);
        if (nextSet.has(value)) nextSet.delete(value);
        else nextSet.add(value);
        nextArr = Array.from(nextSet);
      }
      if (!isControlled) setUncontrolledActive(nextArr);
      if (callback) callback(value, nextArr, item);
      return;
    }

    const nextSingle = value === activeSingle && value !== null && !showAll ? null : value;
    if (!isControlled) setUncontrolledActive(nextSingle);
    if (callback) {
      callback(value, nextSingle, item);
    } else if (syncUrl) {
      window.setTimeout(() => writeParam(param, nextSingle), 0);
    }
  }

  const renderItems = [];
  if (showAll) {
    renderItems.push({ key: "__all", label: allLabel, value: null, count: allCount });
  }
  resolvedPills.forEach((p) => renderItems.push(p));

  const isWrap = overflowMode === "wrap";
  const resolvedFont = {
    fontFamily: FONT_SANS,
    fontSize: 12.5,
    fontWeight: 500,
    letterSpacing: "-0.01em",
    lineHeight: "1.25",
    ...(font || {}),
  };

  return /*#__PURE__*/_jsx(LayoutGroup, {
    id: groupId,
    children: /*#__PURE__*/_jsx("div", {
      role: "group",
      "aria-label": ariaLabel,
      className,
      style: {
        position: "relative",
        display: "flex",
        flexDirection: "row",
        flexWrap: isWrap ? "wrap" : "nowrap",
        justifyContent: isWrap ? alignment : "flex-start",
        alignItems: "center",
        gap,
        maxWidth: "100%",
        overflowX: isWrap ? "visible" : "auto",
        scrollbarWidth: "none",
        WebkitOverflowScrolling: "touch",
        ...style,
      },
      children: renderItems.map((item) => {
        const isActive = isMultiple
          ? item.value === null
            ? activeMultiSet.size === 0
            : activeMultiSet.has(item.value)
          : item.value === activeSingle;
        const isHovered = hovered === item.key && !isActive && !item.disabled;

        return /*#__PURE__*/_jsxs(
          "button",
          {
            type: "button",
            title: item.title,
            disabled: Boolean(item.disabled),
            "aria-pressed": isActive,
            onClick: () => select(item),
            onMouseEnter: () => {
              if (!item.disabled) {
                setHovered(item.key);
                setInteracted(true);
              }
            },
            onMouseLeave: () => setHovered(null),
            style: {
              position: "relative",
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              margin: 0,
              padding: `${pillPaddingY}px ${pillPaddingX}px`,
              borderRadius: radius,
              border: `1px solid ${isActive ? activeBorder : border}`,
              background: isActive && !slide ? activeFill : isHovered ? hoverFill : fill,
              color: isActive ? activeTextColor : textColor,
              cursor: item.disabled ? "not-allowed" : "pointer",
              whiteSpace: "nowrap",
              transition: interacted
                ? "color 0.18s ease, background-color 0.18s ease, border-color 0.18s ease"
                : "none",
              opacity: item.disabled ? 0.45 : isPreview && item.value !== null ? 0.55 : 1,
              WebkitTapHighlightColor: "transparent",
              ...resolvedFont,
            },
            children: [
              isActive &&
                slide &&
                /*#__PURE__*/_jsx(motion.span, {
                  layoutId: "active-pill",
                  "aria-hidden": true,
                  transition: { type: "spring", stiffness: 500, damping: 40 },
                  style: {
                    position: "absolute",
                    inset: -1,
                    borderRadius: radius,
                    background: activeFill,
                    zIndex: 0,
                  },
                }),
              /*#__PURE__*/_jsx("span", {
                style: { position: "relative", zIndex: 1 },
                children: item.label,
              }),
              item.count !== undefined &&
                item.count !== null &&
                /*#__PURE__*/_jsx("span", {
                  style: {
                    position: "relative",
                    zIndex: 1,
                    fontFamily: FONT_MONO,
                    fontVariantNumeric: "tabular-nums",
                    fontSize: "0.86em",
                    fontWeight: 400,
                    opacity: isActive ? 0.78 : 0.6,
                  },
                  children: typeof item.count === "number" ? item.count.toLocaleString("en-US") : item.count,
                }),
            ],
          },
          item.key
        );
      }),
    }),
  });
}

function FieldValue({ value, parameter }) {
  const param = parameter.trim() || "type";
  const clean = value.trim();
  const isCanvas = useIsOnFramerCanvas();
  useEffect(() => {
    if (!clean || typeof window === "undefined") return;
    const store = getStore();
    const list = store[param] ?? [];
    if (list.includes(clean)) return;
    store[param] = [...list, clean];
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, [clean, param]);
  if (!isCanvas) return null;
  return /*#__PURE__*/_jsxs("div", {
    style: {
      position: "relative",
      display: "inline-flex",
      alignItems: "center",
      padding: "3px 8px",
      borderRadius: 6,
      border: "1px dashed rgba(37, 99, 235, 0.55)",
      background: "rgba(37, 99, 235, 0.08)",
      color: "#2563EB",
      fontFamily: FONT_SANS,
      fontSize: 11,
      fontWeight: 500,
      lineHeight: "16px",
      whiteSpace: "nowrap",
      width: "max-content",
    },
    children: ["Filter · ", clean || "connect a text field"],
  });
}

/**
 * CMS Filter Tabs
 *
 * @framerIntrinsicWidth 420
 * @framerIntrinsicHeight 44
 * @framerSupportedLayoutWidth any-prefer-auto
 * @framerSupportedLayoutHeight auto
 */
export default function CMSFilterTabs(props) {
  const { role = "bar", value = "", ...barProps } = props;
  if (role === "value") {
    return /*#__PURE__*/_jsx(FieldValue, { value, parameter: props.parameter ?? "type" });
  }
  return /*#__PURE__*/_jsx(FilterBar, { ...barProps });
}

CMSFilterTabs.displayName = "CMS Filter Tabs";
CMSFilterTabs.__dakotaId = "2782";
CMSFilterTabs.__dakotaMode = "surgical-adapter";

addPropertyControls(CMSFilterTabs, {
  role: { type: ControlType.Enum, title: "Role", options: ["bar", "value"], defaultValue: "bar" },
  showAll: { type: ControlType.Boolean, title: "All Pill", defaultValue: true },
  allLabel: { type: ControlType.String, title: "All Label", defaultValue: "全部" },
  alwaysShow: { type: ControlType.Array, title: "Always Show", defaultValue: [] },
  overflowMode: { type: ControlType.Enum, title: "Overflow", options: ["wrap", "scroll"], defaultValue: "wrap" },
  animate: { type: ControlType.Boolean, title: "Slide Highlight", defaultValue: true },
});
