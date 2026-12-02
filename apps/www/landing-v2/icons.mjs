import { createRequire } from "node:module";

// Render the same Lucide components bundled by the web app. Only their SVG is shipped.
const appRequire = createRequire(new URL("../../web/package.json", import.meta.url));
const icons = appRequire("lucide-react");
const { createElement } = appRequire("react");
const { renderToStaticMarkup } = appRequire("react-dom/server");

const DEMO_ICONS = [
  "search", "bell", "panel-left-close", "plus", "settings", "chevron-down", "chevron-right",
  "phone", "arrow-up", "more-horizontal", "x", "maximize-2", "clock", "message-square",
  "check", "shopping-bag", "headphones", "pen-line", "calculator",
  // Kho bot (same icons as the app's dialog) and page icons
  "sun", "inbox", "git-pull-request", "telescope", "layout-template", "lock",
  "menu","moon","file-input","plug","arrow-right", "arrow-up-right", "arrow-left", "layers", "folder", "calendar-days", "network", "file-text", "terminal", "copy", "server", "download", "laptop", "container", "building-2", "library", "compass", "newspaper", "book-marked", "list-filter", "globe", "send", "hard-drive", "users", "monitor", "book-open", "shield-check",
];

export const DEMO_ICON_MAP = Object.fromEntries(DEMO_ICONS.map(name => {
  const component = icons[name.replace(/(^|-)([a-z])/g, (_, __, char) => char.toUpperCase()).replaceAll("-", "")];
  if (!component) throw new Error("Missing Lucide icon: " + name);
  const svg = renderToStaticMarkup(createElement(component));
  return [name, svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>"))];
}));

export function lucide(name, size = 20) {
  const artwork = DEMO_ICON_MAP[name];
  if (!artwork) throw new Error("Unknown landing icon: " + name);
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${artwork}</svg>`;
}
