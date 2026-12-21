// shared/picker-view.mjs — one card, two views: effort slider ⇄ model list (web + page)

import { mountSlider } from "./slider-core.mjs";
import { mountModelList, isComposing } from "./model-list.mjs";

function stopsSignature(stops, autoOption, persistentOption) {
  return JSON.stringify([
    stops.map((s) => [s.id, s.nativeLabel, Boolean(s.disabled)]),
    autoOption ? [autoOption.id, Boolean(autoOption.disabled)] : null,
    persistentOption ? [persistentOption.id, Boolean(persistentOption.disabled)] : null,
  ]);
}

function reducedMotion(settings) {
  if (!settings?.motionEnabled) return true;
  try {
    return globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  } catch {
    return false;
  }
}

/**
 * Mount the two-view picker into `host` (a `.ces-host` element).
 *
 * opts: {
 *   settings, locale, signal,
 *   onSelectTier(stop, isAuto) -> boolean,
 *   onToggleFast(), onSelectModel(key), onFavorite(key), onRefresh(), onRetry(noticeKey),
 *   onClose(), onLayout(), allowSearchRefocus() -> boolean
 * }
 *
 * State passed to update(): {
 *   stops, autoOption, currentIndex, isAuto, modelName,
 *   models: [{ key, label, checked, disabled, favorite, favoriteDisabled }],
 *   fast: { enabled, disabled } | null,
 *   refresh: { disabled, refreshing } | null,
 *   notices: [{ key, kind: "error"|"warning", message, retryLabel, retryDisabled }],
 *   disabled, pendingModelKey, holdTier
 * }
 */
