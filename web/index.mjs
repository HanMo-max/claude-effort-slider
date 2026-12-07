// web/index.mjs — Claude Effort Slider, web entry (1:1 Codex interaction + Claude craft)

import { normalizeTiers, canonicalId, isAutoId } from "../shared/tiers.mjs";
import { normalizeSettings, applySettingAttrs, resolveEffectiveLocale } from "../shared/settings.mjs";
import { mountSlider } from "../shared/slider-core.mjs";

// ── Locale detection (respects explicit user language preference first) ───────

function resolveHostLocale(apiLocale, trigger) {
  if (apiLocale) return apiLocale.startsWith("zh") ? "zh-CN" : "en";
  const aria = trigger?.getAttribute("aria-label") ?? "";
  if (aria.startsWith("选择模型")) return "zh-CN";
  if (aria.startsWith("Select model")) return "en";
  const docLang = document.documentElement?.lang || globalThis.navigator?.language || "en";
  return /^zh/i.test(docLang) ? "zh-CN" : "en";
}

function resolveWebLocale(settings, apiLocale, trigger) {
  return resolveEffectiveLocale(settings, resolveHostLocale(apiLocale, trigger));
}

// ── DOM helpers ───────────────────────────────────────────────────────────────

function isWebModelButton(btn) {
  if (!btn || btn.tagName !== "BUTTON") return false;
  if (btn.getAttribute("aria-haspopup") !== "menu") return false;
  const aria = btn.getAttribute("aria-label") ?? "";
  if (/^(?:Select model(?:$|, current )|选择模型(?:$|，当前 ))/.test(aria)) return true;
  const controls = btn.getAttribute("aria-controls") ?? "";
  return controls.endsWith("-menu") && !/(?:Role|Harness|角色)/i.test(aria);
}

function findThinkingMenu(portal) {
  if (!portal) return null;
  const menus = Array.from(portal.querySelectorAll('[role="menu"]'));
  for (let i = menus.length - 1; i >= 0; i--) {
    const lbl = (menus[i].getAttribute("aria-label") || "").toLowerCase();
    if (lbl.includes("think") || lbl.includes("思考") ||
        lbl.includes("reasoning") || lbl.includes("推理")) return menus[i];
  }
  return menus[menus.length - 1] ?? null;
}

function extractTierOptions(thinkingMenu) {
  if (!thinkingMenu) return [];
  return Array.from(
    thinkingMenu.querySelectorAll('button[role="menuitemradio"]'),
  ).map((btn) => {
    const inner = btn.querySelector("span > span");
    const nativeLabel = (inner?.textContent ?? btn.textContent).trim();
    const rawId = (btn.dataset.effort ?? btn.dataset.value ?? "").trim();
    const id = canonicalId(nativeLabel, rawId);
    return {
      id,
      nativeLabel,
      nativeBtn: btn,
      disabled: btn.disabled || btn.getAttribute("aria-disabled") === "true",
      checked: btn.getAttribute("aria-checked") === "true",
    };
  });
}

function findModelOpener(thinkingMenu) {
  if (!thinkingMenu) return null;
  return thinkingMenu.querySelector('button[role="menuitem"][aria-expanded]')
    ?? thinkingMenu.querySelector('button[role="menuitem"]');
}

function findThinkingHeading(thinkingMenu) {
  if (!thinkingMenu) return null;
  const hEl = thinkingMenu.querySelector('[role="heading"]');
  if (hEl) return hEl;
  const lbl = thinkingMenu.getAttribute("aria-label");
  if (lbl) {
    for (const child of thinkingMenu.children) {
      if (child.textContent.trim() === lbl) return child;
    }
  }
  return null;
}

function findModelWrap(opener) {
  if (!opener) return null;
  const el = opener.parentElement;
  if (!el || el.getAttribute("role") === "menu") return null;
  return el !== opener ? el : null;
}

