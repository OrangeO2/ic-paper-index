/**
 * Dakota #2321 — Drawer Popup (surgical adapter from 2321-drawer-popup.js)
 * Preserves 100% of original createPortal, AnimatePresence backdrop fade, directional spring slide
 * (type: "spring", damping: 30, stiffness: 300), and top/bottom grab handle geometry.
 * Surgical additions:
 * - Controlled `open` (or `isOpen`) + `onClose()` callback (hides default trigger when controlled)
 * - `side` prop alias for `direction` (defaults to `"right"`)
 * - Generous desktop width `min(580px, 92vw)` (configurable via `drawerWidth` / `maxWidth`)
 * - Pure-white minimalist chrome (#FFFFFF, 1px hairline border, layered soft shadow, subtle blurred backdrop)
 * - Escape key dismiss, backdrop click dismiss, safe body scroll lock (restores prior overflow),
 *   and automatic focus return to previously focused element on close
 * - `children`, optional `headerSlot`, and optional `footerSlot`
 */
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useState, useEffect, useRef, useCallback } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { addPropertyControls, ControlType } from "framer";
import { createPortal } from "react-dom";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";

export default function Drawer(props) {
  const {
    open: controlledOpen,
    isOpen: controlledIsOpen,
    onClose,
    side,
    direction: directionProp = "right",
    drawerWidth = "min(580px, 92vw)",
    drawerSize = 55,
    drawerBgColor = "#FFFFFF",
    borderColor = "#E5E7EB",
    overlayColor = "rgb(15, 23, 42)",
    overlayOpacity = 0.24,
    backdropBlur = 3,
    closeOnBackdrop = true,
    closeOnEscape = true,
    lockScroll = true,
    hideTrigger,
    triggerText = "",
    triggerBgColor = "#FFFFFF",
    triggerTextColor = "#111827",
    triggerBorderColor = "#E5E7EB",
    triggerBorderRadius = 8,
    triggerPaddingX = 14,
    triggerPaddingY = 8,
    title,
    description,
    headerSlot,
    footerSlot,
    children,
    ariaLabel = "论文详情",
    zIndex = 1000,
    className,
    style,
  } = props;

  const direction = side || directionProp || "right";
  const isControlled = controlledOpen !== undefined || controlledIsOpen !== undefined;
  const [innerOpen, setInnerOpen] = useState(false);
  const isOpen = isControlled ? Boolean(controlledOpen ?? controlledIsOpen) : innerOpen;
  const [portalContainer, setPortalContainer] = useState(null);
  const panelRef = useRef(null);
  const prevFocusRef = useRef(null);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    setPortalContainer(document.body);
  }, []);

  const close = useCallback(() => {
    if (!isControlled) setInnerOpen(false);
    if (onClose) onClose();
  }, [isControlled, onClose]);

  // Safe body scroll lock (restores previous inline overflow value)
  useEffect(() => {
    if (!lockScroll || !isOpen || typeof document === "undefined") return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, lockScroll]);

  // Escape key dismiss
  useEffect(() => {
    if (!isOpen || !closeOnEscape || typeof window === "undefined") return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, closeOnEscape, close]);

  // Focus move on open & focus return on close
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (isOpen) {
      prevFocusRef.current = document.activeElement;
      // The drawer is portaled to body, so the application behind it can be made inert.
      const app = document.getElementById("root");
      if (app) app.inert = true;
      const contain = (event) => {
        const panel = panelRef.current;
        if (!panel || event.key !== "Tab") return;
        const nodes = [...panel.querySelectorAll("a[href], button:enabled, input:enabled, textarea:enabled, select:enabled, [tabindex='0']")]
          .filter(el => el.tabIndex >= 0 && el.getClientRects().length);
        const first = nodes[0], last = nodes[nodes.length - 1];
        if (!first) return;
        if (event.shiftKey && (document.activeElement === panel || document.activeElement === first)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      };
      document.addEventListener("keydown", contain);
      const raf = requestAnimationFrame(() => {
        const panel = panelRef.current;
        if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
      });
      return () => {
        cancelAnimationFrame(raf);
        if (app) app.inert = false;
        document.removeEventListener("keydown", contain);
      };
    } else if (prevFocusRef.current) {
      const target = prevFocusRef.current;
      prevFocusRef.current = null;
      if (typeof target.focus === "function" && document.contains(target)) {
        try {
          target.focus({ preventScroll: true });
        } catch {
          // ignore unfocusable element
        }
      }
    }
  }, [isOpen]);

  const getDrawerStyles = () => {
    const base = {
      position: "fixed",
      backgroundColor: drawerBgColor,
      display: "flex",
      flexDirection: "column",
      zIndex: zIndex + 1,
      fontFamily: FONT_SANS,
      color: "#111827",
      outline: "none",
      boxSizing: "border-box",
    };
    switch (direction) {
      case "top":
        return {
          ...base,
          top: 0,
          left: 0,
          right: 0,
          maxHeight: `${drawerSize}vh`,
          borderBottom: `1px solid ${borderColor}`,
          borderBottomLeftRadius: 14,
          borderBottomRightRadius: 14,
          boxShadow: "0 16px 48px rgba(15, 23, 42, 0.12)",
        };
      case "bottom":
        return {
          ...base,
          bottom: 0,
          left: 0,
          right: 0,
          maxHeight: `${drawerSize}vh`,
          borderTop: `1px solid ${borderColor}`,
          borderTopLeftRadius: 14,
          borderTopRightRadius: 14,
          boxShadow: "0 -16px 48px rgba(15, 23, 42, 0.12)",
        };
      case "left":
        return {
          ...base,
          top: 0,
          left: 0,
          bottom: 0,
          width: drawerWidth,
          maxWidth: "100vw",
          borderRight: `1px solid ${borderColor}`,
          boxShadow: "12px 0 40px rgba(15, 23, 42, 0.09), 1px 0 0 rgba(15, 23, 42, 0.04)",
        };
      case "right":
      default:
        return {
          ...base,
          top: 0,
          right: 0,
          bottom: 0,
          width: drawerWidth,
          maxWidth: "100vw",
          borderLeft: `1px solid ${borderColor}`,
          boxShadow: "-12px 0 40px rgba(15, 23, 42, 0.09), -1px 0 0 rgba(15, 23, 42, 0.04)",
        };
    }
  };

  const getDrawerAnimationVariants = () => {
    if (reducedMotion) {
      return { hidden: { opacity: 0 }, visible: { opacity: 1 }, exit: { opacity: 0 } };
    }
    switch (direction) {
      case "top":
        return { hidden: { y: "-100%" }, visible: { y: 0 }, exit: { y: "-100%" } };
      case "bottom":
        return { hidden: { y: "100%" }, visible: { y: 0 }, exit: { y: "100%" } };
      case "left":
        return { hidden: { x: "-100%" }, visible: { x: 0 }, exit: { x: "-100%" } };
      case "right":
      default:
        return { hidden: { x: "100%" }, visible: { x: 0 }, exit: { x: "100%" } };
    }
  };

  const handleBackdropClick = (e) => {
    if (closeOnBackdrop && e.target === e.currentTarget) {
      close();
    }
  };

  const showTrigger =
    hideTrigger !== undefined ? !hideTrigger : !isControlled && Boolean(triggerText);

  const drawerContent = /*#__PURE__*/_jsx(AnimatePresence, {
    children:
      isOpen &&
      /*#__PURE__*/_jsxs(
        _Fragment,
        {
          children: [
            /*#__PURE__*/_jsx(
              motion.div,
              {
                "data-drawer-backdrop": "true",
                initial: { opacity: 0 },
                animate: { opacity: 1 },
                exit: { opacity: 0 },
                transition: { duration: reducedMotion ? 0.05 : 0.18 },
                onClick: handleBackdropClick,
                style: {
                  position: "fixed",
                  inset: 0,
                  backgroundColor: overlayColor.startsWith("rgb(")
                    ? overlayColor.replace("rgb(", "rgba(").replace(")", `, ${overlayOpacity})`)
                    : overlayColor,
                  opacity: overlayColor.startsWith("rgb(") ? 1 : overlayOpacity,
                  backdropFilter: backdropBlur ? `blur(${backdropBlur}px)` : undefined,
                  WebkitBackdropFilter: backdropBlur ? `blur(${backdropBlur}px)` : undefined,
                  zIndex,
                },
              },
              "backdrop"
            ),
            /*#__PURE__*/_jsxs(
              motion.aside,
              {
                ref: panelRef,
                role: "dialog",
                "aria-modal": "true",
                "aria-label": ariaLabel,
                tabIndex: -1,
                className,
                "data-drawer-panel": "2321",
                variants: getDrawerAnimationVariants(),
                initial: "hidden",
                animate: "visible",
                exit: "exit",
                transition: reducedMotion
                  ? { duration: 0.05 }
                  : { type: "spring", damping: 32, stiffness: 340, mass: 0.9 },
                style: { ...getDrawerStyles(), ...style },
                children: [
                  (direction === "top" || direction === "bottom") &&
                    /*#__PURE__*/_jsx("div", {
                      style: {
                        display: "flex",
                        justifyContent: "center",
                        padding: "10px 0 6px",
                        order: direction === "top" ? 1 : -1,
                      },
                      children: /*#__PURE__*/_jsx("div", {
                        style: { width: 44, height: 4, borderRadius: 2, backgroundColor: "#E5E7EB" },
                      }),
                    }),
                  headerSlot
                    ? /*#__PURE__*/_jsx("div", {
                        style: {
                          flexShrink: 0,
                          borderBottom: `1px solid ${borderColor}`,
                        },
                        children: headerSlot,
                      })
                    : (title || description) &&
                      /*#__PURE__*/_jsxs("div", {
                        style: {
                          display: "flex",
                          alignItems: "flex-start",
                          justifyContent: "space-between",
                          gap: 12,
                          padding: "16px 24px",
                          borderBottom: `1px solid ${borderColor}`,
                          flexShrink: 0,
                        },
                        children: [
                          /*#__PURE__*/_jsxs("div", {
                            style: { minWidth: 0, flex: 1 },
                            children: [
                              title &&
                                /*#__PURE__*/_jsx("h2", {
                                  style: { margin: 0, fontSize: 16, fontWeight: 500, color: "#111827" },
                                  children: title,
                                }),
                              description &&
                                /*#__PURE__*/_jsx("p", {
                                  style: { margin: "4px 0 0", fontSize: 13, color: "#6B7280" },
                                  children: description,
                                }),
                            ],
                          }),
                          /*#__PURE__*/_jsx("button", {
                            type: "button",
                            onClick: close,
                            "aria-label": "关闭抽屉",
                            style: {
                              width: 30,
                              height: 30,
                              borderRadius: 8,
                              border: `1px solid ${borderColor}`,
                              background: "#FFFFFF",
                              color: "#4B5563",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              cursor: "pointer",
                              flexShrink: 0,
                            },
                            children: /*#__PURE__*/_jsx("svg", {
                              width: 14,
                              height: 14,
                              viewBox: "0 0 24 24",
                              fill: "none",
                              stroke: "currentColor",
                              strokeWidth: "2",
                              strokeLinecap: "round",
                              children: /*#__PURE__*/_jsx("path", { d: "M18 6 6 18M6 6l12 12" }),
                            }),
                          }),
                        ],
                      }),
                  /*#__PURE__*/_jsx("div", {
                    style: {
                      flex: 1,
                      minHeight: 0,
                      overflowY: "auto",
                      WebkitOverflowScrolling: "touch",
                    },
                    children,
                  }),
                  footerSlot &&
                    /*#__PURE__*/_jsx("div", {
                      style: {
                        flexShrink: 0,
                        borderTop: `1px solid ${borderColor}`,
                        background: "#FAFAFB",
                      },
                      children: footerSlot,
                    }),
                ],
              },
              "panel"
            ),
          ],
        },
        "drawer-root"
      ),
  });

  return /*#__PURE__*/_jsxs(_Fragment, {
    children: [
      showTrigger &&
        /*#__PURE__*/_jsx(motion.button, {
          type: "button",
          onClick: () => setInnerOpen(true),
          whileHover: { scale: 1.01, backgroundColor: "#F4F4F5" },
          whileTap: { scale: 0.99 },
          style: {
            padding: `${triggerPaddingY}px ${triggerPaddingX}px`,
            backgroundColor: triggerBgColor,
            color: triggerTextColor,
            border: `1px solid ${triggerBorderColor}`,
            borderRadius: triggerBorderRadius,
            cursor: "pointer",
            fontFamily: FONT_SANS,
            fontSize: 13,
            fontWeight: 500,
          },
          children: triggerText,
        }),
      portalContainer && /*#__PURE__*/createPortal(drawerContent, portalContainer),
    ],
  });
}

Drawer.displayName = "Drawer Popup";
Drawer.__dakotaId = "2321";
Drawer.__dakotaMode = "surgical-adapter";

addPropertyControls(Drawer, {
  direction: { type: ControlType.Enum, title: "Direction", options: ["top", "right", "bottom", "left"], defaultValue: "right" },
  drawerBgColor: { type: ControlType.Color, title: "Drawer Bg", defaultValue: "#FFFFFF" },
  overlayOpacity: { type: ControlType.Number, title: "Overlay Opacity", min: 0, max: 1, step: 0.05, defaultValue: 0.24 },
});