export function mountPickerView(host, opts) {
  let settings = opts.settings;
  let locale = opts.locale || "en";
  let state = null;
  let view = "slider";
  let slider = null;
  let sliderSig = null;
  let lastModelIdentity = "";
  let hostVisible = true;
  let destroyed = false;
  let heightTimer = null;

  const shell = document.createElement("div");
  shell.className = "ces-shell";
  shell.setAttribute("role", "none");

  const sliderPane = document.createElement("div");
  sliderPane.className = "ces-pane";
  sliderPane.dataset.cesPane = "slider";
  const listPane = document.createElement("div");
  listPane.className = "ces-pane";
  listPane.dataset.cesPane = "list";
  shell.append(sliderPane, listPane);
  host.append(shell);

  const list = mountModelList(listPane, {
    locale,
    onSelect: (key) => opts.onSelectModel?.(key),
    onFavorite: (key) => opts.onFavorite?.(key),
    onRefresh: () => opts.onRefresh?.(),
    onRetry: (key) => opts.onRetry?.(key),
    onToggleFast: (mode) => opts.onToggleFast?.(mode),
    onBack: () => setView("slider", { focus: true, keyboard: true }),
    onFilter: () => relayout(),
    onNavKey: (e) => onKeyDown(e),
    isActive: () => effectiveView() === "list" && host.isConnected,
    allowRefocus: () => opts.allowSearchRefocus?.() ?? true,
  });

  const sliderAvailable = () => {
    if (!state) return false;
    return state.stops.length + (state.autoOption ? 1 : 0) + (state.persistentOption ? 1 : 0) >= 2;
  };
  const effectiveView = () => (sliderAvailable() ? view : "list");

  function destroySlider() {
    slider?.cancelInteraction?.();
    slider?.destroy();
    slider = null;
    sliderSig = null;
  }

  function syncSliderVisibility() {
    slider?.setVisible?.(hostVisible && effectiveView() === "slider");
  }

  function buildSlider() {
    destroySlider();
    if (!sliderAvailable()) return;
    sliderSig = stopsSignature(state.stops, state.autoOption, state.persistentOption);
    lastModelIdentity = `${state.modelKey ?? ""}|${state.modelName ?? ""}|${state.modelAmbiguous ? "1" : "0"}`;
    slider = mountSlider(sliderPane, {
      stops: state.stops,
      autoOption: state.autoOption,
      persistentOption: state.persistentOption,
      currentIndex: state.currentIndex,
      isAuto: state.isAuto,
      isPersistent: state.isPersistent,
      settings,
      locale,
      modelName: state.modelName ?? "",
      modelKey: state.modelKey ?? "",
      modelAmbiguous: Boolean(state.modelAmbiguous),
      signal: opts.signal,
      onSelect: (stop, isAuto, expectedIdentity) => opts.onSelectTier?.(stop, isAuto, expectedIdentity),
      onModelClick: () => setView("list", { focus: true, keyboard: true }),
      onFastToggle: (mode) => opts.onToggleFast?.(mode),
      onPreviewTier: (stop, isAuto, maxed) => opts.onPreviewTier?.(stop, isAuto, maxed),
    });
    syncSliderVisibility();
  }

  function syncSlider() {
    const prevRole = slider?.focusedRole?.() ?? null;
    if (!sliderAvailable()) {
      destroySlider();
      return prevRole;
    }
    const nextModelName = state.modelName ?? "";
    const nextModelKey = state.modelKey ?? "";
    const nextModelAmbiguous = Boolean(state.modelAmbiguous);
    const nextIdentity = `${nextModelKey}|${nextModelName}|${nextModelAmbiguous ? "1" : "0"}`;
    const modelChanged = Boolean(slider && (nextIdentity !== lastModelIdentity || state.pendingModelKey));
    const sig = stopsSignature(state.stops, state.autoOption, state.persistentOption);
    let rebuilt = false;
    if (!slider || sig !== sliderSig) {
      buildSlider();
      rebuilt = true;
    } else {
      if (modelChanged) {
        slider.cancelInteraction?.();
        lastModelIdentity = nextIdentity;
      }
      if (!state.holdTier) {
        slider.syncExternalState?.({
          index: state.currentIndex,
          isAuto: state.isAuto,
          isPersistent: state.isPersistent,
        });
      }
    }
    slider.updateModelIdentity?.({ key: nextModelKey, label: nextModelName, ambiguous: nextModelAmbiguous });
    slider.updateModelName(nextModelName);
    slider.updateModelInteractive((state.models?.length ?? 0) > 1);
    slider.updateFast(state.fast ?? null);
    if (rebuilt && prevRole) slider.focusRole(prevRole);
    return rebuilt ? null : prevRole;
  }

  function applyView() {
    const active = effectiveView();
    shell.dataset.cesView = active;
    const sliderOn = active === "slider";
    if (!sliderOn) slider?.cancelInteraction?.();
    sliderPane.dataset.cesActive = sliderOn ? "1" : "0";
    listPane.dataset.cesActive = sliderOn ? "0" : "1";
    sliderPane.inert = !sliderOn;
    listPane.inert = sliderOn;
    sliderPane.setAttribute("aria-hidden", String(!sliderOn));
    listPane.setAttribute("aria-hidden", String(sliderOn));
    syncSliderVisibility();
  }

  function activePane() {
    return effectiveView() === "slider" ? sliderPane : listPane;
  }

  function cancelHeightAnimation() {
    clearTimeout(heightTimer);
    heightTimer = null;
    delete shell.dataset.cesAnimating;
    shell.style.height = "";
  }

  /** Animate the shell height between views (skips when reduced motion). */
  function animateHeight(fromHeight) {
    clearTimeout(heightTimer);
    const to = activePane().offsetHeight;
    if (reducedMotion(settings) || !fromHeight || !to || fromHeight === to) {
      shell.style.height = "";
      return;
    }
    shell.style.height = `${fromHeight}px`;
    void shell.offsetHeight; // commit start height
    shell.dataset.cesAnimating = "1";
    shell.style.height = `${to}px`;
    heightTimer = setTimeout(() => {
      if (destroyed) return;
      cancelHeightAnimation();
      opts.onLayout?.();
    }, 340);
  }

  function relayout() {
    opts.onLayout?.();
  }

  function focusActive(keyboard = false) {
    if (destroyed) return;
    if (effectiveView() === "slider") {
      slider?.focus();
      return;
    }
    if (!list.focusInitial(keyboard)) shell.focus?.({ preventScroll: true });
  }

  function setView(next, { focus = false, keyboard = false } = {}) {
    if (destroyed) return;
    const before = effectiveView();
    view = next;
    if (next === "slider") list.clearSearch();
    const from = shell.offsetHeight;
    applyView();
    if (effectiveView() !== before) {
      if (effectiveView() === "list") list.revealChecked();
      animateHeight(from);
    }
    relayout();
    if (focus) focusActive(keyboard);
  }

  function activeFocusables() {
    if (effectiveView() === "list") return list.focusables();
    return slider?.focusables() ?? [];
  }

  function onKeyDown(e) {
    // IME candidate confirmation must never select, navigate or close.
    if (isComposing(e)) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (e.key === "Escape") {
      // Cancel active slider drag/hold/merge regardless of where focus sits inside the card (P1-02).
      if (effectiveView() === "slider" && slider?.isInteracting?.()) {
        e.preventDefault();
        e.stopPropagation();
        slider.cancelInteraction();
        return;
      }
      // The slider track handles its own Escape (cancel drag or close).
      if (target?.classList.contains("ces-track")) return;
      e.preventDefault();
      e.stopPropagation();
      opts.onClose?.();
      return;
    }
    if (e.key === "Tab") {
      const items = activeFocusables();
      if (items.length) {
        const i = target ? items.indexOf(target) : -1;
        const next = e.shiftKey
          ? (i <= 0 ? items.length - 1 : i - 1)
          : (i === -1 || i >= items.length - 1 ? 0 : i + 1);
        items[next]?.focus({ preventScroll: false });
      }
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if ((e.key === "ArrowDown" || e.key === "ArrowUp") && effectiveView() === "list") {
      const stops = list.arrowStops();
      if (stops.length) {
        const i = target ? stops.indexOf(target) : -1;
        const d = e.key === "ArrowDown" ? 1 : -1;
        const next = i === -1 ? (d > 0 ? 0 : stops.length - 1) : (i + d + stops.length) % stops.length;
        stops[next]?.focus({ preventScroll: false });
        stops[next]?.scrollIntoView?.({ block: "nearest" });
        e.preventDefault();
      }
      e.stopPropagation();
    }
  }

  function onSliderClose(e) {
    e.stopPropagation();
    opts.onClose?.();
  }

  shell.tabIndex = -1;
  shell.addEventListener("keydown", onKeyDown);
  shell.addEventListener("ces:close", onSliderClose);

  return {
    el: shell,
    update(next) {
      if (destroyed) return;
      const before = state ? effectiveView() : null;
      const from = shell.offsetHeight;
      state = {
        stops: [], autoOption: null, persistentOption: null,
        currentIndex: -1, isAuto: false, isPersistent: false, modelName: "",
        models: [], fast: null, refresh: null, notices: [], disabled: false, pendingModelKey: null,
        ...next,
      };
      const lostSliderFocus = syncSlider();
      list.update({
        models: state.models,
        refresh: state.refresh,
        notices: state.notices,
        fast: state.fast,
        disabled: state.disabled,
        pendingModelKey: state.pendingModelKey,
        canGoBack: sliderAvailable(),
      });
      applyView();
      if (lostSliderFocus && effectiveView() === "list") focusActive(true);
      if (before && before !== effectiveView()) animateHeight(from);
      relayout();
    },
    /** Reset to the default view (slider when available). */
    reset() {
      slider?.cancelInteraction?.();
      view = "slider";
      list.clearSearch();
      list.resetScroll();
      cancelHeightAnimation();
      applyView();
    },
    cancelInteraction() {
      return slider?.cancelInteraction?.() ?? false;
    },
    isInteracting() {
      return slider?.isInteracting?.() ?? false;
    },
    setVisible(v) {
      if (destroyed) return;
      hostVisible = Boolean(v);
      syncSliderVisibility();
    },
    cancelHeightAnimation,
    setView,
    view: effectiveView,
    sliderAvailable,
    focus: focusActive,
    contains: (node) => shell.contains(node),
    updateLocale(next) {
      if (destroyed || !next || next === locale) return;
      locale = next;
      slider?.updateLocale(next);
      list.updateLocale(next);
    },
    updateSettings(next) {
      if (destroyed) return;
      settings = next;
      if (state && sliderAvailable()) {
        const prevRole = slider?.focusedRole?.() ?? null;
        buildSlider();
        syncSlider();
        if (prevRole) slider?.focusRole?.(prevRole);
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      clearTimeout(heightTimer);
      shell.removeEventListener("keydown", onKeyDown);
      shell.removeEventListener("ces:close", onSliderClose);
      destroySlider();
      list.destroy();
      shell.remove();
    },
  };
}
