// shared/settings.mjs — default preferences and normalization

export const DEFAULTS = {
  language: "auto",                     // "auto" | "zh-CN" | "en"
  colorSource: "follow-claude-style",   // "follow-claude-style" | "terracotta"
  ultraStyle: "codex-amethyst",         // "codex-amethyst" | "claude-terracotta"
  titleFont: "sans",                    // "sans" | "serif"
  badgeStyle: "minimal",                // "minimal" | "dot"
  magneticDetent: true,
  motionEnabled: true,
};

const VALID = {
  language: new Set(["auto", "zh-CN", "en"]),
  colorSource: new Set(["follow-claude-style", "terracotta"]),
  ultraStyle: new Set(["codex-amethyst", "claude-terracotta"]),
  titleFont: new Set(["sans", "serif"]),
  badgeStyle: new Set(["minimal", "dot"]),
};

/** Merge persisted partial settings with defaults, coercing unknown values. */
export function normalizeSettings(raw) {
  if (!raw || typeof raw !== "object") return { ...DEFAULTS };
  const out = { ...DEFAULTS };
  for (const [k, allowed] of Object.entries(VALID)) {
    if (allowed.has(raw[k])) out[k] = raw[k];
  }
  if (typeof raw.magneticDetent === "boolean") out.magneticDetent = raw.magneticDetent;
  if (typeof raw.motionEnabled === "boolean") out.motionEnabled = raw.motionEnabled;
  return out;
}

/** Resolve effective display locale ("zh-CN" | "en") from settings + host fallback. */
export function resolveEffectiveLocale(settings, hostLocale = "en") {
  if (settings?.language === "zh-CN" || settings?.language === "en") {
    return settings.language;
  }
  return /^zh/i.test(String(hostLocale || "")) ? "zh-CN" : "en";
}

/** Apply settings as data attributes on a given host element. */
export function applySettingAttrs(el, settings) {
  el.dataset.cesColorSource = settings.colorSource;
  el.dataset.cesUltraStyle = settings.ultraStyle;
  el.dataset.cesTitleFont = settings.titleFont;
  el.dataset.cesBadgeStyle = settings.badgeStyle;
  el.dataset.cesMotion = settings.motionEnabled ? "1" : "0";
  el.dataset.cesMagnet = settings.magneticDetent ? "1" : "0";
}
