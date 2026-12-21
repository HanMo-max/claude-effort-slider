// page/index.mjs — Claude Effort Studio

import {
  normalizeSettings,
  applySettingAttrs,
  resolveEffectiveLocale,
} from "../shared/settings.mjs";
import { mountPickerView } from "../shared/picker-view.mjs";

// ── Localisation ──────────────────────────────────────────────────────────

const L = {
  en: {
    title: "Claude Effort Studio",
    subtitle: "Live preview and preferences for the Effort Slider",
    previewHeading: "Live Preview",
    previewDesc: "Drag to feel the magnetic snap, pull past Ultra and hold 1s (or click ∞) to engage Persistent orbital mode. Click the model name to switch models; top bolts toggle Fast / Ultrafast.",
    prefHeading: "Preferences",
    layoutLabel: "Tier layout",
    layoutAstra: "GPT-6.3 Astra (∞)",
    layout6: "6-tier (Codex)",
    layout4: "4-tier (Claude)",
    layoutAuto: "With Auto",
    themeLabel: "Preview theme",
    themeLight: "Light",
    themeDark: "Dark",
    languageLabel: "Display language",
    langAuto: "Follow host",
    langZh: "中文",
    langEn: "English",
    ultraStyleLabel: "Maxed-out animation",
    ultraCodex: "Codex flowing violet (default)",
    ultraClaude: "Claude flowing terracotta",
    titleFontLabel: "Title typeface",
    fontSans: "Sans-serif (Codex 1:1)",
    fontSerif: "Serif (Claude editorial)",
    badgeStyleLabel: "Composer pill",
    badgeMinimal: "Clean minimal (default)",
    badgeDot: "Warm dot accent",
    magnetLabel: "Magnetic detents",
    motionLabel: "Enable spring & flow motion",
    noteHeading: "Notes",
    noteCS: "Runs on its own with a built-in Claude palette that follows the host's light or dark theme. Best paired with Claude Style.",
    noteMTP: "⚠ If intelligence-picker or model-tier-picker is also enabled, disable it first. They replace the same model menu.",
    saved: "Saved",
    modelRowAstra: "GPT-6.3 Astra",
    modelRow6: "ChatGPT 6.2 Sol",
    modelRow4: "Claude 4.5 Sonnet",
  },
  "zh-CN": {
    title: "Claude 思考滑杆工作室",
    subtitle: "1:1 实时预览与偏好配置",
    previewHeading: "实时预览台",
    previewDesc: "左右拖动感受磁吸与弹簧手感；拖过 Ultra 继续右拉并按住 1 秒（或直接点击右侧 ∞）即可激活持续模式与星尘环流。点击模型名切换模型，顶部闪电切换 Fast / Ultrafast。",
    prefHeading: "偏好配置",
    layoutLabel: "档位布局",
    layoutAstra: "GPT-6.3 Astra (持续)",
    layout6: "6 档（Codex）",
    layout4: "4 档（Claude）",
    layoutAuto: "含自动档",
    themeLabel: "预览主题",
    themeLight: "浅色",
    themeDark: "深色",
    languageLabel: "显示语言",
    langAuto: "跟随宿主",
    langZh: "中文",
    langEn: "English",
    ultraStyleLabel: "拉满动效风格",
    ultraCodex: "Codex 流光紫（默认）",
    ultraClaude: "Claude 暖陶土流光",
    titleFontLabel: "标题字体",
    fontSans: "无衬线体（Codex 1:1）",
    fontSerif: "衬线体（Claude 编辑风）",
    badgeStyleLabel: "输入框模型按钮",
    badgeMinimal: "极简无修饰（默认）",
    badgeDot: "暖陶土圆点",
    magnetLabel: "磁吸刻度阻力",
    motionLabel: "启用弹簧与拉满流光动效",
    noteHeading: "说明",
    noteCS: "独立运行，内置 Claude 配色并跟随宿主明暗主题。搭配 Claude 风格主题食用风味更佳。",
    noteMTP: "⚠ 若同时启用了 intelligence-picker（Codex 风格模型选择器）或 model-tier-picker（思考换挡），请先关闭它们，它们接管的是同一个模型菜单。",
    saved: "已保存",
    modelRowAstra: "GPT-6.3 Astra",
    modelRow6: "ChatGPT 6.2 Sol",
    modelRow4: "Claude 4.5 Sonnet",
  },
};

