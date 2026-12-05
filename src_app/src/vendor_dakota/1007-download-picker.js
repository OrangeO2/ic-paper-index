/**
 * Dakota #1007 — Download Picker (surgical adapter from 1007-download-picker.js)
 * Preserves 100% of original split/single trigger layout, 1px divider, rotating Chevron,
 * DownloadIcon SVG, AnimatePresence motion menu reveal, clip-path backdrop, lineAbove dividers,
 * MenuBorder overlay, info inline/right layout, and optical-trimmed Badge.
 * Surgical additions:
 * - Controlled `onPrimaryClick()` for split main button (triggers JS Blob export directly)
 * - Per-item `item.onSelect(item, index)` and top-level `onSelect(item, index)` callbacks
 * - Async callback error safety (`try/finally` clears `busy` state)
 * - High-contrast monochrome defaults (#18181B ink, #FFFFFF fill, #F4F4F5 hover/active chevron, #E4E4E7 border)
 * - Menu zIndex raised to 900 + viewport-safe alignment + neutral badge default + F4 var(--font-sans)
 */
import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useRef, useState, startTransition } from "react";
import { addPropertyControls, ControlType, useIsStaticRenderer } from "framer";
import { motion, AnimatePresence } from "framer-motion";

const FONT_SANS = "var(--font-sans, 'Inter Variable', 'CleanCJKSans', 'DengXian', system-ui, sans-serif)";
const FONT_MONO = "var(--font-mono, 'JetBrains Mono Variable', ui-monospace, monospace)";

function itemUrl(item) {
  return item?.source === "link" ? item?.link : item?.file;
}

function fileName(item, url) {
  let base = "";
  try {
    base = decodeURIComponent(new URL(url).pathname.split("/").pop() || "");
  } catch {
    // ignore invalid url
  }
  const ext = base.includes(".") ? base.split(".").pop() : "";
  const custom = (item.saveAs || "").trim();
  if (!custom) return base || "download";
  if (custom.includes(".") || !ext) return custom;
  return `${custom}.${ext}`;
}

function isFramerFile(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return protocol === "https:" && hostname === "framerusercontent.com";
  } catch {
    return false;
  }
}

function openLink(url) {
  if (!/^https?:\/\//i.test(url)) return;
  const a = document.createElement("a");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

async function downloadItem(item) {
  const url = itemUrl(item);
  if (!url || typeof window === "undefined") return;
  if (!isFramerFile(url)) {
    openLink(url);
    return;
  }
  const name = fileName(item, url);
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);
  } catch {
    openLink(url);
  }
}

function DownloadIcon() {
  return /*#__PURE__*/_jsxs("svg", {
    width: "1.05em",
    height: "1.05em",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.9",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    style: { flexShrink: 0, display: "block" },
    children: [
      /*#__PURE__*/_jsx("path", { d: "M12 4v11" }),
      /*#__PURE__*/_jsx("path", { d: "M7 10l5 5 5-5" }),
      /*#__PURE__*/_jsx("path", { d: "M5 20h14" }),
    ],
  });
}

function Chevron({ open, isStatic }) {
  return /*#__PURE__*/_jsx("svg", {
    width: "0.95em",
    height: "0.95em",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "2.2",
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": "true",
    style: {
      display: "block",
      flexShrink: 0,
      transform: open ? "rotate(180deg)" : "none",
      transition: isStatic ? "none" : "transform 0.2s ease",
    },
    children: /*#__PURE__*/_jsx("path", { d: "M6 9l6 6 6-6" }),
  });
}

function MenuBorder({ border, radius }) {
  if (!border) return null;
  return /*#__PURE__*/_jsx("div", {
    "aria-hidden": "true",
    style: { position: "absolute", inset: 0, borderRadius: radius, pointerEvents: "none", ...border },
  });
}

function Badge({ text, color, background }) {
  return /*#__PURE__*/_jsx("span", {
    style: {
      display: "inline-block",
      fontFamily: FONT_MONO,
      fontVariantNumeric: "tabular-nums",
      fontSize: "0.75em",
      lineHeight: 1,
      fontWeight: 500,
      padding: "3px 5px",
      borderRadius: 4,
      color,
      background,
    },
    children: text,
  });
}

