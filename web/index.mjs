// web/index.mjs — Claude Effort Slider, web entry
//
// One popover, two views: the effort slider (default) and the model list. The
// host's own model control stays the source of truth: its official menu is
// opened invisibly for a moment to read state or click an option, so
// selection, favorites, refresh and errors are still handled by CodexHost.

import { normalizeTiers, canonicalId, orderStops, isExtremeId, isPersistentId, isPersistentWord } from "../shared/tiers.mjs";
import { normalizeSettings, applySettingAttrs, resolveEffectiveLocale } from "../shared/settings.mjs";
import { mountPickerView } from "../shared/picker-view.mjs";
import { icon } from "../shared/icons.mjs";

const UI_TIMEOUT_MS = 2000;
const SETTLE_TIMEOUT_MS = 60000;
const POPOVER_WIDTH = 288;
const EDGE_PADDING = 8;
const SIDE_OFFSET = 6;

// ── Host CSS-module helpers ─────────────────────────────────────────────────
// Vite has emitted both `_68lQha_trigger` and `_trigger_e4zr7_10`. Match the
// stable local name as a complete segment, never a hash position or line number.

function hasLocal(el, local) {
  if (!el?.classList) return false;
  for (const name of el.classList) {
    if (name.includes("_") && name.split("_").includes(local)) return true;
  }
  return false;
}

function findLocal(scope, local) {
  if (!scope) return null;
  for (const el of scope.querySelectorAll(`[class*="_${local}"]`)) {
    if (hasLocal(el, local)) return el;
  }
  return null;
}

function childLocal(parent, local) {
  if (!parent) return null;
  for (const child of parent.children) if (hasLocal(child, local)) return child;
  return null;
}

const text = (el) => el?.textContent?.trim() ?? "";

function isSpeedMenuButton(el) {
  if (!el || el.tagName !== "BUTTON" || el.getAttribute("aria-haspopup") !== "menu") return false;
  if (hasLocal(el, "speed")) return true;
  const aria = el.getAttribute("aria-label") ?? "";
  return aria === "响应速度" || aria === "Response speed";
}

function findFastControl(scope) {
  if (!scope) return null;
  const pressed = scope.querySelector('button[aria-label="Fast"][aria-pressed]');
  if (pressed) return pressed;
  for (const btn of scope.querySelectorAll('button[aria-haspopup="menu"]')) {
    if (isSpeedMenuButton(btn)) return btn;
  }
  return null;
}

function readFastState(btn) {
  if (!btn) return null;
  if (btn.hasAttribute("aria-pressed")) {
    const enabled = btn.getAttribute("aria-pressed") === "true";
    return {
      enabled,
      mode: enabled ? "fast" : "standard",
      hasUltrafast: false,
      disabled: btn.disabled,
    };
  }
  if (isSpeedMenuButton(btn)) {
    const label = text(btn).toLowerCase();
    const mode = label.includes("ultrafast")
      ? "ultrafast"
      : (btn.hasAttribute("data-enabled") || label === "fast" ? "fast" : "standard");
    return {
      enabled: mode !== "standard",
      mode,
      hasUltrafast: true,
      disabled: btn.disabled,
    };
  }
  return null;
}

function isSpeedMenu(el) {
  if (!el || el.getAttribute("role") !== "menu" || !el.hasAttribute("data-menu-material")) return false;
  const items = el.querySelectorAll('button[role="menuitem"], [role="menuitem"]');
  if (items.length < 2) return false;
  for (const it of items) {
    const s = text(it).toLowerCase();
    if (s === "fast" || s.includes("ultrafast")) return true;
  }
  return false;
}

function findSpeedMenu() {
  const children = document.body.children;
  for (let i = children.length - 1; i >= 0; i--) {
    const el = children[i];
    if (isSpeedMenu(el)) return el;
  }
  return null;
}

function isModelTrigger(el) {
  if (!el || el.tagName !== "BUTTON" || el.getAttribute("aria-haspopup") !== "menu") return false;
  const aria = el.getAttribute("aria-label") ?? "";
  if (/^(?:Select model(?:$|, current )|选择模型(?:$|，当前 ))/.test(aria)) return true;
  // Other composer controls (for example Permission) also use trigger/triggerLabel.
  // The structural fallback must retain the model component's root and composer scope.
  return Boolean(
    el.closest("[data-composer-card], [data-composer-dock], [data-composer-input]")
    && hasLocal(el.parentElement, "root")
    && hasLocal(el, "trigger")
    && childLocal(el, "triggerLabel")
  );
}

function findModelRoots(scope) {
  const roots = new Set();
  const candidates = [...(scope.querySelectorAll?.('button[aria-haspopup="menu"]') ?? [])];
  if (scope.matches?.('button[aria-haspopup="menu"]')) candidates.push(scope);
  for (const btn of candidates) {
    if (isModelTrigger(btn) && btn.parentElement) roots.add(btn.parentElement);
  }
  return [...roots];
}

function findAllLocal(scope, local) {
  if (!scope) return [];
  return [...scope.querySelectorAll(`[class*="_${local}"]`)].filter((el) => hasLocal(el, local));
}

/** Resolve with read()'s first truthy value, null on timeout, or null as soon as `signal` aborts. */
function waitFor(read, timeout, signal) {
  if (signal?.aborted) return Promise.resolve(null);
  const now = read();
  if (now) return Promise.resolve(now);
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      observer.disconnect();
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(value);
    };
    const onAbort = () => finish(null);
    const observer = new MutationObserver(() => {
      const value = read();
      if (value) finish(value);
    });
    const timer = setTimeout(() => finish(null), timeout);
    signal?.addEventListener("abort", onAbort, { once: true });
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}

async function untilDone(active, timeout, signal) {
  await waitFor(active, UI_TIMEOUT_MS, signal);
  await waitFor(() => !active(), timeout, signal);
}

class DisposedError extends Error {
  constructor() {
    super("claude-effort-slider: control disposed");
    this.name = "DisposedError";
  }
}

class StaleSessionError extends Error {
  constructor() {
    super("claude-effort-slider: session changed");
    this.name = "StaleSessionError";
  }
}

/** Read the host's per-menu CSS anchor token shared by a translucent menu and its backing. */
function menuAnchorOf(node) {
  if (!node || node.nodeType !== 1) return "";
  const direct = node.style?.getPropertyValue?.("--dsh-menu-anchor")?.trim();
  if (direct) return direct;
  const surface = node.querySelector?.("[data-menu-material]");
  return surface?.style?.getPropertyValue?.("--dsh-menu-anchor")?.trim() || "";
}

/** Match only the [data-menu-backing] whose --dsh-menu-anchor matches the owned menu. */
function findAnchoredBacking(menu, candidates, existingSet) {
  const anchor = menuAnchorOf(menu);
  if (!anchor) return null;
  const isMatch = (n) =>
    n?.nodeType === 1
    && !existingSet.has(n)
    && n.matches?.("[data-menu-backing]")
    && n.style?.getPropertyValue?.("--dsh-menu-anchor")?.trim() === anchor;
  if (candidates) {
    const found = candidates.find(isMatch);
    if (found) return found;
  }
  for (const child of document.body.children) {
    if (isMatch(child)) return child;
  }
  return null;
}

/** Combine two AbortSignals into a fresh controller without relying on AbortSignal.any. */
function linkSignals(a, b) {
  const ctrl = new AbortController();
  const abort = () => ctrl.abort();
  if (a?.aborted || b?.aborted) {
    ctrl.abort();
    return { signal: ctrl.signal, cleanup() {} };
  }
  a?.addEventListener("abort", abort, { once: true });
  b?.addEventListener("abort", abort, { once: true });
  return {
    signal: ctrl.signal,
    cleanup() {
      a?.removeEventListener("abort", abort);
      b?.removeEventListener("abort", abort);
    },
  };
}

function thinkingButtons(menu) {
  const scope = findLocal(menu, "thinkingOptions") ?? menu?.querySelector('[role="menu"]');
  return scope ? [...scope.querySelectorAll('button[role="menuitemradio"]')] : [];
}

function thinkingLabel(btn) {
  return text(findLocal(btn, "modelName")) || text(btn.querySelector("span > span")) || text(btn);
}

function thinkingRawId(btn) {
  return (btn.dataset.effort ?? btn.dataset.value ?? "").trim();
}

/**
 * Read the host model rows. The host DOM exposes only the display name per row
 * (no provider/model id), so rows that share a name across providers cannot be
 * told apart reliably once the list reorders. Those rows are flagged
 * `ambiguous` and are never clicked by position; the picker hands them to the
 * host's own menu instead.
 */
function modelRows(panel) {
  const raw = [];
  for (const row of findAllLocal(panel, "modelRow")) {
    const item = row.querySelector('button[role="menuitemradio"]');
    if (!item) continue;
    const stableId = (item.dataset.modelRef ?? item.dataset.modelId ?? item.dataset.value ?? "").trim();
    const label = item.title || text(findLocal(item, "modelName")) || text(item);
    raw.push({ row, item, label, stableId });
  }
  const counts = new Map();
  for (const r of raw) counts.set(r.label, (counts.get(r.label) ?? 0) + 1);
  const seen = new Map();
  return raw.map(({ row, item, label, stableId }) => {
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    const duplicated = counts.get(label) > 1;
    return {
      key: stableId ? `id:${stableId}` : (duplicated ? `${label}#${n}` : label),
      label,
      item,
      ambiguous: duplicated && !stableId,
      favorite: row.querySelector("button[aria-pressed]"),
    };
  });
}

