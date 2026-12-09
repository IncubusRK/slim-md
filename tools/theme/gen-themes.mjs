// Generates app/src/main/assets/viewer/themes.json from OpenCode TUI theme files
// (packages/tui/src/theme/assets/*.json in the opencode repo).
//
//   node tools/theme/gen-themes.mjs            # regenerate committed asset
//
// Theme tokens are mapped to Slim MD's palette schema. Run after changing the
// list below; the output is committed, the app never fetches anything at runtime.

import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const output = resolve(here, "../../app/src/main/assets/viewer/themes.json");
const RAW = "https://raw.githubusercontent.com/anomalyco/opencode/dev/packages/tui/src/theme/assets";

/** Ordered pick: first light default, second dark default. */
const PICKS = [
  { id: "github", file: "github.json", en: "GitHub", ru: "GitHub" },
  { id: "tokyonight", file: "tokyonight.json", en: "Tokyo Night", ru: "Tokyo Night" },
  { id: "catppuccin", file: "catppuccin.json", en: "Catppuccin", ru: "Catppuccin" },
  { id: "gruvbox", file: "gruvbox.json", en: "Gruvbox", ru: "Gruvbox" },
  { id: "nord", file: "nord.json", en: "Nord", ru: "Nord" },
  { id: "solarized", file: "solarized.json", en: "Solarized", ru: "Solarized" },
  { id: "kanagawa", file: "kanagawa.json", en: "Kanagawa", ru: "Kanagawa" },
  { id: "everforest", file: "everforest.json", en: "Everforest", ru: "Everforest" },
  { id: "rosepine", file: "rosepine.json", en: "Rosé Pine", ru: "Rosé Pine" },
  { id: "onedark", file: "one-dark.json", en: "One Dark", ru: "One Dark" },
  { id: "ayu", file: "ayu.json", en: "Ayu", ru: "Ayu" },
  { id: "material", file: "material.json", en: "Material", ru: "Material" },
  { id: "monokai", file: "monokai.json", en: "Monokai", ru: "Monokai" },
  { id: "dracula", file: "dracula.json", en: "Dracula", ru: "Dracula" },
  { id: "zenburn", file: "zenburn.json", en: "Zenburn", ru: "Zenburn" },
  { id: "vesper", file: "vesper.json", en: "Vesper", ru: "Vesper" },
  { id: "flexoki", file: "flexoki.json", en: "Flexoki", ru: "Flexoki" },
  { id: "palenight", file: "palenight.json", en: "Palenight", ru: "Palenight" },
  { id: "nightowl", file: "nightowl.json", en: "Night Owl", ru: "Night Owl" },
  { id: "synthwave84", file: "synthwave84.json", en: "Synthwave '84", ru: "Synthwave '84" },
  { id: "cobalt2", file: "cobalt2.json", en: "Cobalt2", ru: "Cobalt2" },
  { id: "osaka-jade", file: "osaka-jade.json", en: "Osaka Jade", ru: "Osaka Jade" },
  { id: "matrix", file: "matrix.json", en: "Matrix", ru: "Matrix" },
  { id: "catppuccin-frappe", file: "catppuccin-frappe.json", en: "Catppuccin Frappé", ru: "Catppuccin Frappé" },
  { id: "catppuccin-macchiato", file: "catppuccin-macchiato.json", en: "Catppuccin Macchiato", ru: "Catppuccin Macchiato" },
  { id: "opencode", file: "opencode.json", en: "OpenCode", ru: "OpenCode" },
];

const isHex = (v) => typeof v === "string" && /^#[0-9a-fA-F]{3,8}$/.test(v);

function resolveColor(value, defs, theme, variant, seen = new Set()) {
  if (isHex(value)) return normalizeHex(value);
  if (typeof value !== "string") return null;
  if (seen.has(value)) return null;
  seen.add(value);
  if (defs && Object.hasOwn(defs, value)) return resolveColor(defs[value], defs, theme, variant, seen);
  const entry = theme?.[value];
  if (entry && typeof entry === "object") {
    return resolveColor(entry[variant] ?? entry.dark ?? entry.light, defs, theme, variant, seen);
  }
  return null;
}

function normalizeHex(hex) {
  let h = hex.trim();
  if (h.length === 4) h = `#${h[1]}${h[1]}${h[2]}${h[2]}${h[3]}${h[3]}`;
  return h.toLowerCase();
}

