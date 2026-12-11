// shared/model-list.mjs — in-popover model list view (web + page)

import { icon } from "./icons.mjs";

export const SEARCH_THRESHOLD = 8;

const TEXT = {
  zh: {
    title: "选择模型",
    back: "返回思考强度",
    search: "搜索模型",
    empty: "没有匹配的模型",
    noModels: "没有可用模型",
    refresh: "刷新模型列表",
    favorite: (m) => `收藏 ${m}`,
    unfavorite: (m) => `取消收藏 ${m}`,
    ambiguous: (m) => `${m}：多个服务商同名，在官方菜单中选择`,
    fastOn: "Fast 已开启 · 点击关闭",
    fastOff: "Fast 已关闭 · 点击开启",
    fastDetail: "Fast 模式：优先处理请求，可能增加额度消耗。",
    ultraOn: "Ultrafast 已开启 · 点击关闭",
    ultraOff: "Ultrafast 已关闭 · 点击开启",
    ultraDetail: "Ultrafast 模式：极速响应，会显著增加额度消耗。",
  },
  en: {
    title: "Select model",
    back: "Back to thinking",
    search: "Search models",
    empty: "No matching models",
    noModels: "No models",
    refresh: "Refresh models",
    favorite: (m) => `Favorite ${m}`,
    unfavorite: (m) => `Unfavorite ${m}`,
    ambiguous: (m) => `${m}: same name under several providers. Pick it in the official menu`,
    fastOn: "Fast is on · Click to disable",
    fastOff: "Fast is off · Click to enable",
    fastDetail: "Fast mode prioritizes requests and may increase usage.",
    ultraOn: "Ultrafast is on · Click to disable",
    ultraOff: "Ultrafast is off · Click to enable",
    ultraDetail: "Ultrafast mode delivers maximum speed with higher usage.",
  },
};

/** True while an IME is composing; Enter then confirms a candidate, not a row. */
export function isComposing(e) {
  return Boolean(e?.isComposing) || e?.keyCode === 229;
}

// Keep search keystrokes away from host-level shortcuts and the composer.
const SILENCED = [
  "keydown", "keypress", "keyup", "beforeinput", "input",
  "compositionstart", "compositionupdate", "compositionend", "change",
];

function el(tag, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  return node;
}

/**
 * Mount the model list.
 * opts: { locale, onSelect(key), onFavorite(key), onRefresh(), onRetry(noticeKey),
 *         onToggleFast(), onBack(), onFilter(), onNavKey(e) }
 */
