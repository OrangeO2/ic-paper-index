/**
 * Dakota #2266 — Multi-Select Combobox (surgical adapter from 2266-multiselectcombobox.js)
 * Preserves 100% of original AnimatePresence chip mount/exit transitions, Backspace chip deletion,
 * createPortal dropdown, checkbox indicator, rotating chevron, and clean monochrome border/ring.
 * Surgical additions:
 * - Controlled `selected: string[]` + `onChange(next: string[])` (uncontrolled fallback intact)
 * - Accepts `items` as `{ value, label, count? }[]`, `string[]`, or comma-separated `string`
 * - Fast memoized filtering for 1,399+ institutions with capped rendered rows (`maxRendered = 80`)
 * - Viewport-clamped & auto flip-up dropdown positioning + scroll/resize tracking (`zIndex: 1200`)
 * - Scoped instance ID so multiple comboboxes never interfere on outside click
 * - Keyboard ArrowDown / ArrowUp / Enter / Backspace / Escape support
 * - F4 var(--font-sans) + var(--font-mono) count labels, pure white #FFFFFF surface
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useState, useRef, useEffect, useMemo, useId, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { addPropertyControls, ControlType } from "framer";
import { createPortal } from "react-dom";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

function MultiSelectCombobox(props) {
  const {
    items = [],
    selected: controlledSelected,
    defaultSelected = "",
    onChange,
    label,
    placeholder = "搜索并选择…",
    emptyText = "无匹配项",
    maxRendered = 80,
    maxHeight = 256,
    showClearAll = true,
    backgroundColor = "#FFFFFF",
    borderColor = "#E5E7EB",
    textColor = "#111827",
    chipBgColor = "#F3F4F6",
    chipTextColor = "#18181B",
    hoverColor = "#F4F4F5",
    accentColor = "#2563EB",
    borderRadius = 9,
    ariaLabel,
    className,
    style,
  } = props;

  const instanceId = useId();
  const isControlled = controlledSelected !== undefined;

  const normalizedItems = useMemo(() => {
    let raw = [];
    if (Array.isArray(items)) {
      raw = items;
    } else if (typeof items === "string" && items.trim()) {
      raw = items.split(",").map((s) => s.trim()).filter(Boolean);
    }
    return raw
      .map((entry) => {
        if (typeof entry === "string") {
          return {
            value: entry,
            label: entry,
            count: undefined,
            _search: entry.toLowerCase(),
          };
        }
        if (!entry || typeof entry !== "object") return null;
        const val = String(entry.value ?? entry.label ?? "");
        const lbl = String(entry.label ?? val);
        return {
          value: val,
          label: lbl,
          count: entry.count,
          _search: `${lbl} ${val}`.toLowerCase(),
        };
      })
      .filter(Boolean);
  }, [items]);

  const labelMap = useMemo(() => {
    const map = new Map();
    for (const it of normalizedItems) map.set(it.value, it.label);
    return map;
  }, [normalizedItems]);

  const [isOpen, setIsOpen] = useState(false);
  const [searchValue, setSearchValue] = useState("");
  const [highlightIdx, setHighlightIdx] = useState(0);
  const [innerSelected, setInnerSelected] = useState(() => {
    if (Array.isArray(defaultSelected)) return defaultSelected;
    if (typeof defaultSelected === "string" && defaultSelected.trim()) {
      return defaultSelected.split(",").map((s) => s.trim()).filter(Boolean);
    }
    return [];
  });
  const [dropdownStyle, setDropdownStyle] = useState({ display: "none" });
  const [mounted, setMounted] = useState(false);

  const containerRef = useRef(null);
  const inputRef = useRef(null);

  const selectedItems = isControlled
    ? Array.isArray(controlledSelected)
      ? controlledSelected
      : []
    : innerSelected;

  const selectedSet = useMemo(() => new Set(selectedItems), [selectedItems]);

  useEffect(() => {
    setMounted(true);
  }, []);

  const updatePosition = useCallback(() => {
    const el = containerRef.current;
    if (!el || typeof window === "undefined") return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 4;
    const width = Math.min(Math.max(rect.width, 180), vw - margin * 2);
    const left = Math.max(margin, Math.min(rect.left, vw - width - margin));
    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const flipUp = spaceBelow < Math.min(200, maxHeight) && spaceAbove > spaceBelow;
    const availH = Math.max(120, Math.min(maxHeight, flipUp ? spaceAbove : spaceBelow));

    if (flipUp) {
      setDropdownStyle({
        position: "fixed",
        bottom: vh - rect.top + gap,
        left,
        width,
        maxHeight: availH,
        zIndex: 1200,
      });
    } else {
      setDropdownStyle({
        position: "fixed",
        top: rect.bottom + gap,
        left,
        width,
        maxHeight: availH,
        zIndex: 1200,
      });
    }
  }, [maxHeight]);

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [isOpen, selectedItems, updatePosition]);

  const { visibleItems, totalMatches } = useMemo(() => {
    const q = searchValue.trim().toLowerCase();
    const out = [];
    let count = 0;
    for (let i = 0; i < normalizedItems.length; i++) {
      const it = normalizedItems[i];
      if (selectedSet.has(it.value)) continue;
      if (q && !it._search.includes(q)) continue;
      count++;
      if (out.length < maxRendered) out.push(it);
    }
    return { visibleItems: out, totalMatches: count };
  }, [normalizedItems, selectedSet, searchValue, maxRendered]);

  useEffect(() => {
    setHighlightIdx(0);
  }, [searchValue, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      const target = e.target;
      if (containerRef.current && !containerRef.current.contains(target)) {
        const dd = target?.closest?.("[data-combobox-dropdown]");
        if (!dd || dd.getAttribute("data-combobox-dropdown") !== instanceId) {
          setIsOpen(false);
        }
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen, instanceId]);

  const commit = (next) => {
    if (!isControlled) setInnerSelected(next);
    if (onChange) onChange(next);
  };

  const handleSelect = (item) => {
    if (selectedSet.has(item.value)) return;
    commit([...selectedItems, item.value]);
    setSearchValue("");
    inputRef.current?.focus();
  };

  const handleRemove = (val) => {
    commit(selectedItems.filter((i) => i !== val));
  };

  const handleKeyDown = (e) => {
    if (e.key === "Backspace" && searchValue === "" && selectedItems.length > 0) {
      e.preventDefault();
      commit(selectedItems.slice(0, -1));
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setIsOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightIdx((i) => (visibleItems.length ? (i + 1) % visibleItems.length : 0));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (!isOpen) return;
      setHighlightIdx((i) =>
        visibleItems.length ? (i - 1 + visibleItems.length) % visibleItems.length : 0
      );
      return;
    }
    if (e.key === "Enter" && isOpen && visibleItems.length > 0) {
      e.preventDefault();
      handleSelect(visibleItems[Math.min(highlightIdx, visibleItems.length - 1)]);
    }
  };

  const dropdownContent =
    isOpen && mounted
      ? /*#__PURE__*/_jsxs("div", {
          "data-combobox-dropdown": instanceId,
          role: "listbox",
          "aria-multiselectable": "true",
          style: {
            ...dropdownStyle,
            backgroundColor,
            border: `1px solid ${borderColor}`,
            borderRadius,
            boxShadow: "0 10px 28px rgba(15, 23, 42, 0.12), 0 1px 3px rgba(15, 23, 42, 0.06)",
            overflowY: "auto",
            fontFamily: FONT_SANS,
            boxSizing: "border-box",
            padding: 4,
          },
          children: [
            visibleItems.length === 0
              ? /*#__PURE__*/_jsx("div", {
                  style: {
                    padding: "12px 14px",
                    fontSize: 12.5,
                    color: "#6B7280",
                    textAlign: "center",
                  },
                  children: emptyText,
                })
              : visibleItems.map((item, idx) => {
                  const active = idx === highlightIdx;
                  return /*#__PURE__*/_jsxs(
                    "div",
                    {
                      role: "option",
                      "aria-selected": false,
                      onMouseDown: (e) => {
                        e.preventDefault();
                        handleSelect(item);
                      },
                      onMouseEnter: () => setHighlightIdx(idx),
                      style: {
                        padding: "7px 10px",
                        borderRadius: Math.max(4, borderRadius - 3),
                        fontSize: 12.5,
                        color: textColor,
                        cursor: "pointer",
                        backgroundColor: active ? hoverColor : "transparent",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        transition: "background-color 0.1s ease",
                      },
                      children: [
                        /*#__PURE__*/_jsxs("span", {
                          style: {
                            display: "flex",
                            alignItems: "center",
                            gap: 8,
                            minWidth: 0,
                            flex: 1,
                          },
                          children: [
                            /*#__PURE__*/_jsx("span", {
                              style: {
                                width: 14,
                                height: 14,
                                borderRadius: 3.5,
                                border: `1.3px solid ${active ? "#9CA3AF" : borderColor}`,
                                flexShrink: 0,
                                background: "#FFFFFF",
                              },
                            }),
                            /*#__PURE__*/_jsx("span", {
                              style: {
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              },
                              title: item.label,
                              children: item.label,
                            }),
                          ],
                        }),
                        item.count !== undefined &&
                          item.count !== null &&
                          /*#__PURE__*/_jsx("span", {
                            style: {
                              fontFamily: FONT_MONO,
                              fontVariantNumeric: "tabular-nums",
                              fontSize: 11,
                              color: "#6B7280",
                              flexShrink: 0,
                            },
                            children:
                              typeof item.count === "number"
                                ? item.count.toLocaleString("en-US")
                                : item.count,
                          }),
                      ],
                    },
                    item.value
                  );
                }),
            totalMatches > visibleItems.length &&
              /*#__PURE__*/_jsx("div", {
                style: {
                  padding: "6px 10px",
                  marginTop: 2,
                  borderTop: `1px solid ${borderColor}`,
                  fontSize: 11,
                  color: "#6B7280",
                  textAlign: "center",
                  fontVariantNumeric: "tabular-nums",
                },
                children: `已显示前 ${visibleItems.length} / ${totalMatches.toLocaleString("en-US")} 项，继续输入缩小范围`,
              }),
          ],
        })
      : null;

  return /*#__PURE__*/_jsxs("div", {
    ref: containerRef,
    className,
    style: {
      position: "relative",
      width: "100%",
      fontFamily: FONT_SANS,
      ...style,
    },
    children: [
      label &&
        /*#__PURE__*/_jsxs("div", {
          style: {
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 4,
            fontSize: 11.5,
            fontWeight: 500,
            color: "#4B5563",
          },
          children: [
            /*#__PURE__*/_jsx("span", { children: label }),
            showClearAll &&
              selectedItems.length > 0 &&
              /*#__PURE__*/_jsx("button", {
                type: "button",
                onClick: () => commit([]),
                style: {
                  border: "none",
                  background: "transparent",
                  padding: 0,
                  fontSize: 11,
                  color: "#6B7280",
                  cursor: "pointer",
                  fontFamily: FONT_SANS,
                },
                children: `清空 (${selectedItems.length})`,
              }),
          ],
        }),
      /*#__PURE__*/_jsxs("div", {
        onClick: () => {
          setIsOpen(true);
          inputRef.current?.focus();
        },
        style: {
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 5,
          padding: "5px 10px",
          backgroundColor,
          border: `1px solid ${isOpen ? accentColor : borderColor}`,
          borderRadius,
          cursor: "text",
          minHeight: 38,
          boxSizing: "border-box",
          transition: "border-color 0.16s ease, box-shadow 0.16s ease",
          boxShadow: isOpen ? `0 0 0 3px ${accentColor}1f` : "none",
        },
        children: [
          /*#__PURE__*/_jsx(AnimatePresence, {
            mode: "popLayout",
            children: selectedItems.map((val) => {
              const displayLabel = labelMap.get(val) ?? val;
              return /*#__PURE__*/_jsxs(
                motion.div,
                {
                  initial: { opacity: 0, scale: 0.85 },
                  animate: { opacity: 1, scale: 1 },
                  exit: { opacity: 0, scale: 0.85 },
                  transition: { duration: 0.14 },
                  style: {
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    maxWidth: "100%",
                    padding: "2px 6px 2px 8px",
                    backgroundColor: chipBgColor,
                    border: "1px solid #E5E7EB",
                    borderRadius: Math.max(4, borderRadius - 3),
                    fontSize: 12,
                    fontWeight: 500,
                    color: chipTextColor,
                    lineHeight: "1.35",
                  },
                  children: [
                    /*#__PURE__*/_jsx("span", {
                      style: {
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        maxWidth: 160,
                      },
                      title: displayLabel,
                      children: displayLabel,
                    }),
                    /*#__PURE__*/_jsx("button", {
                      type: "button",
                      "aria-label": `移除 ${displayLabel}`,
                      onClick: (e) => {
                        e.stopPropagation();
                        handleRemove(val);
                      },
                      style: {
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 15,
                        height: 15,
                        padding: 0,
                        border: "none",
                        backgroundColor: "transparent",
                        cursor: "pointer",
                        borderRadius: "50%",
                        color: chipTextColor,
                        opacity: 0.65,
                        flexShrink: 0,
                      },
                      children: /*#__PURE__*/_jsx("svg", {
                        width: "11",
                        height: "11",
                        viewBox: "0 0 24 24",
                        fill: "none",
                        stroke: "currentColor",
                        strokeWidth: "2.4",
                        children: /*#__PURE__*/_jsx("path", { d: "M18 6L6 18M6 6l12 12" }),
                      }),
                    }),
                  ],
                },
                val
              );
            }),
          }),
          /*#__PURE__*/_jsx("input", {
            ref: inputRef,
            type: "text",
            role: "combobox",
            "aria-expanded": isOpen,
            "aria-autocomplete": "list",
            "aria-label": ariaLabel || label || placeholder,
            value: searchValue,
            onChange: (e) => {
              setSearchValue(e.target.value);
              setIsOpen(true);
            },
            onFocus: () => setIsOpen(true),
            onKeyDown: handleKeyDown,
            placeholder: selectedItems.length === 0 ? placeholder : "",
            autoComplete: "off",
            style: {
              flex: 1,
              minWidth: 64,
              border: "none",
              outline: "none",
              backgroundColor: "transparent",
              fontSize: 12.5,
              fontFamily: FONT_SANS,
              color: textColor,
              padding: "2px 0",
            },
          }),
          /*#__PURE__*/_jsx("svg", {
            width: "15",
            height: "15",
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "#6B7280",
            strokeWidth: "2",
            "aria-hidden": "true",
            style: {
              transition: "transform 0.18s ease",
              transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
              flexShrink: 0,
            },
            children: /*#__PURE__*/_jsx("path", { d: "M6 9l6 6 6-6" }),
          }),
        ],
      }),
      mounted && typeof document !== "undefined" && /*#__PURE__*/createPortal(dropdownContent, document.body),
    ],
  });
}

MultiSelectCombobox.displayName = "Multi-Select Combobox";
MultiSelectCombobox.__dakotaId = "2266";
MultiSelectCombobox.__dakotaMode = "surgical-adapter";

addPropertyControls(MultiSelectCombobox, {
  placeholder: { type: ControlType.String, title: "Placeholder", defaultValue: "搜索并选择…" },
  emptyText: { type: ControlType.String, title: "Empty Text", defaultValue: "无匹配项" },
  borderRadius: { type: ControlType.Number, title: "Border Radius", min: 0, max: 16, defaultValue: 9 },
  backgroundColor: { type: ControlType.Color, title: "Background", defaultValue: "#FFFFFF" },
  borderColor: { type: ControlType.Color, title: "Border", defaultValue: "#E5E7EB" },
  accentColor: { type: ControlType.Color, title: "Focus Border", defaultValue: "#2563EB" },
});

export default MultiSelectCombobox;
