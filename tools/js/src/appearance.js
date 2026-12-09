// Color schemes: themes.json loading, CSS variable application, mermaid tokens.

const THEMES_URL = "themes.json";

// Neutral minimal fallback used when themes.json is unavailable.
const FALLBACK = {
  version: 1,
  default: "paper",
  defaultLight: "paper",
  defaultDark: "slate",
  themes: [
    {
      id: "paper",
      name: { en: "Paper", ru: "Бумага" },
      light: {
        bg: "#ffffff",
        surface: "#f5f5f5",
        fg: "#1b1f24",
        muted: "#5c6670",
        accent: "#0969da",
        border: "#d8dee4",
        codeBg: "#f6f8fa",
        tableHead: "#eff2f6",
        tableAlt: "#f8fafc",
        quote: "#d0d7de",
        mark: "#fff3a3",
        shadow: "#0000001f",
        hljs: {
          keyword: "#a626a4",
          string: "#50a14f",
          number: "#986801",
          comment: "#a0a1a7",
          function: "#4078f2",
          type: "#c18401",
          meta: "#986801",
        },
      },
      dark: {
        bg: "#121212",
        surface: "#1a1a1a",
        fg: "#e8eaed",
        muted: "#9aa4b0",
        accent: "#6cb6ff",
        border: "#2c3540",
        codeBg: "#1b1b1b",
        tableHead: "#20262e",
        tableAlt: "#171717",
        quote: "#3a4450",
        mark: "#5a4a10",
        shadow: "#00000080",
        hljs: {
          keyword: "#c678dd",
          string: "#98c379",
          number: "#d19a66",
          comment: "#7f848e",
          function: "#61afef",
          type: "#e5c07b",
          meta: "#56b6c2",
        },
      },
    },
  ],
};

const CSS_TOKENS = {
  bg: "--bg",
  surface: "--surface",
  fg: "--fg",
  muted: "--muted",
  accent: "--accent",
  border: "--border",
  codeBg: "--code-bg",
  tableHead: "--table-head",
  tableAlt: "--table-alt",
  quote: "--quote",
  mark: "--mark",
  shadow: "--shadow",
};

const HLJS_TOKENS = {
  keyword: "--hljs-keyword",
  string: "--hljs-string",
  number: "--hljs-number",
  comment: "--hljs-comment",
  function: "--hljs-function",
  type: "--hljs-type",
  meta: "--hljs-meta",
};

const FONT_STACKS = {
  sans: 'system-ui, Roboto, "Noto Sans", sans-serif',
  serif: 'Georgia, "Noto Serif", "Times New Roman", serif',
  mono: 'ui-monospace, "Roboto Mono", "Droid Sans Mono", monospace',
};

const MERMAID_FONTS = {
  sans: "Roboto, sans-serif",
  serif: 'Georgia, "Noto Serif", serif',
  mono: '"Roboto Mono", monospace',
};

let catalog = null;
let loadPromise = null;
let currentId = "paper";
let currentBrightness = "light";
let currentTokens = FALLBACK.themes[0].light;
let currentFont = "sans";