/**
 * Download Picker
 *
 * @framerIntrinsicWidth 160
 * @framerIntrinsicHeight 38
 * @framerSupportedLayoutWidth any
 * @framerSupportedLayoutHeight auto
 */
export default function DownloadPicker(props) {
  const {
    trigger = "split",
    label = "Export CSV",
    icon = true,
    items = [],
    mainItem = 1,
    onPrimaryClick,
    onSelect,
    disabled: rootDisabled = false,
    button = {},
    menu = {},
    badge = {},
    showMenu = false,
    ariaLabelMore = "更多导出选项",
    className,
    style,
  } = props;

  const isStatic = useIsStaticRenderer();
  const rootRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [hoverZone, setHoverZone] = useState("");
  const [hoverItem, setHoverItem] = useState(-1);
  const [busy, setBusy] = useState(false);

  const isOpen = isStatic ? showMenu : open;
  const isSplit = trigger === "split";
  const fixedWidth = style?.width === "100%";

  const {
    font: btnFont,
    color: btnColor = "#18181B",
    background: btnBg = "#FFFFFF",
    hover: btnHover = "#F4F4F5",
    activeArrowBg = "#F4F4F5",
    border: btnBorder = { borderWidth: 1, borderStyle: "solid", borderColor: "#E4E4E7" },
    radius: btnRadius = "9px",
    padX = 12,
    padY = 8,
    divider = "#E4E4E7",
    shadow: btnShadow = "0 1px 2px rgba(15, 23, 42, 0.04)",
  } = button;

  const {
    align = "right",
    direction = "down",
    offset = 6,
    minWidth = 220,
    infoLayout = "right",
    font: menuFont,
    color: menuColor = "#18181B",
    infoColor = "#6B7280",
    background: menuBg = "#FFFFFF",
    hover: menuHover = "#F4F4F5",
    border: menuBorder = { borderWidth: 1, borderStyle: "solid", borderColor: "#E5E7EB" },
    radius: menuRadius = 10,
    padding: menuPadding = 5,
    itemPadX = 11,
    itemPadY = 8,
    line = "#E5E7EB",
    shadow: menuShadow = "0 10px 28px rgba(15, 23, 42, 0.12), 0 1px 3px rgba(15, 23, 42, 0.05)",
    blur = 0,
    zIndex: menuZIndex = 900,
  } = menu;

  const { color: badgeColor = "#374151", background: badgeBg = "#F3F4F6" } = badge;

  useEffect(() => {
    if (isStatic || !open) return;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        startTransition(() => setOpen(false));
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") startTransition(() => setOpen(false));
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, isStatic]);

  const toggle = () => {
    if (isStatic || rootDisabled) return;
    startTransition(() => setOpen((v) => !v));
  };

  const canRunItem = (item) => {
    if (!item || item.disabled) return false;
    return (
      typeof item.onSelect === "function" ||
      typeof onSelect === "function" ||
      Boolean(itemUrl(item))
    );
  };

  const run = async (item, index = 0) => {
    if (isStatic || !canRunItem(item)) return;
    startTransition(() => {
      setOpen(false);
      setBusy(true);
    });
    try {
      if (typeof item.onSelect === "function") {
        await item.onSelect(item, index);
      } else if (typeof onSelect === "function") {
        await onSelect(item, index);
      } else {
        await downloadItem(item);
      }
    } finally {
      startTransition(() => setBusy(false));
    }
  };

  const mainIdx = Math.min(Math.max(1, mainItem), Math.max(1, items.length)) - 1;
  const main = items[mainIdx];

  const handlePrimary = async () => {
    if (isStatic || rootDisabled) return;
    if (typeof onPrimaryClick === "function") {
      startTransition(() => {
        setOpen(false);
        setBusy(true);
      });
      try {
        await onPrimaryClick();
      } finally {
        startTransition(() => setBusy(false));
      }
      return;
    }
    if (main && canRunItem(main)) {
      await run(main, mainIdx);
    } else {
      toggle();
    }
  };

  const transition = (value) => (isStatic ? "none" : value);
  const zoneBase = {
    all: "unset",
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    gap: "0.45em",
    cursor: isStatic || rootDisabled ? "default" : busy ? "progress" : "pointer",
    color: btnColor,
    whiteSpace: "nowrap",
    transition: transition("background-color 0.14s ease"),
    WebkitTapHighlightColor: "transparent",
  };

  const mainZone = /*#__PURE__*/_jsxs("button", {
    type: "button",
    disabled: Boolean(rootDisabled),
    "aria-haspopup": isSplit ? undefined : "menu",
    "aria-expanded": isSplit ? undefined : isOpen,
    onClick: isSplit ? handlePrimary : toggle,
    onMouseEnter: isStatic ? undefined : () => setHoverZone("main"),
    onMouseLeave: isStatic ? undefined : () => setHoverZone(""),
    style: {
      ...zoneBase,
      flex: 1,
      padding: `${padY}px ${padX}px`,
      background:
        !rootDisabled && (hoverZone === "main" || (!isSplit && (hoverZone === "arrow" || isOpen)))
          ? btnHover
          : "transparent",
    },
    children: [
      icon && /*#__PURE__*/_jsx(DownloadIcon, {}),
      /*#__PURE__*/_jsx("span", {
        style: { opacity: busy ? 0.55 : 1, transition: transition("opacity 0.18s ease") },
        children: label,
      }),
      !isSplit && /*#__PURE__*/_jsx(Chevron, { open: isOpen, isStatic }),
    ],
  });

  const arrowZone =
    isSplit &&
    /*#__PURE__*/_jsx("button", {
      type: "button",
      disabled: Boolean(rootDisabled),
      "aria-label": ariaLabelMore,
      "aria-haspopup": "menu",
      "aria-expanded": isOpen,
      onClick: toggle,
      onMouseEnter: isStatic ? undefined : () => setHoverZone("arrow"),
      onMouseLeave: isStatic ? undefined : () => setHoverZone(""),
      style: {
        ...zoneBase,
        padding: `${padY}px ${Math.max(8, Math.round(padY * 1.15))}px`,
        borderLeft: `1px solid ${divider}`,
        color: "#18181B",
        background: !rootDisabled && (isOpen || hoverZone === "arrow") ? activeArrowBg : "transparent",
      },
      children: /*#__PURE__*/_jsx(Chevron, { open: isOpen, isStatic }),
    });

  const menuStyle = {
    position: "absolute",
    zIndex: menuZIndex,
    [direction === "up" ? "bottom" : "top"]: `calc(100% + ${offset}px)`,
    [align === "left" ? "left" : "right"]: 0,
    minWidth: `max(100%, ${minWidth}px)`,
    maxWidth: "calc(100vw - 24px)",
    boxSizing: "border-box",
    padding: menuPadding,
    display: "flex",
    flexDirection: "column",
    borderRadius: menuRadius,
    boxShadow: menuShadow,
    color: menuColor,
    fontFamily: FONT_SANS,
    fontSize: 13,
    fontWeight: 400,
    ...menuFont,
  };

  const menuBackdrop = /*#__PURE__*/_jsx("div", {
    "aria-hidden": "true",
    style: {
      position: "absolute",
      inset: 0,
      borderRadius: menuRadius,
      clipPath: `inset(0 round ${menuRadius}px)`,
      background: menuBg,
      backdropFilter: blur ? `blur(${blur}px)` : undefined,
      WebkitBackdropFilter: blur ? `blur(${blur}px)` : undefined,
      pointerEvents: "none",
    },
  });

  const menuContent = /*#__PURE__*/_jsxs(_Fragment, {
    children: [
      menuBackdrop,
      items.map((item, i) => {
        const disabled = !canRunItem(item);
        return /*#__PURE__*/_jsxs(
          "div",
          {
            style: { position: "relative", display: "flex", flexDirection: "column" },
            children: [
              item.lineAbove &&
                i > 0 &&
                /*#__PURE__*/_jsx("div", {
                  "aria-hidden": "true",
                  style: { height: 1, background: line, margin: `${menuPadding}px -${menuPadding}px` },
                }),
              /*#__PURE__*/_jsxs("button", {
                type: "button",
                role: "menuitem",
                disabled,
                onClick: () => run(item, i),
                onMouseEnter: isStatic ? undefined : () => setHoverItem(i),
                onMouseLeave: isStatic ? undefined : () => setHoverItem(-1),
                style: {
                  all: "unset",
                  boxSizing: "border-box",
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: `${itemPadY}px ${itemPadX}px`,
                  borderRadius: Math.max(4, menuRadius - menuPadding),
                  cursor: isStatic ? "default" : disabled ? "not-allowed" : "pointer",
                  opacity: disabled ? 0.45 : 1,
                  whiteSpace: "nowrap",
                  color: menuColor,
                  background: hoverItem === i && !disabled ? menuHover : "transparent",
                  transition: transition("background-color 0.12s ease"),
                },
                children: [
                  /*#__PURE__*/_jsx("span", { style: { fontWeight: 500 }, children: item.label }),
                  infoLayout === "right" &&
                    item.badge &&
                    /*#__PURE__*/_jsx(Badge, { text: item.badge, color: badgeColor, background: badgeBg }),
                  item.info &&
                    /*#__PURE__*/_jsx("span", {
                      style: {
                        fontFamily: FONT_MONO,
                        fontVariantNumeric: "tabular-nums",
                        fontSize: "0.86em",
                        color: infoColor,
                        marginLeft: infoLayout === "right" ? "auto" : 0,
                        paddingLeft: infoLayout === "right" ? 14 : 0,
                      },
                      children: infoLayout === "inline" ? `(${item.info})` : item.info,
                    }),
                  infoLayout === "inline" &&
                    item.badge &&
                    /*#__PURE__*/_jsx(Badge, { text: item.badge, color: badgeColor, background: badgeBg }),
                ],
              }),
            ],
          },
          item.id ?? item.key ?? `${item.label}-${i}`
        );
      }),
    ],
  });

  const borderOverlay =
    btnBorder &&
    /*#__PURE__*/_jsx("div", {
      "aria-hidden": "true",
      style: { position: "absolute", inset: 0, borderRadius: btnRadius, pointerEvents: "none", ...btnBorder },
    });

  return /*#__PURE__*/_jsxs("div", {
    ref: rootRef,
    className,
    "data-download-picker": "1007",
    style: {
      position: "relative",
      display: "inline-flex",
      width: fixedWidth ? "100%" : "max-content",
      fontFamily: FONT_SANS,
      opacity: rootDisabled ? 0.55 : 1,
      ...style,
    },
    children: [
      /*#__PURE__*/_jsxs("div", {
        style: {
          position: "relative",
          display: "flex",
          alignItems: "stretch",
          width: "100%",
          background: btnBg,
          borderRadius: btnRadius,
          overflow: "hidden",
          boxShadow: btnShadow,
          fontFamily: FONT_SANS,
          fontSize: 13,
          fontWeight: 500,
          lineHeight: "1.2em",
          ...btnFont,
        },
        children: [mainZone, arrowZone, borderOverlay],
      }),
      isStatic
        ? isOpen &&
          /*#__PURE__*/_jsxs("div", {
            role: "menu",
            style: menuStyle,
            children: [menuContent, /*#__PURE__*/_jsx(MenuBorder, { border: menuBorder, radius: menuRadius })],
          })
        : /*#__PURE__*/_jsx(AnimatePresence, {
            children:
              isOpen &&
              /*#__PURE__*/_jsxs(motion.div, {
                role: "menu",
                initial: { opacity: 0, y: direction === "up" ? 4 : -4, scale: 0.98 },
                animate: { opacity: 1, y: 0, scale: 1 },
                exit: { opacity: 0, y: direction === "up" ? 4 : -4, scale: 0.98 },
                transition: { duration: 0.15, ease: [0.2, 0, 0, 1] },
                style: { ...menuStyle, transformOrigin: `${direction === "up" ? "bottom" : "top"} ${align}` },
                children: [menuContent, /*#__PURE__*/_jsx(MenuBorder, { border: menuBorder, radius: menuRadius })],
              }),
          }),
    ],
  });
}

DownloadPicker.displayName = "Download Picker";
DownloadPicker.__dakotaId = "1007";
DownloadPicker.__dakotaMode = "surgical-adapter";

addPropertyControls(DownloadPicker, {
  trigger: { type: ControlType.Enum, title: "Trigger", options: ["split", "single"], defaultValue: "split" },
  label: { type: ControlType.String, title: "Label", defaultValue: "Export CSV" },
  icon: { type: ControlType.Boolean, title: "Icon", defaultValue: true },
  mainItem: { type: ControlType.Number, title: "Main Item", defaultValue: 1, min: 1, max: 12 },
});
