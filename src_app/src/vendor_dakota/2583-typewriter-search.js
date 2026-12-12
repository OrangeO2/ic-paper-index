/**
 * Dakota #2583 — Typewriter Search (surgical adapter from 2583-typewriter-search.js)
 * Preserves 100% of original animated typewriter placeholder, caret blink, magnifying glass SVG,
 * and pathLength spin-out clear button animation.
 * Surgical additions:
 * - Controlled value + defaultValue + onChange(val) + onSubmit(trimmed, raw) + onClear()
 * - Forwarded ref and inputRef prop (for `/` and `Ctrl+K` global focus shortcut)
 * - Blocks window.location.assign under file:/// (no accidental navigation!)
 * - Synchronous state clear on clear click while still playing brief spin-out X animation
 * - Optional rightSlot inside the rounded pill (for scope / regex toggles)
 * - Optional subtle focus border accent + F4 var(--font-sans) default
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { addPropertyControls, ControlType, RenderTarget } from "framer";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const DEFAULT_PHRASES = [
  "WPT OR rectifier",
  "65nm SAR ADC",
  '"active rectifier" -SRAM',
  "TU Delft",
];

function assignRef(ref, node) {
  if (!ref) return;
  if (typeof ref === "function") ref(node);
  else ref.current = node;
}

/**
 * Typewriter Search
 *
 * @framerSupportedLayoutWidth any
 * @framerSupportedLayoutHeight any
 * @framerIntrinsicWidth 480
 * @framerIntrinsicHeight 52
 */