/** Host load errors / per-provider warnings with their retry buttons. */
function readNotices(menu) {
  const scope = findLocal(menu, "modelPanel") ?? menu;
  const seen = new Set();
  const out = [];
  for (const local of ["error", "warning"]) {
    for (const node of findAllLocal(scope, local)) {
      const retry = findLocal(node, "retry");
      const message = text(node.querySelector("span")) || text(node).replace(text(retry), "").trim();
      const sig = `${local}|${message}|${text(retry)}`;
      if (!message || seen.has(sig)) continue;
      seen.add(sig);
      out.push({
        key: sig,
        kind: local,
        message,
        retryLabel: retry ? text(retry) : "",
        retryDisabled: retry ? retry.disabled : true,
      });
    }
  }
  return out;
}

function findNoticeRetry(menu, key) {
  const scope = findLocal(menu, "modelPanel") ?? menu;
  for (const local of ["error", "warning"]) {
    for (const node of findAllLocal(scope, local)) {
      const retry = findLocal(node, "retry");
      const message = text(node.querySelector("span")) || text(node).replace(text(retry), "").trim();
      if (`${local}|${message}|${text(retry)}` === key) return retry;
    }
  }
  return null;
}

// ── Locale ──────────────────────────────────────────────────────────────────

function resolveHostLocale(apiLocale, trigger) {
  if (apiLocale) return apiLocale.startsWith("zh") ? "zh-CN" : "en";
  const aria = trigger?.getAttribute("aria-label") ?? "";
  if (aria.startsWith("选择模型")) return "zh-CN";
  if (aria.startsWith("Select model")) return "en";
  const docLang = document.documentElement?.lang || globalThis.navigator?.language || "en";
  return /^zh/i.test(docLang) ? "zh-CN" : "en";
}

