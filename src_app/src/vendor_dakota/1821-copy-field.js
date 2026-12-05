/**
 * Dakota #1821 — Copy Field (UNMASKED PLAINTEXT surgical adapter from 1821-copy-field.js)
 * Preserves 100% of original BuiltByKern pill card geometry, tactile press/hover spring micro-motion,
 * animated SVG rect `pathLength` stroke chase on copy, `IconLayer` crossfade (eye/copy/check),
 * icon pop on success, fail shake, and inline floating toast hint chip beside the button.
 * Surgical modifications:
 * - Defaults to `masked = false` and `unmaskedOnly = true` (per user instruction: "Copy Field 但不打码"!)
 *   so full DOIs like `10.1109/ISSCC49663.2026.11409287` are ALWAYS immediately readable in plaintext
 * - Preserves full alphanumeric/punctuation plaintext instead of stripping non-digits
 * - Synchronous `window.isSecureContext` check before `navigator.clipboard.writeText` so
 *   `document.execCommand('copy')` runs reliably inside the click gesture under `file:///`!
 * - Pure-white light-mode defaults (#F7F7F8 pill, #E5E7EB border, soft light shadow, #111827/#2563EB accent)
 * - Removes "Clash Grotesk" fallback -> F4 var(--font-mono) value + var(--font-sans) toast chip
 * - Adds convenient flat props (`value`, `label`, `copyLabel`, `toastLabel`, `onCopy`, `compact`, `unmaskedOnly`, `masked`)
 */
import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { addPropertyControls, ControlType, useIsStaticRenderer } from "framer";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useMemo, useRef, useState, startTransition } from "react";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

const DEFAULT_VALUE = "";
const DEFAULT_ACCENT = "#111827";
const DEFAULT_TOAST = "已复制";

const DEFAULT_CONTENT = {
  value: DEFAULT_VALUE,
  maskChar: "•",
  groupDigits: false,
  feedback: true,
  toastLabel: DEFAULT_TOAST,
  viewLabel: "显示",
  copyLabel: "复制",
};

const DEFAULT_APPEARANCE = {
  background: "#F7F7F8",
  textColor: "#111827",
  accent: DEFAULT_ACCENT,
  buttonBackground: "#FFFFFF",
  buttonBorderColor: "#E5E7EB",
  successIconColor: "#FFFFFF",
  borderRadius: "10px",
  borderWidth: 1,
  borderColor: "#E5E7EB",
  padding: "6px 6px 6px 14px",
  shadow: true,
};

const DEFAULT_BUTTON = { size: 32, radius: "8px" };
const DEFAULT_ICONS = { eye: undefined, copy: undefined, check: undefined };

const EASE_OUT = [0.23, 1, 0.32, 1];
const EASE_IN_OUT = [0.77, 0, 0.175, 1];
const DIGIT_DURATION = 0.18;
const MORPH_DURATION = 0.16;
const STROKE_DURATION = 0.2;
const SUCCESS_FILL_DURATION = 0.16;
const TOAST_EXIT = 0.14;
const TOAST_HOLD_MS = 1600;
const TOAST_EXIT_MS = Math.round(TOAST_EXIT * 1000);
const TOAST_EXIT_RM_MS = 120;
const FAIL_SHAKE_MS = 120;
const PRESS_DOWN = 0.14;
const PRESS_UP = 0.1;
const HINT_ENTER = 0.14;
const HINT_EXIT = 0.1;
const PILL_SHADOW = "0 1px 2px rgba(15, 23, 42, 0.04), 0 4px 12px rgba(15, 23, 42, 0.03)";

