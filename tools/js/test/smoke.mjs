// Node smoke test for the DOM-free parts of the renderer:
//   node tools/js/test/smoke.mjs
//
// Checks source offsets, heading ids, diagram placeholders, image URL handling
// and the rendered<->source alignment used for "copy as Markdown".

import assert from "node:assert/strict";

import { renderMarkdown } from "../src/pipeline.js";
import { alignOffset, trimBlankLines } from "../src/align.js";
import {
  computePngSize,
  PNG_MAX_PIXELS,
  PNG_MAX_SIDE,
} from "../src/png.js";

let passed = 0;

function check(name, fn) {
  fn();
  passed += 1;
  console.log("ok -", name);
}

const DOC = [
  "---",
  "title: Demo",
  "tags: [a, b]",
  "---",
  "",
  "# Заголовок *раз*",
  "",
  "Абзац с **жирным** и *курсивом*, `код` и [ссылка](https://example.com).",
  "",
  "- пункт один",
  "  - вложенный",
  "- [x] задача",
  "",
  "| A | B |",
  "|---|---|",
  "| 1 | 2 |",
  "",
  "```js",
  "const x = 1;",
  "```",
  "",
  "```mermaid",
  "graph TD; A-->B;",
  "```",
  "",
  "![схема](./img/pic%20one.png)",
  "![abs](/abs/pic.png)",
  "",
].join("\n");

const rendered = renderMarkdown(DOC, { localImages: true, baseUrl: "/local/" });
const html = rendered.html;

check("frontmatter is not rendered", () => {
  assert.ok(!html.includes("title: Demo"));
  assert.ok(!html.includes("<pre") || !html.includes("tags:"));
  assert.ok(!html.includes("yaml"));
});

check("headings get slug ids and data offsets", () => {
  const match = /<h1 ([^>]*)>/.exec(html);
  assert.ok(match, "h1 exists");
  const attrs = match[1];
  const id = /id="([^"]+)"/.exec(attrs);
  assert.ok(id && id[1].startsWith("заголовок"), "slug id");
  const offsets = /data-o="(\d+)" data-e="(\d+)"/.exec(attrs);
  assert.ok(offsets, "h1 offsets");
  assert.equal(Number(offsets[1]), DOC.indexOf("# Заголовок"));
});

check("paragraphs carry data offsets", () => {
  assert.match(html, /<p data-o="\d+" data-e="\d+">/);
});

check("inline nodes carry data offsets", () => {
  assert.match(html, /<strong data-o="\d+" data-e="\d+">/);
  assert.match(html, /<em data-o="\d+" data-e="\d+">/);
  assert.match(html, /<a href="https:\/\/example\.com" data-o="\d+" data-e="\d+">/);
  assert.match(html, /<code data-o="\d+" data-e="\d+">/);
});

check("text nodes are wrapped in offset spans", () => {
  assert.match(html, /<span data-o="\d+" data-e="\d+">/);
  const paragraph = html.slice(html.indexOf("<p "), html.indexOf("</p>"));
  assert.ok((paragraph.match(/<span data-o=/g) || []).length >= 3);
});

check("lists and table cells carry data offsets", () => {
  assert.match(html, /<li data-o="\d+" data-e="\d+"/);
  assert.match(html, /<td[^>]*data-o="\d+"[^>]*>/);
  assert.match(html, /<th[^>]*data-o="\d+"[^>]*>/);
});

check("task list checkbox survives the pipeline", () => {
  assert.match(html, /<input type="checkbox" checked disabled>/);
  assert.match(html, /class="task-list-item"/);
});

check("fenced code is wrapped in a scroller and carries offsets", () => {
  assert.match(html, /<div class="scroller code-scroller" data-o="\d+" data-e="\d+"><pre><code class="language-js" data-o="\d+" data-e="\d+">/);
});

check("tables are wrapped in a scroller", () => {
  assert.match(html, /<div class="scroller table-scroller"><table data-o="\d+" data-e="\d+">/);
});

check("mermaid becomes a lazy placeholder", () => {
  assert.equal(rendered.diagrams.length, 1);
  assert.equal(rendered.diagrams[0].trim(), "graph TD; A-->B;");
  assert.match(html, /<div class="diagram-wrap" data-diagram="0" data-o="\d+" data-e="\d+"><div class="scroller diagram-scroll"><div class="diagram-pending">/);
  assert.ok(!html.includes("graph TD"));
});