function rgb(hex) {
  const h = normalizeHex(hex).slice(1, 7);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mix(a, b, alpha) {
  const [r1, g1, b1] = rgb(a);
  const [r2, g2, b2] = rgb(b);
  const ch = (x, y) => Math.round(x * alpha + y * (1 - alpha));
  return `#${[ch(r1, r2), ch(g1, g2), ch(b1, b2)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Push `color` toward black (light bg) or white (dark bg) until it reaches `target` contrast. */
function ensureContrast(color, bg, target) {
  const ink = luminance(bg) > 0.5 ? "#000000" : "#ffffff";
  let current = color;
  for (let i = 0; i < 24 && contrast(current, bg) < target; i++) {
    current = mix(current, ink, 0.9);
  }
  return current;
}

function buildVariant(theme, defs, variant) {
  const get = (...keys) => {
    for (const key of keys) {
      const entry = theme[key];
      const value = resolveColor(entry?.[variant] ?? entry, defs, theme, variant);
      if (value) return value;
    }
    return null;
  };

  const bg = get("background");
  const surface = get("backgroundPanel", "background");
  const fg = get("markdownText", "text");
  const muted = get("textMuted");
  const accent = get("markdownLink", "primary");
  const border = get("border");
  const element = get("backgroundElement", "backgroundPanel");
  const warning = get("warning", "markdownBlockQuote");
  if (!bg || !fg) throw new Error(`missing core colors for ${variant}`);

  const tokens = {
    bg,
    surface,
    fg: ensureContrast(fg, bg, 4.6),
    muted: ensureContrast(muted ?? mix(fg, bg, 0.6), bg, 4.0),
    accent: ensureContrast(accent ?? fg, bg, 4.5),
    border: border ? mix(border, bg, variant === "dark" ? 0.45 : 0.7) : mix(fg, bg, 0.2),
    codeBg: element ?? surface,
    tableHead: element ?? surface,
    tableAlt: mix(element ?? surface, bg, 0.5),
    quote: border ?? mix(fg, bg, 0.2),
    mark: warning ? mix(warning, bg, variant === "dark" ? 0.3 : 0.28) : mix("#ffd54f", bg, 0.3),
    shadow: variant === "dark" ? "#00000066" : "#0000001f",
    hljs: {
      keyword: get("syntaxKeyword", "secondary") ?? accent,
      string: get("syntaxString", "success") ?? fg,
      number: get("syntaxNumber", "warning") ?? fg,
      comment: get("syntaxComment", "textMuted") ?? muted,
      function: get("syntaxFunction", "primary") ?? accent,
      type: get("syntaxType", "info") ?? accent,
      meta: get("syntaxOperator", "markdownEmph") ?? accent,
    },
  };

  const ratio = contrast(tokens.fg, bg);
  for (const [key, value] of Object.entries(tokens.hljs)) {
    tokens.hljs[key] = ensureContrast(value, bg, key === "comment" ? 3.0 : 3.5);
  }
  const looksLight = luminance(bg) > 0.5;
  if (looksLight !== (variant === "light")) {
    throw new Error(`${variant}: background ${bg} does not match the brightness`);
  }
  if (ratio < 4.5) console.warn(`  ! ${variant}: low contrast ${ratio.toFixed(2)}`);
  return tokens;
}

async function main() {
  const themes = [];
  const report = [];
  for (const pick of PICKS) {
    const url = `${RAW}/${pick.file}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const doc = await res.json();
    const defs = doc.defs ?? {};
    const theme = doc.theme ?? doc;
    let light;
    let dark;
    try {
      light = buildVariant(theme, defs, "light");
      dark = buildVariant(theme, defs, "dark");
    } catch (err) {
      report.push(`skipped ${pick.id}: ${err.message}`);
      continue;
    }
    themes.push({
      id: pick.id,
      name: { en: pick.en, ru: pick.ru },
      light,
      dark,
    });
    report.push(
      `${pick.id.padEnd(20)} light ${contrast(light.fg, light.bg).toFixed(2)}  dark ${contrast(dark.fg, dark.bg).toFixed(2)}`,
    );
  }

  const out = {
    version: 1,
    default: PICKS[0].id,
    defaultLight: PICKS[0].id,
    defaultDark: PICKS[1].id,
    themes,
  };

  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(out, null, 2)}\n`, "utf8");
  console.log(report.join("\n"));
  console.log(`written: ${output}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