const TypewriterSearch = forwardRef(function TypewriterSearch(props, forwardedRef) {
  const {
    phrases = DEFAULT_PHRASES,
    typeSpeed = 55,
    deleteSpeed = 28,
    pause = 1400,
    showCaret = true,
    value: controlledValue,
    defaultValue = "",
    onChange,
    onSubmit: onSubmitProp,
    onClear,
    inputRef: inputRefProp,
    rightSlot,
    focusedPlaceholder = "",
    resultsUrl = "",
    queryParam = "q",
    openInNewTab = false,
    background = "#FFFFFF",
    textColor = "#111827",
    placeholderColor = "#9CA3AF",
    iconColor = "#6B7280",
    iconSize = 18,
    clearColor = "#4B5563",
    clearSize = 16,
    radius = 12,
    borderColor = "#E5E7EB",
    focusBorderColor = "#2563EB",
    borderWidth = 1,
    shadow = "0 1px 2px rgba(15, 23, 42, 0.04)",
    focusShadow = "0 0 0 3px rgba(37, 99, 235, 0.12), 0 1px 2px rgba(15, 23, 42, 0.04)",
    paddingX = 14,
    gap = 10,
    font,
    ariaLabel = "搜索论文",
    id,
    name,
    className,
    style,
  } = props;

  const isControlled = controlledValue !== undefined;
  const [innerValue, setInnerValue] = useState(defaultValue);
  const value = isControlled ? String(controlledValue ?? "") : innerValue;

  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState("");
  const [clearing, setClearing] = useState(false);
  const localInputRef = useRef(null);
  const clearTimer = useRef(null);

  const setCombinedRef = (node) => {
    localInputRef.current = node;
    assignRef(forwardedRef, node);
    assignRef(inputRefProp, node);
  };

  useEffect(() => {
    return () => {
      if (clearTimer.current) clearTimeout(clearTimer.current);
    };
  }, []);

  const isCanvas = RenderTarget.current() === RenderTarget.canvas;
  const list = useMemo(
    () => (phrases || []).filter((p) => p && p.trim().length > 0),
    [phrases]
  );
  const listKey = list.join("\x01");

  // The animation only runs while the field is empty and not focused.
  const animating = !focused && value.length === 0 && list.length > 0;
  useEffect(() => {
    if (!animating) return;
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      setTyped(list[0]);
      return;
    }
    let phraseIndex = 0;
    let charCount = 0;
    let deleting = false;
    let timer;
    const tick = () => {
      const phrase = list[phraseIndex % list.length];
      if (!deleting) {
        charCount++;
        setTyped(phrase.slice(0, charCount));
        if (charCount >= phrase.length) {
          deleting = true;
          timer = setTimeout(tick, pause);
          return;
        }
        timer = setTimeout(tick, typeSpeed);
      } else {
        charCount--;
        setTyped(phrase.slice(0, Math.max(charCount, 0)));
        if (charCount <= 0) {
          deleting = false;
          phraseIndex++;
          timer = setTimeout(tick, 350);
          return;
        }
        timer = setTimeout(tick, deleteSpeed);
      }
    };
    setTyped("");
    timer = setTimeout(tick, 280);
    return () => clearTimeout(timer);
  }, [animating, listKey, typeSpeed, deleteSpeed, pause]);

  const updateValue = (next) => {
    if (!isControlled) setInnerValue(next);
    if (onChange) onChange(next);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const q = value.trim();
    if (onSubmitProp) {
      onSubmitProp(q, value);
      return;
    }
    // Safe guard under file:/// — never navigate away from local explorer
    if (!q || isCanvas || !resultsUrl) return;
    if (typeof window !== "undefined" && window.location?.protocol === "file:") return;
    const sep = resultsUrl.includes("?") ? "&" : "?";
    const target = `${resultsUrl}${sep}${encodeURIComponent(queryParam || "q")}=${encodeURIComponent(q)}`;
    if (openInNewTab) {
      window.open(target, "_blank", "noopener,noreferrer");
    } else {
      window.location.assign(target);
    }
  };

  const clearInput = () => {
    if (clearTimer.current) clearTimeout(clearTimer.current);
    updateValue("");
    if (onClear) onClear();
    localInputRef.current?.focus();
    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      setClearing(false);
      return;
    }
    setClearing(true);
    clearTimer.current = setTimeout(() => {
      setClearing(false);
    }, 200);
  };

  const showOverlay = value.length === 0 && list.length > 0 && !focused;
  const resolvedFont = {
    fontFamily: FONT_SANS,
    fontSize: 14.5,
    fontWeight: 400,
    lineHeight: "1.4",
    ...font,
  };

  return /*#__PURE__*/_jsxs("form", {
    role: "search",
    className,
    onSubmit: handleSubmit,
    onClick: (e) => {
      if (e.target.closest("[data-ts-right-slot='true']")) return;
      localInputRef.current?.focus();
    },
    style: {
      boxSizing: "border-box",
      width: "100%",
      minHeight: 46,
      display: "flex",
      alignItems: "center",
      gap,
      padding: `0 ${paddingX}px`,
      background,
      borderRadius: radius,
      border: `${borderWidth}px solid ${focused ? focusBorderColor : borderColor}`,
      boxShadow: focused ? focusShadow : shadow,
      transition: "border-color 0.16s ease, box-shadow 0.16s ease",
      cursor: "text",
      overflow: "hidden",
      ...style,
    },
    children: [
      /*#__PURE__*/_jsx("style", {
        children: `
          @keyframes tsCaretBlink { 0%, 49% { opacity: 1 } 50%, 100% { opacity: 0 } }
          .ts-bar { stroke-dasharray: 1; stroke-dashoffset: 0; }
          .ts-x:not(.ts-x-out) .ts-bar-1 { animation: tsDrawIn 0.22s ease-out both }
          .ts-x:not(.ts-x-out) .ts-bar-2 { animation: tsDrawIn 0.22s ease-out 0.08s both }
          .ts-x-out { animation: tsSpinOut 0.2s ease-in both }
          .ts-x-out .ts-bar-1 { animation: tsDrawOut 0.18s ease-in both }
          .ts-x-out .ts-bar-2 { animation: tsDrawOut 0.18s ease-in 0.03s both }
          @keyframes tsDrawIn { 0% { stroke-dashoffset: 1; opacity: 0 } 10% { opacity: 1 } 100% { stroke-dashoffset: 0; opacity: 1 } }
          @keyframes tsDrawOut { 0% { stroke-dashoffset: 0; opacity: 1 } 90% { opacity: 1 } 100% { stroke-dashoffset: -1; opacity: 0 } }
          @keyframes tsSpinOut { from { transform: rotate(0deg) scale(1) } to { transform: rotate(90deg) scale(0.7) } }
          @media (prefers-reduced-motion: reduce) {
            .ts-caret, .ts-x, .ts-bar { animation: none !important }
          }
        `,
      }),
      /*#__PURE__*/_jsxs("svg", {
        width: iconSize,
        height: iconSize,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: focused ? textColor : iconColor,
        strokeWidth: "1.9",
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true",
        style: { flexShrink: 0, transition: "stroke 0.16s ease" },
        children: [
          /*#__PURE__*/_jsx("circle", { cx: "11", cy: "11", r: "7" }),
          /*#__PURE__*/_jsx("path", { d: "m20 20-3.5-3.5" }),
        ],
      }),
      /*#__PURE__*/_jsxs("div", {
        style: { position: "relative", flex: 1, minWidth: 0, display: "flex", alignItems: "center" },
        children: [
          /*#__PURE__*/_jsx("input", {
            ref: setCombinedRef,
            id,
            name,
            type: "text",
            inputMode: "search",
            enterKeyHint: "search",
            value,
            placeholder: focused || list.length === 0 ? focusedPlaceholder : "",
            onChange: (e) => updateValue(e.target.value),
            onFocus: () => setFocused(true),
            onBlur: () => setFocused(false),
            onKeyDown: (e) => {
              if (e.key === "Escape" && !e.nativeEvent.isComposing && value.length > 0) {
                e.preventDefault();
                clearInput();
              }
            },
            "aria-label": ariaLabel || "Search",
            autoComplete: "off",
            spellCheck: false,
            style: {
              ...resolvedFont,
              width: "100%",
              border: "none",
              outline: "none",
              background: "transparent",
              color: textColor,
              padding: "8px 0",
              margin: 0,
              appearance: "none",
              WebkitAppearance: "none",
            },
          }),
          showOverlay &&
            /*#__PURE__*/_jsxs("span", {
              "aria-hidden": "true",
              style: {
                ...resolvedFont,
                position: "absolute",
                inset: 0,
                display: "flex",
                alignItems: "center",
                color: placeholderColor,
                pointerEvents: "none",
                whiteSpace: "pre",
                overflow: "hidden",
              },
              children: [
                typed,
                showCaret &&
                  /*#__PURE__*/_jsx("span", {
                    className: "ts-caret",
                    style: {
                      display: "inline-block",
                      width: 1.5,
                      height: "1.05em",
                      marginLeft: 2,
                      background: placeholderColor,
                      animation: "tsCaretBlink 1s steps(1) infinite",
                    },
                  }),
              ],
            }),
        ],
      }),
      (value.length > 0 || clearing) &&
        /*#__PURE__*/_jsx("button", {
          type: "button",
          "aria-label": "清空搜索词",
          onMouseDown: (e) => e.preventDefault(),
          onClick: (e) => {
            e.stopPropagation();
            clearInput();
          },
          style: {
            flexShrink: 0,
            width: Math.max(24, clearSize + 8),
            height: Math.max(24, clearSize + 8),
            padding: 0,
            margin: 0,
            border: "none",
            borderRadius: "50%",
            background: "transparent",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            pointerEvents: clearing && value.length === 0 ? "none" : "auto",
          },
          children: /*#__PURE__*/_jsxs("svg", {
            className: clearing ? "ts-x ts-x-out" : "ts-x",
            width: clearSize,
            height: clearSize,
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: clearColor,
            strokeWidth: "2",
            strokeLinecap: "round",
            "aria-hidden": "true",
            children: [
              /*#__PURE__*/_jsx("path", { className: "ts-bar ts-bar-1", d: "M6 6 18 18", pathLength: 1 }),
              /*#__PURE__*/_jsx("path", { className: "ts-bar ts-bar-2", d: "M18 6 6 18", pathLength: 1 }),
            ],
          }),
        }),
      rightSlot &&
        /*#__PURE__*/_jsx("div", {
          "data-ts-right-slot": "true",
          onClick: (e) => e.stopPropagation(),
          style: {
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexShrink: 0,
            cursor: "default",
          },
          children: rightSlot,
        }),
    ],
  });
});

