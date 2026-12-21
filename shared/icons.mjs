// shared/icons.mjs — tiny inline SVG icon factory (no runtime dependencies)

const NS = "http://www.w3.org/2000/svg";

export const INFINITY_PATH =
  "M12 12C14.3 8.1 19.8 8.1 19.8 12C19.8 15.9 14.3 15.9 12 12C9.7 8.1 4.2 8.1 4.2 12C4.2 15.9 9.7 15.9 12 12";

// 24×24 stroke paths (Lucide-compatible geometry, MIT)
const PATHS = {
  bolt: ["M13 2.5 4.6 13.2a.6.6 0 0 0 .47.97H11l-1 7.33a.3.3 0 0 0 .54.22L19.4 10.8a.6.6 0 0 0-.47-.97H13l1-7.1a.3.3 0 0 0-.54-.23Z"],
  doubleBolt: [
    "M8.6 3 2.4 12.4h4.1l-.9 8.6 6.2-9.4H7.7l.9-8.6Z",
    "M18.2 3 12 12.4h4.1l-.9 8.6 6.2-9.4h-4.1l.9-8.6Z",
  ],
  check: ["M20 6 9 17l-5-5"],
  chevronLeft: ["m15 18-6-6 6-6"],
  refresh: [
    "M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8",
    "M21 3v5h-5",
    "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16",
    "M8 16H3v5",
  ],
  search: ["m21 21-4.34-4.34", "M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z"],
  star: [
    "M11.52 2.3a.53.53 0 0 1 .96 0l2.3 4.68a2.12 2.12 0 0 0 1.6 1.16l5.16.75a.53.53 0 0 1 .3.9l-3.74 3.65a2.12 2.12 0 0 0-.61 1.87l.88 5.14a.53.53 0 0 1-.77.56l-4.62-2.43a2.12 2.12 0 0 0-1.97 0l-4.62 2.43a.53.53 0 0 1-.77-.56l.88-5.14a2.12 2.12 0 0 0-.61-1.87L2.16 9.8a.53.53 0 0 1 .3-.91l5.16-.75a2.12 2.12 0 0 0 1.6-1.16Z",
  ],
  infinity: [INFINITY_PATH],
};

/**
 * Create an icon element.
 * @param {keyof PATHS} name
 * @param {{ size?: number, filled?: boolean, className?: string, strokeWidth?: number }} [opts]
 */
export function icon(name, opts = {}) {
  const { size = 16, filled = false, className = "", strokeWidth = 1.8 } = opts;
  if (typeof document.createElementNS !== "function") {
    const span = document.createElement("span");
    if (className) span.className = className;
    span.setAttribute("aria-hidden", "true");
    return span;
  }
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", filled ? "currentColor" : "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  if (className) svg.setAttribute("class", className);
  for (const d of PATHS[name] ?? []) {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