export function systemBrightness() {
  try {
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function normalizeBrightness(value) {
  return value === "dark" || value === "light" ? value : systemBrightness();
}

function withAlpha(hex, alpha) {
  const raw = String(hex || "").trim();
  const match = /^#([0-9a-f]{3,8})$/i.exec(raw);
  if (!match) return `rgba(0,0,0,${alpha})`;
  let value = match[1];
  if (value.length === 3) {
    value = value
      .split("")
      .map((c) => c + c)
      .join("");
  }
  if (value.length === 6) {
    const n = parseInt(value, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
  }
  if (value.length === 8) {
    const n = parseInt(value, 16);
    return `rgba(${(n >> 24) & 255},${(n >> 16) & 255},${(n >> 8) & 255},${alpha})`;
  }
  return `rgba(0,0,0,${alpha})`;
}

export async function loadThemes() {
  if (catalog) return catalog;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const response = await fetch(new URL(THEMES_URL, document.baseURI).href, {
        cache: "no-cache",
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!data || !Array.isArray(data.themes) || data.themes.length === 0) {
        throw new Error("bad themes.json");
      }
      catalog = data;
    } catch (err) {
      console.warn("[MarkLite] themes.json недоступен, используется fallback", err);
      catalog = FALLBACK;
    }
    return catalog;
  })();
  return loadPromise;
}

export function themesReady() {
  return catalog;
}

export function defaultScheme(brightness) {
  const data = catalog || FALLBACK;
  const wanted = normalizeBrightness(brightness);
  const candidate = wanted === "dark" ? data.defaultDark : data.defaultLight;
  const ids = new Set(data.themes.map((theme) => theme.id));
  if (candidate && ids.has(candidate)) return candidate;
  if (data.default && ids.has(data.default)) return data.default;
  return data.themes[0].id;
}

export function themeById(id) {
  const data = catalog || FALLBACK;
  return data.themes.find((theme) => theme.id === id) || null;
}

export function listSchemes() {
  const data = catalog || FALLBACK;
  return data.themes.map((theme) => ({
    id: theme.id,
    name: theme.name || { en: theme.id, ru: theme.id },
  }));
}

/**
 * Resolve a scheme/brightness pair to concrete tokens.
 * Unknown ids fall back to the default of the same brightness.
 */
export function resolveAppearance(schemeId, brightness) {
  const wanted = normalizeBrightness(brightness);
  let theme = schemeId ? themeById(schemeId) : null;
  if (!theme) theme = themeById(defaultScheme(wanted)) || (catalog || FALLBACK).themes[0];
  const tokens = theme[wanted] || theme.dark || theme.light;
  return {
    id: theme.id,
    brightness: wanted,
    name: theme.name || { en: theme.id, ru: theme.id },
    tokens,
  };
}

function parseHex(hex) {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || "").trim());
  if (!match) return null;
  let value = match[1];
  if (value.length === 3) {
    value = value
      .split("")
      .map((char) => char + char)
      .join("");
  }
  const number = parseInt(value, 16);
  return [(number >> 16) & 255, (number >> 8) & 255, number & 255];
}

function toHex(channels) {
  return (
    "#" +
    channels
      .map((channel) => {
        const value = Math.max(0, Math.min(255, Math.round(channel)));
        return value.toString(16).padStart(2, "0");
      })
      .join("")
  );
}

function mixHex(from, to, amount) {
  const a = parseHex(from);
  const b = parseHex(to);
  if (!a || !b) return from;
  const t = Math.max(0, Math.min(1, amount));
  return toHex([
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ]);
}

function setVars(tokens, brightness) {
  const rootStyle = document.documentElement.style;
  for (const [key, cssVar] of Object.entries(CSS_TOKENS)) {
    if (tokens[key]) rootStyle.setProperty(cssVar, tokens[key]);
  }
  const hljs = tokens.hljs || {};
  for (const [key, cssVar] of Object.entries(HLJS_TOKENS)) {
    if (hljs[key]) rootStyle.setProperty(cssVar, hljs[key]);
  }
  if (tokens.muted) rootStyle.setProperty("--fg-muted", tokens.muted);
  if (tokens.quote) rootStyle.setProperty("--quote-border", tokens.quote);
  rootStyle.setProperty("--overlay-bg", tokens.bg);
  rootStyle.setProperty("--toast-bg", tokens.fg);
  rootStyle.setProperty("--toast-fg", tokens.bg);
  rootStyle.setProperty("--mark-fg", tokens.fg);
  if (brightness === "dark") {
    // Skeleton blocks sit slightly darker than the page, with a lighter sheen.
    rootStyle.setProperty("--sk-base", mixHex(tokens.bg, "#000000", 0.45));
    rootStyle.setProperty("--sk-hi", mixHex(tokens.bg, tokens.fg, 0.18));
    rootStyle.setProperty("--sk-code-bg", mixHex(tokens.codeBg, "#000000", 0.4));
  } else {
    rootStyle.setProperty("--sk-base", mixHex(tokens.bg, tokens.border, 0.55));
    rootStyle.setProperty("--sk-hi", mixHex(tokens.bg, "#ffffff", 1));
    rootStyle.setProperty("--sk-code-bg", mixHex(tokens.codeBg, tokens.fg, 0.16));
  }
}