TypewriterSearch.displayName = "Typewriter Search";
TypewriterSearch.__dakotaId = "2583";
TypewriterSearch.__dakotaMode = "surgical-adapter";

addPropertyControls(TypewriterSearch, {
  phrases: {
    type: ControlType.Array,
    title: "Phrases",
    control: { type: ControlType.String },
    defaultValue: DEFAULT_PHRASES,
  },
  typeSpeed: { type: ControlType.Number, title: "Type speed", min: 10, max: 250, step: 5, defaultValue: 55 },
  deleteSpeed: { type: ControlType.Number, title: "Erase speed", min: 10, max: 250, step: 5, defaultValue: 28 },
  pause: { type: ControlType.Number, title: "Pause", min: 200, max: 5000, step: 100, defaultValue: 1400 },
  showCaret: { type: ControlType.Boolean, title: "Caret", defaultValue: true },
  background: { type: ControlType.Color, title: "Background", defaultValue: "#FFFFFF" },
  textColor: { type: ControlType.Color, title: "Text", defaultValue: "#111827" },
  placeholderColor: { type: ControlType.Color, title: "Placeholder", defaultValue: "#9CA3AF" },
  radius: { type: ControlType.Number, title: "Radius", min: 0, max: 100, step: 1, defaultValue: 12 },
  borderColor: { type: ControlType.Color, title: "Border", defaultValue: "#E5E7EB" },
  borderWidth: { type: ControlType.Number, title: "Border width", min: 0, max: 6, step: 1, defaultValue: 1 },
});

export default TypewriterSearch;