export function mountModelList(root, opts) {
  let locale = opts.locale || "en";
  const t = () => (locale.startsWith("zh") ? TEXT.zh : TEXT.en);

  const view = el("div", "ces-list");
  view.tabIndex = -1;

  const header = el("div", "ces-list-header");
  const backBtn = el("button", "ces-icon-btn ces-list-back");
  backBtn.type = "button";
  backBtn.append(icon("chevronLeft", { size: 15, strokeWidth: 2 }));
  const heading = el("div", "ces-list-title");
  heading.setAttribute("role", "presentation");
  const refreshBtn = el("button", "ces-icon-btn ces-list-refresh");
  refreshBtn.type = "button";
  refreshBtn.hidden = true;
  const refreshIcon = el("span", "ces-refresh-icon");
  refreshIcon.append(icon("refresh", { size: 14, strokeWidth: 2 }));
  refreshBtn.append(refreshIcon);
  // Fast / Ultrafast stay reachable when there is no slider view to go back to.
  const fastBtn = el("button", "ces-icon-btn ces-list-fast");
  fastBtn.type = "button";
  fastBtn.setAttribute("role", "menuitemcheckbox");
  fastBtn.setAttribute("aria-checked", "false");
  fastBtn.hidden = true;
  fastBtn.append(
    icon("bolt", { size: 15, className: "ces-fast-off" }),
    icon("bolt", { size: 15, filled: true, className: "ces-fast-on" }),
  );
  const ultrafastBtn = el("button", "ces-icon-btn ces-list-ultrafast");
  ultrafastBtn.type = "button";
  ultrafastBtn.setAttribute("role", "menuitemcheckbox");
  ultrafastBtn.setAttribute("aria-checked", "false");
  ultrafastBtn.hidden = true;
  ultrafastBtn.append(
    icon("doubleBolt", { size: 15, strokeWidth: 1.65, className: "ces-fast-off" }),
    icon("doubleBolt", { size: 15, strokeWidth: 1.65, filled: true, className: "ces-fast-on" }),
  );
  let fastState = null;
  header.append(backBtn, heading, fastBtn, ultrafastBtn, refreshBtn);

  // Host load errors and per-provider warnings, each with its own retry.
  const notices = el("div", "ces-notices");
  notices.hidden = true;
  let noticesSig = "";

  const searchRow = el("label", "ces-search");
  searchRow.hidden = true;
  const searchInput = document.createElement("input");
  searchInput.type = "search";
  searchInput.className = "ces-search-input";
  searchInput.autocomplete = "off";
  searchInput.spellcheck = false;
  searchRow.append(icon("search", { size: 15, className: "ces-search-icon" }), searchInput);

  const rows = el("div", "ces-rows");
  rows.setAttribute("role", "group");
  const empty = el("div", "ces-list-empty");
  empty.setAttribute("role", "status");
  empty.hidden = true;

  view.append(header, notices, searchRow, rows, empty);
  root.append(view);

  /** key -> { row, item, check, star, label, searchText } */
  const options = new Map();
  let signature = null;
  let modelCount = 0;
  let destroyed = false;

  function applyFilter() {
    const q = searchRow.hidden ? "" : searchInput.value.trim().toLowerCase();
    let visible = 0;
    for (const o of options.values()) {
      const match = !q || o.searchText.includes(q);
      o.row.hidden = !match;
      if (match) visible++;
    }
    if (modelCount === 0) {
      empty.textContent = t().noModels;
      empty.hidden = false;
    } else {
      empty.textContent = t().empty;
      empty.hidden = visible > 0;
    }
  }

  function rebuild(models) {
    const prevFocus = captureRowFocus();
    options.clear();
    rows.replaceChildren();
    for (const m of models) {
      const row = el("div", "ces-row");
      row.setAttribute("role", "presentation");
      const item = el("button", "ces-row-item");
      item.type = "button";
      item.dataset.modelKey = m.key;
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", "false");
      const label = el("span", "ces-row-label");
      label.textContent = m.label;
      label.title = m.ambiguous ? t().ambiguous(m.label) : m.label;
      if (m.ambiguous) row.dataset.cesAmbiguous = "1";
      const check = icon("check", { size: 15, strokeWidth: 2.2, className: "ces-row-check" });
      item.append(label, check);
      const star = el("button", "ces-star");
      star.type = "button";
      star.dataset.favoriteKey = m.key;
      star.append(icon("star", { size: 14, strokeWidth: 1.9 }));
      row.append(item, star);
      rows.append(row);
      options.set(m.key, {
        row, item, check, star, label: m.label, ambiguous: Boolean(m.ambiguous),
        searchText: `${m.label} ${m.key}`.toLowerCase(),
      });
    }
    return prevFocus;
  }

  function captureRowFocus() {
    const ae = document.activeElement;
    if (!(ae instanceof HTMLElement) || !rows.contains(ae)) return null;
    if (ae.dataset.favoriteKey) return { key: ae.dataset.favoriteKey, role: "star" };
    if (ae.dataset.modelKey) return { key: ae.dataset.modelKey, role: "item" };
    return null;
  }

  function restoreRowFocus(prevFocus) {
    if (!prevFocus) return;
    const o = options.get(prevFocus.key);
    const target = o ? (prevFocus.role === "star" && !o.star.disabled ? o.star : o.item) : null;
    if (target && !target.disabled && !o.row.hidden && target.isConnected) {
      target.focus({ preventScroll: true });
      return;
    }
    if (!view.contains(document.activeElement)) {
      const fallback = (!searchRow.hidden && !searchInput.disabled) ? searchInput : visibleItems()[0];
      fallback?.focus({ preventScroll: true });
    }
  }

  function focusFallback() {
    const candidates = [
      ...(!searchRow.hidden && !searchInput.disabled ? [searchInput] : []),
      ...visibleItems(),
      ...(!backBtn.hidden ? [backBtn] : []),
      ...(!fastBtn.hidden && !fastBtn.disabled ? [fastBtn] : []),
      ...(!ultrafastBtn.hidden && !ultrafastBtn.disabled ? [ultrafastBtn] : []),
      ...(!refreshBtn.hidden ? [refreshBtn] : []),
    ];
    const target = candidates.find((el) => el && el.isConnected);
    if (target) target.focus({ preventScroll: true });
    else view.focus?.({ preventScroll: true });
  }

  function update(state) {
    if (destroyed) return;
    const searchWasFocused = document.activeElement === searchInput;
    const models = state.models ?? [];
    modelCount = models.length;
    // Order-insensitive catalog signature so pure reorders (e.g. favorite pinning)
    // move existing rows via reorder() instead of rebuilding and dropping focus.
    const sig = JSON.stringify(
      models.map((m) => [m.key, m.label, Boolean(m.ambiguous)]).sort((a, b) => a[0].localeCompare(b[0])),
    );
    let rebuiltFocus = null;
    if (sig !== signature) {
      signature = sig;
      rebuiltFocus = rebuild(models);
    }
    reorder(models);
    const txt = t();
    const checkedKey = state.pendingModelKey ?? models.find((m) => m.checked)?.key;
    for (const m of models) {
      const o = options.get(m.key);
      if (!o) continue;
      const checked = m.key === checkedKey;
      o.item.setAttribute("aria-checked", String(checked));
      o.row.dataset.cesChecked = checked ? "1" : "0";
      o.item.disabled = Boolean(state.disabled || m.disabled);
      o.row.dataset.cesDisabled = o.item.disabled ? "1" : "0";
      const favLabel = m.favorite ? txt.unfavorite(m.label) : txt.favorite(m.label);
      o.star.setAttribute("aria-pressed", String(Boolean(m.favorite)));
      o.star.setAttribute("aria-label", favLabel);
      o.star.title = favLabel;
      o.star.disabled = Boolean(m.favoriteDisabled);
    }
    const showSearch = models.length > SEARCH_THRESHOLD;
    searchRow.hidden = !showSearch;
    if (!showSearch && searchInput.value) searchInput.value = "";
    searchInput.disabled = Boolean(state.disabled);
    refreshBtn.hidden = !state.refresh;
    refreshBtn.setAttribute("aria-disabled", String(state.refresh?.disabled ?? true));
    refreshBtn.toggleAttribute("data-ces-refreshing", state.refresh?.refreshing === true);
    backBtn.hidden = !state.canGoBack;
    view.dataset.cesBack = state.canGoBack ? "1" : "0";
    fastState = !state.canGoBack && state.fast
      ? {
          enabled: Boolean(state.fast.enabled),
          mode: state.fast.mode ?? (state.fast.enabled ? "fast" : "standard"),
          hasUltrafast: Boolean(state.fast.hasUltrafast),
          disabled: Boolean(state.fast.disabled || state.disabled),
        }
      : null;
    renderFast();
    applyFilter();
    renderNotices(state.notices ?? []);
    if (rebuiltFocus) restoreRowFocus(rebuiltFocus);
    else if (searchWasFocused && (searchRow.hidden || searchInput.disabled)) focusFallback();
  }

  /**
   * Follow host order (favorites first). Rows are only moved when the order
   * actually changed, and focus inside a row is restored afterwards.
   */
  function reorder(models) {
    const wanted = models.map((m) => options.get(m.key)?.row).filter(Boolean);
    const current = [...rows.children];
    if (wanted.length === current.length && wanted.every((r, i) => r === current[i])) return;
    const focused = rows.contains(document.activeElement) ? document.activeElement : null;
    const scroll = rows.scrollTop;
    for (const r of wanted) rows.append(r);
    rows.scrollTop = scroll;
    if (focused && focused.isConnected && document.activeElement !== focused) {
      focused.focus({ preventScroll: true });
    }
  }

  function renderFast() {
    fastBtn.hidden = !fastState;
    ultrafastBtn.hidden = !fastState?.hasUltrafast;
    if (!fastState) return;
    const txt = t();
    const mode = fastState.mode ?? (fastState.enabled ? "fast" : "standard");
    const fastOn = mode === "fast";
    const ultraOn = mode === "ultrafast";
    const fastLabel = fastOn ? txt.fastOn : txt.fastOff;
    fastBtn.disabled = fastState.disabled;
    fastBtn.dataset.cesOn = fastOn ? "1" : "0";
    fastBtn.dataset.cesMode = mode;
    fastBtn.setAttribute("aria-checked", String(fastOn));
    fastBtn.setAttribute("aria-label", fastLabel);
    fastBtn.title = `${fastLabel}\n${txt.fastDetail}`;
    if (fastState.hasUltrafast) {
      const ultraLabel = ultraOn ? txt.ultraOn : txt.ultraOff;
      ultrafastBtn.disabled = fastState.disabled;
      ultrafastBtn.dataset.cesOn = ultraOn ? "1" : "0";
      ultrafastBtn.setAttribute("aria-checked", String(ultraOn));
      ultrafastBtn.setAttribute("aria-label", ultraLabel);
      ultrafastBtn.title = `${ultraLabel}\n${txt.ultraDetail}`;
    }
  }

  function renderNotices(list) {
    const sig = JSON.stringify(list.map((n) => [n.key, n.retryLabel, Boolean(n.retryDisabled)]));
    if (sig === noticesSig) return;
    noticesSig = sig;
    const hadFocus = notices.contains(document.activeElement);
    const focusedKey = hadFocus ? document.activeElement?.dataset?.noticeKey : null;
    notices.replaceChildren();
    for (const n of list) {
      const bar = el("div", "ces-notice");
      bar.dataset.cesKind = n.kind;
      bar.setAttribute("role", n.kind === "error" ? "alert" : "status");
      const msg = el("span", "ces-notice-text");
      msg.textContent = n.message;
      bar.append(msg);
      if (n.retryLabel) {
        const retry = el("button", "ces-notice-retry");
        retry.type = "button";
        retry.dataset.noticeKey = n.key;
        retry.textContent = n.retryLabel;
        retry.disabled = Boolean(n.retryDisabled);
        bar.append(retry);
      }
      notices.append(bar);
    }
    notices.hidden = list.length === 0;
    if (hadFocus) {
      const buttons = [...notices.querySelectorAll("button[data-notice-key]")].filter((b) => !b.disabled);
      const match = focusedKey ? buttons.find((b) => b.dataset.noticeKey === focusedKey) : null;
      const nextRetry = match ?? buttons[0] ?? null;
      if (nextRetry) nextRetry.focus({ preventScroll: true });
      else focusFallback();
    }
  }

  function syncText() {
    const txt = t();
    heading.textContent = txt.title;
    backBtn.setAttribute("aria-label", txt.back);
    backBtn.title = txt.back;
    refreshBtn.setAttribute("aria-label", txt.refresh);
    refreshBtn.title = txt.refresh;
    renderFast();
    searchInput.placeholder = txt.search;
    searchInput.setAttribute("aria-label", txt.search);
    for (const o of options.values()) {
      const pressed = o.star.getAttribute("aria-pressed") === "true";
      const favLabel = pressed ? txt.unfavorite(o.label) : txt.favorite(o.label);
      o.star.setAttribute("aria-label", favLabel);
      o.star.title = favLabel;
    }
    applyFilter();
  }
  syncText();

  const visibleItems = () =>
    [...options.values()].filter((o) => !o.row.hidden && !o.item.disabled).map((o) => o.item);

  function revealChecked() {
    const o = [...options.values()].find((x) => x.item.getAttribute("aria-checked") === "true");
    if (!o || o.row.hidden) return;
    const top = o.row.offsetTop - rows.offsetTop;
    const bottom = top + o.row.offsetHeight;
    if (top < rows.scrollTop) rows.scrollTop = top;
    else if (bottom > rows.scrollTop + rows.clientHeight) rows.scrollTop = bottom - rows.clientHeight;
  }

  function onClick(e) {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const star = target.closest("button[data-favorite-key]");
    if (star) {
      e.preventDefault();
      e.stopPropagation();
      if (!star.disabled) opts.onFavorite?.(star.dataset.favoriteKey);
      return;
    }
    const item = target.closest("button[data-model-key]");
    if (item && !item.disabled) {
      e.preventDefault();
      opts.onSelect?.(item.dataset.modelKey);
    }
  }

  function onRefresh(e) {
    e.preventDefault();
    e.stopPropagation();
    if (refreshBtn.getAttribute("aria-disabled") === "true") return;
    opts.onRefresh?.();
  }

  function onFastClick(e) {
    e.preventDefault();
    if (!fastState || fastState.disabled) return;
    opts.onToggleFast?.("fast");
  }

  function onUltrafastClick(e) {
    e.preventDefault();
    if (!fastState || fastState.disabled || !fastState.hasUltrafast) return;
    opts.onToggleFast?.("ultrafast");
  }

  function onNoticeClick(e) {
    const btn = e.target instanceof Element ? e.target.closest("button[data-notice-key]") : null;
    if (!btn || btn.disabled) return;
    e.preventDefault();
    e.stopPropagation();
    opts.onRetry?.(btn.dataset.noticeKey);
  }

  function onBack(e) {
    e.preventDefault();
    opts.onBack?.();
  }

  function onSearchInput() {
    applyFilter();
    rows.scrollTop = 0;
    opts.onFilter?.();
  }

  function onSearchKey(e) {
    if (isComposing(e)) return;
    if (e.key === "Enter") {
      const first = visibleItems()[0];
      if (first) {
        e.preventDefault();
        first.click();
      }
    }
  }

  // The composer may try to steal focus back; keep it in the search box only when allowed.
  function onSearchBlur(e) {
    if (!opts.isActive?.()) return;
    if (opts.allowRefocus && !opts.allowRefocus()) return;
    const dest = e?.relatedTarget ?? document.activeElement;
    const toComposer = dest === null || dest === document.body ||
      (dest instanceof Element && dest.closest('textarea, [contenteditable="true"], [role="textbox"]'));
    if (!toComposer) return;
    requestAnimationFrame(() => {
      if (destroyed || !opts.isActive?.() || searchRow.hidden) return;
      if (opts.allowRefocus && !opts.allowRefocus()) return;
      const cur = document.activeElement;
      const curIsComposer = cur === null || cur === document.body ||
        (cur instanceof Element && cur.closest('textarea, [contenteditable="true"], [role="textbox"]'));
      if (curIsComposer && !view.contains(cur)) searchInput.focus({ preventScroll: true });
    });
  }

  // Navigation keys still reach the popover shell; everything stops here.
  const silence = (e) => {
    if (e.type === "keydown" && !e.defaultPrevented && !isComposing(e)) opts.onNavKey?.(e);
    e.stopPropagation();
  };

  rows.addEventListener("click", onClick);
  refreshBtn.addEventListener("click", onRefresh);
  backBtn.addEventListener("click", onBack);
  fastBtn.addEventListener("click", onFastClick);
  ultrafastBtn.addEventListener("click", onUltrafastClick);
  notices.addEventListener("click", onNoticeClick);
  searchInput.addEventListener("input", onSearchInput);
  searchInput.addEventListener("keydown", onSearchKey);
  searchInput.addEventListener("blur", onSearchBlur);
  for (const type of SILENCED) searchInput.addEventListener(type, silence);

  return {
    el: view,
    update,
    updateLocale(next) {
      if (destroyed || !next || next === locale) return;
      locale = next;
      syncText();
    },
    clearSearch() {
      if (!searchInput.value) return;
      searchInput.value = "";
      applyFilter();
    },
    /** Focus the search box, the checked row or the first row. */
    focusInitial(keyboard) {
      revealChecked();
      if (!searchRow.hidden) {
        searchInput.focus({ preventScroll: true });
        return true;
      }
      if (!keyboard) return false;
      const items = visibleItems();
      const target = items.find((i) => i.getAttribute("aria-checked") === "true") ?? items[0];
      target?.focus({ preventScroll: true });
      return Boolean(target);
    },
    resetScroll() { rows.scrollTop = 0; },
    revealChecked,
    searchInput,
    /** All Tab stops of this view. */
    focusables() {
      const out = [];
      if (!backBtn.hidden) out.push(backBtn);
      if (!fastBtn.hidden && !fastBtn.disabled) out.push(fastBtn);
      if (!ultrafastBtn.hidden && !ultrafastBtn.disabled) out.push(ultrafastBtn);
      if (!refreshBtn.hidden) out.push(refreshBtn);
      for (const b of notices.querySelectorAll("button[data-notice-key]")) if (!b.disabled) out.push(b);
      if (!searchRow.hidden && !searchInput.disabled) out.push(searchInput);
      for (const o of options.values()) {
        if (o.row.hidden) continue;
        if (!o.item.disabled) out.push(o.item);
        if (!o.star.disabled) out.push(o.star);
      }
      return out;
    },
    /** Arrow-key stops: search box + rows. */
    arrowStops() {
      return [...(searchRow.hidden ? [] : [searchInput]), ...visibleItems()];
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      rows.removeEventListener("click", onClick);
      refreshBtn.removeEventListener("click", onRefresh);
      backBtn.removeEventListener("click", onBack);
      fastBtn.removeEventListener("click", onFastClick);
      ultrafastBtn.removeEventListener("click", onUltrafastClick);
      notices.removeEventListener("click", onNoticeClick);
      searchInput.removeEventListener("input", onSearchInput);
      searchInput.removeEventListener("keydown", onSearchKey);
      searchInput.removeEventListener("blur", onSearchBlur);
      for (const type of SILENCED) searchInput.removeEventListener(type, silence);
      view.remove();
    },
  };
}