/** Apply a scheme and brightness pair to the document. Returns resolved data. */
export function applyAppearance(schemeId, brightness) {
  const resolved = resolveAppearance(schemeId, brightness);
  currentId = resolved.id;
  currentBrightness = resolved.brightness;
  currentTokens = resolved.tokens;
  const html = document.documentElement;
  html.dataset.scheme = resolved.id;
  html.dataset.theme = resolved.brightness;
  html.style.colorScheme = resolved.brightness;
  setVars(resolved.tokens, resolved.brightness);
  return resolved;
}

export function normalizeFont(family) {
  const key = String(family || "").toLowerCase();
  return Object.prototype.hasOwnProperty.call(FONT_STACKS, key) ? key : "sans";
}

/** Apply the document font family. Code blocks always stay monospace (CSS). */
export function applyFont(family) {
  currentFont = normalizeFont(family);
  document.documentElement.style.setProperty(
    "--font-doc",
    FONT_STACKS[currentFont],
  );
  document.documentElement.dataset.font = currentFont;
  return currentFont;
}

export function getFont() {
  return currentFont;
}

export function mermaidFontFamily(family) {
  return MERMAID_FONTS[normalizeFont(family)];
}

export function currentAppearance() {
  return {
    id: currentId,
    brightness: currentBrightness,
    tokens: currentTokens,
    font: currentFont,
  };
}

export function getTokens() {
  return currentTokens;
}

export function mermaidVariables(tokens, brightness) {
  const hljs = tokens.hljs || {};
  return {
    darkMode: brightness === "dark",
    background: tokens.bg,
    primaryColor: tokens.tableHead,
    primaryTextColor: tokens.fg,
    primaryBorderColor: tokens.border,
    secondaryColor: tokens.codeBg,
    tertiaryColor: tokens.surface,
    mainBkg: tokens.tableHead,
    nodeBorder: tokens.accent,
    clusterBkg: tokens.surface,
    clusterBorder: tokens.border,
    lineColor: tokens.accent,
    textColor: tokens.fg,
    titleColor: tokens.fg,
    edgeLabelBackground: tokens.bg,
    actorBkg: tokens.tableHead,
    actorBorder: tokens.accent,
    actorTextColor: tokens.fg,
    actorLineColor: tokens.border,
    signalColor: tokens.fg,
    signalTextColor: tokens.fg,
    labelBoxBkgColor: tokens.tableHead,
    labelBoxBorderColor: tokens.accent,
    labelTextColor: tokens.fg,
    loopTextColor: tokens.fg,
    noteBkgColor: tokens.mark,
    noteTextColor: tokens.fg,
    noteBorderColor: tokens.quote,
    activationBkgColor: tokens.surface,
    activationBorderColor: tokens.accent,
    sequenceNumberColor: tokens.bg,
    pie1: tokens.accent,
    pie2: hljs.string || tokens.accent,
    pie3: hljs.number || tokens.accent,
    pie4: hljs.function || tokens.accent,
    pie5: hljs.type || tokens.accent,
    pie6: hljs.keyword || tokens.accent,
    pie7: hljs.meta || tokens.accent,
    pie8: tokens.quote,
    pie9: tokens.muted,
    pie10: tokens.border,
    pie11: tokens.surface,
    pie12: tokens.tableHead,
    git0: tokens.accent,
    git1: hljs.string || tokens.accent,
    git2: hljs.number || tokens.accent,
    git3: hljs.keyword || tokens.accent,
    gitBranchLabel0: tokens.bg,
    gitBranchLabel1: tokens.bg,
    gitBranchLabel2: tokens.bg,
    gitBranchLabel3: tokens.bg,
  };
}