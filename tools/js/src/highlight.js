// highlight.js core with only the languages the viewer supports.
// Highlighting is deliberately conservative: unknown languages are left plain
// (no auto-detection), per contract.

import hljs from "highlight.js/lib/core";

import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import markdown from "highlight.js/lib/languages/markdown";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

const LANGUAGES = {
  bash,
  c,
  cpp,
  csharp,
  css,
  diff,
  dockerfile,
  go,
  ini,
  java,
  javascript,
  json,
  kotlin,
  markdown,
  php,
  python,
  ruby,
  rust,
  sql,
  typescript,
  xml,
  yaml,
};

for (const [name, definition] of Object.entries(LANGUAGES)) {
  hljs.registerLanguage(name, definition);
}

// Markdown language tags -> registered language names. Empty string = known
// but intentionally not highlighted.
const ALIASES = {
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  node: "javascript",
  ts: "typescript",
  tsx: "typescript",
  html: "xml",
  htm: "xml",
  xhtml: "xml",
  svg: "xml",
  vue: "xml",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  py: "python",
  python3: "python",
  kt: "kotlin",
  kts: "kotlin",
  cs: "csharp",
  "c#": "csharp",
  "c++": "cpp",
  hpp: "cpp",
  yml: "yaml",
  md: "markdown",
  mdown: "markdown",
  docker: "dockerfile",
  jsonc: "json",
  json5: "json",
  toml: "ini",
  conf: "ini",
  text: "",
  txt: "",
  plain: "",
  plaintext: "",
  none: "",
  log: "",
  mermaid: "",
};

export function languageFor(raw) {
  if (!raw) return "";
  const key = String(raw).toLowerCase();
  if (Object.prototype.hasOwnProperty.call(ALIASES, key)) return ALIASES[key];
  if (Object.prototype.hasOwnProperty.call(LANGUAGES, key)) return key;
  return "";
}

/**
 * Highlight one `<code>` element produced by the markdown pipeline.
 * @param {HTMLElement} codeEl
 * @returns {boolean} whether it was highlighted
 */
export function highlightCodeElement(codeEl) {
  if (!codeEl || codeEl.dataset.highlighted === "1") return false;
  const className = codeEl.className || "";
  const match = /(?:^|\s)language-([^\s]+)/.exec(className);
  if (!match) return false;
  const lang = languageFor(match[1]);
  codeEl.dataset.highlighted = "1";
  if (!lang) return false;
  try {
    const text = codeEl.textContent || "";
    const result = hljs.highlight(text, { language: lang, ignoreIllegals: true });
    codeEl.innerHTML = result.value;
    codeEl.classList.add("hljs");
    codeEl.dataset.lang = match[1].toLowerCase();
    return true;
  } catch (err) {
    console.warn("[MarkLite] highlight failed", lang, err);
    return false;
  }
}

/** Highlight all code blocks below `root` (skips diagram sources). */
export function highlightAll(root) {
  let count = 0;
  const blocks = root.querySelectorAll("pre > code");
  for (const codeEl of blocks) {
    if (codeEl.closest(".diagram-wrap")) continue;
    if (highlightCodeElement(codeEl)) count += 1;
  }
  return count;
}