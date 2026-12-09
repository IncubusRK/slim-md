// Markdown -> HTML string pipeline.
//
// DOM-free on purpose: `tools/js/test/smoke.mjs` runs it in Node to check that
// source offsets, heading ids and diagram placeholders are produced correctly.
// Sanitising (DOMPurify) and code highlighting happen later in the browser.

import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkFrontmatter from "remark-frontmatter";
import { defaultHandlers, toHast } from "mdast-util-to-hast";
import { toHtml } from "hast-util-to-html";
import { visit } from "unist-util-visit";

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ["yaml"]);

const RELATIVE_URL = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/|\/|#)/;

function isRelativeUrl(url) {
  return !RELATIVE_URL.test(String(url || ""));
}

function encodePath(path) {
  return String(path)
    .split("/")
    .map((segment) => {
      if (!segment || segment === "." || segment === "..") return segment;
      try {
        return encodeURIComponent(decodeURIComponent(segment));
      } catch {
        return encodeURIComponent(segment);
      }
    })
    .join("/");
}

function joinBase(baseUrl, url) {
  const base = baseUrl || "/local/";
  const clean = String(url).replace(/^\.\//, "");
  return base.replace(/\/+$/, "") + "/" + encodePath(clean);
}

/** Prefix a relative URL with the local base (used for raw HTML images too). */
export function resolveLocalUrl(baseUrl, url) {
  if (!isRelativeUrl(url)) return String(url || "");
  return joinBase(baseUrl, url);
}

export function slugify(text) {
  const slug = String(text || "")
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "section";
}

function nodeText(node) {
  if (!node) return "";
  if (typeof node.value === "string") return node.value;
  if (Array.isArray(node.children)) {
    let out = "";
    for (const child of node.children) out += nodeText(child);
    return out;
  }
  if (typeof node.alt === "string") return node.alt;
  return "";
}

function offsetPair(node) {
  const start = node && node.position && node.position.start;
  const end = node && node.position && node.position.end;
  if (!start || !end || typeof start.offset !== "number") return null;
  return [start.offset, end.offset];
}

/**
 * Render a markdown document.
 *
 * @param {string} markdown
 * @param {{baseUrl?: string, localImages?: boolean, collectWarnings?: boolean}} [options]
 * @returns {{html: string, diagrams: string[], warnings: string[], headings: Array<{id: string, text: string, level: number}>}}
 */
export function renderMarkdown(markdown, options = {}) {
  const opts = {
    baseUrl: "/local/",
    localImages: false,
    ...options,
  };
  const source = String(markdown == null ? "" : markdown);
  const diagrams = [];
  const warnings = [];
  const headings = [];
  const usedIds = new Map();

  const tree = processor.parse(source);

  // Frontmatter is never rendered as body text.
  if (Array.isArray(tree.children)) {
    tree.children = tree.children.filter((child) => child.type !== "yaml");
  }

  // Pre-pass: source offsets on every node, heading ids, and text nodes get a
  // dedicated node type so their own positions survive toHast.
  visit(tree, (node) => {
    if (node.type === "text") {
      node.type = "mlText";
      return;
    }

    const pair = offsetPair(node);
    const data = node.data || (node.data = {});

    if (pair) {
      data.hProperties = Object.assign(
        {},
        data.hProperties,
        { "data-o": pair[0], "data-e": pair[1] },
      );
    }

    if (node.type === "heading") {
      const text = nodeText(node);
      let id = slugify(text);
      const count = usedIds.get(id) || 0;
      usedIds.set(id, count + 1);
      if (count > 0) id = `${id}-${count}`;
      data.hProperties = data.hProperties || {};
      data.hProperties.id = id;
      headings.push({ id, text, level: node.depth });
    }

    if (node.type === "code" && node.lang) {
      const lang = node.lang.split(/\s+/)[0].toLowerCase();
      if (lang === "mermaid") {
        // Positions are applied manually by the handler below.
        delete data.hProperties;
      }
    }
  });

  const handlers = Object.assign({}, defaultHandlers, {
    mlText(_state, node) {
      const value = node.value || "";
      const properties = {};
      const pair = offsetPair(node);
      if (pair) {
        properties["data-o"] = pair[0];
        properties["data-e"] = pair[1];
      }
      return {
        type: "element",
        tagName: "span",
        properties,
        children: value ? [{ type: "text", value }] : [],
      };
    },

    code(state, node) {
      const lang = node.lang ? node.lang.split(/\s+/)[0].toLowerCase() : "";
      if (lang === "mermaid") {
        const index = diagrams.push(node.value) - 1;
        const pair = offsetPair(node);
        const properties = {
          className: ["diagram-wrap"],
          "data-diagram": index,
        };
        if (pair) {
          properties["data-o"] = pair[0];
          properties["data-e"] = pair[1];
        }
        return {
          type: "element",
          tagName: "div",
          properties,
          children: [
            {
              type: "element",
              tagName: "div",
              properties: { className: ["scroller", "diagram-scroll"] },
              children: [
                {
                  type: "element",
                  tagName: "div",
                  properties: { className: ["diagram-pending"] },
                  children: [{ type: "text", value: "Диаграмма…" }],
                },
              ],
            },
          ],
        };
      }

      const pre = defaultHandlers.code(state, node);
      const pair = offsetPair(node);
      const properties = { className: ["scroller", "code-scroller"] };
      if (pair) {
        properties["data-o"] = pair[0];
        properties["data-e"] = pair[1];
      }
      return {
        type: "element",
        tagName: "div",
        properties,
        children: [pre],
      };
    },

    table(state, node) {
      const table = defaultHandlers.table(state, node);
      return {
        type: "element",
        tagName: "div",
        properties: { className: ["scroller", "table-scroller"] },
        children: [table],
      };
    },

    image(state, node) {
      const pair = offsetPair(node);
      const raw = node.url || "";

      if (isRelativeUrl(raw) && !opts.localImages) {
        const properties = { className: ["img-fallback"] };
        if (pair) {
          properties["data-o"] = pair[0];
          properties["data-e"] = pair[1];
        }
        return {
          type: "element",
          tagName: "span",
          properties,
          children: [
            {
              type: "element",
              tagName: "span",
              properties: { className: ["img-fallback-text"] },
              children: [
                {
                  type: "element",
                  tagName: "span",
                  properties: { className: ["img-fallback-alt"] },
                  children: [
                    { type: "text", value: node.alt || "Изображение" },
                  ],
                },
                {
                  type: "element",
                  tagName: "span",
                  properties: { className: ["img-fallback-note"] },
                  children: [
                    { type: "text", value: "изображение недоступно" },
                  ],
                },
              ],
            },
          ],
        };
      }

      const result = defaultHandlers.image(state, node);
      const properties = result.properties || (result.properties = {});
      properties.loading = "lazy";
      properties.decoding = "async";
      if (isRelativeUrl(raw) && opts.localImages) {
        properties.src = joinBase(opts.baseUrl, raw);
      }
      return result;
    },
  });

  const hast = toHast(tree, {
    allowDangerousHtml: true,
    handlers,
  });

  const html = toHtml(hast, { allowDangerousHtml: true });

  if (!source.trim()) warnings.push("Документ пуст");

  return { html, diagrams, warnings, headings };
}