function modelNameFromTriggerAria(trigger) {
  const lbl = trigger?.getAttribute("aria-label") ?? "";
  const m = lbl.match(/current\s+([^(,，]+)/i) ?? lbl.match(/当前\s*([^（,，(]+)/);
  if (m) return m[1].trim();
  return (trigger?.getAttribute("title") ?? "").split(" · ")[0].trim();
}

// ── Popover placement (prefer above trigger, flip below if cramped, never clip viewport)

function placement(triggerRect, popoverWidth) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.max(EDGE_PADDING, Math.min(popoverWidth || POPOVER_WIDTH, vw - EDGE_PADDING * 2));
  const center = triggerRect.left + triggerRect.width / 2;
  const left = Math.min(
    Math.max(center - width / 2, EDGE_PADDING),
    Math.max(EDGE_PADDING, vw - EDGE_PADDING - width),
  );
  const spaceAbove = Math.max(0, triggerRect.top - SIDE_OFFSET - EDGE_PADDING);
  const spaceBelow = Math.max(0, vh - triggerRect.bottom - SIDE_OFFSET - EDGE_PADDING);
  const placeBelow = spaceAbove < 180 && spaceBelow > spaceAbove;
  const maxViewportHeight = Math.max(0, vh - EDGE_PADDING * 2);
  if (placeBelow) {
    const top = Math.min(Math.max(EDGE_PADDING, triggerRect.bottom + SIDE_OFFSET), vh - EDGE_PADDING);
    const availableHeight = Math.max(0, Math.min(spaceBelow, maxViewportHeight));
    return {
      left,
      top,
      bottom: null,
      availableHeight,
      originX: Math.max(0, Math.min(width, center - left)),
      originY: "0%",
    };
  }
  const bottom = Math.min(Math.max(EDGE_PADDING, vh - triggerRect.top + SIDE_OFFSET), vh - EDGE_PADDING);
  const availableHeight = Math.max(0, Math.min(spaceAbove, maxViewportHeight));
  return {
    left,
    top: null,
    bottom,
    availableHeight,
    originX: Math.max(0, Math.min(width, center - left)),
    originY: "100%",
  };
}
// ── Native model control adapter ────────────────────────────────────────────

let drivingCount = 0;

function createNativeControl(root, api) {
  const trigger = () => {
    for (const child of root.children) if (isModelTrigger(child)) return child;
    return null;
  };
  const labelEl = () => childLocal(trigger(), "triggerLabel");
  const effortEl = () => childLocal(trigger(), "triggerEffort");
  const chevronEl = () => {
    const t = trigger();
    if (!t) return null;
    return childLocal(t, "chevron") ?? t.querySelector(":scope > svg:last-of-type");
  };
  const fastButton = () => findFastControl(root.parentElement);
  const fastHideTarget = () => {
    const btn = fastButton();
    if (!btn) return null;
    const wrap = btn.parentElement;
    if (wrap && wrap !== root.parentElement && wrap.children.length === 1) return wrap;
    return btn;
  };
  const menuElement = () => {
    const id = trigger()?.getAttribute("aria-controls");
    return id ? document.getElementById(id) : null;
  };
  const nativeBusy = () => trigger()?.getAttribute("aria-busy") === "true";

  // Aborted on dispose() or when the extension itself is disabled/unloaded.
  const life = new AbortController();
  const signal = life.signal;
  const onApiAbort = () => life.abort();
  if (api.signal.aborted) life.abort();
  else api.signal.addEventListener("abort", onApiAbort, { once: true });
  const alive = () => !signal.aborted;

  // Session epoch invalidates any in-flight async menu wait/commit across session switches (P1)
  let sessionEpoch = 0;
  let sessionCtrl = new AbortController();
  let activeEpoch = 0;
  let activeSignal = signal;

  /** Throw out of a running task once disposed or the active session switched. */
  const ensureAlive = () => {
    if (signal.aborted) throw new DisposedError();
    if (activeEpoch !== sessionEpoch) throw new StaleSessionError();
  };
  const wait = (read, timeout) => waitFor(read, timeout, activeSignal);
  /** Click a host element only while this control is alive and on the same session. */
  const press = (el) => {
    ensureAlive();
    el.click();
  };

  const emptyIdentity = () => ({ key: "", label: "", ambiguous: false });
  let lists = {
    thinking: [],
    models: [],
    refresh: null,
    notices: [],
    loaded: false,
    modelLabel: "",
    effortText: "",
    modelIdentity: emptyIdentity(),
  };
  let working = 0;
  let driving = false;
  let drivingMenu = null;
  let drivingMenuClosed = false;
  let drivingModelObserver = null;
  const drivenModelNodes = new Set();
  let drivingSpeedMenu = null;
  let drivingSpeedButton = null;
  let drivingSpeedObserver = null;
  let drivingSpeedExisting = null;
  let drivingSpeedClosed = false;
  const drivenSpeedNodes = new Set();
  let handoff = false; // true while we deliberately let a trigger click reach the host
  let handoffVisible = false; // true while a visible host menu is owned by the user
  let selectionFailed = false;
  let queue = Promise.resolve();
  const listeners = new Set();
  const observers = new Set();
  const notify = () => {
    if (!alive()) return;
    for (const fn of listeners) fn();
  };

  function run(task) {
    const startEpoch = sessionEpoch;
    const startSessionSignal = sessionCtrl.signal;
    working += 1;
    selectionFailed = false;
    notify();
    const next = queue
      .then(async () => {
        if (!alive() || sessionEpoch !== startEpoch) return false;
        const linked = linkSignals(signal, startSessionSignal);
        activeEpoch = startEpoch;
        activeSignal = linked.signal;
        try {
          await task();
          return alive() && sessionEpoch === startEpoch;
        } finally {
          linked.cleanup();
          activeSignal = signal;
        }
      })
      .catch((err) => {
        if (err instanceof DisposedError || err instanceof StaleSessionError || !alive()) return false;
        console.error("[claude-effort-slider] driving the host model menu failed", err);
        return false;
      })
      .finally(() => {
        working -= 1;
        notify();
      });
    queue = next.then(() => undefined, () => undefined);
    return next;
  }

  // The body "driving" mark is shared by all controls; release ours exactly once,
  // either when the menu round-trip ends or immediately on dispose().
  let holdsDriving = false;
  function acquireDriving() {
    if (holdsDriving) return;
    holdsDriving = true;
    if (drivingCount++ === 0) api.dom.mark(document.body, "driving");
  }
  function releaseDriving() {
    if (!holdsDriving) return;
    holdsDriving = false;
    if (--drivingCount === 0 && !api.signal.aborted) api.dom.unmark(document.body, "driving");
  }

  function unmarkDrivenModelNodes() {
    drivingModelObserver?.disconnect();
    drivingModelObserver = null;
    for (const node of drivenModelNodes) {
      if (!api.signal.aborted) api.dom.unmark(node, "driving-menu");
    }
    drivenModelNodes.clear();
  }

  const isMenuLeaving = (el) =>
    !el || !el.isConnected || el.getAttribute("data-leaving") === "true" || el.hasAttribute("inert");

  function closeDrivenMenuOnce(unmarkNow = false) {
    if (!driving || drivingMenuClosed) {
      if (unmarkNow) unmarkDrivenModelNodes();
      return false;
    }
    drivingMenuClosed = true;
    const current = menuElement();
    const t = trigger();
    const expanded = !t?.hasAttribute("aria-expanded") || t.getAttribute("aria-expanded") === "true";
    const owned = Boolean(drivingMenu && current === drivingMenu && !isMenuLeaving(current) && expanded);
    if (owned) t?.click();
    drivingMenu = null;
    if (unmarkNow) unmarkDrivenModelNodes();
    return owned;
  }

  function unmarkDrivenSpeedNodes() {
    for (const node of drivenSpeedNodes) {
      if (!api.signal.aborted) api.dom.unmark(node, "driving-menu");
    }
    drivenSpeedNodes.clear();
  }

  function closeDrivenSpeedMenuOnce(unmarkNow = false) {
    drivingSpeedObserver?.disconnect();
    drivingSpeedObserver = null;
    let closed = false;
    if (!drivingSpeedClosed) {
      drivingSpeedClosed = true;
      const ownedMenu =
        (drivingSpeedMenu?.isConnected ? drivingSpeedMenu : null)
        ?? [...drivenSpeedNodes].find((n) => n.isConnected && n.matches('[role="menu"][data-menu-material]'))
        ?? (() => {
          const cur = findSpeedMenu();
          return cur && drivingSpeedExisting && !drivingSpeedExisting.has(cur) ? cur : null;
        })();
      const btn = fastButton() ?? drivingSpeedButton;
      const expanded = !btn?.hasAttribute("aria-expanded") || btn.getAttribute("aria-expanded") === "true";
      // Never click the speed trigger again when the menu is already leaving/collapsed (P2)
      if (ownedMenu && !isMenuLeaving(ownedMenu) && expanded) {
        btn?.click();
        closed = true;
      }
    }
    drivingSpeedMenu = null;
    drivingSpeedButton = null;
    drivingSpeedExisting = null;
    if (unmarkNow) unmarkDrivenSpeedNodes();
    return closed;
  }

  function clearHandoffIfClosed() {
    if (handoffVisible && !menuElement()) handoffVisible = false;
  }

  async function withMenu(task) {
    ensureAlive();
    clearHandoffIfClosed();
    // Never hijack, hide or close a visible host menu that was handed off to the user.
    if (handoffVisible || menuElement()) return;
    const button = trigger();
    if (!button || button.disabled) return;
    const focused = document.activeElement;
    // Keep keyboard focus out of the hidden model menu without triggering its onBlur close
    // (trigger() sits inside the host's rootRef, so redirecting there keeps the menu open).
    const onDrivingFocusIn = (e) => {
      if (!driving || handoffVisible) return;
      const t = e.target;
      if (!(t instanceof Node)) return;
      const curMenu = drivingMenu ?? menuElement();
      if (!curMenu || !curMenu.contains(t)) return;
      const safe = trigger();
      if (safe instanceof HTMLElement && safe.isConnected) safe.focus({ preventScroll: true });
    };
    document.addEventListener("focusin", onDrivingFocusIn, true);
    driving = true;
    drivingMenu = null;
    drivingMenuClosed = false;
    const existingBodyChildren = new Set(document.body.children);
    let openedMenu = null;
    let markedBacking = false;
    const markOwnedMenuNode = (node) => {
      if (node?.nodeType !== 1 || existingBodyChildren.has(node) || drivenModelNodes.has(node)) return false;
      if (!api.signal.aborted) api.dom.mark(node, "driving-menu");
      drivenModelNodes.add(node);
      return true;
    };
    const markPairedBacking = (menu, candidates = null) => {
      if (!menu || markedBacking) return;
      const backing = findAnchoredBacking(menu, candidates, existingBodyChildren);
      if (backing) {
        markOwnedMenuNode(backing);
        markedBacking = true;
      }
    };
    drivingModelObserver = new MutationObserver((records) => {
      const added = [];
      for (const r of records) {
        for (const n of r.addedNodes) {
          if (n?.nodeType === 1 && !existingBodyChildren.has(n)) added.push(n);
        }
      }
      if (!added.length) return;
      const owned = menuElement();
      if (owned && !existingBodyChildren.has(owned)) {
        openedMenu = owned;
        drivingMenu = owned;
        markOwnedMenuNode(owned);
        markPairedBacking(owned, added);
        if (markedBacking) {
          drivingModelObserver?.disconnect();
          drivingModelObserver = null;
        }
      }
    });
    drivingModelObserver.observe(document.body, { childList: true });
    acquireDriving();
    try {
      press(button);
      const menu = await wait(menuElement, UI_TIMEOUT_MS);
      ensureAlive();
      if (!menu) return;
      openedMenu = menu;
      drivingMenu = menu;
      markOwnedMenuNode(menu);
      markPairedBacking(menu);
      drivingModelObserver?.disconnect();
      drivingModelObserver = null;
      await wait(() => menu.getAttribute("aria-busy") === "false" || !menu.isConnected, SETTLE_TIMEOUT_MS);
      ensureAlive();
      if (handoffVisible) return;
      if (menu.isConnected) await task(menu);
    } finally {
      document.removeEventListener("focusin", onDrivingFocusIn, true);
      // Cleanup only: close only the exact official menu opened by this task, at most once.
      const closedOurs = closeDrivenMenuOnce(false);
      if (alive() && (closedOurs || openedMenu?.isConnected)) {
        // Keep the closed portal hidden through CodexHost's data-leaving exit transition (P2-11)
        await waitFor(
          () => menuElement() === null && (!openedMenu || !openedMenu.isConnected),
          UI_TIMEOUT_MS,
          signal,
        );
      }
      unmarkDrivenModelNodes();
      await Promise.resolve();
      driving = false;
      drivingMenu = null;
      releaseDriving();
      if (alive() && !handoffVisible && focused instanceof HTMLElement && focused.isConnected && !root.contains(focused) &&
          document.activeElement !== focused) {
        focused.focus({ preventScroll: true });
      }
    }
  }

  async function openModelPanel(menu) {
    ensureAlive();
    const panel = findLocal(menu, "modelPanel");
    if (panel) return panel;
    const cell = findLocal(menu, "modelCellWrap")?.querySelector("button");
    if (!cell) return null;
    press(cell);
    const opened = await wait(() => findLocal(menu, "modelPanel"), UI_TIMEOUT_MS);
    ensureAlive();
    return opened;
  }

  async function readLists(menu) {
    ensureAlive();
    const thinking = thinkingButtons(menu).map((btn) => {
      const label = thinkingLabel(btn);
      return {
        id: canonicalId(label, thinkingRawId(btn)),
        nativeLabel: label,
        checked: btn.getAttribute("aria-checked") === "true",
        disabled: btn.disabled || btn.getAttribute("aria-disabled") === "true",
      };
    });
    const panel = await openModelPanel(menu);
    const models = panel
      ? modelRows(panel).map(({ key, label, item, favorite, ambiguous }) => ({
          key,
          label,
          ambiguous,
          checked: item.getAttribute("aria-checked") === "true",
          disabled: item.disabled,
          favorite: favorite?.getAttribute("aria-pressed") === "true",
          favoriteDisabled: ambiguous || (favorite?.disabled ?? true),
        }))
      : [];
    const refresh = panel ? findLocal(panel, "refreshModels") : null;
    ensureAlive();
    const liveLabel = text(labelEl()) || modelNameFromTriggerAria(trigger());
    const checkedModel = models.find((m) => m.checked) ?? null;
    const sameNameCount = models.filter((m) => m.label === liveLabel).length;
    const modelIdentity = {
      key: checkedModel?.key ?? "",
      label: liveLabel,
      ambiguous: Boolean(
        checkedModel?.ambiguous
        || (sameNameCount > 1 && !(checkedModel?.key && checkedModel.key.startsWith("id:"))),
      ),
    };
    lists = {
      thinking,
      models,
      notices: readNotices(menu),
      refresh: refresh
        ? { disabled: refresh.getAttribute("aria-disabled") === "true", refreshing: findLocal(refresh, "spinning") !== null }
        : null,
      loaded: true,
      modelLabel: liveLabel,
      effortText: text(effortEl()),
      modelIdentity,
    };
  }

  async function settle(succeeded) {
    await wait(() => !nativeBusy(), SETTLE_TIMEOUT_MS);
    ensureAlive();
    await withMenu(readLists);
    ensureAlive();
    selectionFailed = !succeeded();
  }

  /** Match a host thinking button by raw label first, then by canonical id. */
  function findThinkingButton(menu, stop) {
    const buttons = thinkingButtons(menu);
    return buttons.find((b) => thinkingLabel(b) === stop.nativeLabel)
      ?? buttons.find((b) => canonicalId(thinkingLabel(b), thinkingRawId(b)) === stop.id)
      ?? null;
  }

  /** Re-locate a model row by key, refusing rows that are no longer uniquely identifiable. */
  function findModelRow(panel, key, label) {
    const row = modelRows(panel).find((r) => r.key === key);
    if (!row || row.ambiguous || row.label !== label) return null;
    return row;
  }

  return {
    root,
    trigger,
    labelEl,
    effortEl,
    chevronEl,
    fastButton,
    fastHideTarget,
    signal,
    // A visible host menu (fallback / same-name handoff) is closed by the host itself.
    interceptsTriggerClick: () => !driving && !handoff && !menuElement(),
    /** Click the trigger and let the host open its own (visible) menu. */
    openNativeMenu() {
      if (!alive()) return false;
      const button = trigger();
      if (!button || button.disabled) return false;
      handoffVisible = true;
      handoff = true;
      try {
        if (!menuElement()) button.click();
      } finally {
        handoff = false;
      }
      return true;
    },
    isDriving: () => driving,
    subscribe(listener, ignoreTarget, ignoreChildMutation) {
      listeners.add(listener);
      const prefix = `data-cx-ext-${api.id ?? "claude-effort-slider"}-`;
      const observer = new MutationObserver((records) => {
        if (!alive()) return;
        const relevant = records.some((r) => {
          if (ignoreTarget(r.target)) return false;
          if (r.type === "attributes") return !r.attributeName?.startsWith(prefix);
          if (r.type === "childList") {
            return [...r.addedNodes, ...r.removedNodes].some((n) => !ignoreChildMutation(n, r.target));
          }
          return true;
        });
        if (relevant) listener();
      });
      observer.observe(root.parentElement ?? root, { subtree: true, childList: true, characterData: true, attributes: true });
      observers.add(observer);
      return () => {
        listeners.delete(listener);
        observer.disconnect();
        observers.delete(observer);
      };
    },
    invalidateCache() {
      lists = { ...lists, loaded: false, modelLabel: "", effortText: "", modelIdentity: emptyIdentity() };
    },
    bumpSessionEpoch() {
      sessionEpoch += 1;
      const prev = sessionCtrl;
      sessionCtrl = new AbortController();
      prev.abort();
      lists = { ...lists, loaded: false, modelLabel: "", effortText: "", modelIdentity: emptyIdentity() };
      // Let any active withMenu()/toggleFast() finally block close the portal and keep
      // driving-menu marks intact through the host's data-leaving transition (P2).
      if (!driving) {
        closeDrivenMenuOnce(true);
        closeDrivenSpeedMenuOnce(true);
        releaseDriving();
      }
    },
    prepare: () => run(() => withMenu(readLists)),
    read() {
      const button = trigger();
      const fast = fastButton();
      const liveModelLabel = text(labelEl()) || modelNameFromTriggerAria(button);
      const cacheStale = Boolean(
        lists.loaded && lists.modelLabel && liveModelLabel && lists.modelLabel !== liveModelLabel,
      );
      if (cacheStale) {
        lists = { ...lists, loaded: false, modelLabel: "", effortText: "", modelIdentity: emptyIdentity() };
      }
      return {
        modelLabel: liveModelLabel,
        modelIdentity: lists.loaded
          ? lists.modelIdentity
          : { key: "", label: liveModelLabel, ambiguous: false },
        effortText: text(effortEl()),
        cachedEffortText: lists.loaded ? lists.effortText : "",
        busy: working > 0 || nativeBusy(),
        working: working > 0,
        disabled: button?.disabled ?? true,
        selectionFailed,
        loaded: lists.loaded,
        thinking: lists.loaded ? lists.thinking : [],
        models: lists.models,
        refresh: lists.refresh,
        notices: lists.notices,
        fast: readFastState(fast),
      };
    },
    selectThinking(stop, expectedIdentity = null) {
      if (!alive() || working > 0 || nativeBusy()) return false;
      const expected = typeof expectedIdentity === "string"
        ? { key: "", label: expectedIdentity, ambiguous: false }
        : (expectedIdentity ?? null);
      // Refuse automatic proxy commits when multiple models share the same display name without a stable DOM id (P1)
      if (expected?.ambiguous || lists.modelIdentity?.ambiguous) return false;
      void run(async () => {
        let clicked = false;
        let modelMismatch = false;
        await withMenu(async (menu) => {
          ensureAlive();
          const curModel = text(labelEl()) || modelNameFromTriggerAria(trigger());
          if (expected?.label && curModel && curModel !== expected.label) {
            modelMismatch = true;
            return;
          }
          // Always verify live model catalog & identity inside the menu before clicking,
          // catching both stable-id swaps and dynamically added same-name models (P1).
          let panel = findLocal(menu, "modelPanel");
          let openedPanelTemporarily = false;
          if (!panel && findLocal(menu, "modelCellWrap")?.querySelector("button")) {
            panel = await openModelPanel(menu);
            openedPanelTemporarily = Boolean(panel);
          }
          if (panel) {
            const rows = modelRows(panel);
            const checkedRow = rows.find((r) => r.item.getAttribute("aria-checked") === "true") ?? null;
            const sameNameRows = rows.filter((r) => r.label === curModel);
            const liveAmbiguous = Boolean(
              checkedRow?.ambiguous
              || (sameNameRows.length > 1 && !(checkedRow?.key && checkedRow.key.startsWith("id:"))),
            );
            if (liveAmbiguous) {
              modelMismatch = true;
              return;
            }
            if (expected?.label && checkedRow?.label && checkedRow.label !== expected.label) {
              modelMismatch = true;
              return;
            }
            if (expected?.key && checkedRow?.key && checkedRow.key !== expected.key) {
              modelMismatch = true;
              return;
            }
            if (openedPanelTemporarily && thinkingButtons(menu).length === 0) {
              const backBtn = findLocal(menu, "backButton");
              if (backBtn) {
                press(backBtn);
                await wait(() => thinkingButtons(menu).length > 0 || !menu.isConnected, UI_TIMEOUT_MS);
                ensureAlive();
              }
            }
          }
          ensureAlive();
          const btn = findThinkingButton(menu, stop);
          const btnDisabled = !btn || btn.disabled || btn.getAttribute("aria-disabled") === "true";
          if (!btnDisabled) {
            press(btn);
            clicked = true;
          }
        });
        ensureAlive();
        if (clicked) {
          await settle(() => lists.thinking.some((o) => o.checked && o.id === stop.id));
        } else {
          await withMenu(readLists);
          selectionFailed = !modelMismatch;
        }
      });
      return true;
    },
    /** Returns false (nothing queued) for unknown or ambiguous models. */
    selectModel(key) {
      if (!alive()) return false;
      const model = lists.models.find((m) => m.key === key);
      if (!model || model.ambiguous) return false;
      void run(async () => {
        const prevLabel = text(labelEl());
        let clicked = false;
        await withMenu(async (menu) => {
          const panel = await openModelPanel(menu);
          const row = panel ? findModelRow(panel, key, model.label) : null;
          if (row && !row.item.disabled) {
            press(row.item);
            clicked = true;
          }
        });
        if (clicked) {
          await wait(() => nativeBusy() || text(labelEl()) !== prevLabel, 600);
          ensureAlive();
          await wait(() => !nativeBusy(), SETTLE_TIMEOUT_MS);
          ensureAlive();
          if (text(labelEl()) !== model.label) {
            await wait(() => text(labelEl()) === model.label, 500);
            ensureAlive();
          }
          await withMenu(readLists);
          ensureAlive();
          selectionFailed = !(
            lists.models.find((m) => m.checked)?.key === key || text(labelEl()) === model.label
          );
        } else {
          selectionFailed = true;
          await withMenu(readLists);
        }
      });
      return true;
    },
    toggleFavorite(key) {
      if (!alive()) return false;
      const model = lists.models.find((m) => m.key === key);
      if (!model || model.ambiguous) return false;
      void run(() => withMenu(async (menu) => {
        const panel = await openModelPanel(menu);
        const fav = panel ? findModelRow(panel, key, model.label)?.favorite : null;
        if (!fav || fav.disabled) return;
        press(fav);
        await untilDone(() => fav.isConnected && fav.disabled, UI_TIMEOUT_MS, activeSignal);
        await readLists(menu);
      }));
      return true;
    },
    toggleFast(targetMode = "fast") {
      if (!alive()) return false;
      const button = fastButton();
      if (!button || button.disabled) return false;
      if (button.hasAttribute("aria-pressed")) {
        const expected = String(button.getAttribute("aria-pressed") !== "true");
        void run(async () => {
          const fresh = fastButton();
          if (!fresh || fresh.disabled) return;
          press(fresh);
          await wait(() => nativeBusy() || fastButton()?.getAttribute("aria-pressed") === expected, UI_TIMEOUT_MS);
          ensureAlive();
          await wait(() => !nativeBusy(), SETTLE_TIMEOUT_MS);
          ensureAlive();
          selectionFailed = fastButton()?.getAttribute("aria-pressed") !== expected;
          // Refresh thinking capabilities in-place so Fast route changes stay synced without dropping the slider (P2)
          await withMenu(readLists);
        });
        return true;
      }
      if (!isSpeedMenuButton(button)) return false;
      const wantMode = targetMode === "ultrafast" ? "ultrafast" : "fast";
      void run(async () => {
        ensureAlive();
        clearHandoffIfClosed();
        if (handoffVisible || menuElement() || findSpeedMenu()) return;
        const fresh = fastButton();
        if (!fresh || fresh.disabled || !isSpeedMenuButton(fresh)) return;
        const prevMode = readFastState(fresh)?.mode ?? "standard";
        const desiredMode = prevMode === wantMode ? "standard" : wantMode;
        const focused = document.activeElement;
        const existingBodyChildren = new Set(document.body.children);
        let speedBackingMarked = false;
        const markOwnedSpeedNode = (node) => {
          if (node?.nodeType !== 1 || existingBodyChildren.has(node) || drivenSpeedNodes.has(node)) return false;
          if (!api.signal.aborted) api.dom.mark(node, "driving-menu");
          drivenSpeedNodes.add(node);
          return true;
        };
        const markSpeedBacking = (menu, candidates = null) => {
          if (!menu || speedBackingMarked) return;
          const backing = findAnchoredBacking(menu, candidates, existingBodyChildren);
          if (backing) {
            markOwnedSpeedNode(backing);
            speedBackingMarked = true;
          }
        };
        const findOwnedSpeedMenu = () => {
          const cur = findSpeedMenu();
          return cur && !existingBodyChildren.has(cur) ? cur : null;
        };
        const onSpeedFocusIn = (e) => {
          if (!driving) return;
          const t = e.target;
          if (!(t instanceof Node)) return;
          const inOwned = (drivingSpeedMenu && drivingSpeedMenu.contains(t))
            || [...drivenSpeedNodes].some((n) => n.contains(t));
          if (!inOwned) return;
          const safe = (focused instanceof HTMLElement && focused.isConnected && !root.contains(focused))
            ? focused
            : trigger();
          if (safe instanceof HTMLElement && safe.isConnected) safe.focus({ preventScroll: true });
        };
        document.addEventListener("focusin", onSpeedFocusIn, true);
        driving = true;
        drivingSpeedMenu = null;
        drivingSpeedButton = fresh;
        drivingSpeedExisting = existingBodyChildren;
        drivingSpeedClosed = false;
        drivingSpeedObserver = new MutationObserver((records) => {
          const added = [];
          for (const r of records) {
            for (const n of r.addedNodes) {
              if (n?.nodeType === 1 && !existingBodyChildren.has(n)) added.push(n);
            }
          }
          if (!added.length) return;
          const owned = findOwnedSpeedMenu();
          if (owned) {
            drivingSpeedMenu = owned;
            markOwnedSpeedNode(owned);
            markSpeedBacking(owned, added);
            if (speedBackingMarked) {
              drivingSpeedObserver?.disconnect();
              drivingSpeedObserver = null;
            }
          }
        });
        drivingSpeedObserver.observe(document.body, { childList: true });
        let openedSpeedMenu = null;
        try {
          press(fresh);
          const menu = await wait(findOwnedSpeedMenu, UI_TIMEOUT_MS);
          ensureAlive();
          if (!menu) return;
          openedSpeedMenu = menu;
          markOwnedSpeedNode(menu);
          markSpeedBacking(menu);
          drivingSpeedObserver?.disconnect();
          drivingSpeedObserver = null;
          drivingSpeedMenu = menu;
          const items = [...menu.querySelectorAll('button[role="menuitem"], [role="menuitem"]')];
          if (items.length < 2) return;
          const modeOf = (el) => {
            const s = text(el).toLowerCase();
            if (s.includes("ultrafast")) return "ultrafast";
            if (s === "fast") return "fast";
            return "standard";
          };
          const nextItem = items.find((el) => modeOf(el) === desiredMode);
          if (nextItem && !nextItem.disabled) {
            press(nextItem);
          }
          await wait(() => !menu.isConnected && findOwnedSpeedMenu() === null, UI_TIMEOUT_MS);
          ensureAlive();
        } finally {
          document.removeEventListener("focusin", onSpeedFocusIn, true);
          const closedOurs = closeDrivenSpeedMenuOnce(false);
          if (alive() && (closedOurs || findOwnedSpeedMenu() !== null || openedSpeedMenu?.isConnected)) {
            await waitFor(
              () => findOwnedSpeedMenu() === null && (!openedSpeedMenu || !openedSpeedMenu.isConnected),
              UI_TIMEOUT_MS,
              signal,
            );
          }
          unmarkDrivenSpeedNodes();
          await Promise.resolve();
          driving = false;
          if (alive() && focused instanceof HTMLElement && focused.isConnected && !root.contains(focused) &&
              document.activeElement !== focused) {
            focused.focus({ preventScroll: true });
          }
        }
        await wait(() => nativeBusy() || (readFastState(fastButton())?.mode ?? "standard") !== prevMode, UI_TIMEOUT_MS);
        ensureAlive();
        await wait(() => !nativeBusy(), SETTLE_TIMEOUT_MS);
        ensureAlive();
        selectionFailed = (readFastState(fastButton())?.mode ?? "standard") === prevMode;
        // Refresh thinking capabilities in-place so Fast/Ultrafast route changes stay synced without dropping the slider (P2)
        await withMenu(readLists);
      });
      return true;
    },
    refresh() {
      if (!alive() || !lists.refresh || lists.refresh.disabled) return false;
      void run(() => withMenu(async (menu) => {
        const panel = await openModelPanel(menu);
        const btn = panel ? findLocal(panel, "refreshModels") : null;
        if (!btn || btn.getAttribute("aria-disabled") === "true") return;
        lists = { ...lists, refresh: { disabled: true, refreshing: true } };
        notify();
        press(btn);
        await untilDone(() => btn.isConnected && btn.getAttribute("aria-disabled") === "true", SETTLE_TIMEOUT_MS, activeSignal);
        await readLists(menu);
      }));
      return true;
    },
    /** Press the host retry button that belongs to a notice, then re-read. */
    retry(noticeKey) {
      if (!alive()) return false;
      const notice = lists.notices.find((n) => n.key === noticeKey);
      if (!notice || !notice.retryLabel || notice.retryDisabled) return false;
      void run(() => withMenu(async (menu) => {
        await openModelPanel(menu);
        const btn = findNoticeRetry(menu, noticeKey);
        if (!btn || btn.disabled) return;
        press(btn);
        await wait(
          () => menu.getAttribute("aria-busy") === "true" || btn.disabled || !btn.isConnected || !findNoticeRetry(menu, noticeKey),
          UI_TIMEOUT_MS,
        );
        ensureAlive();
        await wait(
          () => !menu.isConnected || (menu.getAttribute("aria-busy") !== "true" && (!btn.isConnected || !btn.disabled)),
          SETTLE_TIMEOUT_MS,
        );
        ensureAlive();
        if (menu.isConnected) await readLists(menu);
      }));
      return true;
    },
    /** Open the host's own model menu visibly (rows we cannot address safely). */
    openNativeModelMenu() {
      if (!alive()) return false;
      const button = trigger();
      if (!button || button.disabled) return false;
      handoffVisible = true;
      void run(async () => {
        ensureAlive();
        const freshButton = trigger();
        if (!freshButton || freshButton.disabled) {
          handoffVisible = false;
          return;
        }
        handoff = true;
        try {
          if (!menuElement()) freshButton.click();
        } finally {
          handoff = false;
        }
        const menu = await wait(menuElement, UI_TIMEOUT_MS);
        ensureAlive();
        if (!menu) {
          handoffVisible = false;
          return;
        }
        await wait(() => menu.getAttribute("aria-busy") === "false" || !menu.isConnected, SETTLE_TIMEOUT_MS);
        ensureAlive();
        if (!menu.isConnected) {
          handoffVisible = false;
          return;
        }
        await openModelPanel(menu);
      });
      return true;
    },
    dispose() {
      if (signal.aborted && observers.size === 0) return;
      life.abort();
      api.signal.removeEventListener("abort", onApiAbort);
      // Close any official menu we may have opened and drop marks right away,
      // before the host revokes our DOM API.
      closeDrivenMenuOnce(true);
      closeDrivenSpeedMenuOnce(true);
      driving = false;
      releaseDriving();
      for (const o of observers) o.disconnect();
      observers.clear();
      listeners.clear();
    },
  };
}
// ── Picker controller (one per composer model control) ──────────────────────

function mountPicker(api, native, ctx) {
  let disposed = false;
  let picker = null;
  let host = null;
  let popover = null;
  let popoverMount = null;
  let fastMount = null;
  let fastMark = null;
  let ultrafastMark = null;
  let persistentMount = null;
  let persistentTag = null;
  let hiddenFastEl = null;
  let mutatingOwnMount = false;
  let boundTrigger = null;
  let preparing = false;
  let openToken = 0;
  let nativeFallback = false; // true when the host menu is used instead of our popover
  let pendingModelKey = null;
  let lastObservedModelLabel = "";
  let tierHoldUntilIdle = false;
  let previewTierKey = null;
  let lockedAnchorRect = null;
  let renderFrame = 0;

  function tierBucketFromId(id, maxed) {
    const norm = String(id || "").toLowerCase();
    if (isPersistentId(norm)) return "persistent";
    if (maxed) {
      return ctx.settings().ultraStyle === "claude-terracotta" ? "maxed-terracotta" : "maxed-violet";
    }
    if (norm === "auto") return "auto";
    if (norm === "none" || norm === "off") return "none";
    if (norm === "minimal" || norm === "low") return "low";
    if (norm === "medium") return "medium";
    if (norm === "high") return "high";
    if (norm === "xhigh") return "xhigh";
    if (norm === "max") return "max";
    if (isExtremeId(norm)) {
      return ctx.settings().ultraStyle === "claude-terracotta" ? "maxed-terracotta" : "maxed-violet";
    }
    return null;
  }

  function resolveTriggerTier(next) {
    if (previewTierKey && (isOpen() || tierHoldUntilIdle)) return previewTierKey;
    const liveEffortId = next.effortText ? canonicalId(next.effortText) : "";
    if (next.loaded) {
      const options = orderStops(next.thinking);
      if (options.length === 0) {
        return liveEffortId ? tierBucketFromId(liveEffortId, isExtremeId(liveEffortId)) : null;
      }
      const checked = options.find((o) => o.checked);
      // Only invalidate cached thinking options when the host triggerEffort text has
      // actually changed since readLists() AND disagrees with the cached check (P2-01 / P2).
      // Keeps valid unselected state (e.g. host effort="unsupported", checked=undefined) intact on reopen.
      const effortChangedSinceRead = next.effortText !== next.cachedEffortText;
      if (!isOpen() && !tierHoldUntilIdle && effortChangedSinceRead && liveEffortId && checked?.id !== liveEffortId) {
        native.invalidateCache();
        return tierBucketFromId(liveEffortId, isExtremeId(liveEffortId));
      }
      const tiers = normalizeTiers(options, checked?.id ?? null);
      if (tiers.isPersistent) return "persistent";
      if (tiers.isAuto) return "auto";
      if (tiers.currentIndex < 0) return null;
      const stop = tiers.stops[tiers.currentIndex];
      const isTop = tiers.stops.length >= 2 && tiers.currentIndex === tiers.stops.length - 1;
      return tierBucketFromId(stop?.id, isTop || isExtremeId(stop?.id));
    }
    if (liveEffortId) {
      return tierBucketFromId(liveEffortId, isExtremeId(liveEffortId));
    }
    return null;
  }

  function hostAlreadyShowsPersistent(labelNode, effortNode) {
    const effortTxt = text(effortNode);
    if (effortTxt && isPersistentWord(effortTxt)) return true;
    const labelTxt = text(labelNode);
    return Boolean(labelTxt && /\bpersistent\b/i.test(labelTxt));
  }

  function syncPersistentTag(trigger, tierKey) {
    if (!trigger || api.signal.aborted) return;
    const needTag = tierKey === "persistent" && !hostAlreadyShowsPersistent(native.labelEl(), native.effortEl());
    // Hide the stale native effort label (e.g. "High") while our Persistent preview tag is shown (P3)
    setTriggerMark("persistent-tag", needTag);
    if (!needTag) {
      if (persistentMount?.container) {
        if (!persistentMount.container.hidden) persistentMount.container.hidden = true;
      }
      return;
    }
    if (!persistentMount?.container?.isConnected || !trigger.contains(persistentMount.container)) {
      mutatingOwnMount = true;
      try {
        persistentMount?.dispose?.();
        // CodexHost api.dom.mount only supports "append" | "prepend" — never mount inside labelEl (P1-01)
        persistentMount = api.dom.mount(trigger, "append");
        if (persistentMount?.container) {
          persistentMount.container.classList.add("ces-trigger-persistent-mount");
          persistentTag ??= document.createElement("span");
          persistentTag.className = "ces-trigger-persistent";
          persistentTag.textContent = "Persistent";
          persistentMount.container.append(persistentTag);
        }
      } finally {
        mutatingOwnMount = false;
      }
    }
    if (persistentMount?.container && persistentMount.container.hidden) {
      persistentMount.container.hidden = false;
    }
  }
  let resizeObserver = null;

  const isOpen = () => {
    if (!popover) return false;
    try { return popover.matches(":popover-open"); } catch { return popover.dataset.cesOpen === "1"; }
  };
  const locale = () => resolveEffectiveLocale(ctx.settings(), resolveHostLocale(api.locale, native.trigger()));

  function ensurePopover() {
    if (popover) return;
    // Mount inside the composer container when available so hit-tests against the
    // composer recognize this popover as part of the composer (popover="manual"
    // still renders in the browser Top Layer above all stacking/overflow contexts).
    const mountParent =
      native.root.closest("[data-composer-card], [data-composer-dock], [data-composer-input]")
      ?? document.body;
    popoverMount = api.dom.mount(mountParent, "append");
    if (!popoverMount?.container) return;
    popover = document.createElement("div");
    popover.className = "ces-popover";
    popover.setAttribute("popover", "manual");
    popover.setAttribute("role", "menu");
    popover.tabIndex = -1;
    host = document.createElement("div");
    host.className = "ces-host";
    applySettingAttrs(host, ctx.settings());
    popover.append(host);
    popoverMount.container.append(popover);
    picker = mountPickerView(host, {
      settings: ctx.settings(),
      locale: locale(),
      signal: api.signal,
      onSelectTier(stop, isAuto, expectedIdentity) {
        const state = native.read();
        if (state.disabled || state.busy || pendingModelKey) return false;
        const expected = typeof expectedIdentity === "string"
          ? { key: "", label: expectedIdentity, ambiguous: false }
          : (expectedIdentity ?? state.modelIdentity);
        // Reject commits when multiple models share the same display name without a stable DOM id,
        // or when the live model changed since interaction start (P1-03).
        if (expected?.ambiguous || state.modelIdentity?.ambiguous) {
          previewTierKey = null;
          tierHoldUntilIdle = false;
          scheduleRender();
          return false;
        }
        if (expected?.label && state.modelLabel && expected.label !== state.modelLabel) {
          previewTierKey = null;
          tierHoldUntilIdle = false;
          scheduleRender();
          return false;
        }
        if (expected?.key && state.modelIdentity?.key && expected.key !== state.modelIdentity.key) {
          previewTierKey = null;
          tierHoldUntilIdle = false;
          scheduleRender();
          return false;
        }
        const accepted = native.selectThinking(stop, expected);
        if (!accepted) return false;
        tierHoldUntilIdle = true;
        return true;
      },
      onPreviewTier(stop, isAuto, maxed) {
        previewTierKey = isAuto ? "auto" : tierBucketFromId(stop?.id, maxed);
        const trigger = native.trigger();
        if (trigger) {
          ctx.applyTriggerTier(trigger, native.labelEl(), native.effortEl(), native.chevronEl(), previewTierKey);
          syncPersistentTag(trigger, previewTierKey);
        }
      },
      onToggleFast: (mode) => native.toggleFast(mode),
      onSelectModel: selectModel,
      onFavorite(key) {
        native.toggleFavorite(key);
        render();
      },
      onRefresh: () => native.refresh(),
      onRetry: (key) => native.retry(key),
      onClose() {
        close();
        focusTrigger();
      },
      onLayout: () => position(false),
      allowSearchRefocus: () => isOpen() && !native.isDriving() && !native.root.contains(document.activeElement),
    });
    popover.addEventListener("keydown", stopBubble);
    popover.addEventListener("click", stopBubble);
    popover.addEventListener("mousedown", stopBubble);
    popover.addEventListener("pointerdown", stopBubble);
  }

  function stopBubble(e) {
    // Keep popover events away from composer-card handlers and host-level shortcuts.
    e.stopPropagation();
  }

  function selectModel(key) {
    const state = native.read();
    const model = state.models.find((m) => m.key === key);
    if (model?.ambiguous) {
      // Same display name under several providers and no stable id in the DOM:
      // let the user pick the exact row in the host's own menu.
      close();
      native.openNativeModelMenu();
      return;
    }
    const checked = state.models.find((m) => m.checked)?.key;
    if (key === checked && !pendingModelKey) {
      if (picker.sliderAvailable()) picker.setView("slider", { focus: true });
      else {
        close();
        focusTrigger();
      }
      return;
    }
    pendingModelKey = key;
    previewTierKey = null;
    picker?.cancelInteraction?.();
    if (!native.selectModel(key)) {
      pendingModelKey = null;
      return;
    }
    picker.setView("slider", { focus: false });
    render();
    if (isOpen()) picker.focus();
  }

  function position(reanchor = false) {
    if (!popover || !isOpen()) return;
    const trigger = native.trigger();
    if (!trigger) return;
    if (reanchor || !lockedAnchorRect) {
      lockedAnchorRect = trigger.getBoundingClientRect();
    }
    const p = placement(lockedAnchorRect, popover.offsetWidth);
    popover.style.left = `${p.left}px`;
    popover.style.right = "auto";
    popover.style.top = p.top === null ? "auto" : `${p.top}px`;
    popover.style.bottom = p.bottom === null ? "auto" : `${p.bottom}px`;
    popover.style.setProperty("--ces-available-height", `${p.availableHeight}px`);
    popover.style.setProperty("--ces-origin", `${p.originX}px ${p.originY}`);
  }

  function focusTrigger() {
    native.trigger()?.focus?.({ preventScroll: true });
  }

  function setTriggerMark(name, on) {
    const t = native.trigger();
    if (!t || api.signal.aborted) return;
    const attr = `data-cx-ext-${api.id ?? "claude-effort-slider"}-${name}`;
    if (t.hasAttribute(attr) === on) return;
    if (on) api.dom.mark(t, name);
    else api.dom.unmark(t, name);
  }

  function buildState(next) {
    const options = orderStops(next.thinking);
    const checked = options.find((o) => o.checked);
    const tiers = normalizeTiers(options, checked?.id ?? null);
    const pendingLabel = pendingModelKey ? next.models.find((m) => m.key === pendingModelKey)?.label : null;
    return {
      stops: tiers.stops,
      autoOption: tiers.autoOption,
      persistentOption: tiers.persistentOption,
      currentIndex: tiers.currentIndex,
      isAuto: tiers.isAuto,
      isPersistent: tiers.isPersistent,
      modelName: pendingLabel ?? next.modelLabel,
      modelKey: pendingModelKey ?? next.modelIdentity?.key ?? "",
      modelAmbiguous: Boolean(!pendingModelKey && next.modelIdentity?.ambiguous),
      models: next.models,
      fast: next.fast,
      refresh: next.refresh,
      notices: next.notices,
      disabled: next.disabled,
      pendingModelKey: next.busy ? pendingModelKey : null,
      holdTier: tierHoldUntilIdle,
    };
  }

  function syncTrigger(next) {
    const trigger = native.trigger();
    if (trigger !== boundTrigger) {
      boundTrigger?.removeEventListener("click", onTriggerClick, true);
      boundTrigger = trigger;
      boundTrigger?.addEventListener("click", onTriggerClick, true);
    }
    if (!trigger) return;
    ctx.applyBadge(trigger);
    const tierKey = resolveTriggerTier(next);
    ctx.applyTriggerTier(trigger, native.labelEl(), native.effortEl(), native.chevronEl(), tierKey);
    // Hide the standalone Fast / Speed control only while our popover owns the control.
    if (next.loaded && (next.thinking.length > 0 || next.models.length > 0)) nativeFallback = false;
    const fastTarget = native.fastHideTarget();
    if (hiddenFastEl && hiddenFastEl !== fastTarget) {
      ctx.setFastHidden(hiddenFastEl, false);
      hiddenFastEl = null;
    }
    if (fastTarget) {
      ctx.setFastHidden(fastTarget, !nativeFallback);
      hiddenFastEl = !nativeFallback ? fastTarget : null;
    }
    if (!fastMount?.container?.isConnected || !trigger.contains(fastMount.container)) {
      mutatingOwnMount = true;
      try {
        fastMount?.dispose?.();
        fastMount = api.dom.mount(trigger, "prepend");
        if (fastMount?.container) {
          fastMount.container.classList.add("ces-trigger-fast-mount");
          fastMark ??= icon("bolt", { size: 13, filled: true, className: "ces-trigger-fast" });
          ultrafastMark ??= icon("doubleBolt", { size: 14, strokeWidth: 1.65, filled: true, className: "ces-trigger-fast ces-trigger-ultrafast" });
          fastMount.container.append(fastMark, ultrafastMark);
        }
      } finally {
        mutatingOwnMount = false;
      }
    }
    const mode = next.fast?.mode ?? "standard";
    if (fastMark) {
      if (fastMark.dataset.cesMode !== mode) fastMark.dataset.cesMode = mode;
      const disp = mode === "fast" ? "" : "none";
      if (fastMark.style.display !== disp) fastMark.style.display = disp;
    }
    if (ultrafastMark) {
      if (ultrafastMark.dataset.cesMode !== mode) ultrafastMark.dataset.cesMode = mode;
      const disp = mode === "ultrafast" ? "" : "none";
      if (ultrafastMark.style.display !== disp) ultrafastMark.style.display = disp;
    }
    if (fastMount?.container) {
      const hideFast = !next.fast?.enabled;
      if (fastMount.container.hidden !== hideFast) fastMount.container.hidden = hideFast;
    }

    syncPersistentTag(trigger, tierKey);
  }

  function render() {
    if (disposed || api.signal.aborted) return;
    const visible = native.root.isConnected && native.root.style.display !== "none";
    if (!visible) {
      close();
      return;
    }
    const next = native.read();
    // Clear stale tier preview & cancel active slider interaction immediately on external model swaps (P2)
    if (next.modelLabel && lastObservedModelLabel && next.modelLabel !== lastObservedModelLabel) {
      previewTierKey = null;
      tierHoldUntilIdle = false;
      picker?.cancelInteraction?.();
    }
    if (next.modelLabel) lastObservedModelLabel = next.modelLabel;
    syncTrigger(next);
    if (!picker) return;
    if (!next.working && tierHoldUntilIdle && !next.busy) {
      tierHoldUntilIdle = false;
      if (!isOpen()) previewTierKey = null;
    }
    const keepContent = isOpen() && next.busy && next.models.length === 0;
    if (!keepContent) picker.update(buildState(next));
    if (previewTierKey && !picker.sliderAvailable()) {
      previewTierKey = null;
      tierHoldUntilIdle = false;
      syncTrigger(next);
    }
    resolvePending(next);
    if (next.disabled && !next.busy) close();
  }

  function resolvePending(next) {
    if (next.busy || !pendingModelKey) return;
    const requested = pendingModelKey;
    pendingModelKey = null;
    picker.update(buildState(next));
    if (next.selectionFailed) {
      if (isOpen()) {
        // If the target became ambiguous mid-flight, hand off to the host menu;
        // otherwise return to the list view so the user sees the refreshed catalog.
        const becameAmbiguous = next.models.some((m) => m.ambiguous && (m.key === requested || m.label === requested));
        if (becameAmbiguous) {
          close();
          native.openNativeModelMenu();
        } else {
          picker.setView("list", { focus: true });
        }
      }
      return;
    }
    if (next.models.find((m) => m.checked)?.key !== requested) return;
    if (!isOpen()) return;
    if (!picker.sliderAvailable()) {
      close();
      focusTrigger();
      return;
    }
    if (!popover.contains(document.activeElement)) picker.focus();
  }

  function scheduleRender() {
    if (renderFrame || disposed) return;
    renderFrame = requestAnimationFrame(() => {
      renderFrame = 0;
      render();
    });
  }

  function show(keyboard) {
    const trigger = native.trigger();
    if (!trigger || trigger.disabled || isOpen()) return;
    const next = native.read();
    if (next.thinking.length === 0 && next.models.length === 0) {
      // Nothing readable (load error, empty provider): fall back to the host menu
      // and give the native Fast button back.
      nativeFallback = true;
      syncTrigger(next);
      native.openNativeMenu();
      return;
    }
    ensurePopover();
    if (!picker) return;
    host.dataset.cesLocale = locale();
    picker.updateLocale(locale());
    picker.reset();
    picker.setVisible?.(true);
    render();
    popover.showPopover?.();
    popover.dataset.cesOpen = "1";
    setTriggerMark("open", true);
    position(true);
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => position(false));
      resizeObserver.observe(picker.el);
    }
    picker.focus(keyboard);
  }

  function open(keyboard) {
    if (preparing || isOpen()) return;
    preparing = true;
    const token = ++openToken;
    native.prepare().then((ok) => {
      if (token === openToken) preparing = false;
      if (!ok || token !== openToken || disposed || api.signal.aborted) return;
      show(keyboard);
    });
  }

  function close() {
    openToken += 1;
    preparing = false;
    picker?.cancelInteraction?.();
    picker?.setVisible?.(false);
    resizeObserver?.disconnect();
    resizeObserver = null;
    lockedAnchorRect = null;
    if (!tierHoldUntilIdle) previewTierKey = null;
    if (!popover) return;
    if (isOpen()) popover.hidePopover?.();
    delete popover.dataset.cesOpen;
    setTriggerMark("open", false);
    if (!disposed && !api.signal.aborted) {
      const trigger = native.trigger();
      if (trigger) {
        const tierKey = resolveTriggerTier(native.read());
        ctx.applyTriggerTier(trigger, native.labelEl(), native.effortEl(), native.chevronEl(), tierKey);
        syncPersistentTag(trigger, tierKey);
      }
    }
  }

  function onTriggerClick(e) {
    if (!native.interceptsTriggerClick()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (isOpen()) close();
    else open(e.detail === 0);
  }

  function onDocPointerDown(e) {
    if (!isOpen()) return;
    const t = e.target instanceof Node ? e.target : null;
    if (t && (native.root.contains(t) || popover.contains(t))) return;
    close();
  }

  function onDocKeyDown(e) {
    if (e.key !== "Escape" || !isOpen()) return;
    // Cancel active slider drag/hold/merge even if focus is outside the popover or on Fast (P1-02)
    if (picker?.isInteracting?.()) {
      e.preventDefault();
      e.stopPropagation();
      picker.cancelInteraction();
      return;
    }
    if (e.target instanceof Node && popover.contains(e.target)) return;
    e.preventDefault();
    close();
    focusTrigger();
  }

  function onViewport(e) {
    if (!isOpen()) return;
    if (e.type === "scroll" && e.target instanceof Node && popover.contains(e.target)) return;
    picker?.cancelHeightAnimation?.();
    position(true);
  }

  document.addEventListener("pointerdown", onDocPointerDown, true);
  document.addEventListener("keydown", onDocKeyDown, true);
  window.addEventListener("resize", onViewport);
  window.addEventListener("scroll", onViewport, true);
  const extMountAttr = `data-cx-web-ext-mount="${api.id ?? "claude-effort-slider"}"`;
  const isInsideExtMount = (node) => {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentElement;
    return Boolean(el?.closest?.(`[${extMountAttr}]`));
  };
  // Ignore mutations occurring inside any extension mount (prevents sibling-controller loops, P2-03),
  // while still allowing detection when the host detaches our mount container from trigger.
  const ignoreMutationTarget = (target) => isInsideExtMount(target);
  const ignoreChildMutation = (node, parent) => {
    if (isInsideExtMount(parent)) return true;
    if (mutatingOwnMount && node?.nodeType === 1 && node.matches?.(`[${extMountAttr}]`)) return true;
    // Ignore sibling controllers' mount container insertions/removals outside our own root
    if (node?.nodeType === 1 && node.matches?.(`[${extMountAttr}]`) && !native.root.contains(parent)) return true;
    return false;
  };
  const unsubscribe = native.subscribe(scheduleRender, ignoreMutationTarget, ignoreChildMutation);
  render();

  return {
    native,
    onSessionChange() {
      openToken += 1;
      preparing = false;
      previewTierKey = null;
      tierHoldUntilIdle = false;
      picker?.cancelInteraction?.();
      native.bumpSessionEpoch();
      if (isOpen()) close();
      else scheduleRender();
    },
    syncSettings() {
      if (!host) return;
      if (!isOpen()) previewTierKey = null;
      applySettingAttrs(host, ctx.settings());
      picker.updateSettings(ctx.settings());
      picker.updateLocale(locale());
      render();
    },
    dispose() {
      if (disposed) return;
      close();
      disposed = true;
      if (renderFrame) cancelAnimationFrame(renderFrame);
      unsubscribe();
      boundTrigger?.removeEventListener("click", onTriggerClick, true);
      boundTrigger = null;
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      document.removeEventListener("keydown", onDocKeyDown, true);
      window.removeEventListener("resize", onViewport);
      window.removeEventListener("scroll", onViewport, true);
      popover?.removeEventListener("keydown", stopBubble);
      popover?.removeEventListener("click", stopBubble);
      popover?.removeEventListener("mousedown", stopBubble);
      popover?.removeEventListener("pointerdown", stopBubble);
      picker?.destroy();
      picker = null;
      if (hiddenFastEl) {
        ctx.setFastHidden(hiddenFastEl, false);
        hiddenFastEl = null;
      }
      setTriggerMark("persistent-tag", false);
      fastMount?.dispose?.();
      fastMount = null;
      persistentMount?.dispose?.();
      persistentMount = null;
      popoverMount?.dispose?.();
      popoverMount = null;
      popover = null;
      native.dispose();
    },
  };
}

