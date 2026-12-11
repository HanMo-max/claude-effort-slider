// shared/slider-core.mjs — Codex-faithful Claude-styled tactile slider (web + page)

import { isExtremeId } from "./tiers.mjs";
import { icon } from "./icons.mjs";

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

const TIER_LABELS_ZH = {
  none: "无", off: "关", minimal: "轻度", low: "轻度",
  medium: "中", high: "高", xhigh: "极高", max: "Max",
  ultra: "Ultra", ultracode: "Ultracode", auto: "自动",
};
const TIER_LABELS_EN = {
  none: "None", off: "Off", minimal: "Minimal", low: "Low",
  medium: "Medium", high: "High", xhigh: "Extra High", max: "Max",
  ultra: "Ultra", ultracode: "Ultracode", auto: "Auto",
};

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
  const ns = "http://www.w3.org/2000/svg";
  if (typeof document.createElementNS !== "function") {
    const fallback = document.createElement("span");
    fallback.className = "ces-model-chevron";
    fallback.setAttribute("aria-hidden", "true");
    fallback.textContent = "›";
    return fallback;
  }
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "ces-model-chevron");
  svg.setAttribute("width", "12");
  svg.setAttribute("height", "12");
  svg.setAttribute("viewBox", "0 0 12 12");
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M4.5 2.75L7.75 6L4.5 9.25");
  path.setAttribute("stroke", "currentColor");
  path.setAttribute("stroke-width", "1.45");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

function createSparkleSvg() {
  const ns = "http://www.w3.org/2000/svg";
  if (typeof document.createElementNS !== "function") {
    const s = document.createElement("span");
    s.className = "ces-sparkle";
    s.setAttribute("aria-hidden", "true");
    s.textContent = "✳";
    return s;
  }
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "ces-sparkle");
  svg.setAttribute("width", "13");
  svg.setAttribute("height", "13");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute(
    "d",
    "M12 2.2c.65 0 1.15.5 1.15 1.15v5.1l3.6-3.6a1.15 1.15 0 1 1 1.63 1.63l-3.6 3.6h5.1a1.15 1.15 0 1 1 0 2.3h-5.1l3.6 3.6a1.15 1.15 0 1 1-1.63 1.63l-3.6-3.6v5.1a1.15 1.15 0 1 1-2.3 0v-5.1l-3.6 3.6a1.15 1.15 0 1 1-1.63-1.63l3.6-3.6H4.12a1.15 1.15 0 1 1 0-2.3h5.1l-3.6-3.6a1.15 1.15 0 1 1 1.63-1.63l3.6 3.6v-5.1c0-.65.5-1.15 1.15-1.15Z",
  );
  svg.append(path);
  return svg;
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
    // Fast ease-in breakaway toward the midpoint (0.5)
    const eased = 1 - Math.pow(1 - t, 2.2);
    pulled = sign * (WELL_EDGE + eased * (0.5 - WELL_EDGE));
  }
  return Math.max(0, Math.min(1, (nearest + pulled) / maxIdx));
}