// Demo catalog for the preview (> 8 entries so search shows up).
const DEMO_MODELS = [
  "GPT-6.3 Astra", "ChatGPT 6.2 Sol", "Claude 4.5 Sonnet", "Claude Opus 5.5", "Claude Haiku 5.5",
  "Gemini 3 Pro", "DeepSeek V4", "Qwen 3.5 Max", "Kimi K3", "GLM 5", "Grok 5",
];
const NO_THINKING_MODELS = new Set(["Grok 5", "GLM 5"]);
const PERSISTENT_MODELS = new Set(["GPT-6.3 Astra"]);
const ULTRAFAST_MODELS = new Set(["GPT-6.3 Astra", "ChatGPT 6.2 Sol"]);

function modelCapabilities(modelName, layoutKey) {
  const noThinking = NO_THINKING_MODELS.has(modelName);
  if (noThinking) {
    return { noThinking: true, preset: null, hasAuto: false, hasPersistent: false, hasUltrafast: false };
  }
  const isAstra = PERSISTENT_MODELS.has(modelName);
  const isUltrafast = ULTRAFAST_MODELS.has(modelName);
  if (layoutKey === "layoutAuto") {
    return {
      noThinking: false,
      preset: "layoutAuto",
      hasAuto: true,
      hasPersistent: isAstra,
      hasUltrafast: false,
    };
  }
  if (layoutKey === "layout4") {
    return {
      noThinking: false,
      preset: "layout4",
      hasAuto: false,
      hasPersistent: isAstra,
      hasUltrafast: false,
    };
  }
  return {
    noThinking: false,
    preset: layoutKey === "layoutAstra" ? "layoutAstra" : "layout6",
    hasAuto: false,
    hasPersistent: isAstra,
    hasUltrafast: isUltrafast,
  };
}

function getTierPreset(key, isZh) {
  const presets = {
    layoutAstra: [
      { id: "low",    nativeLabel: isZh ? "轻度" : "Low"        },
      { id: "medium", nativeLabel: isZh ? "中"   : "Medium"     },
      { id: "high",   nativeLabel: isZh ? "高"   : "High"       },
      { id: "xhigh",  nativeLabel: isZh ? "极高" : "Extra High" },
      { id: "max",    nativeLabel: "Max"   },
      { id: "ultra",  nativeLabel: "Ultra" },
    ],
    layout6: [
      { id: "low",    nativeLabel: isZh ? "轻度" : "Low"       },
      { id: "medium", nativeLabel: isZh ? "中"   : "Medium"    },
      { id: "high",   nativeLabel: isZh ? "高"   : "High"      },
      { id: "xhigh",  nativeLabel: isZh ? "极高" : "Extra High" },
      { id: "max",    nativeLabel: "Max"   },
      { id: "ultra",  nativeLabel: "Ultra" },
    ],
    layout4: [
      { id: "low",    nativeLabel: isZh ? "轻度" : "Low"    },
      { id: "medium", nativeLabel: isZh ? "中"   : "Medium" },
      { id: "high",   nativeLabel: isZh ? "高"   : "High"   },
      { id: "max",    nativeLabel: "Max" },
    ],
    layoutAuto: [
      { id: "low",    nativeLabel: isZh ? "轻度" : "Low"    },
      { id: "medium", nativeLabel: isZh ? "中"   : "Medium" },
      { id: "high",   nativeLabel: isZh ? "高"   : "High"   },
      { id: "max",    nativeLabel: "Max" },
    ],
  };
  return presets[key] ?? presets.layoutAstra;
}

// ── mount ─────────────────────────────────────────────────────────────────

