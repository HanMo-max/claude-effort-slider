// shared/tiers.mjs — reasoning tier parsing (mirrors the host's native menu semantics)

// IDs that map to the "automatic / default" tier
const AUTO_IDS = new Set(["auto", "default", "provider-default"]);
// Chinese words that also mean "auto/default"
const AUTO_WORDS_ZH = new Set(["自动", "默认", "自动推理"]);

// IDs / words that map to Codex Persistent (持续模式)
const PERSISTENT_IDS = new Set(["persistent", "persist"]);
const PERSISTENT_WORDS_ZH = new Set(["持续", "持续模式", "持久", "持久模式"]);

const EXTREME_IDS = new Set(["ultra", "ultracode"]);

/** All known strength-word → canonical-id mappings (en + zh) */
const STRENGTH_WORDS = new Map([
  // English
  ["none", "none"], ["off", "off"],
  ["minimal", "minimal"], ["minimum", "minimal"],
  ["low", "low"],
  ["medium", "medium"],
  ["high", "high"],
  ["xhigh", "xhigh"], ["extra high", "xhigh"], ["extra-high", "xhigh"],
  ["max", "max"], ["maximum", "max"],
  ["ultra", "ultra"], ["ultracode", "ultracode"],
  ["persistent", "persistent"], ["persist", "persistent"],
  // Chinese
  ["无", "none"], ["关", "off"], ["关闭", "off"],
  ["最低", "minimal"], ["轻度", "minimal"], ["浅", "minimal"], ["极低", "minimal"],
  ["低", "low"],
  ["中", "medium"], ["中等", "medium"],
  ["高", "high"],
  ["超高", "xhigh"], ["极高", "xhigh"], ["很高", "xhigh"],
  ["最大", "max"], ["极限", "max"],
  ["极致", "ultra"], ["超限", "ultra"], ["究极", "ultra"],
  ["持续", "persistent"], ["持续模式", "persistent"], ["持久", "persistent"], ["持久模式", "persistent"],
]);

const LADDER = ["none", "off", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];

export function isAutoId(id) {
  return AUTO_IDS.has(String(id || "").toLowerCase());
}

export function isAutoWord(word) {
  const s = String(word || "").normalize("NFC").trim();
  return AUTO_WORDS_ZH.has(s) ||
    AUTO_IDS.has(s.toLowerCase());
}

export function isPersistentId(id) {
  return PERSISTENT_IDS.has(String(id || "").toLowerCase());
}

export function isPersistentWord(word) {
  const s = String(word || "").normalize("NFC").trim();
  return PERSISTENT_WORDS_ZH.has(s) ||
    PERSISTENT_IDS.has(s.toLowerCase());
}

export function isExtremeId(id) {
  return EXTREME_IDS.has(String(id || "").toLowerCase());
}

/**
 * Canonicalize a raw label string to a known strength-word ID.
 * Returns undefined for unknown labels.
 */
export function strengthWord(label) {
  if (!label) return undefined;
  return STRENGTH_WORDS.get(
    String(label).normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase(),
  );
}

/**
 * Given a raw native label (and optional raw id), return a canonical id:
 *   - known auto words → "auto"
 *   - known persistent words → "persistent"
 *   - known strength words → canonical id (e.g. "xhigh")
 *   - otherwise → rawId if provided, else slugified label
 */
export function canonicalId(rawLabel, rawId) {
  if (isAutoWord(rawLabel)) return "auto";
  if (isPersistentWord(rawLabel) || isPersistentId(rawId)) return "persistent";
  const sw = strengthWord(rawLabel);
  if (sw) return sw;
  if (rawId) return String(rawId).toLowerCase().replace(/\s+/g, "-");
  return String(rawLabel).normalize("NFC").trim().toLowerCase().replace(/\s+/g, "-");
}

function ladderRank(option) {
  const word = option?.id === "ultracode" ? "ultra" : option?.id;
  const i = LADDER.indexOf(word);
  return i >= 0 ? i : undefined;
}

/**
 * Order known strength tiers low → high while keeping unknown options
 * (Auto, provider-specific labels) in their original slots.
 */
export function orderStops(options) {
  const ranked = options
    .filter((o) => ladderRank(o) !== undefined)
    .sort((a, b) => ladderRank(a) - ladderRank(b));
  let next = 0;
  return options.map((o) => (ladderRank(o) === undefined ? o : ranked[next++]));
}

/** Estimate a 0..1 strength level from a canonical id plus sibling ordering. */
export function estimateLevel(id, stops = []) {
  if (stops.length > 0) {
    const i = stops.findIndex((s) => s.id === id);
    if (i >= 0) return stops.length <= 1 ? 0.5 : i / (stops.length - 1);
  }
  const word = id === "ultracode" ? "ultra" : id;
  const i = LADDER.indexOf(word);
  return i >= 0 ? i / (LADDER.length - 1) : undefined;
}

/**
 * Split raw options into stop tiers (slider detents), the Auto/Default option,
 * and the Codex Persistent (持续模式) option.
 * Each option: { id: canonicalId, nativeLabel, nativeBtn, disabled }
 */
export function normalizeTiers(options, currentId) {
  const stops = options.filter((o) => !isAutoId(o.id) && !isPersistentId(o.id));
  const automatic = options.filter((o) => isAutoId(o.id));
  const persistent = options.filter((o) => isPersistentId(o.id));
  const autoOption = automatic.find((o) => o.id === currentId) ?? automatic[0] ?? null;
  const persistentOption = persistent.find((o) => o.id === currentId) ?? persistent[0] ?? null;
  const currentIndex = stops.findIndex((o) => o.id === currentId);
  const isAuto = Boolean(autoOption) && currentIndex < 0 && currentId != null && isAutoId(currentId);
  const isPersistent = Boolean(persistentOption) && currentIndex < 0 && currentId != null && isPersistentId(currentId);
  return {
    stops,
    currentIndex,
    autoOption,
    isAuto,
    persistentOption,
    isPersistent,
    extreme: currentIndex >= 0 && isExtremeId(stops[currentIndex]?.id),
  };
}