export function mountSlider(root, opts) {
  const {
    stops, autoOption, settings,
    onSelect, onModelClick, onFastToggle, onPreviewTier, modelName = "", signal,
  } = opts;

  let currentLocale = opts.locale || "en";
  const autoText = () => (currentLocale.startsWith("zh") ? "自动" : "Auto");

  let committedIsAuto = Boolean(opts.isAuto);
  let committedIndex = committedIsAuto
    ? -1
    : Math.max(0, Math.min(stops.length - 1, opts.currentIndex ?? 0));
  let previewIsAuto = committedIsAuto;
  let previewIndex = committedIndex;
  let dragActive = false;
  let activePointerId = null;
  let lastRenderedTitle = "";
  let lastTierNotify = "";
  let wasMaxed = false;
  let lastDragIndex = -1;
  let popTimer = null;
  let burstTimer = null;
  let detentTimer = null;
  let snapTimer = null;

  // ── build DOM ──────────────────────────────────────────────────────────
  const card = document.createElement("div");
  card.className = "ces-card";
  card.setAttribute("role", "none");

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

  const modelRow = document.createElement("button");
  modelRow.className = "ces-model-row";
  modelRow.type = "button";
  modelRow.dataset.cesInteractive = "1";
  const modelNameEl = document.createElement("span");
  modelNameEl.className = "ces-model-name";
  modelNameEl.textContent = modelName;
  const modelChevron = createChevronSvg();
  modelRow.append(modelNameEl, modelChevron);

  header.append(titleEl, modelRow);

  const trackWrap = document.createElement("div");
  trackWrap.className = "ces-track-wrap";

  const track = document.createElement("div");
  track.className = "ces-track";
  track.setAttribute("role", "slider");
  track.setAttribute("tabindex", "0");
  track.setAttribute("aria-label", currentLocale.startsWith("zh") ? "思考强度" : "Thinking intensity");
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", String(Math.max(0, stops.length - 1)));
  track.setAttribute("aria-disabled", "false");

  const fill = document.createElement("div");
  fill.className = "ces-fill";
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

  track.append(fill, dotsEl, thumb);
  trackWrap.append(track);

  let autoBtn = null;
  if (autoOption) {
    autoBtn = document.createElement("button");
    autoBtn.type = "button";
    autoBtn.className = "ces-auto-btn";
    autoBtn.textContent = autoText();
  }

  card.append(fastBtn, ultrafastBtn, header, trackWrap);
  if (autoBtn) card.append(autoBtn);
  root.append(card);

  // ── geometry helpers ───────────────────────────────────────────────────
  const INSET = 16;

  function indexToFraction(i) {
    if (stops.length <= 1) return 0.5;
    return Math.max(0, Math.min(1, i / (stops.length - 1)));
  }

  function fractionToCSS(f) {
    return `calc(${INSET}px + (100% - ${INSET * 2}px) * ${f.toFixed(6)})`;
  }

  function fractionToFillCSS(f) {
    return `calc(${INSET * 2}px + (100% - ${INSET * 2}px) * ${f.toFixed(6)})`;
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

  function pulseTitle() {
    if (!settings.motionEnabled) return;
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
    if (!settings.motionEnabled) return;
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

  function renderView(index, auto, isPreview = false, continuousFraction = null) {
    const visualIndex = auto ? 0 : Math.max(0, Math.min(stops.length - 1, index));
    const snappedFraction = indexToFraction(visualIndex);
    const f = auto ? 0 : (continuousFraction !== null ? continuousFraction : snappedFraction);

    setStyle(thumb, "left", fractionToCSS(f));
    setStyle(fill, "width", fractionToFillCSS(f));
    setStyle(
      fill,
      "opacity",
      auto ? "0.28" : "1",
    );

    const stop = auto ? null : stops[visualIndex];
    const isTopStop = Boolean(!auto && stops.length >= 2 && visualIndex === stops.length - 1);
    const extreme = Boolean(!auto && stop && isExtremeId(stop.id));
    const maxed = isTopStop || extreme;

    setData(card, "cesMaxed", maxed ? "1" : "0");
    setData(card, "cesExtreme", extreme ? "1" : "0");
    setData(card, "cesLevel", auto ? "auto" : (stop?.id ?? ""));
    setData(card, "cesAuto", auto ? "1" : "0");

    const tierSig = `${auto ? "auto" : (stop?.id ?? "")}|${maxed ? "1" : "0"}`;
    if (tierSig !== lastTierNotify) {
      lastTierNotify = tierSig;
      onPreviewTier?.(stop, Boolean(auto), maxed);
    }

    if (maxed && !wasMaxed && lastRenderedTitle) {
      triggerMaxBurst();
    }
    wasMaxed = maxed;

    for (let i = 0; i < dotEls.length; i++) {
      const dotFrac = indexToFraction(i);
      const isUnderThumb = !auto && Math.abs(dotFrac - f) < (stops.length > 1 ? 0.35 / (stops.length - 1) : 0.2);
      const isFilled = !auto && dotFrac < f && !isUnderThumb;
      if (dotEls[i].classList.contains("ces-dot--filled") !== isFilled) {
        dotEls[i].classList.toggle("ces-dot--filled", isFilled);
      }
      if (dotEls[i].classList.contains("ces-dot--under-thumb") !== isUnderThumb) {
        dotEls[i].classList.toggle("ces-dot--under-thumb", isUnderThumb);
      }
    }

    let nextTitle;
    if (auto) {
      nextTitle = autoText();
      setText(titleText, nextTitle);
      setData(titleEl, "cesLevel", "auto");
      setData(titleEl, "cesExtreme", "0");
      setData(titleEl, "cesMaxed", "0");
      setData(titleEl, "cesPreview", "0");
      setAttr(track, "aria-valuenow", "0");
      setAttr(track, "aria-valuetext", nextTitle);
    } else {
      const label = tierDisplayLabel(stop, currentLocale, stops);
      nextTitle = label;
      setText(titleText, label);
      setData(titleEl, "cesLevel", stop?.id ?? "");
      setData(titleEl, "cesExtreme", extreme ? "1" : "0");
      setData(titleEl, "cesMaxed", maxed ? "1" : "0");
      setData(titleEl, "cesPreview", isPreview ? "1" : "0");
      setAttr(track, "aria-valuenow", String(visualIndex));
      setAttr(track, "aria-valuetext", label);
    }

    if (lastRenderedTitle && nextTitle !== lastRenderedTitle) {
      pulseTitle();
    }
    lastRenderedTitle = nextTitle;

    if (autoBtn) {
      setText(autoBtn, autoText());
      setData(autoBtn, "cesActive", auto ? "1" : "0");
    }
  }

  renderView(committedIndex, committedIsAuto, false);

  // ── pointer interactions ───────────────────────────────────────────────
  function clientXToRawFraction(clientX) {
    const rect = track.getBoundingClientRect();
    const railLeft = rect.left + INSET;
    const railWidth = rect.width - INSET * 2;
    if (railWidth <= 0 || stops.length <= 1) return 0;
    return Math.max(0, Math.min(1, (clientX - railLeft) / railWidth));
  }

  function rawFractionToIndex(rawFraction) {
    if (stops.length <= 1) return 0;
    return Math.round(rawFraction * (stops.length - 1));
  }

  function restoreCommitted() {
    previewIndex = committedIndex;
    previewIsAuto = committedIsAuto;
    renderView(committedIndex, committedIsAuto, false);
  }

  function commitIndex(i) {
    const stop = stops[i];
    if (!stop || stop.disabled) {
      restoreCommitted();
      return;
    }
    const changed = committedIsAuto || committedIndex !== i;
    if (!changed) {
      previewIndex = i;
      previewIsAuto = false;
      renderView(committedIndex, false, false);
      return;
    }
    const accepted = onSelect ? onSelect(stop, false) !== false : true;
    if (!accepted) {
      restoreCommitted();
      return;
    }
    committedIndex = i;
    committedIsAuto = false;
    previewIndex = i;
    previewIsAuto = false;
    renderView(committedIndex, false, false);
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

  function triggerDetentClick() {
    if (!settings.magneticDetent) return;
    if (typeof globalThis.navigator?.vibrate === "function") {
      try { globalThis.navigator.vibrate(8); } catch {}
    }
    if (!settings.motionEnabled) return;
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
    if (e.button !== 0) return;
    e.preventDefault();
    setDragging(true);
    activePointerId = e.pointerId;
    try { track.setPointerCapture?.(e.pointerId); } catch {}
    const rawFrac = clientXToRawFraction(e.clientX);
    const i = rawFractionToIndex(rawFrac);
    const visualFrac = magneticFraction(rawFrac, stops.length, settings.magneticDetent);
    const prevIdx = previewIsAuto ? -1 : previewIndex;
    lastDragIndex = i;
    previewIsAuto = false;
    previewIndex = i;
    if (i !== prevIdx) triggerDetentClick();
    renderView(i, false, true, visualFrac);
  }

  function onPointerMove(e) {
    if (!dragActive || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    const rawFrac = clientXToRawFraction(e.clientX);
    const i = rawFractionToIndex(rawFrac);
    const visualFrac = magneticFraction(rawFrac, stops.length, settings.magneticDetent);
    if (i !== lastDragIndex) {
      lastDragIndex = i;
      triggerDetentClick();
    }
    previewIsAuto = false;
    previewIndex = i;
    renderView(i, false, true, visualFrac);
  }

  function onPointerUp(e) {
    if (!dragActive || (activePointerId !== null && e.pointerId !== activePointerId)) return;
    setDragging(false);
    setData(card, "cesSnapping", "0");
    lastDragIndex = -1;
    releaseCapture();
    const rawFrac = clientXToRawFraction(e.clientX);
    commitIndex(rawFractionToIndex(rawFrac));
  }

  function onPointerCancel() {
    if (!dragActive) return;
    setDragging(false);
    setData(card, "cesSnapping", "0");
    lastDragIndex = -1;
    releaseCapture();
    restoreCommitted();
  }

  function onKeyDown(e) {
    const baseAuto = previewIsAuto;
    const baseIndex = previewIndex;
    let next = baseAuto ? 0 : baseIndex;

    if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      let candidate = (baseAuto ? stops.length : baseIndex) - 1;
      while (candidate >= 0 && stops[candidate]?.disabled) candidate--;
      if (candidate < 0) return;
      next = candidate;
    } else if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      let candidate = (baseAuto ? -1 : baseIndex) + 1;
      while (candidate < stops.length && stops[candidate]?.disabled) candidate++;
      if (candidate >= stops.length) return;
      next = candidate;
    } else if (e.key === "Home") {
      next = 0;
      while (next < stops.length && stops[next]?.disabled) next++;
      if (next >= stops.length) return;
    } else if (e.key === "End") {
      next = stops.length - 1;
      while (next >= 0 && stops[next]?.disabled) next--;
      if (next < 0) return;
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!previewIsAuto) commitIndex(previewIndex);
      return;
    } else if (e.key === "Escape") {
      if (dragActive) {
        onPointerCancel();
        return;
      }
      card.dispatchEvent(new Event("ces:close", { bubbles: true }));
      return;
    } else {
      return;
    }

    e.preventDefault();
    previewIsAuto = false;
    previewIndex = next;
    renderView(next, false, true);
    commitIndex(next);
  }

  function onModelRowClick() {
    if (modelRow.dataset.cesInteractive !== "1") return;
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

  function renderFast() {
    fastBtn.hidden = !fastState;
    ultrafastBtn.hidden = !fastState?.hasUltrafast;
    if (!fastState) {
      setData(card, "cesFast", "0");
      setData(card, "cesFastMode", "standard");
      return;
    }
    const txt = currentLocale.startsWith("zh") ? FAST_TEXT.zh : FAST_TEXT.en;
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
  }

  function renderModelRowLabel() {
    setAttr(modelRow, "aria-label", `${currentLocale.startsWith("zh") ? "选择模型" : "Select model"}: ${modelNameEl.textContent}`);
  }
  renderModelRowLabel();

  function onAutoBtnClick() {
    if (!autoOption || autoOption.disabled) return;
    if (committedIsAuto) {
      restoreCommitted();
      return;
    }
    const accepted = onSelect ? onSelect(autoOption, true) !== false : true;
    if (!accepted) {
      restoreCommitted();
      return;
    }
    committedIsAuto = true;
    committedIndex = -1;
    previewIsAuto = true;
    previewIndex = -1;
    renderView(0, true, false);
  }

  track.addEventListener("pointerdown", onPointerDown);
  track.addEventListener("pointermove", onPointerMove);
  track.addEventListener("pointerup", onPointerUp);
  track.addEventListener("pointercancel", onPointerCancel);
  track.addEventListener("lostpointercapture", onPointerCancel);
  track.addEventListener("keydown", onKeyDown);
  modelRow.addEventListener("click", onModelRowClick);
  fastBtn.addEventListener("click", onFastClick);
  ultrafastBtn.addEventListener("click", onUltrafastClick);
  if (autoBtn) autoBtn.addEventListener("click", onAutoBtnClick);

  let destroyed = false;
  function destroy() {
    if (destroyed) return;
    destroyed = true;
    clearTimeout(popTimer);
    clearTimeout(burstTimer);
    clearTimeout(detentTimer);
    clearTimeout(snapTimer);
    setDragging(false);
    releaseCapture();
    track.removeEventListener("pointerdown", onPointerDown);
    track.removeEventListener("pointermove", onPointerMove);
    track.removeEventListener("pointerup", onPointerUp);
    track.removeEventListener("pointercancel", onPointerCancel);
    track.removeEventListener("lostpointercapture", onPointerCancel);
    track.removeEventListener("keydown", onKeyDown);
    modelRow.removeEventListener("click", onModelRowClick);
    fastBtn.removeEventListener("click", onFastClick);
    ultrafastBtn.removeEventListener("click", onUltrafastClick);
    if (autoBtn) autoBtn.removeEventListener("click", onAutoBtnClick);
    if (signal) signal.removeEventListener("abort", destroy);
    card.remove();
  }

  if (signal) signal.addEventListener("abort", destroy);

  return {
    focus() {
      if (!destroyed && track.isConnected) track.focus?.({ preventScroll: true });
    },
    updateLocale(nextLocale) {
      if (destroyed || !nextLocale || nextLocale === currentLocale) return;
      currentLocale = nextLocale;
      setAttr(track, "aria-label", currentLocale.startsWith("zh") ? "思考强度" : "Thinking intensity");
      renderView(previewIsAuto ? 0 : previewIndex, previewIsAuto, false);
      renderFast();
      renderModelRowLabel();
    },
    updateIndex(i) {
      if (destroyed) return;
      const clamped = Math.max(0, Math.min(stops.length - 1, i));
      if (!committedIsAuto && committedIndex === clamped && !previewIsAuto && previewIndex === clamped) {
        return;
      }
      committedIndex = clamped;
      committedIsAuto = false;
      if (!dragActive) {
        previewIndex = clamped;
        previewIsAuto = false;
        renderView(clamped, false, false);
      }
    },
    updateAuto(v) {
      if (destroyed) return;
      const nextAuto = Boolean(v);
      if (committedIsAuto === nextAuto && previewIsAuto === nextAuto) return;
      committedIsAuto = nextAuto;
      if (nextAuto) committedIndex = -1;
      if (!dragActive) {
        previewIsAuto = nextAuto;
        if (nextAuto) previewIndex = -1;
        renderView(nextAuto ? 0 : Math.max(0, committedIndex), nextAuto, false);
      }
    },
    updateModelName(name) {
      if (destroyed) return;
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
      if (ae === autoBtn) return "auto";
      if (ae === track) return "track";
      return "track";
    },
    /** Restore focus to a previously captured semantic role, falling back to track. */
    focusRole(role) {
      if (destroyed) return false;
      const map = { fast: fastBtn, ultrafast: ultrafastBtn, model: modelRow, auto: autoBtn, track };
      const preferred = map[role];
      const candidates = [preferred, track, modelRow, fastBtn, ultrafastBtn, autoBtn];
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
      return [fastBtn, ultrafastBtn, modelRow, track, autoBtn].filter((el) =>
        el && !el.hidden && !el.disabled && el.tabIndex !== -1);
    },
    destroy,
  };
}
