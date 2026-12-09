// Serialized mermaid host: one render at a time, theme re-initialization is
// deferred to the next render so `initialize` never interrupts a render in
// flight (mermaid hangs if that happens).

import {
  currentAppearance,
  mermaidFontFamily,
  mermaidVariables,
} from "./appearance.js";

let configKey = "";
let queue = Promise.resolve();
let active = 0;

function tokensKey(tokens, brightness, font) {
  const hljs = tokens.hljs || {};
  return [
    brightness,
    tokens.bg,
    tokens.fg,
    tokens.muted,
    tokens.accent,
    tokens.border,
    tokens.surface,
    tokens.codeBg,
    tokens.tableHead,
    tokens.tableAlt,
    tokens.quote,
    tokens.mark,
    hljs.keyword,
    hljs.string,
    hljs.number,
    hljs.comment,
    hljs.function,
    hljs.type,
    hljs.meta,
    font,
  ].join("|");
}

function ensureConfig() {
  const mermaid = window.mermaid;
  if (!mermaid || typeof mermaid.render !== "function") {
    throw new Error("Mermaid не загружен");
  }
  const { brightness, tokens, font } = currentAppearance();
  const fontFamily = mermaidFontFamily(font);
  const key = tokensKey(tokens, brightness, font);
  if (key === configKey) return;
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    themeVariables: {
      ...mermaidVariables(tokens, brightness),
      fontFamily,
    },
    fontFamily,
    htmlLabels: false,
    flowchart: { htmlLabels: false, curve: "basis", useMaxWidth: false },
    sequence: { useMaxWidth: false },
    gantt: { useMaxWidth: false },
    journey: { useMaxWidth: false },
    timeline: { useMaxWidth: false },
    class: { useMaxWidth: false },
    state: { useMaxWidth: false },
    er: { useMaxWidth: false },
    pie: { useMaxWidth: false },
    mindmap: { useMaxWidth: false },
    block: { useMaxWidth: false },
    architecture: { useMaxWidth: false },
    suppressErrorRendering: true,
    logLevel: "fatal",
    maxTextSize: 500000,
    maxEdges: 2000,
  });
  configKey = key;
}

/**
 * Re-apply mermaid config for the current appearance. Safe to call during a
 * render: the new config is picked up by the next queued render.
 */
export function configureMermaid() {
  if (!window.mermaid || typeof window.mermaid.render !== "function") {
    return false;
  }
  configKey = "";
  if (active === 0) {
    try {
      ensureConfig();
    } catch (err) {
      console.warn("[MarkLite] mermaid.initialize failed", err);
      return false;
    }
  }
  return true;
}

/** Render one mermaid diagram, serialized with all other mermaid work. */
export function renderMermaid(id, source) {
  active += 1;
  const task = queue.then(async () => {
    ensureConfig();
    return window.mermaid.render(id, source);
  });
  queue = task.then(
    () => {
      active -= 1;
    },
    () => {
      active -= 1;
    },
  );
  return task;
}