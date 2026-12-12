// web/index.mjs — Claude Effort Slider, web entry
//
// One popover, two views: the effort slider (default) and the model list. The
// host's own model control stays the source of truth: its official menu is
// opened invisibly for a moment to read state or click an option, so
// selection, favorites, refresh and errors are still handled by CodexHost.

import { normalizeTiers, canonicalId, orderStops, isExtremeId } from "../shared/tiers.mjs";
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
  /** Throw out of a running task once the control is gone, so nothing else gets clicked. */
  const ensureAlive = () => {
    if (signal.aborted) throw new DisposedError();
  };
  const wait = (read, timeout) => waitFor(read, timeout, signal);
  /** Click a host element only while this control is alive. */
  const press = (el) => {
    ensureAlive();
    el.click();
  };

  let lists = { thinking: [], models: [], refresh: null, notices: [], loaded: false };
  let working = 0;
  let driving = false;
  let drivingMenu = null;
  let drivingMenuClosed = false;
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
    working += 1;
    selectionFailed = false;
    notify();
    const next = queue
      .then(() => (alive() ? task() : undefined))
      .catch((err) => {
        if (err instanceof DisposedError || !alive()) return;
        console.error("[claude-effort-slider] driving the host model menu failed", err);
      })
      .finally(() => {
        working -= 1;
        notify();
      });
    queue = next;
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

  function closeDrivenMenuOnce() {
    if (!driving || drivingMenuClosed) return false;
    drivingMenuClosed = true;
    const current = menuElement();
    const owned = Boolean(drivingMenu && current === drivingMenu);
    if (owned) trigger()?.click();
    drivingMenu = null;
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
      if (ownedMenu) {
        (fastButton() ?? drivingSpeedButton)?.click();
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
    acquireDriving();
    try {
      press(button);
      const menu = await wait(menuElement, UI_TIMEOUT_MS);
      ensureAlive();
      if (!menu) return;
      drivingMenu = menu;
      await wait(() => menu.getAttribute("aria-busy") === "false" || !menu.isConnected, SETTLE_TIMEOUT_MS);
      ensureAlive();
      if (handoffVisible) return;
      if (menu.isConnected) await task(menu);
    } finally {
      document.removeEventListener("focusin", onDrivingFocusIn, true);
      // Cleanup only: close only the exact official menu opened by this task, at most once.
      const closedOurs = closeDrivenMenuOnce();
      if (alive() && closedOurs) await wait(() => menuElement() === null, UI_TIMEOUT_MS);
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
    lists = {
      thinking,
      models,
      notices: readNotices(menu),
      refresh: refresh
        ? { disabled: refresh.getAttribute("aria-disabled") === "true", refreshing: findLocal(refresh, "spinning") !== null }
        : null,
      loaded: true,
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
    subscribe(listener, ignore) {
      listeners.add(listener);
      const prefix = `data-cx-ext-${api.id ?? "claude-effort-slider"}-`;
      const observer = new MutationObserver((records) => {
        if (!alive()) return;
        const relevant = records.some((r) => {
          if (ignore(r.target)) return false;
          if (r.type === "attributes") return !r.attributeName?.startsWith(prefix);
          if (r.type === "childList") return [...r.addedNodes, ...r.removedNodes].some((n) => !ignore(n));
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
    prepare: () => run(() => withMenu(readLists)),
    read() {
      const button = trigger();
      const fast = fastButton();
      return {
        modelLabel: text(labelEl()) || modelNameFromTriggerAria(button),
        effortText: text(effortEl()),
        busy: working > 0 || nativeBusy(),
        working: working > 0,
        disabled: button?.disabled ?? true,
        selectionFailed,
        loaded: lists.loaded,
        thinking: lists.thinking,
        models: lists.models,
        refresh: lists.refresh,
        notices: lists.notices,
        fast: readFastState(fast),
      };
    },
    selectThinking(stop) {
      if (!alive()) return false;
      void run(async () => {
        let clicked = false;
        await withMenu(async (menu) => {
          const btn = findThinkingButton(menu, stop);
          if (btn && !btn.disabled) {
            press(btn);
            clicked = true;
          }
        });
        if (clicked) await settle(() => true);
        else await withMenu(readLists);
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
        await untilDone(() => fav.isConnected && fav.disabled, UI_TIMEOUT_MS, signal);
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
        const markSpeedNode = (node) => {
          if (node?.nodeType !== 1 || existingBodyChildren.has(node) || drivenSpeedNodes.has(node)) return;
          if (node.matches('[role="menu"][data-menu-material], [data-menu-backing]')) {
            if (!api.signal.aborted) api.dom.mark(node, "driving-menu");
            drivenSpeedNodes.add(node);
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
          for (const r of records) {
            for (const n of r.addedNodes) markSpeedNode(n);
          }
        });
        drivingSpeedObserver.observe(document.body, { childList: true });
        try {
          press(fresh);
          const menu = await wait(findOwnedSpeedMenu, UI_TIMEOUT_MS);
          ensureAlive();
          if (!menu) return;
          markSpeedNode(menu);
          for (const child of document.body.children) markSpeedNode(child);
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
          if (alive() && (closedOurs || findOwnedSpeedMenu() !== null)) {
            await wait(() => findOwnedSpeedMenu() === null, UI_TIMEOUT_MS);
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
        await untilDone(() => btn.isConnected && btn.getAttribute("aria-disabled") === "true", SETTLE_TIMEOUT_MS, signal);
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
      closeDrivenMenuOnce();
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
  let hiddenFastEl = null;
  let boundTrigger = null;
  let preparing = false;
  let nativeFallback = false; // true when the host menu is used instead of our popover
  let pendingModelKey = null;
  let tierHoldUntilIdle = false;
  let previewTierKey = null;
  let lockedAnchorRect = null;
  let renderFrame = 0;

  function tierBucketFromId(id, maxed) {
    if (maxed) {
      return ctx.settings().ultraStyle === "claude-terracotta" ? "maxed-terracotta" : "maxed-violet";
    }
    const norm = String(id || "").toLowerCase();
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
    return norm ? "high" : null;
  }

  function resolveTriggerTier(next) {
    if (previewTierKey && (isOpen() || tierHoldUntilIdle)) return previewTierKey;
    if (next.loaded) {
      const options = orderStops(next.thinking);
      if (options.length === 0) return null;
      const checked = options.find((o) => o.checked);
      const tiers = normalizeTiers(options, checked?.id ?? null);
      if (tiers.isAuto) return "auto";
      if (tiers.currentIndex < 0) return null;
      const stop = tiers.stops[tiers.currentIndex];
      const isTop = tiers.stops.length >= 2 && tiers.currentIndex === tiers.stops.length - 1;
      return tierBucketFromId(stop?.id, isTop || isExtremeId(stop?.id));
    }
    if (next.effortText) {
      const cid = canonicalId(next.effortText);
      return tierBucketFromId(cid, isExtremeId(cid));
    }
    return null;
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
      onSelectTier(stop, isAuto) {
        const state = native.read();
        if (state.disabled) return false;
        tierHoldUntilIdle = true;
        native.selectThinking(stop);
        return true;
      },
      onPreviewTier(stop, isAuto, maxed) {
        previewTierKey = isAuto ? "auto" : tierBucketFromId(stop?.id, maxed);
        const trigger = native.trigger();
        if (trigger) ctx.applyTriggerTier(trigger, native.labelEl(), previewTierKey);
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
      currentIndex: tiers.currentIndex,
      isAuto: tiers.isAuto,
      modelName: pendingLabel ?? next.modelLabel,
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
    ctx.applyTriggerTier(trigger, native.labelEl(), resolveTriggerTier(next));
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
      fastMount?.dispose?.();
      fastMount = api.dom.mount(trigger, "prepend");
      if (fastMount?.container) {
        fastMount.container.classList.add("ces-trigger-fast-mount");
        fastMark ??= icon("bolt", { size: 13, filled: true, className: "ces-trigger-fast" });
        ultrafastMark ??= icon("doubleBolt", { size: 14, strokeWidth: 1.65, filled: true, className: "ces-trigger-fast ces-trigger-ultrafast" });
        fastMount.container.append(fastMark, ultrafastMark);
      }
    }
    const mode = next.fast?.mode ?? "standard";
    if (fastMark) {
      fastMark.dataset.cesMode = mode;
      fastMark.style.display = mode === "fast" ? "" : "none";
    }
    if (ultrafastMark) {
      ultrafastMark.dataset.cesMode = mode;
      ultrafastMark.style.display = mode === "ultrafast" ? "" : "none";
    }
    if (fastMount?.container) fastMount.container.hidden = !next.fast?.enabled;
  }

  function render() {
    if (disposed || api.signal.aborted) return;
    const visible = native.root.isConnected && native.root.style.display !== "none";
    if (!visible) {
      close();
      return;
    }
    const next = native.read();
    syncTrigger(next);
    if (!picker) return;
    if (!next.working && tierHoldUntilIdle && !next.busy) {
      tierHoldUntilIdle = false;
      if (!isOpen()) previewTierKey = null;
    }
    const keepContent = isOpen() && next.busy && next.models.length === 0;
    if (!keepContent) picker.update(buildState(next));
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
    native.prepare().then(() => {
      preparing = false;
      if (!disposed && !api.signal.aborted) show(keyboard);
    });
  }

  function close() {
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
      if (trigger) ctx.applyTriggerTier(trigger, native.labelEl(), resolveTriggerTier(native.read()));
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
  const isOwnNode = (node) => Boolean(
    (fastMount?.container && (node === fastMount.container || fastMount.container.contains(node)))
    || (popoverMount?.container && (node === popoverMount.container || popoverMount.container.contains(node))),
  );
  const unsubscribe = native.subscribe(scheduleRender, isOwnNode);
  render();

  return {
    native,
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
      fastMount?.dispose?.();
      fastMount = null;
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
  const tierLabels = new Set(); // labelEl marked with trigger-label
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

  function applyTriggerTier(trigger, label, tierKey) {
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
    if (label && !tierLabels.has(label)) {
      api.dom.mark(label, "trigger-label");
      tierLabels.add(label);
    }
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
    for (const el of tierLabels) {
      if (!el.isConnected) {
        api.dom.unmark(el, "trigger-label");
        tierLabels.delete(el);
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

  const stopSession = typeof api.session?.onChange === "function"
    ? api.session.onChange(() => schedule())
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
      for (const el of tierLabels) api.dom.unmark(el, "trigger-label");
      for (const el of hiddenFast) api.dom.unmark(el, "hidden");
    }
    badgeMarks.clear();
    tierMarks.clear();
    tierLabels.clear();
    hiddenFast.clear();
  }

  api.track?.(stopAll);
  api.signal.addEventListener("abort", stopAll, { once: true });
  return stopAll;
}