// ── Main activate ───────────────────────────────────────────────────────────

export async function activate(api) {
  let settings = normalizeSettings(await api.storage.get());
  if (api.signal.aborted) return;

  const badgeMarks = new Map(); // trigger -> mark key
  const tierMarks = new Map(); // trigger -> mark key
  const triggerLabels = new Map(); // trigger -> labelEl
  const triggerEfforts = new Map(); // trigger -> effortEl
  const triggerChevrons = new Map(); // trigger -> chevronEl
  const hiddenFast = new Set();
  const pickers = new Map(); // root -> controller

  function applyBadge(trigger) {
    if (!trigger || api.signal.aborted) return;
    const prev = badgeMarks.get(trigger);
    const next = settings.badgeStyle === "dot" ? "trigger-dot" : "trigger-minimal";
    if (prev === next) return;
    if (prev) api.dom.unmark(trigger, prev);
    api.dom.mark(trigger, next);
    badgeMarks.set(trigger, next);
  }

  function syncChildMark(map, trigger, nextEl, markName) {
    const prevEl = map.get(trigger) ?? null;
    if (prevEl === nextEl) return;
    if (prevEl) api.dom.unmark(prevEl, markName);
    if (nextEl) {
      api.dom.mark(nextEl, markName);
      map.set(trigger, nextEl);
    } else {
      map.delete(trigger);
    }
  }

  function applyTriggerTier(trigger, label, effort, chevron, tierKey) {
    if (!trigger || api.signal.aborted) return;
    const prev = tierMarks.get(trigger);
    const next = tierKey ? `tier-${tierKey}` : null;
    if (prev !== next) {
      if (prev) api.dom.unmark(trigger, prev);
      if (next) {
        api.dom.mark(trigger, next);
        tierMarks.set(trigger, next);
      } else {
        tierMarks.delete(trigger);
      }
    }
    syncChildMark(triggerLabels, trigger, label, "trigger-label");
    syncChildMark(triggerEfforts, trigger, effort, "trigger-effort");
    syncChildMark(triggerChevrons, trigger, chevron, "trigger-chevron");
  }

  const ctx = {
    settings: () => settings,
    applyBadge,
    applyTriggerTier,
    setFastHidden(el, hidden) {
      if (api.signal.aborted) return;
      const has = hiddenFast.has(el);
      if (hidden && !has) {
        api.dom.mark(el, "hidden");
        hiddenFast.add(el);
      } else if (!hidden && has) {
        api.dom.unmark(el, "hidden");
        hiddenFast.delete(el);
      }
    },
  };

  function cleanupDetached() {
    for (const [el, key] of badgeMarks) {
      if (!el.isConnected) {
        api.dom.unmark(el, key);
        badgeMarks.delete(el);
      }
    }
    for (const [el, key] of tierMarks) {
      if (!el.isConnected) {
        api.dom.unmark(el, key);
        tierMarks.delete(el);
      }
    }
    for (const [trigger, el] of triggerLabels) {
      if (!trigger.isConnected || !el.isConnected) {
        api.dom.unmark(el, "trigger-label");
        triggerLabels.delete(trigger);
      }
    }
    for (const [trigger, el] of triggerEfforts) {
      if (!trigger.isConnected || !el.isConnected) {
        api.dom.unmark(el, "trigger-effort");
        triggerEfforts.delete(trigger);
      }
    }
    for (const [trigger, el] of triggerChevrons) {
      if (!trigger.isConnected || !el.isConnected) {
        api.dom.unmark(el, "trigger-chevron");
        triggerChevrons.delete(trigger);
      }
    }
    for (const el of hiddenFast) {
      if (!el.isConnected) {
        api.dom.unmark(el, "hidden");
        hiddenFast.delete(el);
      }
    }
  }

  let frame = 0;
  function sync() {
    frame = 0;
    if (api.signal.aborted) return;
    for (const [root, ctrl] of pickers) {
      if (root.isConnected) continue;
      ctrl.dispose();
      pickers.delete(root);
    }
    for (const root of findModelRoots(document)) {
      if (pickers.has(root)) continue;
      pickers.set(root, mountPicker(api, createNativeControl(root, api), ctx));
    }
    cleanupDetached();
  }
  const schedule = () => {
    if (!frame && !api.signal.aborted) frame = requestAnimationFrame(sync);
  };

  const containsControl = (node) => node.nodeType === 1 && findModelRoots(node).length > 0;
  const bodyObserver = new MutationObserver((records) => {
    const added = records.some((r) => [...r.addedNodes].some(containsControl));
    const removed = [...pickers.keys()].some((root) => !root.isConnected);
    if (added || removed) schedule();
  });
  bodyObserver.observe(document.body, { childList: true, subtree: true });
  sync();

  const stopSettings = api.storage.onChange((next) => {
    settings = normalizeSettings(next);
    for (const trigger of badgeMarks.keys()) applyBadge(trigger);
    for (const ctrl of pickers.values()) ctrl.syncSettings();
  });

  const UNINITIALIZED_SESSION = Symbol("uninitialized-session");
  const sessionIdentity = (s) => {
    if (!s || typeof s !== "object") return null;
    const id = s.id ?? s.sessionId ?? s.threadId ?? null;
    if (!id) return null;
    return `${id}|${s.harnessId ?? ""}|${s.workspaceId ?? ""}`;
  };
  // Distinguish "confirmed empty session (null)" from "getActive unavailable (UNINITIALIZED_SESSION)" (P1)
  let lastSessionKey = typeof api.session?.getActive === "function"
    ? sessionIdentity(api.session.getActive())
    : UNINITIALIZED_SESSION;
  const stopSession = typeof api.session?.onChange === "function"
    ? api.session.onChange((nextSession) => {
        const nextKey = sessionIdentity(nextSession);
        // Only invalidate slider caches when session identity actually changes;
        // ignore same-session metadata updates (title, running status, etc.).
        if (lastSessionKey === UNINITIALIZED_SESSION) {
          lastSessionKey = nextKey;
          schedule();
          return;
        }
        if (nextKey === lastSessionKey) {
          schedule();
          return;
        }
        lastSessionKey = nextKey;
        for (const ctrl of pickers.values()) ctrl.onSessionChange();
        schedule();
      })
    : null;

  let stopped = false;
  function stopAll() {
    if (stopped) return;
    stopped = true;
    bodyObserver.disconnect();
    if (frame) cancelAnimationFrame(frame);
    stopSettings?.();
    stopSession?.();
    for (const ctrl of pickers.values()) ctrl.dispose();
    pickers.clear();
    if (!api.signal.aborted) {
      for (const [el, key] of badgeMarks) api.dom.unmark(el, key);
      for (const [el, key] of tierMarks) api.dom.unmark(el, key);
      for (const el of triggerLabels.values()) api.dom.unmark(el, "trigger-label");
      for (const el of triggerEfforts.values()) api.dom.unmark(el, "trigger-effort");
      for (const el of triggerChevrons.values()) api.dom.unmark(el, "trigger-chevron");
      for (const el of hiddenFast) api.dom.unmark(el, "hidden");
    }
    badgeMarks.clear();
    tierMarks.clear();
    triggerLabels.clear();
    triggerEfforts.clear();
    triggerChevrons.clear();
    hiddenFast.clear();
  }

  api.track?.(stopAll);
  api.signal.addEventListener("abort", stopAll, { once: true });
  return stopAll;
}