const TRIGGER_QUERY =
  '[data-composer-card] button[aria-haspopup="menu"][aria-expanded][title], button[aria-haspopup="menu"][aria-controls$="-menu"]';

function findAllModelTriggers() {
  return Array.from(document.querySelectorAll(TRIGGER_QUERY)).filter(isWebModelButton);
}

function findTriggerForPortal(portal) {
  if (portal?.id) {
    const escaped = typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(portal.id)
      : portal.id.replace(/["\\]/g, "\\$&");
    const exact = document.querySelector(`button[aria-controls="${escaped}"]`);
    if (exact && isWebModelButton(exact)) return exact;
  }
  return findAllModelTriggers()[0] ?? null;
}

function modelNameFromTrigger(trigger, opener) {
  const openerName = opener?.firstElementChild?.textContent?.trim();
  if (openerName) return openerName;
  if (!trigger) return "";
  const lbl = trigger.getAttribute("aria-label") ?? "";
  const m = lbl.match(/current\s+([^(,，]+)/i)
    ?? lbl.match(/当前\s*([^（,，(]+)/);
  if (m) return m[1].trim();
  const title = trigger.getAttribute("title") ?? "";
  return title.split(" · ")[0].trim();
}

function maybePortal(el) {
  if (!el || el.nodeType !== 1) return false;
  const menus = el.querySelectorAll?.('[role="menu"]') ?? [];
  if (menus.length === 0) return false;
  for (const m of menus) {
    const lbl = (m.getAttribute("aria-label") ?? "").toLowerCase();
    if (lbl.includes("think") || lbl.includes("思考") ||
        lbl.includes("model") || lbl.includes("模型") ||
        lbl.includes("reasoning") || lbl.includes("推理")) return true;
  }
  return false;
}

function sameOptionSnapshot(prev, thinkingMenu, opener, rawOptions) {
  if (!prev) return false;
  if (prev.thinkingMenu !== thinkingMenu || prev.opener !== opener) return false;
  if (prev.options.length !== rawOptions.length) return false;
  for (let i = 0; i < rawOptions.length; i++) {
    const a = prev.options[i];
    const b = rawOptions[i];
    if (
      a.nativeBtn !== b.nativeBtn ||
      a.id !== b.id ||
      a.nativeLabel !== b.nativeLabel ||
      a.disabled !== b.disabled
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Keep the CodexHost Web reasoning menu open after clicking a native radio option.
 *
 * Host behavior (deepseek-ai__dsh-client-ui-model-selection/client.js):
 *   Clicking a tier focuses `trigger` and awaits the RPC; when the RPC resolves ok,
 *   the host auto-closes the menu IF `document.activeElement` is still inside the
 *   trigger wrapper or portal. By briefly holding focus on a detached-region span
 *   (stopping the single focusout bubble so onBlur doesn't close the menu), the menu
 *   stays open while applying the tier, then hands focus cleanly back once `aria-busy`
 *   clears. Clicking outside or pressing Escape continues to close normally.
 */
function holdWebTierFocus(trigger, portal, onSettled, api, settings) {
  const isOpen = () =>
    Boolean(trigger?.isConnected && portal?.isConnected &&
      trigger.getAttribute("aria-expanded") === "true" &&
      (!portal.id || trigger.getAttribute("aria-controls") === portal.id));

  if (api.signal.aborted || !isOpen() || document.activeElement !== trigger) return null;

  const holderMount = api.dom.mount(document.body, "append");
  if (!holderMount?.container) return null;

  const pending = document.createElement("span");
  pending.tabIndex = -1;
  pending.className = "ces-focus-hold";
  pending.setAttribute("role", "status");
  pending.setAttribute("aria-label",
    resolveWebLocale(settings, api.locale, trigger) === "zh-CN" ? "正在切换思考强度" : "Applying reasoning effort");
  holderMount.container.append(pending);

  const stopFocusOut = (ev) => {
    if (ev.relatedTarget === pending) ev.stopPropagation();
  };
  trigger.addEventListener("focusout", stopFocusOut);
  try {
    pending.focus({ preventScroll: true });
  } finally {
    trigger.removeEventListener("focusout", stopFocusOut);
  }

  if (document.activeElement !== pending || !isOpen()) {
    holderMount.dispose?.();
    return null;
  }

  let done = false;
  let settleFrame = null;
  let fallbackTimer = null;

  function release() {
    if (done) return;
    done = true;
    obs.disconnect();
    if (settleFrame !== null) cancelAnimationFrame(settleFrame);
    clearTimeout(fallbackTimer);
    pending.removeEventListener("keydown", onPendingKey);
    pending.removeEventListener("blur", onPendingBlur);
    document.removeEventListener("pointerdown", onOutsidePointer, true);
    window.removeEventListener("blur", release);
    api.signal.removeEventListener("abort", release);
    holderMount.dispose?.();
  }

  function maybeSettle() {
    if (done) return;
    if (!isOpen()) { release(); return; }
    const busy = trigger.getAttribute("aria-busy") === "true"
      || portal.getAttribute("aria-busy") === "true";
    if (busy || settleFrame !== null) return;
    settleFrame = requestAnimationFrame(() => {
      settleFrame = null;
      if (done || !isOpen() || document.activeElement !== pending) {
        release();
        return;
      }
      if (trigger.getAttribute("aria-busy") === "true" || portal.getAttribute("aria-busy") === "true") {
        return;
      }
      onSettled?.();
      release();
    });
  }

  function onPendingKey(ev) {
    if (ev.key !== "Escape" && ev.key !== "Tab") return;
    if (ev.key === "Escape") ev.preventDefault();
    if (isOpen()) trigger.click();
    trigger.focus?.({ preventScroll: true });
    release();
  }

  function onPendingBlur(ev) {
    const dest = ev.relatedTarget;
    if (dest instanceof Node && dest !== trigger && !portal.contains(dest) && isOpen()) {
      trigger.click();
    }
    release();
  }

  function onOutsidePointer(ev) {
    if (ev.target instanceof Node && !portal.contains(ev.target) && !trigger.contains(ev.target)) {
      if (isOpen()) trigger.click();
      release();
    }
  }

  const obs = new MutationObserver(maybeSettle);
  obs.observe(trigger, { attributes: true, attributeFilter: ["aria-busy", "aria-expanded", "aria-controls"] });
  obs.observe(portal, { attributes: true, attributeFilter: ["aria-busy"] });

  pending.addEventListener("keydown", onPendingKey);
  pending.addEventListener("blur", onPendingBlur);
  document.addEventListener("pointerdown", onOutsidePointer, true);
  window.addEventListener("blur", release);
  api.signal.addEventListener("abort", release, { once: true });

  // Safety valve in case host clears busy synchronously before observer fires
  fallbackTimer = setTimeout(maybeSettle, 120);
  maybeSettle();

  return release;
}

// ── Main activate ─────────────────────────────────────────────────────────────

export async function activate(api) {
  let settings = normalizeSettings(await api.storage.get());
  if (api.signal.aborted) return;

  // ── Trigger badge tracking (strictly model buttons only) ──────────────────
  const markedTriggers = new Map(); // trigger el -> active mark key

  function applyTriggerBadge(trigger) {
    if (!trigger || !isWebModelButton(trigger) || api.signal.aborted) return;
    const prev = markedTriggers.get(trigger);
    const next = settings.badgeStyle === "dot" ? "trigger-dot" : "trigger-minimal";
    if (prev === next) return;
    if (prev) api.dom.unmark(trigger, prev);
    api.dom.mark(trigger, next);
    markedTriggers.set(trigger, next);
  }

  function syncAllTriggerBadges() {
    if (api.signal.aborted) return;
    const live = new Set(findAllModelTriggers());
    for (const [el, key] of markedTriggers) {
      if (!el.isConnected || !live.has(el)) {
        api.dom.unmark(el, key);
        markedTriggers.delete(el);
      }
    }
    for (const trigger of live) {
      applyTriggerBadge(trigger);
    }
  }

  syncAllTriggerBadges();

  const portalControllers = new Map();

  const stopSettings = api.storage.onChange((next) => {
    settings = normalizeSettings(next);
    for (const ctrl of portalControllers.values()) {
      ctrl.syncSettings();
    }
    syncAllTriggerBadges();
  });

  const stopSession = typeof api.session?.onChange === "function"
    ? api.session.onChange(() => {
        requestAnimationFrame(() => syncAllTriggerBadges());
      })
    : null;

  let badgeFrame = null;
  function scheduleBadgeSync() {
    if (badgeFrame !== null || api.signal.aborted) return;
    badgeFrame = requestAnimationFrame(() => {
      badgeFrame = null;
      syncAllTriggerBadges();
    });
  }

  // ── Portal lifecycle controller ───────────────────────────────────────────
  function attachPortal(portal) {
    if (portalControllers.has(portal) || !portal.isConnected || api.signal.aborted) return;

    const htmlEl = document.documentElement;
    let disposed = false;
    let mounted = null;
    let host = null;
    let slider = null;
    let marks = [];
    let snapshot = null;
    let lastModelName = "";
    let observedTrigger = null;
    let releaseFocusHold = null;

    function syncClaudeStyleAttrs() {
      if (!host) return;
      host.dataset.cesFrosted =
        htmlEl.hasAttribute("data-cx-ext-claude-style-frosted-menus") ? "1" : "0";
      if (htmlEl.hasAttribute("data-cx-ext-claude-style-corner-sharp")) {
        host.dataset.cesCorner = "sharp";
      } else if (htmlEl.hasAttribute("data-cx-ext-claude-style-corner-soft")) {
        host.dataset.cesCorner = "soft";
      } else {
        delete host.dataset.cesCorner;
      }
      host.dataset.cesHighContrast =
        htmlEl.hasAttribute("data-cx-ext-claude-style-high-contrast") ? "1" : "0";
      if (htmlEl.hasAttribute("data-cx-ext-claude-style-reduced-motion")) {
        host.dataset.cesMotion = "0";
      } else {
        host.dataset.cesMotion = settings.motionEnabled ? "1" : "0";
      }
    }

    function syncSettings() {
      if (!host) return;
      applySettingAttrs(host, settings);
      syncClaudeStyleAttrs();
      slider?.updateLocale(resolveWebLocale(settings, api.locale, findTriggerForPortal(portal)));
    }

    function unmountSlider() {
      releaseFocusHold?.();
      releaseFocusHold = null;
      if (slider) {
        slider.destroy();
        slider = null;
      }
      if (marks.length) {
        if (!api.signal.aborted) {
          for (const { el, key } of marks) api.dom.unmark(el, key);
        }
        marks = [];
      }
      if (mounted) {
        mounted.dispose?.();
        mounted = null;
      }
      host = null;
      snapshot = null;
      lastModelName = "";
    }

    function isOwnMutation(records) {
      if (!mounted?.container || !records?.length) return false;
      for (const rec of records) {
        const target = rec.target;
        if (!(target instanceof Node) || !mounted.container.contains(target)) {
          return false;
        }
      }
      return true;
    }

    function watchTrigger(trigger) {
      if (trigger === observedTrigger) return;
      triggerObserver.disconnect();
      observedTrigger = trigger ?? null;
      if (observedTrigger) {
        triggerObserver.observe(observedTrigger, {
          attributes: true,
          attributeFilter: ["aria-busy", "aria-label", "title", "aria-expanded"],
        });
      }
    }

    function sync(records) {
      if (disposed || api.signal.aborted || !portal.isConnected) return;
      if (records && isOwnMutation(records)) return;

      const trigger = findTriggerForPortal(portal);
      watchTrigger(trigger);
      if (trigger) applyTriggerBadge(trigger);

      const busy = portal.getAttribute("aria-busy") === "true"
        || trigger?.getAttribute("aria-busy") === "true";
      if (busy) return;

      const thinkingMenu = findThinkingMenu(portal);
      const rawOptions = extractTierOptions(thinkingMenu);

      if (!thinkingMenu || rawOptions.length === 0) {
        if (slider || marks.length || mounted) {
          unmountSlider();
          requestAnimationFrame(() => {
            if (!disposed && portal.isConnected) portal.dispatchEvent(new Event("scroll"));
          });
        }
        return;
      }

      const checkedOption = rawOptions.find((o) => o.checked);
      const tiers = normalizeTiers(
        rawOptions.map((o) => ({
          id: o.id,
          nativeLabel: o.nativeLabel,
          disabled: o.disabled,
          nativeBtn: o.nativeBtn,
        })),
        checkedOption?.id ?? null,
      );

      if (tiers.stops.length === 0) {
        unmountSlider();
        return;
      }

      const opener = findModelOpener(thinkingMenu);
      const modelName = modelNameFromTrigger(trigger, opener);

      if (slider && sameOptionSnapshot(snapshot, thinkingMenu, opener, rawOptions)) {
        if (modelName !== lastModelName) {
          lastModelName = modelName;
          slider.updateModelName(modelName);
        }
        if (checkedOption) {
          if (isAutoId(checkedOption.id)) {
            slider.updateAuto(true);
          } else {
            const idx = snapshot.tiers.stops.findIndex((s) => s.id === checkedOption.id);
            if (idx >= 0) slider.updateIndex(idx);
          }
        }
        return;
      }

      unmountSlider();

      const heading = findThinkingHeading(thinkingMenu);
      const modelWrap = findModelWrap(opener);

      const nextMarks = [];
      const markEl = (el, key) => {
        if (!el) return;
        api.dom.mark(el, key);
        nextMarks.push({ el, key });
      };
      if (heading) markEl(heading, "hidden");
      for (const o of rawOptions) markEl(o.nativeBtn, "hidden");
      if (modelWrap) markEl(modelWrap, "hidden");
      markEl(thinkingMenu, "card");

      const nextMounted = api.dom.mount(thinkingMenu, "append");
      if (!nextMounted?.container) {
        for (const { el, key } of nextMarks) api.dom.unmark(el, key);
        return;
      }

      marks = nextMarks;
      mounted = nextMounted;
      host = document.createElement("div");
      host.className = "ces-host";
      syncSettings();
      mounted.container.append(host);

      snapshot = { thinkingMenu, opener, options: rawOptions, tiers };
      lastModelName = modelName;

      const locale = resolveWebLocale(settings, api.locale, trigger);

      slider = mountSlider(host, {
        stops: tiers.stops,
        autoOption: tiers.autoOption,
        currentIndex: tiers.currentIndex,
        isAuto: tiers.isAuto,
        settings,
        locale,
        modelName,
        signal: api.signal,
        onModelClick() {
          const freshMenu = findThinkingMenu(portal);
          const freshOpener = findModelOpener(freshMenu);
          freshOpener?.click();
        },
        onSelect(stop) {
          const freshTrigger = findTriggerForPortal(portal);
          const isBusy = freshTrigger?.getAttribute("aria-busy") === "true"
            || portal.getAttribute("aria-busy") === "true";
          if (isBusy) return false;
          const freshMenu = findThinkingMenu(portal);
          const freshOptions = extractTierOptions(freshMenu);
          const freshStop = freshOptions.find(
            (o) => o.id === stop.id && !o.disabled && o.nativeBtn?.isConnected,
          );
          if (!freshStop) return false;
          freshStop.nativeBtn.click();
          // Keep the popover open while host applies the tier so user can keep fine-tuning
          releaseFocusHold?.();
          releaseFocusHold = holdWebTierFocus(
            freshTrigger,
            portal,
            () => { slider?.focus(); },
            api,
            settings,
          );
          requestAnimationFrame(() => {
            if (!disposed && portal.isConnected) portal.dispatchEvent(new Event("scroll"));
          });
          return true;
        },
      });

      host.addEventListener("ces:close", () => {
        findTriggerForPortal(portal)?.click();
      });

      requestAnimationFrame(() => {
        if (!disposed && portal.isConnected) portal.dispatchEvent(new Event("scroll"));
      });
    }

    const htmlObserver = new MutationObserver(() => syncClaudeStyleAttrs());
    htmlObserver.observe(htmlEl, {
      attributes: true,
      attributeFilter: [
        "data-cx-ext-claude-style-frosted-menus",
        "data-cx-ext-claude-style-corner-sharp",
        "data-cx-ext-claude-style-corner-soft",
        "data-cx-ext-claude-style-high-contrast",
        "data-cx-ext-claude-style-reduced-motion",
      ],
    });

    const triggerObserver = new MutationObserver(() => sync());
    const portalObserver = new MutationObserver((records) => sync(records));
    portalObserver.observe(portal, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-checked", "aria-busy", "aria-expanded", "disabled", "aria-disabled"],
    });

    function dispose() {
      if (disposed) return;
      disposed = true;
      htmlObserver.disconnect();
      triggerObserver.disconnect();
      portalObserver.disconnect();
      observedTrigger = null;
      unmountSlider();
      portalControllers.delete(portal);
    }

    const controller = { sync, syncSettings, dispose };
    portalControllers.set(portal, controller);
    sync();
  }

  let dockEl = null;
  let dockObserver = null;
  function ensureDockObserver() {
    if (api.signal.aborted) return;
    const found = document.querySelector('[data-cx-region="composer-dock"], [data-composer-card]');
    if (!found || found === dockEl) return;
    dockObserver?.disconnect();
    dockEl = found;
    dockObserver = new MutationObserver((mutations) => {
      for (const mut of mutations) {
        for (const node of mut.addedNodes) {
          if (
            node.nodeType === 1 &&
            (node.matches?.(TRIGGER_QUERY) || node.querySelector?.(TRIGGER_QUERY))
          ) {
            scheduleBadgeSync();
            return;
          }
        }
      }
    });
    dockObserver.observe(dockEl, { childList: true, subtree: true });
  }
  ensureDockObserver();

  const bodyObserver = new MutationObserver((mutations) => {
    let mayHaveNewTrigger = false;
    for (const mut of mutations) {
      if (mut.target === document.body) {
        for (const node of mut.addedNodes) {
          if (maybePortal(node)) attachPortal(node);
          else if (node.nodeType === 1) mayHaveNewTrigger = true;
        }
        for (const node of mut.removedNodes) {
          portalControllers.get(node)?.dispose();
        }
      }
    }
    if (mayHaveNewTrigger) {
      ensureDockObserver();
      scheduleBadgeSync();
    }
  });

  bodyObserver.observe(document.body, { childList: true });

  for (const child of document.body.children) {
    if (maybePortal(child)) attachPortal(child);
  }

  function stopAll() {
    bodyObserver.disconnect();
    dockObserver?.disconnect();
    if (badgeFrame !== null) {
      cancelAnimationFrame(badgeFrame);
      badgeFrame = null;
    }
    stopSettings?.();
    stopSession?.();
    for (const ctrl of Array.from(portalControllers.values())) {
      ctrl.dispose();
    }
    portalControllers.clear();
    if (!api.signal.aborted) {
      for (const [el, key] of markedTriggers) {
        api.dom.unmark(el, key);
      }
    }
    markedTriggers.clear();
  }

  api.track?.(stopAll);
  api.signal.addEventListener("abort", stopAll, { once: true });
  return stopAll;
}
