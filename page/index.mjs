// page/index.mjs — Claude Effort Studio

import {
  normalizeSettings,
  applySettingAttrs,
  resolveEffectiveLocale,
} from "../shared/settings.mjs";
import { mountSlider } from "../shared/slider-core.mjs";

// ── Localisation ──────────────────────────────────────────────────────────

const L = {
  en: {
    title: "Claude Effort Studio",
    subtitle: "Live preview and preferences for the Effort Slider",
    previewHeading: "Live Preview",
    previewDesc: "Drag the slider to feel the magnetic snap — pull all the way right for the maxed-out wave.",
    prefHeading: "Preferences",
    layoutLabel: "Tier layout",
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
    colorSourceLabel: "Color source",
    colorFollowCS: "Follow claude-style (recommended)",
    colorTerracotta: "Always Claude terracotta",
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
    noteHeading: "Integration notes",
    noteCS: "When claude-style is enabled, the slider card reads its live --dsw-* tokens: terracotta accent, surfaces, frosted menus, corner presets, high-contrast and reduced-motion flags.",
    noteMTP: "⚠ If model-tier-picker is also enabled, disable it first — both override the same menu.",
    saved: "Saved",
    modelRow6: "ChatGPT 6.2 Sol",
    modelRow4: "Claude 4.5 Sonnet",
  },
  "zh-CN": {
    title: "Claude 思考滑杆工作室",
    subtitle: "1:1 实时预览与偏好配置",
    previewHeading: "实时预览台",
    previewDesc: "左右拖动感受连续磁吸与弹簧手感，拉到最右满档即可预览 Codex 同款流光动效。",
    prefHeading: "偏好配置",
    layoutLabel: "档位布局",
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
    colorSourceLabel: "配色来源",
    colorFollowCS: "跟随 claude-style（推荐）",
    colorTerracotta: "始终锁定 Claude 暖陶土",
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
    noteHeading: "协同说明",
    noteCS: "启用 claude-style 后，滑杆卡片实时消费其 --dsw-* 令牌：主色、表面色、毛玻璃、圆角、高对比度与减弱动效标记。",
    noteMTP: "⚠ 若同时启用了 model-tier-picker（思考换挡），请先关闭它——两者接管同一个菜单。",
    saved: "已保存",
    modelRow6: "ChatGPT 6.2 Sol",
    modelRow4: "Claude 4.5 Sonnet",
  },
};

function getTierPreset(key, isZh) {
  const presets = {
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
  return presets[key] ?? presets.layout6;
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
  let previewLayout = "layout6";
  let previewDark = api.colorScheme === "dark";
  let sliderInstance = null;
  let savedTimer = null;
  let previewStage = null;
  let savedEl = null;

  function buildPreview() {
    if (disposed || !previewStage) return;
    if (sliderInstance) {
      sliderInstance.destroy();
      sliderInstance = null;
    }
    previewStage.replaceChildren();
    previewStage.dataset.dark = previewDark ? "1" : "0";

    const isZh = locale === "zh-CN";
    const t = L[locale];
    const preset = getTierPreset(previewLayout, isZh);
    const autoOption = previewLayout === "layoutAuto"
      ? { id: "auto", nativeLabel: isZh ? "自动" : "Auto" }
      : null;

    const host = document.createElement("div");
    host.className = "ces-host";
    applySettingAttrs(host, settings);
    previewStage.append(host);

    sliderInstance = mountSlider(host, {
      stops: preset,
      autoOption,
      currentIndex: previewLayout === "layout6" ? 3 : 2,
      isAuto: false,
      settings,
      locale,
      modelName: previewLayout === "layout6" ? t.modelRow6 : t.modelRow4,
      signal: api.signal,
      onSelect() {},
      onModelClick() {},
    });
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
      row(t.colorSourceLabel, select("ces-color-source",
        [["follow-claude-style", t.colorFollowCS], ["terracotta", t.colorTerracotta]],
        settings.colorSource, (v) => saveSetting("colorSource", v))),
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
    setVal("ces-color-source", settings.colorSource);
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