function hexToRgba(hex, alpha) {
  const raw = String(hex || "").replace("#", "").trim();
  const full = raw.length === 3 ? raw.split("").map((c) => c + c).join("") : raw.slice(0, 6);
  if (full.length !== 6 || Number.isNaN(Number.parseInt(full, 16))) {
    return `rgba(17, 24, 39, ${alpha})`;
  }
  const n = Number.parseInt(full, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Real clipboard write — Clipboard API on secure origins, synchronous execCommand fallback for file:///. */
export async function copyTextToClipboard(text) {
  if (typeof window === "undefined" || !text) return false;
  const isFile = window.location?.protocol === "file:";
  if (!isFile && window.isSecureContext && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand
    }
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.setAttribute("readonly", "");
    el.setAttribute("aria-hidden", "true");
    el.style.position = "fixed";
    el.style.left = "-9999px";
    el.style.top = "0";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.focus({ preventScroll: true });
    el.select();
    el.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    if (ok) return true;
  } catch {
    // Try clipboard API last if available
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function EyeIcon({ size = 16 }) {
  return /*#__PURE__*/_jsxs("svg", {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": true,
    children: [
      /*#__PURE__*/_jsx("path", {
        d: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z",
        stroke: "currentColor",
        strokeWidth: "1.75",
        strokeLinejoin: "round",
      }),
      /*#__PURE__*/_jsx("circle", { cx: "12", cy: "12", r: "3", stroke: "currentColor", strokeWidth: "1.75" }),
    ],
  });
}

function CopyIcon({ size = 15 }) {
  return /*#__PURE__*/_jsxs("svg", {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": true,
    children: [
      /*#__PURE__*/_jsx("rect", { x: "9", y: "9", width: "11", height: "11", rx: "2", stroke: "currentColor", strokeWidth: "1.75" }),
      /*#__PURE__*/_jsx("path", { d: "M5 15V5a2 2 0 0 1 2-2h10", stroke: "currentColor", strokeWidth: "1.75", strokeLinecap: "round" }),
    ],
  });
}

function CheckIcon({ size = 15 }) {
  return /*#__PURE__*/_jsx("svg", {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    "aria-hidden": true,
    children: /*#__PURE__*/_jsx("path", {
      d: "M5 12.5 10 17.5 19 7",
      stroke: "currentColor",
      strokeWidth: "2.25",
      strokeLinecap: "round",
      strokeLinejoin: "round",
    }),
  });
}

function parseCssLength(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return fallback;
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

function PhaseIcon({ image, size, fallback }) {
  if (image?.src) {
    return /*#__PURE__*/_jsx("img", {
      src: image.src,
      srcSet: image.srcSet,
      alt: "",
      width: size,
      height: size,
      draggable: false,
      style: { width: size, height: size, objectFit: "contain", display: "block", pointerEvents: "none" },
    });
  }
  return fallback;
}

function IconLayer({ show, reduced, children }) {
  return /*#__PURE__*/_jsx(motion.span, {
    "aria-hidden": !show,
    initial: false,
    animate: { opacity: show ? 1 : 0, transform: show ? "scale(1)" : reduced ? "scale(1)" : "scale(0.92)" },
    transition: reduced ? { duration: 0.1, ease: EASE_OUT } : { duration: MORPH_DURATION, ease: EASE_IN_OUT },
    style: { position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none" },
    children,
  });
}

/**
 * @framerSupportedLayoutWidth any-prefer-fixed
 * @framerSupportedLayoutHeight any-prefer-fixed
 */
export default function CopyField(props) {
  const {
    value: flatValue,
    label,
    copyLabel: flatCopyLabel,
    toastLabel: flatToastLabel,
    copiedLabel,
    onCopy: onCopyCallback,
    masked = false,
    unmaskedOnly = !masked,
    digitsOnly: stripNonDigits = false,
    compact = false,
    accent: flatAccent,
    href,
    emptyPlaceholder = "—",
    font: fontProp,
    className,
    style,
  } = props;

  const content = {
    ...DEFAULT_CONTENT,
    ...(props.content || {}),
    ...(flatValue !== undefined ? { value: flatValue } : {}),
    ...(flatCopyLabel !== undefined ? { copyLabel: flatCopyLabel } : {}),
    ...(flatToastLabel !== undefined ? { toastLabel: flatToastLabel } : {}),
    ...(copiedLabel !== undefined ? { toastLabel: copiedLabel } : {}),
  };

  const appearance = {
    ...DEFAULT_APPEARANCE,
    ...(props.appearance || {}),
    ...(flatAccent ? { accent: flatAccent } : {}),
    ...(compact ? { padding: "4px 4px 4px 10px", borderRadius: "8px" } : {}),
  };

  const button = {
    ...DEFAULT_BUTTON,
    ...(compact ? { size: 26, radius: "6px" } : {}),
    ...(props.button || {}),
  };

  const icons = { ...DEFAULT_ICONS, ...(props.icons || {}) };
  const font = {
    fontFamily: FONT_MONO,
    fontSize: compact ? 12 : 12.5,
    fontWeight: 400,
    letterSpacing: "0",
    lineHeight: "1.35",
    ...(fontProp || {}),
  };

  const { value, maskChar, feedback, toastLabel, viewLabel, copyLabel } = content;
  const {
    background,
    textColor,
    accent,
    buttonBackground,
    buttonBorderColor,
    successIconColor,
    borderRadius,
    borderWidth,
    borderColor,
    padding,
    shadow,
  } = appearance;

  const { size: buttonSize, radius: buttonRadius } = button;
  const { eye: eyeIcon, copy: copyIcon, check: checkIcon } = icons;

  const isStatic = useIsStaticRenderer();
  const prefersReduced = useReducedMotion() ?? false;
  const btnSize = Math.max(24, Math.min(56, buttonSize || 32));
  const btnRadiusPx = parseCssLength(buttonRadius, 8);
  const iconPx = Math.round(btnSize * 0.46);
  const strokeInset = 1.25;
  const strokeSize = btnSize - strokeInset * 2;
  const strokeRx = Math.max(0, btnRadiusPx - strokeInset);

  const plainValue = useMemo(() => {
    const raw = String(value ?? "").trim();
    if (!stripNonDigits) return raw;
    return raw.replace(/\D/g, "") || raw;
  }, [value, stripNonDigits]);

  const initialPhase = unmaskedOnly || !masked ? "revealed" : "masked";
  const [phase, setPhase] = useState(initialPhase);
  const [toastOpen, setToastOpen] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [finePointer, setFinePointer] = useState(false);
  const [failShake, setFailShake] = useState(false);
  const [failFlash, setFailFlash] = useState(false);
  const [successPop, setSuccessPop] = useState(false);

  const holdTimer = useRef(null);
  const exitTimer = useRef(null);
  const failTimer = useRef(null);
  const strokeTimer = useRef(null);
  const popTimer = useRef(null);
  const strokeDone = useRef(false);
  const phaseRef = useRef(initialPhase);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (unmaskedOnly && phase === "masked") {
      setPhase("revealed");
    }
  }, [unmaskedOnly, phase]);

  // Reset phase when value changes while staying unmasked when unmaskedOnly
  useEffect(() => {
    setToastOpen(false);
    setPhase(unmaskedOnly || !masked ? "revealed" : "masked");
  }, [plainValue, unmaskedOnly, masked]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const sync = () => setFinePointer(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  useEffect(() => {
    return () => {
      if (holdTimer.current != null) window.clearTimeout(holdTimer.current);
      if (exitTimer.current != null) window.clearTimeout(exitTimer.current);
      if (failTimer.current != null) window.clearTimeout(failTimer.current);
      if (strokeTimer.current != null) window.clearTimeout(strokeTimer.current);
      if (popTimer.current != null) window.clearTimeout(popTimer.current);
    };
  }, []);

  const clearHold = useCallback(() => {
    if (holdTimer.current != null) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
    if (exitTimer.current != null) {
      window.clearTimeout(exitTimer.current);
      exitTimer.current = null;
    }
  }, []);

  const clearStrokeTimer = useCallback(() => {
    if (strokeTimer.current != null) {
      window.clearTimeout(strokeTimer.current);
      strokeTimer.current = null;
    }
  }, []);

  const restPhase = unmaskedOnly || !masked ? "revealed" : "masked";

  const enterSuccess = useCallback(() => {
    clearStrokeTimer();
    startTransition(() => {
      setPhase("success");
      if (feedback) {
        setToastOpen(true);
        setSuccessPop(true);
      }
    });
    if (feedback) {
      if (popTimer.current != null) window.clearTimeout(popTimer.current);
      popTimer.current = window.setTimeout(() => {
        setSuccessPop(false);
        popTimer.current = null;
      }, 180);
    }
    clearHold();
    holdTimer.current = window.setTimeout(() => {
      if (feedback) setToastOpen(false);
      const exitMs = prefersReduced ? TOAST_EXIT_RM_MS : TOAST_EXIT_MS;
      const resetDelay = feedback ? exitMs : 0;
      exitTimer.current = window.setTimeout(() => {
        startTransition(() => {
          setPhase(restPhase);
          strokeDone.current = false;
        });
        exitTimer.current = null;
      }, resetDelay);
      holdTimer.current = null;
    }, feedback ? TOAST_HOLD_MS : 900);
  }, [clearHold, clearStrokeTimer, prefersReduced, feedback, restPhase]);

  const triggerCopyFail = useCallback(() => {
    clearStrokeTimer();
    startTransition(() => {
      setPhase("revealed");
      setToastOpen(false);
    });
    if (failTimer.current != null) window.clearTimeout(failTimer.current);
    if (prefersReduced) {
      setFailFlash(true);
      failTimer.current = window.setTimeout(() => {
        setFailFlash(false);
        failTimer.current = null;
      }, FAIL_SHAKE_MS);
      return;
    }
    setFailShake(true);
    failTimer.current = window.setTimeout(() => {
      setFailShake(false);
      failTimer.current = null;
    }, FAIL_SHAKE_MS);
  }, [prefersReduced, clearStrokeTimer]);

  const onReveal = useCallback(() => {
    if (phase !== "masked") return;
    startTransition(() => setPhase("revealed"));
  }, [phase]);

  const onCopy = useCallback(async () => {
    if (!plainValue) return;
    if (phase !== "revealed" && phase !== "success") return;
    clearHold();
    clearStrokeTimer();
    strokeDone.current = false;
    startTransition(() => setPhase("copying"));
    const ok = await copyTextToClipboard(plainValue);
    if (onCopyCallback) onCopyCallback(plainValue, ok);
    if (!ok) {
      triggerCopyFail();
      return;
    }
    if (prefersReduced) {
      enterSuccess();
      return;
    }
    strokeTimer.current = window.setTimeout(() => {
      if (phaseRef.current === "copying" && !strokeDone.current) {
        strokeDone.current = true;
        enterSuccess();
      }
      strokeTimer.current = null;
    }, Math.round(STROKE_DURATION * 1000) + 60);
  }, [phase, plainValue, onCopyCallback, prefersReduced, clearHold, clearStrokeTimer, triggerCopyFail, enterSuccess]);

  const onStrokeComplete = useCallback(() => {
    if (phaseRef.current !== "copying" || strokeDone.current) return;
    strokeDone.current = true;
    enterSuccess();
  }, [enterSuccess]);

  const onActionClick = useCallback(() => {
    if (!unmaskedOnly && phase === "masked") onReveal();
    else void onCopy();
  }, [unmaskedOnly, phase, onReveal, onCopy]);

  const showRevealed = unmaskedOnly || isStatic || phase !== "masked";
  const iconPhase = isStatic
    ? "copy"
    : !unmaskedOnly && phase === "masked"
    ? "eye"
    : phase === "success"
    ? "check"
    : "copy";

  const isSuccess = iconPhase === "check" || phase === "success";
  const wash = failFlash ? hexToRgba(accent, 0.2) : buttonBackground;
  const buttonBg = isSuccess ? accent : wash;
  const iconColor = isSuccess ? successIconColor : hovered ? "#111827" : "#4B5563";
  const feedbackOpen = feedback && toastOpen;
  const hintLabel =
    iconPhase === "eye"
      ? viewLabel || "显示"
      : iconPhase === "check"
      ? toastLabel || DEFAULT_TOAST
      : copyLabel || "复制";

  const showHint =
    !isStatic && Boolean(hintLabel) && (iconPhase === "check" ? feedbackOpen : finePointer && hovered);

  const idleBorder = borderWidth > 0 ? `${borderWidth}px solid ${borderColor}` : "1px solid transparent";
  const activeBorder = `1px solid ${hexToRgba(accent, 0.55)}`;
  const pillBorder = phase === "success" || phase === "copying" ? activeBorder : idleBorder;
  const hoverLift = finePointer && hovered && !pressed ? 1.03 : 1;
  const pressScale = pressed ? 0.96 : hoverLift;
  const iconSuccessScale = successPop ? 1.12 : 1;
  const shakeTransform = failShake
    ? ["translateX(0px)", "translateX(2px)", "translateX(-2px)", "translateX(0px)"]
    : "translateX(0px)";

  const displayText = plainValue
    ? showRevealed
      ? plainValue
      : plainValue.replace(/\S/g, (maskChar || "•").slice(0, 1))
    : emptyPlaceholder;

  return /*#__PURE__*/_jsx("div", {
    className,
    "data-copy-field": "1821",
    "data-masked": showRevealed ? "false" : "true",
    style: { position: "relative", display: "flex", flexDirection: "column", width: "100%", ...style },
    children: /*#__PURE__*/_jsxs("div", {
      style: {
        position: "relative",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        width: "100%",
        minHeight: compact ? 36 : 44,
        padding,
        boxSizing: "border-box",
        backgroundColor: background,
        color: textColor,
        borderRadius,
        boxShadow: shadow ? PILL_SHADOW : "none",
        border: pillBorder,
        transition: prefersReduced ? "none" : `border-color ${SUCCESS_FILL_DURATION}s cubic-bezier(0.23,1,0.32,1)`,
      },
      children: [
        /*#__PURE__*/_jsxs("div", {
          style: {
            display: "flex",
            alignItems: "center",
            gap: 8,
            minWidth: 0,
            flex: 1,
          },
          children: [
            label &&
              /*#__PURE__*/_jsx("span", {
                style: {
                  fontFamily: FONT_SANS,
                  fontSize: 11,
                  fontWeight: 500,
                  color: "#6B7280",
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  flexShrink: 0,
                  userSelect: "none",
                },
                children: label,
              }),
            href && plainValue && showRevealed
              ? /*#__PURE__*/_jsx("a", {
                  href,
                  target: "_blank",
                  rel: "noopener noreferrer",
                  title: plainValue,
                  style: {
                    fontVariantNumeric: "tabular-nums lining-nums",
                    ...font,
                    color: textColor,
                    textDecoration: "none",
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    userSelect: "text",
                  },
                  children: displayText,
                })
              : /*#__PURE__*/_jsx("span", {
                  title: plainValue || undefined,
                  "aria-label": showRevealed ? plainValue || emptyPlaceholder : "Masked value",
                  style: {
                    fontVariantNumeric: "tabular-nums lining-nums",
                    ...font,
                    color: plainValue ? textColor : "#9CA3AF",
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    userSelect: showRevealed && plainValue ? "all" : "none",
                    transition: prefersReduced ? "none" : `opacity ${DIGIT_DURATION}s ease`,
                  },
                  children: displayText,
                }),
          ],
        }),
        plainValue &&
          /*#__PURE__*/_jsxs(motion.div, {
            animate: { transform: shakeTransform },
            transition: { duration: FAIL_SHAKE_MS / 1000, ease: EASE_OUT },
            style: { position: "relative", flexShrink: 0, display: "grid", placeItems: "center" },
            children: [
              /*#__PURE__*/_jsx(AnimatePresence, {
                initial: false,
                children: showHint
                  ? /*#__PURE__*/_jsx(
                      motion.span,
                      {
                        initial: prefersReduced
                          ? { opacity: 0 }
                          : { opacity: 0, transform: "translateX(6px) translateY(-50%)" },
                        animate: prefersReduced
                          ? { opacity: 1 }
                          : { opacity: 1, transform: "translateX(0px) translateY(-50%)" },
                        exit: prefersReduced
                          ? { opacity: 0, transition: { duration: 0.08, ease: EASE_OUT } }
                          : {
                              opacity: 0,
                              transform: "translateX(4px) translateY(-50%)",
                              transition: { duration: HINT_EXIT, ease: EASE_OUT },
                            },
                        transition: { duration: prefersReduced ? 0.1 : HINT_ENTER, ease: EASE_OUT },
                        "aria-hidden": !feedbackOpen,
                        role: feedbackOpen ? "status" : undefined,
                        "aria-live": feedbackOpen ? "polite" : undefined,
                        style: {
                          position: "absolute",
                          right: "calc(100% + 8px)",
                          top: "50%",
                          transform: "translateY(-50%)",
                          padding: "4px 8px",
                          borderRadius: 6,
                          backgroundColor: "#111827",
                          color: "#FFFFFF",
                          fontSize: 11,
                          fontWeight: 500,
                          letterSpacing: "0.01em",
                          lineHeight: 1.1,
                          whiteSpace: "nowrap",
                          pointerEvents: "none",
                          fontFamily: FONT_SANS,
                          boxShadow: "0 4px 12px rgba(15, 23, 42, 0.16)",
                          zIndex: 5,
                        },
                        children: hintLabel,
                      },
                      hintLabel
                    )
                  : null,
              }),
              /*#__PURE__*/_jsxs(motion.button, {
                type: "button",
                "aria-label":
                  !unmaskedOnly && phase === "masked"
                    ? "显示内容"
                    : phase === "success"
                    ? toastLabel || "已复制"
                    : copyLabel || "复制",
                onClick: onActionClick,
                onPointerDown: () => setPressed(true),
                onPointerUp: () => setPressed(false),
                onPointerCancel: () => setPressed(false),
                onPointerLeave: () => {
                  setPressed(false);
                  setHovered(false);
                },
                onPointerEnter: () => {
                  if (finePointer) setHovered(true);
                },
                animate: {
                  transform: `scale(${isStatic ? 1 : pressScale})`,
                  backgroundColor: buttonBg,
                  color: iconColor,
                },
                transition: {
                  duration: pressed ? PRESS_DOWN : PRESS_UP,
                  ease: EASE_OUT,
                  backgroundColor: {
                    duration: prefersReduced ? FAIL_SHAKE_MS / 1000 : SUCCESS_FILL_DURATION,
                    ease: EASE_OUT,
                  },
                },
                style: {
                  position: "relative",
                  flexShrink: 0,
                  width: btnSize,
                  height: btnSize,
                  borderRadius: buttonRadius,
                  border: `1px solid ${isSuccess ? accent : buttonBorderColor}`,
                  padding: 0,
                  cursor: "pointer",
                  display: "grid",
                  placeItems: "center",
                  color: iconColor,
                  backgroundColor: buttonBg,
                  boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",
                  WebkitTapHighlightColor: "transparent",
                  zIndex: 1,
                },
                children: [
                  !isStatic &&
                    !prefersReduced &&
                    /*#__PURE__*/_jsx("svg", {
                      width: btnSize,
                      height: btnSize,
                      viewBox: `0 0 ${btnSize} ${btnSize}`,
                      style: { position: "absolute", inset: -1, pointerEvents: "none" },
                      "aria-hidden": true,
                      children: /*#__PURE__*/_jsx(motion.rect, {
                        x: strokeInset,
                        y: strokeInset,
                        width: strokeSize,
                        height: strokeSize,
                        rx: strokeRx,
                        fill: "none",
                        stroke: accent,
                        strokeWidth: "2",
                        strokeLinecap: "round",
                        initial: false,
                        animate: {
                          pathLength: phase === "copying" ? 1 : 0,
                          opacity: phase === "copying" ? 1 : 0,
                        },
                        transition:
                          phase === "copying"
                            ? { pathLength: { duration: STROKE_DURATION, ease: "linear" }, opacity: { duration: 0.06 } }
                            : { pathLength: { duration: 0.1 }, opacity: { duration: 0.1 } },
                        onAnimationComplete: () => {
                          if (phaseRef.current === "copying") onStrokeComplete();
                        },
                      }),
                    }),
                  /*#__PURE__*/_jsxs(motion.span, {
                    animate: { transform: `scale(${isStatic ? 1 : iconSuccessScale})` },
                    transition: { duration: 0.16, ease: EASE_OUT },
                    style: { position: "relative", width: iconPx, height: iconPx, display: "block" },
                    children: [
                      !unmaskedOnly &&
                        /*#__PURE__*/_jsx(IconLayer, {
                          show: iconPhase === "eye",
                          reduced: prefersReduced,
                          children: /*#__PURE__*/_jsx(PhaseIcon, {
                            image: eyeIcon,
                            size: iconPx,
                            fallback: /*#__PURE__*/_jsx(EyeIcon, { size: iconPx }),
                          }),
                        }),
                      /*#__PURE__*/_jsx(IconLayer, {
                        show: iconPhase === "copy",
                        reduced: prefersReduced,
                        children: /*#__PURE__*/_jsx(PhaseIcon, {
                          image: copyIcon,
                          size: iconPx,
                          fallback: /*#__PURE__*/_jsx(CopyIcon, { size: iconPx }),
                        }),
                      }),
                      /*#__PURE__*/_jsx(IconLayer, {
                        show: iconPhase === "check",
                        reduced: prefersReduced,
                        children: /*#__PURE__*/_jsx(PhaseIcon, {
                          image: checkIcon,
                          size: iconPx,
                          fallback: /*#__PURE__*/_jsx(CheckIcon, { size: iconPx }),
                        }),
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
      ],
    }),
  });
}

CopyField.displayName = "Copy Field";
CopyField.__dakotaId = "1821";
CopyField.__dakotaMode = "surgical-adapter";

addPropertyControls(CopyField, {
  content: { type: ControlType.Object, title: "Content", defaultValue: { ...DEFAULT_CONTENT } },
  appearance: { type: ControlType.Object, title: "Appearance", defaultValue: { ...DEFAULT_APPEARANCE } },
  button: { type: ControlType.Object, title: "Button", defaultValue: { ...DEFAULT_BUTTON } },
  masked: { type: ControlType.Boolean, title: "Masked", defaultValue: false },
  unmaskedOnly: { type: ControlType.Boolean, title: "Unmasked Only", defaultValue: true },
});
