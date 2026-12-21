// shared/slider-core.mjs — Codex-faithful Claude-styled tactile slider (web + page)

import { isExtremeId } from "./tiers.mjs";
import { icon, INFINITY_PATH } from "./icons.mjs";
import { createPersistentCanvas } from "./persistent-canvas.mjs";

const FAST_TEXT = {
  zh: {
    on: "Fast 已开启 · 点击关闭",
    off: "Fast 已关闭 · 点击开启",
    detail: "Fast 模式：优先处理请求，可能增加额度消耗。",
    ultraOn: "Ultrafast 已开启 · 点击关闭",
    ultraOff: "Ultrafast 已关闭 · 点击开启",
    ultraDetail: "Ultrafast 模式：极速响应，会显著增加额度消耗。",
  },
  en: {
    on: "Fast is on · Click to disable",
    off: "Fast is off · Click to enable",
    detail: "Fast mode prioritizes requests and may increase usage.",
    ultraOn: "Ultrafast is on · Click to disable",
    ultraOff: "Ultrafast is off · Click to enable",
    ultraDetail: "Ultrafast mode delivers maximum speed with higher usage.",
  },
};

const PERSIST_TEXT = {
  zh: {
    title: "Persistent",
    tooltip: "Persistent",
    aria: "开启 Persistent 持续模式",
    ariaActive: "Persistent 持续模式已开启",
    holdHint: "继续按住即可启用",
    quotaNote: "使用额度消耗更快",
  },
  en: {
    title: "Persistent",
    tooltip: "Persistent",
    aria: "Enable Persistent mode",
    ariaActive: "Persistent mode active",
    holdHint: "Keep holding to enable",
    quotaNote: "Uses quota faster",
  },
};

const TIER_LABELS_ZH = {
  none: "无", off: "关", minimal: "轻度", low: "轻度",
  medium: "中", high: "高", xhigh: "极高", max: "Max",
  ultra: "Ultra", ultracode: "Ultracode", auto: "自动",
  persistent: "Persistent",
};
const TIER_LABELS_EN = {
  none: "None", off: "Off", minimal: "Minimal", low: "Low",
  medium: "Medium", high: "High", xhigh: "Extra High", max: "Max",
  ultra: "Ultra", ultracode: "Ultracode", auto: "Auto",
  persistent: "Persistent",
};

const SVG_NS = "http://www.w3.org/2000/svg";

const PERSIST_BTN_SIZE = 32;
const PERSIST_GAP = 8;
const PERSIST_RESERVE = PERSIST_BTN_SIZE + PERSIST_GAP; // 40px
const INSET = 16;
const HOLD_DURATION_MS = 1000;
const CLICK_MERGE_MS = 260;

function tierDisplayLabel(stop, locale, stops) {
  if (!stop) return "";
  const isZh = (locale || "en").startsWith("zh");
  if (isZh && stop.id === "low" && stops?.some((s) => s.id === "minimal")) {
    return "低";
  }
  const map = isZh ? TIER_LABELS_ZH : TIER_LABELS_EN;
  return map[stop.id] ?? stop.nativeLabel ?? stop.id;
}

function createChevronSvg() {
  if (typeof document.createElementNS !== "function") {
    const fallback = document.createElement("span");
    fallback.className = "ces-model-chevron";
    fallback.setAttribute("aria-hidden", "true");
    fallback.textContent = "›";
    return fallback;
  }
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ces-model-chevron");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("viewBox", "0 0 12 12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M4.5 2.75L7.75 6L4.5 9.25");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.45");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

function createSparkleSvg() {
  if (typeof document.createElementNS !== "function") {
    const s = document.createElement("span");
    s.className = "ces-sparkle";
    s.setAttribute("aria-hidden", "true");
    s.textContent = "✳";
    return s;
  }
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ces-sparkle");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute(
    "d",
    "M12 2.2c.65 0 1.15.5 1.15 1.15v5.1l3.6-3.6a1.15 1.15 0 1 1 1.63 1.63l-3.6 3.6h5.1a1.15 1.15 0 1 1 0 2.3h-5.1l3.6 3.6a1.15 1.15 0 1 1-1.63 1.63l-3.6-3.6v5.1a1.15 1.15 0 1 1-2.3 0v-5.1l-3.6 3.6a1.15 1.15 0 1 1-1.63-1.63l3.6-3.6H4.12a1.15 1.15 0 1 1 0-2.3h5.1l-3.6-3.6a1.15 1.15 0 1 1 1.63-1.63l3.6 3.6v-5.1c0-.65.5-1.15 1.15-1.15Z",
  );
  svg.append(path);
  return svg;
}

/**
 * Dual-layer ∞ SVG so stroke progress smoothly traces along the exact lemniscate path.
 */
function createInfinityProgressSvg() {
  if (typeof document.createElementNS !== "function") {
    const span = document.createElement("span");
    span.className = "ces-infinity-svg";
    span.textContent = "∞";
    return { svg: span, progressPath: null };
  }
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ces-infinity-svg");
  svg.setAttribute("width", "17");
  svg.setAttribute("height", "17");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");

  const base = document.createElementNS(SVG_NS, "path");
  base.setAttribute("class", "ces-infinity-base");
  base.setAttribute("d", INFINITY_PATH);
  base.setAttribute("stroke", "currentColor");
  base.setAttribute("stroke-width", "2.15");
  base.setAttribute("stroke-linecap", "round");
  base.setAttribute("stroke-linejoin", "round");

  const prog = document.createElementNS(SVG_NS, "path");
  prog.setAttribute("class", "ces-infinity-progress");
  prog.setAttribute("d", INFINITY_PATH);
  prog.setAttribute("pathLength", "100");
  prog.setAttribute("stroke-dasharray", "100");
  prog.setAttribute("stroke-dashoffset", "100");
  prog.setAttribute("stroke-width", "2.25");
  prog.setAttribute("stroke-linecap", "round");
  prog.setAttribute("stroke-linejoin", "round");
  prog.style.opacity = "0";

  svg.append(base, prog);
  return { svg, progressPath: prog };
}

/**
 * Analytic Retina-crisp SVG Metaball layer (two circles + concave liquid bridge path).
 * Both circles and the neck share one SVG <g> fill & drop-shadow so they fuse seamlessly.
 */
