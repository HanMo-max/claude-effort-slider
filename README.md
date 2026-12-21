# claude-effort-slider

A pure-frontend [CodexHost](https://github.com/BytePioneer-AI/codex-host) Host Extension (`manifestVersion: 2`) that replaces the composer model menu in CodexHost Web with a **Codex-style popover**: a magnetic thinking slider, an in-place model list and a Fast bolt in one card, styled in Claude's warm editorial visual language. It runs on its own.

> 搭配 [Claude 风格主题 (`claude-style`)](https://github.com/Solren-zhen/codexhost-claude-style) 食用风味更佳。

<p align="center">
  <img src="assets/preview-light.png" alt="claude-effort-slider Light Preview" width="49%" />
  <img src="assets/preview-dark.png" alt="claude-effort-slider Dark Preview" width="49%" />
</p>

## Features

- **One popover, two views**: the thinking slider opens first. Click `Model ›` to switch to the model list inside the same card; picking a model returns to the slider. Models without thinking tiers open the list directly.
- **Model list**: follows the host order with favorites first, a search box above 8 models, the refresh button, and in-place star/unstar.
- **Fast & Ultrafast bolts**: the standalone speed control moves into the card — single bolt (`⚡`, top-left) toggles `Fast`, and on Ultrafast-capable models a distinct twin bolt (`⚡⚡`, top-right) toggles `Ultrafast`. The composer button mirrors the active single or twin bolt before the model name.
- **Per-tier high-contrast spectrum & backwards particles**: each tier has a distinct minimalist color (`None` sage → `Low` emerald → `Medium` golden amber → `High` terracotta → `Extra High` crimson → `Max` plum → `Ultra` flowing violet) synced across the tier title, card model row, slider fill, and composer model name (WCAG AA compliant in light and dark). Enabling `Fast` activates backwards-streaming particles while keeping the tier color; `Maxed + Fast` accelerates them further, and `Ultrafast` engages a denser 3rd warp particle layer.
- **Tactile magnetic slider & Persistent mode**: strong detents with spring snapping, a locked popover anchor once opened (no jitter when label width changes), an `Auto` capsule when offered, and on Persistent-capable models an independent circular `∞` button supporting direct click (~260ms liquid metaball merge) or drag-past-`Ultra` 1s hold confirmation (left-to-right purple title fill + `∞` stroke progress) with HiDPI clockwise orbital particle circulation inside the track.
- **Bilingual & keyboard complete**: Follow Host / 中文 / English; `←/→/↑/↓`, `Home/End`, `Enter/Space` on the slider; `↑/↓`, `Enter` in search, `Tab` cycling and `Esc` to close.
- **Standalone**: a built-in Claude palette for light and dark that follows the host theme (`body[data-ds-dark-theme]`). No other extension is required.
- **Pure frontend (`web` + `page`, no `backend`)**: selection, favorites, refresh and errors are still handled by CodexHost's own model control, whose official menu is opened invisibly for a moment to read or click.

### Studio Page

Open **claude-effort-slider** from CodexHost **Extensions** tab bar (Web) or **Settings → Extension pages** (Desktop) for:
- **Live Playground**: 6-tier Codex, 4-tier Claude, or Auto layouts with light/dark preview, a demo model list (search, favorites, refresh) and the Fast bolt.
- **Preferences** (synced live via `api.storage`): language, maxed-out animation style, title typeface, composer pill, magnetic detents, and motion toggle.

> **Note:** If you also have `intelligence-picker` or `model-tier-picker` enabled, disable it first. They replace the same model menu.

## Installation

### From Official Marketplace (Recommended)

Open CodexHost **Extensions** workspace, search for **`claude-effort-slider`**, and click **Install**.

### From GitHub Release `.zip`

1. Download `claude-effort-slider-v1.3.0.zip` from [Releases](https://github.com/HanMo-max/claude-effort-slider/releases/latest).
2. Import the `.zip` file in CodexHost **Extensions → Import** and enable it.

## Development

```bash
# Syntax check all ESM modules
node --check shared/*.mjs web/index.mjs page/index.mjs
```

- `web/index.mjs` & `web/style.css` — Web host injection: intercepts the composer model button, renders the popover, and drives the host's official menu.
- `page/index.mjs` & `page/style.css` — Cross-platform Studio preview & preferences page.
- `shared/tiers.mjs` — Reasoning tier parsing & bilingual normalization.
- `shared/settings.mjs` — Settings defaults, normalization, and locale resolution.
- `shared/slider-core.mjs` — Shared magnetic detent slider widget (with Fast/Ultrafast bolts and Persistent `∞` metaball/hold interactions).
- `shared/persistent-canvas.mjs` — HiDPI 2D Canvas orbital particle circulation renderer for Persistent mode.
- `shared/model-list.mjs` — Shared in-popover model list view.
- `shared/picker-view.mjs` — Two-view shell (slider ⇄ model list), focus and keyboard handling.
- `shared/icons.mjs` — Inline SVG icons.

## License

[MIT](LICENSE)