export async function mount(root, api) {
  let disposed = false;
  let hostLocale = api.locale ?? "en";
  let settings = normalizeSettings(await api.storage.get());

  if (disposed || api.signal?.aborted) {
    return () => {};
  }

  let locale = resolveEffectiveLocale(settings, hostLocale);
  let previewLayout = "layoutAstra";
  let previewDark = api.colorScheme === "dark";
  let sliderInstance = null;
  // Preview-only state (never persisted)
  let demoModel = null;
  let demoFavorites = new Set(["GPT-6.3 Astra", "Claude 4.5 Sonnet"]);
  let demoFastMode = "standard";
  let demoRefreshing = false;
  let demoIndex = null;
  let demoAuto = false;
  let demoPersistent = false;
  let refreshTimer = null;
  let savedTimer = null;
  let previewStage = null;
  let composerPillEl = null;
  let savedEl = null;

  function demoState() {
    const isZh = locale === "zh-CN";
    const t = L[locale];
    const defaultModel =
      previewLayout === "layoutAstra" ? t.modelRowAstra
      : previewLayout === "layout6" ? t.modelRow6
      : t.modelRow4;
    const current = demoModel ?? defaultModel;
    const caps = modelCapabilities(current, previewLayout);
    const stops = caps.noThinking ? [] : getTierPreset(caps.preset, isZh);
    const autoOption = caps.hasAuto
      ? { id: "auto", nativeLabel: isZh ? "自动" : "Auto" }
      : null;
    const persistentOption = caps.hasPersistent
      ? { id: "persistent", nativeLabel: "Persistent" }
      : null;

    // Clamp preview state against the active model's real capabilities (P2-12)
    if (!persistentOption && demoPersistent) demoPersistent = false;
    if (!autoOption && demoAuto) demoAuto = false;
    if (!caps.hasUltrafast && demoFastMode === "ultrafast") demoFastMode = "standard";

    const fav = DEMO_MODELS.filter((m) => demoFavorites.has(m));
    const rest = DEMO_MODELS.filter((m) => !demoFavorites.has(m));
    const defaultIndex = (caps.preset === "layoutAstra" || caps.preset === "layout6") ? 3 : 2;
    const isPersistent = Boolean(demoPersistent && persistentOption);
    const isAuto = Boolean(demoAuto && autoOption && !isPersistent);
    return {
      stops,
      autoOption,
      persistentOption,
      currentIndex: (isAuto || isPersistent || stops.length === 0)
        ? -1
        : Math.min(demoIndex ?? defaultIndex, Math.max(0, stops.length - 1)),
      isAuto,
      isPersistent,
      modelName: current,
      models: [...fav, ...rest].map((label) => ({
        key: label, label, checked: label === current, disabled: false,
        favorite: demoFavorites.has(label), favoriteDisabled: false,
      })),
      fast: {
        enabled: demoFastMode !== "standard",
        mode: demoFastMode,
        hasUltrafast: caps.hasUltrafast,
        disabled: false,
      },
      refresh: { disabled: demoRefreshing, refreshing: demoRefreshing },
      disabled: false,
    };
  }

  function updateComposerPreview(stop, isAuto, maxed) {
    if (!composerPillEl) return;
    const st = demoState();
    const noThinking = st.stops.length === 0;
    const isPers = !noThinking && (stop?.id === "persistent" || (!stop && st.isPersistent));
    let tierKey = "neutral";
    if (noThinking) tierKey = "neutral";
    else if (isPers) tierKey = "persistent";
    else if (isAuto) tierKey = "auto";
    else if (maxed) tierKey = settings.ultraStyle === "claude-terracotta" ? "maxed-terracotta" : "maxed-violet";
    else if (stop?.id) tierKey = stop.id;
    else tierKey = "high";

    composerPillEl.dataset.tier = tierKey;
    composerPillEl.dataset.badge = settings.badgeStyle;
    composerPillEl.dataset.fastMode = st.fast?.mode ?? "standard";
    composerPillEl.dataset.motion = settings.motionEnabled ? "1" : "0";

    const nameEl = composerPillEl.querySelector(".ces-page__composer-model");
    const tagEl = composerPillEl.querySelector(".ces-page__composer-persistent");
    const boltEl = composerPillEl.querySelector(".ces-page__composer-bolt");
    if (nameEl) nameEl.textContent = st.modelName;
    if (tagEl) tagEl.hidden = !isPers;
    if (boltEl) {
      boltEl.hidden = !st.fast?.enabled;
      boltEl.textContent = st.fast?.mode === "ultrafast" ? "⚡⚡" : "⚡";
    }
  }

  function refreshPreview() {
    if (!disposed && sliderInstance) {
      const st = demoState();
      sliderInstance.update(st);
      const stop = st.isPersistent
        ? st.persistentOption
        : (st.isAuto ? null : st.stops[st.currentIndex]);
      const maxed = !st.isPersistent && !st.isAuto && st.stops.length >= 2 && st.currentIndex === st.stops.length - 1;
      updateComposerPreview(stop, st.isAuto, maxed);
    }
  }

  function buildPreview() {
    if (disposed || !previewStage) return;
    if (sliderInstance) {
      sliderInstance.destroy();
      sliderInstance = null;
    }
    previewStage.replaceChildren();
    previewStage.dataset.dark = previewDark ? "1" : "0";

    const host = document.createElement("div");
    host.className = "ces-host";
    applySettingAttrs(host, settings);

    composerPillEl = document.createElement("div");
    composerPillEl.className = "ces-page__composer-pill";
    composerPillEl.innerHTML = `
      <span class="ces-page__composer-dot" aria-hidden="true"></span>
      <span class="ces-page__composer-bolt" aria-hidden="true" hidden>⚡</span>
      <span class="ces-page__composer-model"></span>
      <span class="ces-page__composer-persistent" hidden>Persistent</span>
      <span class="ces-page__composer-caret" aria-hidden="true">⌄</span>
    `;

    const stack = document.createElement("div");
    stack.className = "ces-page__preview-stack";
    stack.append(host, composerPillEl);
    previewStage.append(stack);

    sliderInstance = mountPickerView(host, {
      settings,
      locale,
      signal: api.signal,
      onSelectTier(stop, isAuto) {
        if (stop?.id === "persistent") {
          demoPersistent = true;
          demoAuto = false;
        } else {
          demoPersistent = false;
          demoAuto = Boolean(isAuto);
          if (!isAuto) demoIndex = demoState().stops.findIndex((s) => s.id === stop.id);
        }
        return true;
      },
      onPreviewTier(stop, isAuto, maxed) {
        updateComposerPreview(stop, isAuto, maxed);
      },
      onToggleFast(mode = "fast") {
        const want = mode === "ultrafast" ? "ultrafast" : "fast";
        demoFastMode = demoFastMode === want ? "standard" : want;
        refreshPreview();
      },
      onSelectModel(key) {
        const wasCurrent = key === demoState().modelName;
        if (!wasCurrent) {
          demoModel = key;
          demoPersistent = false;
          demoAuto = false;
          demoIndex = null;
          const nextCaps = modelCapabilities(key, previewLayout);
          if (!nextCaps.hasUltrafast && demoFastMode === "ultrafast") {
            demoFastMode = "standard";
          }
        }
        refreshPreview();
        if (sliderInstance.sliderAvailable()) sliderInstance.setView("slider", { focus: true });
        else if (wasCurrent) sliderInstance.focus(true);
      },
      onFavorite(key) {
        if (demoFavorites.has(key)) demoFavorites.delete(key);
        else demoFavorites.add(key);
        refreshPreview();
      },
      onRefresh() {
        demoRefreshing = true;
        refreshPreview();
        clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
          demoRefreshing = false;
          refreshPreview();
        }, 1200);
      },
      onClose() {
        sliderInstance?.reset();
        refreshPreview();
        sliderInstance?.focus(true);
      },
      allowSearchRefocus: () => false,
    });
    refreshPreview();
  }

  function showSaved() {
    if (disposed || !savedEl) return;
    clearTimeout(savedTimer);
    savedEl.textContent = L[locale].saved;
    savedTimer = setTimeout(() => {
      if (!disposed && savedEl) savedEl.textContent = "";
    }, 2000);
  }

  async function saveSetting(key, value) {
    if (disposed) return;
    settings = normalizeSettings({ ...settings, [key]: value });
    const nextLocale = resolveEffectiveLocale(settings, hostLocale);
    const localeChanged = nextLocale !== locale;
    locale = nextLocale;
    await api.storage.set(settings);
    if (disposed) return;
    if (localeChanged) {
      renderPage();
    } else {
      buildPreview();
    }
    showSaved();
  }

  function row(label, control) {
    const r = document.createElement("div");
    r.className = "ces-page__pref-row";
    const lEl = document.createElement("label");
    lEl.className = "ces-page__pref-label";
    lEl.textContent = label;
    if (control.id) lEl.htmlFor = control.id;
    r.append(lEl, control);
    return r;
  }

  function select(id, options, value, onChange) {
    const s = document.createElement("select");
    s.id = id;
    s.className = "ces-page__select";
    options.forEach(([v, l]) => {
      const o = document.createElement("option");
      o.value = v;
      o.textContent = l;
      if (v === value) o.selected = true;
      s.append(o);
    });
    s.addEventListener("change", () => onChange(s.value));
    return s;
  }

  function toggle(id, checked, onChange) {
    const lbl = document.createElement("label");
    lbl.className = "ces-page__toggle";
    const inp = document.createElement("input");
    inp.type = "checkbox";
    inp.id = id;
    inp.checked = checked;
    const span = document.createElement("span");
    span.className = "ces-page__toggle-track";
    lbl.append(inp, span);
    inp.addEventListener("change", () => onChange(inp.checked));
    return lbl;
  }

  function renderPage() {
    if (disposed) return;
    if (sliderInstance) {
      sliderInstance.destroy();
      sliderInstance = null;
    }
    clearTimeout(savedTimer);
    savedTimer = null;

    const t = L[locale];
    root.replaceChildren();

    const wrapper = document.createElement("div");
    wrapper.className = "ces-page";
    root.append(wrapper);

    const header = document.createElement("header");
    header.className = "ces-page__header";
    const h1 = document.createElement("h1");
    h1.className = "ces-page__title";
    h1.textContent = t.title;
    const sub = document.createElement("p");
    sub.className = "ces-page__subtitle";
    sub.textContent = t.subtitle;
    header.append(h1, sub);
    wrapper.append(header);

    const previewSection = document.createElement("section");
    previewSection.className = "ces-page__section ces-page__section--preview";

    const previewHead = document.createElement("div");
    previewHead.className = "ces-page__section-head";
    previewHead.innerHTML = `
      <h2 class="ces-page__section-title">${t.previewHeading}</h2>
      <div class="ces-page__preview-controls">
        <div class="ces-page__seg" data-ces-seg="layout" role="radiogroup" aria-label="${t.layoutLabel}">
          <button role="radio" data-value="layoutAstra" aria-checked="${previewLayout === "layoutAstra"}">${t.layoutAstra}</button>
          <button role="radio" data-value="layout6" aria-checked="${previewLayout === "layout6"}">${t.layout6}</button>
          <button role="radio" data-value="layout4" aria-checked="${previewLayout === "layout4"}">${t.layout4}</button>
          <button role="radio" data-value="layoutAuto" aria-checked="${previewLayout === "layoutAuto"}">${t.layoutAuto}</button>
        </div>
        <div class="ces-page__seg" data-ces-seg="theme" role="radiogroup" aria-label="${t.themeLabel}">
          <button role="radio" data-value="light" aria-checked="${!previewDark}">${t.themeLight}</button>
          <button role="radio" data-value="dark" aria-checked="${previewDark}">${t.themeDark}</button>
        </div>
      </div>
    `;
    previewSection.append(previewHead);

    const previewDesc = document.createElement("p");
    previewDesc.className = "ces-page__section-desc";
    previewDesc.textContent = t.previewDesc;
    previewSection.append(previewDesc);

    previewStage = document.createElement("div");
    previewStage.className = "ces-page__preview-stage";
    previewStage.dataset.dark = previewDark ? "1" : "0";
    previewSection.append(previewStage);
    wrapper.append(previewSection);

    previewSection.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ces-seg] [role='radio']");
      if (!btn) return;
      const seg = btn.closest("[data-ces-seg]");
      seg.querySelectorAll("[role='radio']").forEach((b) =>
        b.setAttribute("aria-checked", String(b === btn)));
      if (seg.dataset.cesSeg === "layout") {
        previewLayout = btn.dataset.value;
        demoIndex = null;
        demoAuto = false;
        demoPersistent = false;
        demoModel = null;
        if (previewLayout === "layout4" || previewLayout === "layoutAuto") {
          if (demoFastMode === "ultrafast") demoFastMode = "standard";
        }
      } else if (seg.dataset.cesSeg === "theme") {
        previewDark = btn.dataset.value === "dark";
      }
      buildPreview();
    });

    const prefSection = document.createElement("section");
    prefSection.className = "ces-page__section";
    const prefHead = document.createElement("div");
    prefHead.className = "ces-page__section-head";
    const prefTitle = document.createElement("h2");
    prefTitle.className = "ces-page__section-title";
    prefTitle.textContent = t.prefHeading;
    savedEl = document.createElement("span");
    savedEl.className = "ces-page__saved";
    savedEl.setAttribute("aria-live", "polite");
    prefHead.append(prefTitle, savedEl);
    prefSection.append(prefHead);

    const prefGrid = document.createElement("div");
    prefGrid.className = "ces-page__pref-grid";
    prefGrid.append(
      row(t.languageLabel, select("ces-language",
        [["auto", t.langAuto], ["zh-CN", t.langZh], ["en", t.langEn]],
        settings.language, (v) => saveSetting("language", v))),
      row(t.ultraStyleLabel, select("ces-ultra-style",
        [["codex-amethyst", t.ultraCodex], ["claude-terracotta", t.ultraClaude]],
        settings.ultraStyle, (v) => saveSetting("ultraStyle", v))),
      row(t.titleFontLabel, select("ces-title-font",
        [["sans", t.fontSans], ["serif", t.fontSerif]],
        settings.titleFont, (v) => saveSetting("titleFont", v))),
      row(t.badgeStyleLabel, select("ces-badge-style",
        [["minimal", t.badgeMinimal], ["dot", t.badgeDot]],
        settings.badgeStyle, (v) => saveSetting("badgeStyle", v))),
      row(t.magnetLabel, toggle("ces-magnet", settings.magneticDetent,
        (v) => saveSetting("magneticDetent", v))),
      row(t.motionLabel, toggle("ces-motion", settings.motionEnabled,
        (v) => saveSetting("motionEnabled", v))),
    );
    prefSection.append(prefGrid);
    wrapper.append(prefSection);

    const noteSection = document.createElement("section");
    noteSection.className = "ces-page__section ces-page__section--notes";
    const noteTitle = document.createElement("h2");
    noteTitle.className = "ces-page__section-title";
    noteTitle.textContent = t.noteHeading;
    const noteCS = document.createElement("p");
    noteCS.className = "ces-page__note";
    noteCS.textContent = t.noteCS;
    const noteMTP = document.createElement("p");
    noteMTP.className = "ces-page__note ces-page__note--warn";
    noteMTP.textContent = t.noteMTP;
    noteSection.append(noteTitle, noteCS, noteMTP);
    wrapper.append(noteSection);

    buildPreview();
  }

  const stopColor = api.onColorSchemeChange((scheme) => {
    if (disposed) return;
    previewDark = scheme === "dark";
    const themeBtns = root.querySelectorAll('[data-ces-seg="theme"] [role="radio"]');
    themeBtns.forEach((b) =>
      b.setAttribute("aria-checked", String((b.dataset.value === "dark") === previewDark)));
    buildPreview();
  });

  const stopStorage = api.storage.onChange((next) => {
    if (disposed) return;
    settings = normalizeSettings(next);
    const nextLocale = resolveEffectiveLocale(settings, hostLocale);
    if (nextLocale !== locale) {
      locale = nextLocale;
      renderPage();
      return;
    }
    const setVal = (id, val) => {
      const el = root.querySelector(`#${id}`);
      if (!el) return;
      if (el.type === "checkbox") el.checked = Boolean(val);
      else if (el.value !== val) el.value = val;
    };
    setVal("ces-language", settings.language);
    setVal("ces-ultra-style", settings.ultraStyle);
    setVal("ces-title-font", settings.titleFont);
    setVal("ces-badge-style", settings.badgeStyle);
    setVal("ces-magnet", settings.magneticDetent);
    setVal("ces-motion", settings.motionEnabled);
    buildPreview();
  });

  const stopLocale = api.onLocaleChange((nextHostLocale) => {
    if (disposed) return;
    hostLocale = nextHostLocale ?? api.locale ?? "en";
    const nextLocale = resolveEffectiveLocale(settings, hostLocale);
    if (nextLocale !== locale) {
      locale = nextLocale;
      renderPage();
    }
  });

  renderPage();

  function cleanup() {
    if (disposed) return;
    disposed = true;
    if (sliderInstance) {
      sliderInstance.destroy();
      sliderInstance = null;
    }
    clearTimeout(savedTimer);
    savedTimer = null;
    clearTimeout(refreshTimer);
    refreshTimer = null;
    stopLocale?.();
    stopColor?.();
    stopStorage?.();
    previewStage = null;
    savedEl = null;
    root.replaceChildren();
  }

  api.signal?.addEventListener("abort", cleanup, { once: true });
  return cleanup;
}