function createMetaballLayer() {
  if (typeof document.createElementNS !== "function") {
    return null;
  }
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ces-metaball-svg");
  svg.setAttribute("aria-hidden", "true");

  const g = document.createElementNS(SVG_NS, "g");
  g.setAttribute("class", "ces-metaball-group");

  const c1 = document.createElementNS(SVG_NS, "circle");
  const c2 = document.createElementNS(SVG_NS, "circle");
  const bridge = document.createElementNS(SVG_NS, "path");

  g.append(bridge, c1, c2);
  svg.append(g);
  return { svg, c1, c2, bridge };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function prefersReducedMotion(settings) {
  if (!settings?.motionEnabled) return true;
  try {
    return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
}

/**
 * High-contrast tactile magnetic detent curve:
 * - Deep magnetic well inside ±34% of each stop: thumb holds firmly on the stop
 *   with subtle cubic elastic resistance as you tug away.
 * - Crisp breakaway past 34%: swiftly snaps across the midpoint into the next stop.
 */
function magneticFraction(rawFraction, stopCount, enabled) {
  if (!enabled || stopCount <= 1) return rawFraction;
  const maxIdx = stopCount - 1;
  const scaled = rawFraction * maxIdx;
  const nearest = Math.round(scaled);
  const delta = scaled - nearest; // -0.5 .. 0.5
  const abs = Math.abs(delta);
  const sign = delta < 0 ? -1 : 1;
  const WELL = 0.34;
  const WELL_EDGE = 0.055; // max visual lean before breakaway
  let pulled;
  if (abs <= WELL) {
    const t = abs / WELL;
    pulled = sign * (t * t * t * WELL_EDGE);
  } else {
    const t = (abs - WELL) / (0.5 - WELL); // 0 .. 1
    const eased = 1 - Math.pow(1 - t, 2.2);
    pulled = sign * (WELL_EDGE + eased * (0.5 - WELL_EDGE));
  }
  return Math.max(0, Math.min(1, (nearest + pulled) / maxIdx));
}

export function mountSlider(root, opts) {
  const {
    stops, autoOption, persistentOption = null, settings,
    onSelect, onModelClick, onFastToggle, onPreviewTier,
    modelName = "", modelKey = "", modelAmbiguous = false, signal,
  } = opts;

  const hasPersistent = Boolean(persistentOption);
  const persistentEnabled = Boolean(hasPersistent && !persistentOption.disabled);
  const persistentAriaValue = Math.max(1, stops.length);
  const computeAriaMax = (persistActive) =>
    (persistentEnabled || persistActive) ? persistentAriaValue : Math.max(0, stops.length - 1);
  let currentLocale = opts.locale || "en";
  let currentModelIdentity = {
    key: modelKey ?? "",
    label: modelName ?? "",
    ambiguous: Boolean(modelAmbiguous),
  };
  const sameModelIdentity = (a, b) => {
    if (!a || !b) return true;
    if (a.label && b.label && a.label !== b.label) return false;
    if (a.key && b.key && a.key !== b.key) return false;
    return true;
  };
  const isZh = () => currentLocale.startsWith("zh");
  const autoText = () => (isZh() ? "自动" : "Auto");
  const pText = () => (isZh() ? PERSIST_TEXT.zh : PERSIST_TEXT.en);
  const unselectedText = () => (isZh() ? "未选择" : "Unselected");

  let committedIsPersistent = Boolean(hasPersistent && opts.isPersistent);
  let committedIsAuto = Boolean(autoOption && opts.isAuto && !committedIsPersistent);
  const hasInitialIndex = typeof opts.currentIndex === "number"
    && opts.currentIndex >= 0
    && opts.currentIndex < stops.length;
  let committedIndex = (committedIsAuto || committedIsPersistent || !hasInitialIndex)
    ? -1
    : opts.currentIndex;

  let previewIsAuto = committedIsAuto;
  let previewIsPersistent = committedIsPersistent;
  let previewIndex = committedIndex;

  let dragActive = false;
  let activePointerId = null;
  let dragOrigin = null; // { isAuto, isPersistent, index }
  let lastRenderedTitle = "";
  let lastTierNotify = "";
  let wasMaxed = false;
  let lastDragIndex = -1;

  // Persistent interactive state
  let persistStage = committedIsPersistent ? "active" : "idle"; // "idle" | "approaching" | "holding" | "merging" | "active"
  let holdProgress = 0; // 0..1
  let holdStartTs = 0;
  let holdRaf = 0;
  let clickMergeRaf = 0;
  let visible = true;

  let popTimer = null;
  let burstTimer = null;
  let detentTimer = null;
  let snapTimer = null;

  // ── build DOM ──────────────────────────────────────────────────────────
  const card = document.createElement("div");
  card.className = "ces-card";
  card.setAttribute("role", "none");
  if (hasPersistent) card.dataset.cesHasPersistent = "1";

  const header = document.createElement("div");
  header.className = "ces-header";

  const titleEl = document.createElement("div");
  titleEl.className = "ces-title";
  titleEl.setAttribute("aria-live", "polite");
  titleEl.setAttribute("aria-atomic", "true");

  const titleText = document.createElement("span");
  titleText.className = "ces-title-text";
  const sparkleEl = createSparkleSvg();
  titleEl.append(titleText, sparkleEl);

  // Fast toggle (top-left corner; absolutely positioned so the title stays centered)
  const fastBtn = document.createElement("button");
  fastBtn.type = "button";
  fastBtn.className = "ces-fast";
  fastBtn.setAttribute("role", "menuitemcheckbox");
  fastBtn.setAttribute("aria-checked", "false");
  fastBtn.hidden = true;
  fastBtn.append(
    icon("bolt", { size: 16, className: "ces-fast-off" }),
    icon("bolt", { size: 16, filled: true, className: "ces-fast-on" }),
  );
  // Ultrafast toggle (top-right corner; distinct twin-bolt icon, only on models supporting Ultrafast)
  const ultrafastBtn = document.createElement("button");
  ultrafastBtn.type = "button";
  ultrafastBtn.className = "ces-ultrafast";
  ultrafastBtn.setAttribute("role", "menuitemcheckbox");
  ultrafastBtn.setAttribute("aria-checked", "false");
  ultrafastBtn.hidden = true;
  ultrafastBtn.append(
    icon("doubleBolt", { size: 16, strokeWidth: 1.65, className: "ces-fast-off" }),
    icon("doubleBolt", { size: 16, strokeWidth: 1.65, filled: true, className: "ces-fast-on" }),
  );
  let fastState = null;

  const subRow = document.createElement("div");
  subRow.className = "ces-subrow";

  const modelRow = document.createElement("button");
  modelRow.className = "ces-model-row";
  modelRow.type = "button";
  modelRow.dataset.cesInteractive = "1";
  const modelNameEl = document.createElement("span");
  modelNameEl.className = "ces-model-name";
  modelNameEl.textContent = modelName;
  const modelChevron = createChevronSvg();
  modelRow.append(modelNameEl, modelChevron);
  subRow.append(modelRow);

  let holdHintEl = null;
  if (hasPersistent) {
    holdHintEl = document.createElement("div");
    holdHintEl.className = "ces-hold-hint";
    holdHintEl.setAttribute("aria-live", "polite");
    holdHintEl.setAttribute("aria-hidden", "true");
    holdHintEl.textContent = pText().holdHint;
    subRow.append(holdHintEl);
  }

  header.append(titleEl, subRow);

  const trackWrap = document.createElement("div");
  trackWrap.className = "ces-track-wrap";

  const trackRow = document.createElement("div");
  trackRow.className = "ces-track-row";

  const track = document.createElement("div");
  track.className = "ces-track";
  track.setAttribute("role", "slider");
  track.setAttribute("tabindex", "0");
  track.setAttribute("aria-label", isZh() ? "思考强度" : "Thinking intensity");
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", String(computeAriaMax(committedIsPersistent)));
  track.setAttribute("aria-disabled", "false");

  const trackRail = document.createElement("div");
  trackRail.className = "ces-track-rail";
  trackRail.setAttribute("aria-hidden", "true");

  const fill = document.createElement("div");
  fill.className = "ces-fill";
  // Only allocate orbital particle canvas for Persistent-capable models (P3-04)
  const orbitCanvas = hasPersistent ? createPersistentCanvas(fill) : null;
  const particlesFar = document.createElement("span");
  particlesFar.className = "ces-particles ces-particles--far";
  particlesFar.setAttribute("aria-hidden", "true");
  const particlesNear = document.createElement("span");
  particlesNear.className = "ces-particles ces-particles--near";
  particlesNear.setAttribute("aria-hidden", "true");
  const particlesWarp = document.createElement("span");
  particlesWarp.className = "ces-particles ces-particles--warp";
  particlesWarp.setAttribute("aria-hidden", "true");
  const shimmer = document.createElement("span");
  shimmer.className = "ces-shimmer";
  shimmer.setAttribute("aria-hidden", "true");
  fill.append(particlesFar, particlesNear, particlesWarp, shimmer);

  const dotsEl = document.createElement("div");
  dotsEl.className = "ces-dots";

  const thumb = document.createElement("div");
  thumb.className = "ces-thumb";
  thumb.setAttribute("aria-hidden", "true");

  track.append(trackRail, fill, dotsEl, thumb);

  // Persistent ∞ button, tooltip, metaball SVG overlay, and reserved-height quota note
  let persistBtn = null;
  let persistTooltip = null;
  let infinityProgressPath = null;
  let metaball = null;
  let persistNoteEl = null;

  if (hasPersistent) {
    metaball = createMetaballLayer();
    if (metaball) trackRow.append(metaball.svg);

    persistBtn = document.createElement("button");
    persistBtn.type = "button";
    persistBtn.className = "ces-persist-btn";
    persistBtn.disabled = Boolean(persistentOption.disabled);
    persistBtn.tabIndex = committedIsPersistent ? -1 : 0;
    persistBtn.setAttribute("aria-pressed", String(committedIsPersistent));
    persistBtn.setAttribute("aria-label", committedIsPersistent ? pText().ariaActive : pText().aria);

    const inf = createInfinityProgressSvg();
    infinityProgressPath = inf.progressPath;
    persistBtn.append(inf.svg);

    persistTooltip = document.createElement("span");
    persistTooltip.className = "ces-persist-tooltip";
    persistTooltip.setAttribute("role", "tooltip");
    persistTooltip.textContent = pText().tooltip;
    persistBtn.append(persistTooltip);

    persistNoteEl = document.createElement("div");
    persistNoteEl.className = "ces-persist-note";
    persistNoteEl.textContent = pText().quotaNote;
    persistNoteEl.dataset.cesShown = committedIsPersistent ? "1" : "0";
    persistNoteEl.setAttribute("aria-hidden", String(!committedIsPersistent));
  }

  trackRow.append(track);
  if (persistBtn) trackRow.append(persistBtn);
  trackWrap.append(trackRow);

  let autoBtn = null;
  if (autoOption) {
    autoBtn = document.createElement("button");
    autoBtn.type = "button";
    autoBtn.className = "ces-auto-btn";
    autoBtn.disabled = Boolean(autoOption.disabled);
    autoBtn.textContent = autoText();
  }

  card.append(fastBtn, ultrafastBtn, header, trackWrap);
  if (persistNoteEl) card.append(persistNoteEl);
  if (autoBtn) card.append(autoBtn);
  root.append(card);

  // ── geometry helpers ───────────────────────────────────────────────────
  function indexToFraction(i) {
    if (stops.length <= 1) return 0.5;
    return Math.max(0, Math.min(1, i / (stops.length - 1)));
  }

  function railSpanSub() {
    return hasPersistent ? INSET * 2 + PERSIST_RESERVE : INSET * 2;
  }

  function fractionToCSS(f) {
    return `calc(${INSET}px + (100% - ${railSpanSub()}px) * ${f.toFixed(6)})`;
  }

  function fractionToFillCSS(f) {
    return `calc(${INSET * 2}px + (100% - ${railSpanSub()}px) * ${f.toFixed(6)})`;
  }

  function measureGeometry() {
    const rect = trackRow.getBoundingClientRect();
    const totalW = rect.width || 252;
    const regularRailW = hasPersistent ? Math.max(64, totalW - PERSIST_RESERVE) : totalW;
    const railLeft = INSET;
    const railRight = regularRailW - INSET;
    const persistCenter = totalW - INSET;
    return { rect, totalW, regularRailW, railLeft, railRight, persistCenter };
  }

  const dotEls = stops.map((stop, i) => {
    const dot = document.createElement("span");
    dot.className = "ces-dot";
    if (stop.disabled) dot.classList.add("ces-dot--disabled");
    dot.style.left = fractionToCSS(indexToFraction(i));
    dotsEl.append(dot);
    return dot;
  });

  function setText(el, next) {
    if (el.textContent !== next) el.textContent = next;
  }
  function setAttr(el, name, next) {
    if (el.getAttribute(name) !== next) el.setAttribute(name, next);
  }
  function setData(el, key, next) {
    if (el.dataset[key] !== next) el.dataset[key] = next;
  }
  function setStyle(el, prop, next) {
    if (el.style[prop] !== next) el.style[prop] = next;
  }

  function setInfinityStrokeProgress(p) {
    if (!infinityProgressPath) return;
    const clamped = clamp(p, 0, 1);
    const offset = (1 - clamped) * 100;
    infinityProgressPath.setAttribute("stroke-dashoffset", offset.toFixed(2));
    infinityProgressPath.style.opacity = clamped <= 0.002 ? "0" : "1";
  }

  function setHoldHintVisible(shown) {
    if (!holdHintEl) return;
    setAttr(holdHintEl, "aria-hidden", String(!shown));
  }

  function clearMetaball() {
    if (!metaball) return;
    setData(card, "cesMetaball", "0");
    metaball.bridge.setAttribute("d", "");
    metaball.c1.setAttribute("r", "0");
    metaball.c2.setAttribute("r", "0");
    if (persistBtn) persistBtn.style.transform = "";
  }

  /**
   * Render analytic Retina-sharp SVG metaball connecting circle 1 (thumb at x1)
   * and circle 2 (∞ button at x2) with a visible sticky concave peanut waist.
   */
  function renderMetaball(x1, x2, totalW, isDraggingThumb = false) {
    if (!metaball || !hasPersistent) return;
    const d = Math.max(0, x2 - x1);
    const MAX_DIST = 46;
    if (d >= MAX_DIST) {
      clearMetaball();
      return;
    }

    const svgH = 44;
    const cy = 22;
    const r1 = isDraggingThumb ? 17.6 : 17;
    const r2 = 16.2;

    const k = clamp((MAX_DIST - d) / (MAX_DIST - 4), 0, 1);

    // Subtle magnetic pull of the ∞ circle toward the approaching thumb
    const lean = d > 1 ? Math.sin(k * Math.PI) * 3.0 : 0;
    const cx2 = x2 - lean;
    const effD = Math.max(0, cx2 - x1);

    metaball.svg.setAttribute("viewBox", `0 0 ${totalW.toFixed(1)} ${svgH}`);
    metaball.c1.setAttribute("cx", x1.toFixed(2));
    metaball.c1.setAttribute("cy", String(cy));
    metaball.c1.setAttribute("r", r1.toFixed(2));

    metaball.c2.setAttribute("cx", cx2.toFixed(2));
    metaball.c2.setAttribute("cy", String(cy));
    metaball.c2.setAttribute("r", lerp(r2, r1, k).toFixed(2));

    if (persistBtn) {
      persistBtn.style.transform = lean > 0.05 ? `translate3d(${(-lean).toFixed(2)}px, 0, 0)` : "";
    }

    if (effD <= 2.5) {
      metaball.bridge.setAttribute("d", "");
    } else {
      // Sticky peanut concave waist matching the reference Codex recording
      const a1 = lerp(0.58, 1.24, k);
      const a2 = lerp(0.58, 1.24, k);
      const r2Eff = lerp(r2, r1, k);

      const p1x = x1 + r1 * Math.cos(a1);
      const p1yTop = cy - r1 * Math.sin(a1);
      const p1yBot = cy + r1 * Math.sin(a1);

      const p2x = cx2 - r2Eff * Math.cos(a2);
      const p2yTop = cy - r2Eff * Math.sin(a2);
      const p2yBot = cy + r2Eff * Math.sin(a2);

      const xm = (p1x + p2x) * 0.5;
      const waist = lerp(4.2, Math.min(r1, r2Eff) * 0.90, Math.pow(k, 0.9));
      const cpSpan = Math.max(2, (p2x - p1x) * 0.30);

      const dPath = [
        `M ${p1x.toFixed(2)} ${p1yTop.toFixed(2)}`,
        `C ${(p1x + cpSpan).toFixed(2)} ${(p1yTop + (cy - waist - p1yTop) * 0.52).toFixed(2)},`,
        `  ${(xm - cpSpan * 0.65).toFixed(2)} ${(cy - waist).toFixed(2)},`,
        `  ${xm.toFixed(2)} ${(cy - waist).toFixed(2)}`,
        `C ${(xm + cpSpan * 0.65).toFixed(2)} ${(cy - waist).toFixed(2)},`,
        `  ${(p2x - cpSpan).toFixed(2)} ${(p2yTop + (cy - waist - p2yTop) * 0.52).toFixed(2)},`,
        `  ${p2x.toFixed(2)} ${p2yTop.toFixed(2)}`,
        `L ${p2x.toFixed(2)} ${p2yBot.toFixed(2)}`,
        `C ${(p2x - cpSpan).toFixed(2)} ${(p2yBot + (cy + waist - p2yBot) * 0.52).toFixed(2)},`,
        `  ${(xm + cpSpan * 0.65).toFixed(2)} ${(cy + waist).toFixed(2)},`,
        `  ${xm.toFixed(2)} ${(cy + waist).toFixed(2)}`,
        `C ${(xm - cpSpan * 0.65).toFixed(2)} ${(cy + waist).toFixed(2)},`,
        `  ${(p1x + cpSpan).toFixed(2)} ${(p1yBot + (cy + waist - p1yBot) * 0.52).toFixed(2)},`,
        `  ${p1x.toFixed(2)} ${p1yBot.toFixed(2)}`,
        "Z",
      ].join(" ");
      metaball.bridge.setAttribute("d", dPath);
    }

    setData(card, "cesMetaball", "1");
  }

  function syncOrbitCanvas({ isPersistentActive, isHolding, isUltraStop, hold = 0 }) {
    if (!orbitCanvas) return;
    const motion = !prefersReducedMotion(settings);
    const fastMode = fastState?.mode ?? "standard";
    const boost = fastMode === "ultrafast" ? 1.72 : (fastMode === "fast" ? 1.32 : 1);
    if (isPersistentActive) {
      orbitCanvas.setState({ mode: "persistent", hold: 1, boost, motion });
    } else if (isHolding) {
      orbitCanvas.setState({ mode: "holding", hold, boost, motion });
    } else if (isUltraStop) {
      orbitCanvas.setState({ mode: "ultra", hold: 0, boost: 1, motion });
    } else {
      orbitCanvas.setState({ mode: "off", hold: 0, boost: 1, motion });
    }
  }

  function pulseTitle() {
    if (prefersReducedMotion(settings)) return;
    titleEl.classList.remove("ces-title--pop");
    clearTimeout(popTimer);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        if (destroyed) return;
        titleEl.classList.add("ces-title--pop");
        popTimer = setTimeout(() => {
          if (!destroyed) titleEl.classList.remove("ces-title--pop");
        }, 240);
      });
    }
  }

  function triggerMaxBurst() {
    if (prefersReducedMotion(settings)) return;
    track.classList.remove("ces-track--max-burst");
    clearTimeout(burstTimer);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        if (destroyed) return;
        track.classList.add("ces-track--max-burst");
        burstTimer = setTimeout(() => {
          if (!destroyed) track.classList.remove("ces-track--max-burst");
        }, 520);
      });
    }
  }

  function cancelClickMerge() {
    if (clickMergeRaf) {
      cancelAnimationFrame(clickMergeRaf);
      clickMergeRaf = 0;
    }
    if (!dragActive) {
      setData(card, "cesDragging", "0");
    }
    if (persistStage === "merging") {
      persistStage = committedIsPersistent ? "active" : "idle";
      setData(card, "cesPersistStage", persistStage);
      clearMetaball();
      if (!committedIsPersistent) setInfinityStrokeProgress(0);
    }
  }

  function cancelHold() {
    if (holdRaf) {
      cancelAnimationFrame(holdRaf);
      holdRaf = 0;
    }
    holdStartTs = 0;
    holdProgress = 0;
    card.style.removeProperty("--ces-hold-pct");
    setHoldHintVisible(false);
    if (persistStage === "holding" || persistStage === "approaching") {
      persistStage = committedIsPersistent ? "active" : "idle";
      setData(card, "cesPersistStage", persistStage);
    }
    if (!previewIsPersistent) {
      setInfinityStrokeProgress(0);
    }
  }

  function releaseCapture() {
    if (activePointerId !== null && track.hasPointerCapture?.(activePointerId)) {
      try { track.releasePointerCapture(activePointerId); } catch {}
    }
    activePointerId = null;
  }

  function setDragging(active) {
    dragActive = active;
    setData(card, "cesDragging", active ? "1" : "0");
  }

  function renderView(index, auto, isPreview = false, continuousFraction = null, isPersistent = false) {
    const persistentOn = Boolean(hasPersistent && isPersistent);
    const hasStop = !auto && !persistentOn && stops.length > 0 && index >= 0 && index < stops.length;
    const unselected = !auto && !persistentOn && !hasStop;
    const visualIndex = hasStop ? index : 0;
    const snappedFraction = stops.length > 0 ? indexToFraction(visualIndex) : 0;
    const f = (auto || unselected) ? 0 : (continuousFraction !== null ? continuousFraction : snappedFraction);

    if (persistentOn) {
      setStyle(thumb, "left", `calc(100% - ${INSET}px)`);
      setStyle(fill, "width", "100%");
      setStyle(trackRail, "width", "100%");
      setStyle(fill, "opacity", "1");
    } else {
      setStyle(thumb, "left", fractionToCSS(f));
      setStyle(fill, "width", fractionToFillCSS(f));
      setStyle(trackRail, "width", hasPersistent ? `calc(100% - ${PERSIST_RESERVE}px)` : "100%");
      setStyle(fill, "opacity", (auto || unselected) ? "0.28" : "1");
    }

    const stop = hasStop ? stops[visualIndex] : null;
    const isTopStop = Boolean(hasStop && stops.length >= 2 && visualIndex === stops.length - 1);
    const extreme = Boolean(hasStop && stop && isExtremeId(stop.id));
    const maxed = !persistentOn && (isTopStop || extreme);

    setData(card, "cesMaxed", maxed ? "1" : "0");
    setData(card, "cesExtreme", extreme ? "1" : "0");
    setData(card, "cesPersistent", persistentOn ? "1" : "0");
    setData(card, "cesLevel", persistentOn ? "persistent" : (auto ? "auto" : (stop?.id ?? "")));
    setData(card, "cesAuto", auto ? "1" : "0");
    setData(card, "cesUnselected", unselected ? "1" : "0");
    if (!dragActive && !clickMergeRaf) {
      persistStage = persistentOn ? "active" : "idle";
      setData(card, "cesPersistStage", persistStage);
      setHoldHintVisible(false);
      clearMetaball();
      setInfinityStrokeProgress(persistentOn ? 1 : 0);
    }

    const tierSig = `${persistentOn ? "persistent" : (auto ? "auto" : (stop?.id ?? ""))}|${maxed ? "1" : "0"}`;
    if (tierSig !== lastTierNotify) {
      lastTierNotify = tierSig;
      onPreviewTier?.(persistentOn ? persistentOption : stop, Boolean(auto), maxed);
    }

    if ((maxed || persistentOn) && !wasMaxed && lastRenderedTitle) {
      triggerMaxBurst();
    }
    wasMaxed = maxed || persistentOn;

    for (let i = 0; i < dotEls.length; i++) {
      const dotFrac = indexToFraction(i);
      const isUnderThumb = hasStop &&
        Math.abs(dotFrac - f) < (stops.length > 1 ? 0.35 / (stops.length - 1) : 0.2);
      const isFilled = persistentOn || (hasStop && dotFrac < f && !isUnderThumb);
      if (dotEls[i].classList.contains("ces-dot--filled") !== isFilled) {
        dotEls[i].classList.toggle("ces-dot--filled", isFilled);
      }
      if (dotEls[i].classList.contains("ces-dot--under-thumb") !== isUnderThumb) {
        dotEls[i].classList.toggle("ces-dot--under-thumb", isUnderThumb);
      }
    }

    setAttr(track, "aria-valuemax", String(computeAriaMax(persistentOn)));

    let nextTitle;
    if (persistentOn) {
      nextTitle = pText().title;
      setText(titleText, nextTitle);
      setData(titleEl, "cesLevel", "persistent");
      setData(titleEl, "cesExtreme", "0");
      setData(titleEl, "cesMaxed", "0");
      setData(titleEl, "cesPersistent", "1");
      setData(titleEl, "cesPreview", isPreview ? "1" : "0");
      setAttr(track, "aria-valuenow", String(persistentAriaValue));
      setAttr(track, "aria-valuetext", nextTitle);
    } else if (auto) {
      nextTitle = autoText();
      setText(titleText, nextTitle);
      setData(titleEl, "cesLevel", "auto");
      setData(titleEl, "cesExtreme", "0");
      setData(titleEl, "cesMaxed", "0");
      setData(titleEl, "cesPersistent", "0");
      setData(titleEl, "cesPreview", "0");
      setAttr(track, "aria-valuenow", "0");
      setAttr(track, "aria-valuetext", nextTitle);
    } else if (unselected) {
      nextTitle = unselectedText();
      setText(titleText, nextTitle);
      setData(titleEl, "cesLevel", "");
      setData(titleEl, "cesExtreme", "0");
      setData(titleEl, "cesMaxed", "0");
      setData(titleEl, "cesPersistent", "0");
      setData(titleEl, "cesPreview", "0");
      track.removeAttribute("aria-valuenow");
      setAttr(track, "aria-valuetext", nextTitle);
    } else {
      const label = tierDisplayLabel(stop, currentLocale, stops);
      nextTitle = label;
      setText(titleText, label);
      setData(titleEl, "cesLevel", stop?.id ?? "");
      setData(titleEl, "cesExtreme", extreme ? "1" : "0");
      setData(titleEl, "cesMaxed", maxed ? "1" : "0");
      setData(titleEl, "cesPersistent", "0");
      setData(titleEl, "cesPreview", isPreview ? "1" : "0");
      setAttr(track, "aria-valuenow", String(visualIndex));
      setAttr(track, "aria-valuetext", label);
    }

    if (lastRenderedTitle && nextTitle !== lastRenderedTitle && persistStage !== "holding") {
      pulseTitle();
    }
    lastRenderedTitle = nextTitle;

    if (autoBtn) {
      setText(autoBtn, autoText());
      setData(autoBtn, "cesActive", auto ? "1" : "0");
    }

    if (persistBtn) {
      persistBtn.tabIndex = persistentOn ? -1 : 0;
      setAttr(persistBtn, "aria-pressed", String(persistentOn));
      setAttr(persistBtn, "aria-label", persistentOn ? pText().ariaActive : pText().aria);
      if (persistTooltip) setText(persistTooltip, pText().tooltip);
    }
    if (persistNoteEl) {
      setText(persistNoteEl, pText().quotaNote);
      setData(persistNoteEl, "cesShown", persistentOn ? "1" : "0");
      setAttr(persistNoteEl, "aria-hidden", String(!persistentOn));
    }
    if (holdHintEl) setText(holdHintEl, pText().holdHint);

    syncOrbitCanvas({
      isPersistentActive: persistentOn,
      isHolding: persistStage === "holding",
      isUltraStop: maxed,
      hold: holdProgress,
    });
  }

  renderView(committedIndex, committedIsAuto, false, null, committedIsPersistent);

  // ── pointer & persistent interactions ──────────────────────────────────
  function clientXToTrackX(clientX) {
    const g = measureGeometry();
    return { x: clientX - g.rect.left, g };
  }

  function clientXToRawFraction(clientX) {
    if (stops.length <= 1) return 0.5;
    const { x, g } = clientXToTrackX(clientX);
    const railWidth = g.railRight - g.railLeft;
    if (railWidth <= 0) return 0;
    return clamp((x - g.railLeft) / railWidth, 0, 1);
  }

  function rawFractionToIndex(rawFraction) {
    if (stops.length <= 1) return 0;
    return Math.round(rawFraction * (stops.length - 1));
  }

  function restoreCommitted() {
    cancelHold();
    cancelClickMerge();
    clearMetaball();
    previewIndex = committedIndex;
    previewIsAuto = committedIsAuto;
    previewIsPersistent = committedIsPersistent;
    renderView(committedIndex, committedIsAuto, false, null, committedIsPersistent);
  }

  /** Abort any active drag, hold confirmation, or click-merge animation cleanly. */
  function cancelInteraction() {
    const hadInteraction = dragActive || Boolean(clickMergeRaf) || Boolean(holdRaf) ||
      persistStage === "holding" || persistStage === "approaching" || persistStage === "merging";
    if (!hadInteraction) return false;
    setDragging(false);
    setData(card, "cesSnapping", "0");
    lastDragIndex = -1;
    dragOrigin = null;
    releaseCapture();
    restoreCommitted();
    return true;
  }

  function isInteracting() {
    return dragActive || Boolean(clickMergeRaf) || Boolean(holdRaf) ||
      persistStage === "holding" || persistStage === "approaching" || persistStage === "merging";
  }

  function commitAuto(expectedIdentity = { ...currentModelIdentity }) {
    if (!autoOption || autoOption.disabled) {
      restoreCommitted();
      return false;
    }
    if (!sameModelIdentity(expectedIdentity, currentModelIdentity)) {
      restoreCommitted();
      return false;
    }
    if (committedIsAuto) {
      previewIsAuto = true;
      previewIsPersistent = false;
      previewIndex = -1;
      renderView(-1, true, false, null, false);
      return true;
    }
    const accepted = onSelect ? onSelect(autoOption, true, expectedIdentity) !== false : true;
    if (!accepted) {
      restoreCommitted();
      return false;
    }
    committedIsAuto = true;
    committedIsPersistent = false;
    committedIndex = -1;
    previewIsAuto = true;
    previewIsPersistent = false;
    previewIndex = -1;
    renderView(-1, true, false, null, false);
    return true;
  }

  function commitIndex(i, expectedIdentity = { ...currentModelIdentity }) {
    if (stops.length === 0) {
      if (autoOption) commitAuto(expectedIdentity);
      else restoreCommitted();
      return;
    }
    const stop = stops[i];
    if (!stop || stop.disabled) {
      restoreCommitted();
      return;
    }
    if (!sameModelIdentity(expectedIdentity, currentModelIdentity)) {
      restoreCommitted();
      return;
    }
    const changed = committedIsAuto || committedIsPersistent || committedIndex !== i;
    if (!changed) {
      previewIndex = i;
      previewIsAuto = false;
      previewIsPersistent = false;
      renderView(committedIndex, false, false, null, false);
      return;
    }
    const accepted = onSelect ? onSelect(stop, false, expectedIdentity) !== false : true;
    if (!accepted) {
      restoreCommitted();
      return;
    }
    committedIndex = i;
    committedIsAuto = false;
    committedIsPersistent = false;
    previewIndex = i;
    previewIsAuto = false;
    previewIsPersistent = false;
    renderView(committedIndex, false, false, null, false);
  }

  function commitPersistent(expectedIdentity = { ...currentModelIdentity }) {
    if (!persistentEnabled) {
      restoreCommitted();
      return false;
    }
    if (!sameModelIdentity(expectedIdentity, currentModelIdentity)) {
      restoreCommitted();
      return false;
    }
    const hadPersistBtnFocus = persistBtn && document.activeElement === persistBtn;
    // Move focus onto the slider before invoking onSelect so host menu driving restores focus to the slider track
    if (hadPersistBtnFocus && track.isConnected) {
      track.focus?.({ preventScroll: true });
    }
    const accepted = onSelect ? onSelect(persistentOption, false, expectedIdentity) !== false : true;
    if (!accepted) {
      restoreCommitted();
      return false;
    }
    committedIsPersistent = true;
    committedIsAuto = false;
    committedIndex = -1;
    previewIsPersistent = true;
    previewIsAuto = false;
    previewIndex = -1;
    persistStage = "active";
    setData(card, "cesPersistStage", "active");
    setHoldHintVisible(false);
    card.style.removeProperty("--ces-hold-pct");
    clearMetaball();
    setInfinityStrokeProgress(1);
    renderView(-1, false, false, null, true);
    triggerMaxBurst();
    return true;
  }

  /**
   * Way 1: Direct click on ∞ button — ~260ms smooth glide + liquid metaball merge → Persistent.
   */
  function activatePersistentByClick() {
    if (!persistentEnabled || committedIsPersistent || dragActive || clickMergeRaf || persistStage === "merging") {
      return;
    }
    cancelHold();
    // Bind target model identity at interaction start so same-frame or same-name model swaps never miscommit (P1-03)
    const originIdentity = { ...currentModelIdentity };

    if (prefersReducedMotion(settings)) {
      commitPersistent(originIdentity);
      return;
    }

    const g = measureGeometry();
    const startFrac = (committedIsAuto || committedIndex < 0) ? 0 : indexToFraction(committedIndex);
    const startX = stops.length === 0
      ? g.railLeft
      : (stops.length === 1
        ? g.railLeft + (g.railRight - g.railLeft) * 0.5
        : g.railLeft + (g.railRight - g.railLeft) * startFrac);
    const endX = g.persistCenter;

    persistStage = "merging";
    setData(card, "cesPersistStage", "merging");
    setData(card, "cesDragging", "1");

    const t0 = performance.now();
    const step = (now) => {
      if (destroyed || persistStage !== "merging") {
        clickMergeRaf = 0;
        return;
      }
      const rawT = clamp((now - t0) / CLICK_MERGE_MS, 0, 1);
      const ease = rawT < 0.5
        ? 4 * rawT * rawT * rawT
        : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
      const curX = lerp(startX, endX, ease);
      const fillW = Math.max(32, curX + INSET);
      const railW = Math.max(g.regularRailW, fillW);

      setStyle(thumb, "left", `${curX.toFixed(2)}px`);
      setStyle(fill, "width", `${fillW.toFixed(2)}px`);
      setStyle(trackRail, "width", `${railW.toFixed(2)}px`);
      setStyle(fill, "opacity", "1");

      if (rawT > 0.42) {
        setData(card, "cesLevel", "persistent");
        setData(card, "cesMaxed", "0");
      }

      renderMetaball(curX, endX, g.totalW, false);
      const strokeT = clamp((rawT - 0.45) / 0.55, 0, 1);
      setInfinityStrokeProgress(strokeT);

      if (rawT < 1) {
        clickMergeRaf = requestAnimationFrame(step);
      } else {
        clickMergeRaf = 0;
        setData(card, "cesDragging", "0");
        commitPersistent(originIdentity);
      }
    };
    clickMergeRaf = requestAnimationFrame(step);
  }

  function applyApproachingGeometry(overPull, g) {
    const magneticPull = overPull < 0.35
      ? Math.pow(overPull / 0.35, 1.45) * 0.30
      : 0.30 + (1 - Math.pow(1 - (overPull - 0.35) / 0.65, 2.1)) * 0.70;

    // Keep the sticky two-lobe peanut bridge prominently stretched between Ultra and ∞ (matching recording)
    const curX = lerp(g.railRight, g.railRight + 13, magneticPull);
    const fillW = Math.max(g.regularRailW, curX + INSET);
    setStyle(thumb, "left", `${curX.toFixed(2)}px`);
    setStyle(fill, "width", `${fillW.toFixed(2)}px`);
    setStyle(trackRail, "width", `${fillW.toFixed(2)}px`);
    if (!prefersReducedMotion(settings)) {
      renderMetaball(curX, g.persistCenter, g.totalW, true);
    } else {
      clearMetaball();
    }
    setInfinityStrokeProgress(magneticPull * 0.12);
  }

  /**
   * Way 2 Stage 3: 1.0s hold-to-activate timer while pointer rests in the activation zone.
   */
  function startHoldToActivate() {
    if (holdRaf || !persistentEnabled) return;
    persistStage = "holding";
    setData(card, "cesPersistStage", "holding");
    setHoldHintVisible(true);
    setText(titleText, pText().title);
    setData(titleEl, "cesLevel", "persistent");
    setData(titleEl, "cesPersistent", "0");
    setData(titleEl, "cesMaxed", "0");
    if (holdHintEl) setText(holdHintEl, pText().holdHint);

    const reduced = prefersReducedMotion(settings);
    if (reduced) {
      clearMetaball();
      syncOrbitCanvas({ isPersistentActive: false, isHolding: true, isUltraStop: true, hold: 0.5 });
    }

    const holdOriginIdentity = dragOrigin?.modelIdentity ?? { ...currentModelIdentity };
    holdStartTs = performance.now();
    const tick = (now) => {
      if (destroyed || !dragActive || persistStage !== "holding") {
        holdRaf = 0;
        return;
      }
      holdProgress = clamp((now - holdStartTs) / HOLD_DURATION_MS, 0, 1);
      card.style.setProperty("--ces-hold-pct", `${(holdProgress * 100).toFixed(2)}%`);
      setInfinityStrokeProgress(holdProgress);

      if (!prefersReducedMotion(settings)) {
        // Hold the sticky peanut bridge taut, gently drawing tighter right before 100% snap
        const g = measureGeometry();
        const targetX = lerp(g.railRight + 13, g.railRight + 19, holdProgress);
        const fillW = Math.max(g.regularRailW, targetX + INSET);
        setStyle(thumb, "left", `${targetX.toFixed(2)}px`);
        setStyle(fill, "width", `${fillW.toFixed(2)}px`);
        setStyle(trackRail, "width", `${fillW.toFixed(2)}px`);
        renderMetaball(targetX, g.persistCenter, g.totalW, true);

        syncOrbitCanvas({
          isPersistentActive: false,
          isHolding: true,
          isUltraStop: true,
          hold: holdProgress,
        });
      }

      if (holdProgress >= 1) {
        holdRaf = 0;
        setDragging(false);
        setData(card, "cesSnapping", "0");
        dragOrigin = null;
        releaseCapture();
        if (typeof globalThis.navigator?.vibrate === "function") {
          try { globalThis.navigator.vibrate([10, 18, 12]); } catch {}
        }
        commitPersistent(holdOriginIdentity);
        return;
      }
      holdRaf = requestAnimationFrame(tick);
    };
    holdRaf = requestAnimationFrame(tick);
  }

  function updatePersistentPull(clientX) {
    const { x, g } = clientXToTrackX(clientX);
    const overPx = x - (g.railRight + 6);
    const pullSpan = Math.max(24, g.persistCenter - (g.railRight + 6));
    const overPull = clamp(overPx / pullSpan, 0, 1);

    if (overPull <= 0) {
      if (persistStage === "holding" || persistStage === "approaching") {
        cancelHold();
        clearMetaball();
        setStyle(trackRail, "width", `calc(100% - ${PERSIST_RESERVE}px)`);
      }
      return false;
    }

    if (persistStage !== "holding") {
      persistStage = "approaching";
      setData(card, "cesPersistStage", "approaching");
      applyApproachingGeometry(overPull, g);
    }

    if (overPull >= 0.62 && persistStage !== "holding") {
      startHoldToActivate();
    } else if (overPull < 0.48 && persistStage === "holding") {
      cancelHold();
      if (stops.length > 0) {
        const lastStopIdx = stops.length - 1;
        previewIndex = lastStopIdx;
        previewIsAuto = false;
        previewIsPersistent = false;
        renderView(lastStopIdx, false, true, 1, false);
      } else {
        previewIndex = -1;
        previewIsAuto = Boolean(autoOption);
        previewIsPersistent = false;
        renderView(-1, Boolean(autoOption), true, null, false);
      }
      persistStage = "approaching";
      setData(card, "cesPersistStage", "approaching");
      applyApproachingGeometry(overPull, g);
    }

    return true;
  }

  function triggerDetentClick() {
    if (!settings.magneticDetent) return;
    if (typeof globalThis.navigator?.vibrate === "function") {
      try { globalThis.navigator.vibrate(8); } catch {}
    }
    if (prefersReducedMotion(settings)) return;
    setData(card, "cesSnapping", "1");
    thumb.classList.remove("ces-thumb--detent");
    clearTimeout(detentTimer);
    clearTimeout(snapTimer);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(() => {
        if (destroyed) return;
        thumb.classList.add("ces-thumb--detent");
        detentTimer = setTimeout(() => {
          if (!destroyed) thumb.classList.remove("ces-thumb--detent");
        }, 160);
      });
    }
    snapTimer = setTimeout(() => {
      if (!destroyed) setData(card, "cesSnapping", "0");
    }, 95);
  }

  function onPointerDown(e) {
    if (e.button !== 0 || e.isPrimary === false || dragActive) return;
    e.preventDefault();
    cancelClickMerge();
    cancelHold();

    dragOrigin = {
      isAuto: committedIsAuto,
      isPersistent: committedIsPersistent,
      index: committedIndex,
      modelIdentity: { ...currentModelIdentity },
    };

    const { x, g } = clientXToTrackX(e.clientX);
    const clickedOnPersistZone = hasPersistent && committedIsPersistent && x > g.railRight + 10;

    setDragging(true);
    activePointerId = e.pointerId;
    try { track.setPointerCapture?.(e.pointerId); } catch {}

    if (clickedOnPersistZone) {
      previewIsPersistent = true;
      lastDragIndex = stops.length;
      return;
    }

    if (stops.length === 0) {
      previewIsAuto = Boolean(autoOption);
      previewIsPersistent = false;
      previewIndex = -1;
      lastDragIndex = -1;
      renderView(-1, Boolean(autoOption), true, null, false);
      return;
    }

    const rawFrac = clientXToRawFraction(e.clientX);
    const i = rawFractionToIndex(rawFrac);
    const visualFrac = magneticFraction(rawFrac, stops.length, settings.magneticDetent);
    const prevIdx = (previewIsAuto || previewIsPersistent) ? -1 : previewIndex;
    lastDragIndex = i;
    previewIsAuto = false;
    previewIsPersistent = false;
    previewIndex = i;
    if (i !== prevIdx) triggerDetentClick();
    renderView(i, false, true, visualFrac, false);
  }

  function onPointerMove(e) {
    if (!dragActive || (activePointerId !== null && e.pointerId !== activePointerId)) return;

    const { x, g } = clientXToTrackX(e.clientX);

    // If started from committed Persistent: allow pulling left out AND sliding back right to keep Persistent
    if (hasPersistent && committedIsPersistent) {
      if (x > g.railRight + 8) {
        if (!previewIsPersistent) {
          previewIsPersistent = true;
          previewIsAuto = false;
          previewIndex = -1;
          lastDragIndex = stops.length;
          renderView(0, false, true, null, true);
        }
        return;
      }
      if (previewIsPersistent) {
        previewIsPersistent = false;
      }
    }

    if (persistentEnabled && !committedIsPersistent) {
      if (x > g.railRight + 6) {
        if (stops.length > 0) {
          const lastIdx = stops.length - 1;
          if (lastDragIndex !== lastIdx) {
            lastDragIndex = lastIdx;
            previewIndex = lastIdx;
            previewIsAuto = false;
            previewIsPersistent = false;
            renderView(lastIdx, false, true, 1, false);
          }
        }
        updatePersistentPull(e.clientX);
        return;
      }
      if (persistStage === "holding" || persistStage === "approaching") {
        cancelHold();
        clearMetaball();
      }
    }

    if (stops.length === 0) {
      previewIsAuto = Boolean(autoOption);
      previewIsPersistent = false;
      previewIndex = -1;
      renderView(-1, Boolean(autoOption), true, null, false);
      return;
    }

    const rawFrac = clientXToRawFraction(e.clientX);
    const i = rawFractionToIndex(rawFrac);
    const visualFrac = magneticFraction(rawFrac, stops.length, settings.magneticDetent);
    if (i !== lastDragIndex) {
      lastDragIndex = i;
      triggerDetentClick();
    }
    previewIsAuto = false;
    previewIsPersistent = false;
    previewIndex = i;
    renderView(i, false, true, visualFrac, false);
  }

  function onPointerUp(e) {
    if (!dragActive || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    const wasHolding = persistStage === "holding";
    const wasApproaching = persistStage === "approaching";
    const origin = dragOrigin;

    setDragging(false);
    setData(card, "cesSnapping", "0");
    lastDragIndex = -1;
    dragOrigin = null;
    releaseCapture();

    if (hasPersistent && previewIsPersistent && committedIsPersistent) {
      renderView(0, false, false, null, true);
      return;
    }

    // Releasing inside the hold zone before 1.0s completes aborts cleanly back to the original tier (P2-06)
    if (wasHolding) {
      cancelHold();
      clearMetaball();
      if (origin) {
        previewIsAuto = origin.isAuto;
        previewIsPersistent = origin.isPersistent;
        previewIndex = origin.index;
        renderView(origin.index, origin.isAuto, false, null, origin.isPersistent);
      } else {
        restoreCommitted();
      }
      return;
    }

    if (wasApproaching) {
      cancelHold();
      clearMetaball();
      const targetIdentity = origin?.modelIdentity ?? { ...currentModelIdentity };
      if (stops.length > 0) commitIndex(stops.length - 1, targetIdentity);
      else if (autoOption) commitAuto(targetIdentity);
      else restoreCommitted();
      return;
    }

    if (stops.length === 0) {
      if (autoOption) commitAuto(origin?.modelIdentity ?? { ...currentModelIdentity });
      else restoreCommitted();
      return;
    }

    const rawFrac = clientXToRawFraction(e.clientX);
    commitIndex(rawFractionToIndex(rawFrac), origin?.modelIdentity ?? { ...currentModelIdentity });
  }

  function onPointerCancel(e) {
    if (!dragActive) return;
    if (e && activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
    cancelInteraction();
  }

  function onKeyDown(e) {
    if (e.key === "Escape") {
      if (isInteracting()) {
        e.preventDefault();
        e.stopPropagation();
        cancelInteraction();
        return;
      }
      card.dispatchEvent(new Event("ces:close", { bubbles: true }));
      return;
    }

    // Mutual exclusion: block keyboard slider mutations while a pointer drag or merge is running (P2-04)
    if (isInteracting()) {
      if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }

    const baseAuto = previewIsAuto;
    const basePersistent = previewIsPersistent;
    const baseIndex = previewIndex;

    if (stops.length === 0) {
      if (e.key === "ArrowLeft" || e.key === "ArrowDown" || e.key === "Home") {
        if (autoOption && !autoOption.disabled) {
          e.preventDefault();
          commitAuto({ ...currentModelIdentity });
        }
        return;
      }
      if (e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "End") {
        if (persistentEnabled && !basePersistent) {
          e.preventDefault();
          activatePersistentByClick();
        }
        return;
      }
      return;
    }

    let next = (baseAuto || basePersistent || baseIndex < 0) ? 0 : baseIndex;

    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      if (basePersistent) {
        let candidate = stops.length - 1;
        while (candidate >= 0 && stops[candidate]?.disabled) candidate--;
        if (candidate < 0) return;
        next = candidate;
      } else if (baseIndex < 0 && !baseAuto) {
        let candidate = 0;
        while (candidate < stops.length && stops[candidate]?.disabled) candidate++;
        if (candidate >= stops.length) return;
        next = candidate;
      } else {
        let candidate = (baseAuto ? stops.length : baseIndex) - 1;
        while (candidate >= 0 && stops[candidate]?.disabled) candidate--;
        if (candidate < 0) return;
        next = candidate;
      }
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      if (basePersistent) return;
      let candidate = (baseAuto || baseIndex < 0 ? -1 : baseIndex) + 1;
      while (candidate < stops.length && stops[candidate]?.disabled) candidate++;
      if (candidate >= stops.length) {
        if (persistentEnabled) {
          e.preventDefault();
          activatePersistentByClick();
        }
        return;
      }
      next = candidate;
    } else if (e.key === "Home") {
      next = 0;
      while (next < stops.length && stops[next]?.disabled) next++;
      if (next >= stops.length) return;
    } else if (e.key === "End") {
      // Deterministic End: always selects the maximum available value (Persistent if enabled, else last stop)
      e.preventDefault();
      if (persistentEnabled) {
        if (!basePersistent) activatePersistentByClick();
        return;
      }
      next = stops.length - 1;
      while (next >= 0 && stops[next]?.disabled) next--;
      if (next < 0) return;
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!previewIsAuto && !previewIsPersistent && previewIndex >= 0) {
        commitIndex(previewIndex, { ...currentModelIdentity });
      }
      return;
    } else {
      return;
    }

    e.preventDefault();
    previewIsAuto = false;
    previewIsPersistent = false;
    previewIndex = next;
    renderView(next, false, true, null, false);
    commitIndex(next, { ...currentModelIdentity });
  }

  function onModelRowClick() {
    if (modelRow.dataset.cesInteractive !== "1") return;
    cancelInteraction();
    onModelClick?.();
  }

  function onFastClick(e) {
    e.preventDefault();
    if (!fastState || fastState.disabled) return;
    onFastToggle?.("fast");
  }

  function onUltrafastClick(e) {
    e.preventDefault();
    if (!fastState || fastState.disabled || !fastState.hasUltrafast) return;
    onFastToggle?.("ultrafast");
  }

  function onPersistBtnClick(e) {
    e.preventDefault();
    e.stopPropagation();
    if (!persistentEnabled || committedIsPersistent || isInteracting()) return;
    activatePersistentByClick();
  }

  function renderFast() {
    fastBtn.hidden = !fastState;
    ultrafastBtn.hidden = !fastState?.hasUltrafast;
    if (!fastState) {
      setData(card, "cesFast", "0");
      setData(card, "cesFastMode", "standard");
      syncOrbitCanvas({
        isPersistentActive: previewIsPersistent,
        isHolding: persistStage === "holding",
        isUltraStop: card.dataset.cesMaxed === "1",
        hold: holdProgress,
      });
      return;
    }
    const txt = isZh() ? FAST_TEXT.zh : FAST_TEXT.en;
    const mode = fastState.mode ?? (fastState.enabled ? "fast" : "standard");
    const fastOn = mode === "fast";
    const ultraOn = mode === "ultrafast";
    const anyOn = fastOn || ultraOn;

    const fastLabel = fastOn ? txt.on : txt.off;
    fastBtn.disabled = Boolean(fastState.disabled);
    setAttr(fastBtn, "aria-checked", String(fastOn));
    setData(fastBtn, "cesOn", fastOn ? "1" : "0");
    setData(fastBtn, "cesMode", mode);
    setAttr(fastBtn, "aria-label", fastLabel);
    setAttr(fastBtn, "title", `${fastLabel}\n${txt.detail}`);

    if (fastState.hasUltrafast) {
      const ultraLabel = ultraOn ? txt.ultraOn : txt.ultraOff;
      ultrafastBtn.disabled = Boolean(fastState.disabled);
      setAttr(ultrafastBtn, "aria-checked", String(ultraOn));
      setData(ultrafastBtn, "cesOn", ultraOn ? "1" : "0");
      setAttr(ultrafastBtn, "aria-label", ultraLabel);
      setAttr(ultrafastBtn, "title", `${ultraLabel}\n${txt.ultraDetail}`);
    }

    setData(card, "cesFast", anyOn ? "1" : "0");
    setData(card, "cesFastMode", mode);
    syncOrbitCanvas({
      isPersistentActive: previewIsPersistent,
      isHolding: persistStage === "holding",
      isUltraStop: card.dataset.cesMaxed === "1",
      hold: holdProgress,
    });
  }

  function renderModelRowLabel() {
    setAttr(modelRow, "aria-label", `${isZh() ? "选择模型" : "Select model"}: ${modelNameEl.textContent}`);
  }
  renderModelRowLabel();

  function onAutoBtnClick() {
    if (!autoOption || autoOption.disabled) return;
    cancelInteraction();
    commitAuto({ ...currentModelIdentity });
  }

  // Listen to live OS prefers-reduced-motion changes (P2-08)
  let reducedMotionMql = null;
  const onReducedMotionChange = () => {
    if (destroyed) return;
    syncOrbitCanvas({
      isPersistentActive: previewIsPersistent,
      isHolding: persistStage === "holding",
      isUltraStop: card.dataset.cesMaxed === "1",
      hold: holdProgress,
    });
  };
  try {
    reducedMotionMql = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
    reducedMotionMql?.addEventListener?.("change", onReducedMotionChange);
  } catch {}

  track.addEventListener("pointerdown", onPointerDown);
  track.addEventListener("pointermove", onPointerMove);
  track.addEventListener("pointerup", onPointerUp);
  track.addEventListener("pointercancel", onPointerCancel);
  track.addEventListener("lostpointercapture", onPointerCancel);
  track.addEventListener("keydown", onKeyDown);
  modelRow.addEventListener("click", onModelRowClick);
  fastBtn.addEventListener("click", onFastClick);
  ultrafastBtn.addEventListener("click", onUltrafastClick);
  if (persistBtn) persistBtn.addEventListener("click", onPersistBtnClick);
  if (autoBtn) autoBtn.addEventListener("click", onAutoBtnClick);

  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelHold();
    cancelClickMerge();
    clearTimeout(popTimer);
    clearTimeout(burstTimer);
    clearTimeout(detentTimer);
    clearTimeout(snapTimer);
    setDragging(false);
    releaseCapture();
    orbitCanvas?.destroy();
    reducedMotionMql?.removeEventListener?.("change", onReducedMotionChange);
    reducedMotionMql = null;
    track.removeEventListener("pointerdown", onPointerDown);
    track.removeEventListener("pointermove", onPointerMove);
    track.removeEventListener("pointerup", onPointerUp);
    track.removeEventListener("pointercancel", onPointerCancel);
    track.removeEventListener("lostpointercapture", onPointerCancel);
    track.removeEventListener("keydown", onKeyDown);
    modelRow.removeEventListener("click", onModelRowClick);
    fastBtn.removeEventListener("click", onFastClick);
    ultrafastBtn.removeEventListener("click", onUltrafastClick);
    if (persistBtn) persistBtn.removeEventListener("click", onPersistBtnClick);
    if (autoBtn) autoBtn.removeEventListener("click", onAutoBtnClick);
    if (signal) signal.removeEventListener("abort", destroy);
    card.remove();
  }

  if (signal) signal.addEventListener("abort", destroy);

  return {
    focus() {
      if (!destroyed && track.isConnected) track.focus?.({ preventScroll: true });
    },
    cancelInteraction,
    isInteracting,
    setVisible(nextVisible) {
      if (destroyed) return;
      visible = Boolean(nextVisible);
      orbitCanvas?.setVisible(visible);
    },
    updateLocale(nextLocale) {
      if (destroyed || !nextLocale || nextLocale === currentLocale) return;
      currentLocale = nextLocale;
      setAttr(track, "aria-label", isZh() ? "思考强度" : "Thinking intensity");
      renderView(
        (previewIsAuto || previewIsPersistent) ? 0 : previewIndex,
        previewIsAuto,
        false,
        null,
        previewIsPersistent,
      );
      renderFast();
      renderModelRowLabel();
    },
    /** Reconcile committed state from host (clears stale Persistent/Auto if host has none). */
    syncExternalState({ index = -1, isAuto = false, isPersistent = false } = {}) {
      if (destroyed) return;
      const nextPersist = Boolean(hasPersistent && isPersistent);
      const nextAuto = Boolean(autoOption && isAuto && !nextPersist);
      const hasValidIndex = typeof index === "number" && index >= 0 && index < stops.length;
      const nextIndex = (nextPersist || nextAuto || !hasValidIndex) ? -1 : index;

      const same = committedIsPersistent === nextPersist
        && committedIsAuto === nextAuto
        && committedIndex === nextIndex
        && previewIsPersistent === nextPersist
        && previewIsAuto === nextAuto
        && previewIndex === nextIndex;
      if (same) return;

      committedIsPersistent = nextPersist;
      committedIsAuto = nextAuto;
      committedIndex = nextIndex;
      if (!isInteracting()) {
        previewIsPersistent = nextPersist;
        previewIsAuto = nextAuto;
        previewIndex = nextIndex;
        renderView(
          nextIndex,
          nextAuto,
          false,
          null,
          nextPersist,
        );
      }
    },
    updateIndex(i) {
      this.syncExternalState({ index: i, isAuto: false, isPersistent: false });
    },
    updateAuto(v) {
      this.syncExternalState({ index: committedIndex, isAuto: Boolean(v), isPersistent: false });
    },
    updatePersistent(v) {
      this.syncExternalState({ index: committedIndex, isAuto: false, isPersistent: Boolean(v) });
    },
    updateModelIdentity(identity) {
      if (destroyed || !identity) return;
      currentModelIdentity = {
        key: identity.key ?? "",
        label: identity.label ?? currentModelIdentity.label,
        ambiguous: Boolean(identity.ambiguous),
      };
    },
    updateModelName(name) {
      if (destroyed) return;
      currentModelIdentity = { ...currentModelIdentity, label: name ?? "" };
      setText(modelNameEl, name ?? "");
      renderModelRowLabel();
    },
    /** Whether the `Model ›` row opens the model list (false when ≤ 1 model). */
    updateModelInteractive(interactive) {
      if (destroyed) return;
      const on = Boolean(interactive);
      setData(modelRow, "cesInteractive", on ? "1" : "0");
      modelRow.tabIndex = on ? 0 : -1;
      setAttr(modelRow, "aria-disabled", String(!on));
    },
    /** fast: { enabled, mode, hasUltrafast, disabled } | null — null hides the bolt toggle. */
    updateFast(fast) {
      if (destroyed) return;
      fastState = fast
        ? {
            enabled: Boolean(fast.enabled),
            mode: fast.mode ?? (fast.enabled ? "fast" : "standard"),
            hasUltrafast: Boolean(fast.hasUltrafast),
            disabled: Boolean(fast.disabled),
          }
        : null;
      renderFast();
    },
    /** Return the semantic role of the focused control inside this card, or null. */
    focusedRole() {
      if (destroyed) return null;
      const ae = document.activeElement;
      if (!ae || !card.contains(ae)) return null;
      if (ae === fastBtn) return "fast";
      if (ae === ultrafastBtn) return "ultrafast";
      if (ae === modelRow) return "model";
      if (ae === persistBtn) return "persistent";
      if (ae === autoBtn) return "auto";
      if (ae === track) return "track";
      return "track";
    },
    /** Restore focus to a previously captured semantic role, falling back to track. */
    focusRole(role) {
      if (destroyed) return false;
      const map = { fast: fastBtn, ultrafast: ultrafastBtn, model: modelRow, persistent: persistBtn, auto: autoBtn, track };
      const preferred = map[role];
      const candidates = [preferred, track, persistBtn, modelRow, fastBtn, ultrafastBtn, autoBtn];
      for (const el of candidates) {
        if (el && el.isConnected && !el.hidden && !el.disabled && el.tabIndex !== -1) {
          el.focus?.({ preventScroll: true });
          return true;
        }
      }
      return false;
    },
    /** Focusable controls of this view, in visual & DOM Tab order. */
    focusables() {
      if (destroyed) return [];
      return [fastBtn, ultrafastBtn, modelRow, track, persistBtn, autoBtn].filter((el) =>
        el && !el.hidden && !el.disabled && el.tabIndex !== -1);
    },
    destroy,
  };
}
