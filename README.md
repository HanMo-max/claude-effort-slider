# claude-effort-slider

A pure-frontend [CodexHost](https://github.com/BytePioneer-AI/codex-host) Host Extension (`manifestVersion: 2`) that replaces the native reasoning-effort radio list in CodexHost Web with a **Codex-style centered slider card**, styled in Claude's warm editorial visual language.

> 搭配 [Claude 风格主题 (`claude-style`)](https://github.com/Solren-zhen/codexhost-claude-style) 食用风味更佳。

<p align="center">
  <img src="assets/preview-light.png" alt="claude-effort-slider Light Preview" width="49%" />
  <img src="assets/preview-dark.png" alt="claude-effort-slider Dark Preview" width="49%" />
</p>

## Features

- **1:1 Codex-Style Centered Slider Card**: Crisp hairline border & layered elevation, large live tier title (`Minimal` / `Low` / `Medium` / `High` / `Max` / `Ultra`), and a `Model ›` row to open the native model picker with one click.
- **Tactile Magnetic Detents & Spring Motion**: Distinct magnetic detent pull at every stop with spring snapping on drag and click. Keeps the popover open after selecting a tier so you can fine-tune freely (click outside or press `Esc` to dismiss).
- **Maxed-Out Flowing Shimmer**: Dragging to the highest tier triggers the signature Codex flowing violet light-wave, breathing aura, and burst animation (switchable to Claude terracotta in the Studio page).
- **Bilingual & Keyboard Complete**: Follow Host / 中文 / English language switch, full keyboard navigation (`←/→/↑/↓`, `Home/End`, `Enter/Space`, `Esc`), and an `Auto` capsule when the active model supports it. Models without reasoning tiers stay untouched.
- **Pure Frontend (`web` + `page`, no `backend`)**: Zero Node background processes, zero external network requests.

### Works with `claude-style`

When [claude-style](https://github.com/Solren-zhen/codexhost-claude-style) is enabled, the card dynamically reads its live `--dsw-*` design tokens — terracotta accent, ivory/ink surfaces, frosted menus, corner presets, high-contrast, and reduced-motion flags. Standalone, it falls back to a faithful built-in Claude palette.

### Studio Page

Open **claude-effort-slider** from CodexHost **Extensions** tab bar (Web) or **Settings → Extension pages** (Desktop) for:
- **Live Playground**: 6-tier Codex, 4-tier Claude, or Auto layouts with light/dark preview.
- **Preferences** (synced live via `api.storage`): language, maxed-out animation style, color source, title typeface, composer pill badge, magnetic detents, and motion toggle.

> **Note:** If you also have `model-tier-picker` enabled, disable it first — both extensions replace the same thinking-effort menu.

## Installation

### From Official Marketplace (Recommended)

Open CodexHost **Extensions** workspace, search for **`claude-effort-slider`**, and click **Install**.

### From GitHub Release `.zip`

1. Download `claude-effort-slider-v1.1.2.zip` from [Releases](https://github.com/HanMo-max/claude-effort-slider/releases/latest).
2. Import the `.zip` file in CodexHost **Extensions → Import** and enable it.

## Development

```bash
# Syntax check all ESM modules
node --check shared/*.mjs web/index.mjs page/index.mjs
```

- `web/index.mjs` & `web/style.css` — Web host injection (mounts the slider card into the thinking-effort menu portal).
- `page/index.mjs` & `page/style.css` — Cross-platform Studio preview & preferences page.
- `shared/tiers.mjs` — Reasoning tier parsing & bilingual normalization.
- `shared/settings.mjs` — Settings defaults, normalization, and locale resolution.
- `shared/slider-core.mjs` — Shared magnetic detent slider widget.

## License

[MIT](LICENSE)