check("relative images are prefixed with baseUrl and encoded", () => {
  const local = /<img ([^>]*pic%20one[^>]*)>/.exec(html);
  assert.ok(local, "relative image rendered");
  assert.match(local[1], /src="\/local\/img\/pic%20one\.png"/);
  assert.match(local[1], /alt="схема"/);
  assert.match(local[1], /loading="lazy"/);
  assert.match(local[1], /decoding="async"/);
  assert.match(html, /<img [^>]*src="\/abs\/pic\.png"/);
});

check("relative images become placeholders when localImages=false", () => {
  const noLocal = renderMarkdown(DOC, { localImages: false });
  const placeholder =
    /<span class="img-fallback" data-o="\d+" data-e="\d+">\s*<span class="img-fallback-text">\s*<span class="img-fallback-alt">схема<\/span>\s*<span class="img-fallback-note">изображение недоступно<\/span>\s*<\/span>\s*<\/span>/.exec(
      noLocal.html,
    );
  assert.ok(placeholder, "structured image fallback");
  assert.ok(!noLocal.html.includes("🖼"));
  assert.match(noLocal.html, /<img src="\/abs\/pic\.png"/);
});

check("duplicate headings get unique ids", () => {
  const result = renderMarkdown("# Dup\n\n# Dup\n");
  const ids = [...result.html.matchAll(/<h1 [^>]*id="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ["dup", "dup-1"]);
});

check("explicit localImages:false keeps absolute images untouched", () => {
  const result = renderMarkdown("![x](https://a/b.png)\n", { localImages: false });
  assert.match(result.html, /src="https:\/\/a\/b\.png"/);
});

// ---------------------------------------------------------------- alignment

check("alignOffset maps rendered text to source", () => {
  const src = "Абзац с **жирным** и `код`.";
  assert.equal(alignOffset(src, 0, src.length, "Абзац с жирным и код.", 0), 0);
  // start of "жирным"
  assert.equal(alignOffset(src, 0, src.length, "Абзац с жирным и код.", 8), 8);
  // end of "жирным" (after the word, before the closing **)
  assert.equal(alignOffset(src, 0, src.length, "Абзац с жирным и код.", 14), 16);
});

check("alignOffset decodes entities and escapes", () => {
  assert.equal(alignOffset("a &amp; b", 0, 9, "a & b", 4), 8);
  assert.equal(alignOffset("x \\* y", 0, 6, "x * y", 4), 5);
  assert.equal(alignOffset("a &#123; b", 0, 10, "a { b", 4), 9);
});

check("alignOffset handles CRLF", () => {
  assert.equal(alignOffset("a\r\nb", 0, 4, "a\nb", 2), 3);
});

check("trimBlankLines strips empty boundary lines only", () => {
  assert.equal(trimBlankLines("\n\n  text  \n\n"), "  text  ");
  assert.equal(trimBlankLines("one\ntwo\n"), "one\ntwo");
});

// ------------------------------------------------------------------ PNG cap

check("PNG export uses 3x for normal diagrams", () => {
  const size = computePngSize(1000, 500);
  assert.equal(size.pxWidth, 3000);
  assert.equal(size.pxHeight, 1500);
});

check("PNG export never exceeds side/pixel limits", () => {
  for (const [w, h] of [
    [4000, 4000],
    [100000, 100],
    [8000, 8000],
    [12345, 678],
  ]) {
    const size = computePngSize(w, h);
    assert.ok(size.pxWidth <= PNG_MAX_SIDE, `width ${w}x${h}`);
    assert.ok(size.pxHeight <= PNG_MAX_SIDE, `height ${w}x${h}`);
    assert.ok(size.pxWidth * size.pxHeight <= PNG_MAX_PIXELS, `area ${w}x${h}`);
  }
});

check("PNG export rejects huge diagrams instead of exceeding limits", () => {
  for (const [w, h] of [
    [100000, 100000],
    [1e9, 1e9],
    [2000000, 10],
  ]) {
    assert.throws(
      () => computePngSize(w, h),
      (err) => err.tooLarge === true,
      `${w}x${h}`,
    );
  }
});

check("PNG export rejects invalid dimensions", () => {
  for (const [w, h] of [
    [0, 100],
    [NaN, 100],
    [Infinity, 100],
    [-5, 100],
  ]) {
    assert.throws(() => computePngSize(w, h));
  }
});

console.log(`\n${passed} checks passed`);