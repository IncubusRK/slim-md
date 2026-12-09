// Pure source<->rendered text alignment helpers.
//
// Markdown source contains markup (`**`, `[..](..)`, entities, backslash
// escapes) that does not exist in the rendered text.  Given the rendered text
// of a node and the source slice that produced it, `alignOffset` maps a
// character offset in the rendered text back to a character offset in the
// source.  It is a greedy, order-preserving scan: markup characters are
// skipped, entities and escapes are decoded.
//
// The module is DOM-free on purpose so it can be unit-tested in Node.

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
  hellip: "\u2026",
  mdash: "\u2014",
  ndash: "\u2013",
  laquo: "\u00ab",
  raquo: "\u00bb",
  times: "\u00d7",
  divide: "\u00f7",
  deg: "\u00b0",
  plusmn: "\u00b1",
  middot: "\u00b7",
  bullet: "\u2022",
  lsquo: "\u2018",
  rsquo: "\u2019",
  ldquo: "\u201c",
  rdquo: "\u201d",
  zwj: "\u200d",
  zwnj: "\u200c",
};

function decodeEntity(raw) {
  const body = raw.slice(1, -1);
  if (body[0] === "#") {
    const hex = body[1] === "x" || body[1] === "X";
    const value = parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
    if (!Number.isFinite(value) || value < 0 || value > 0x10ffff) return null;
    try {
      return String.fromCodePoint(value);
    } catch {
      return null;
    }
  }
  const named = NAMED_ENTITIES[body];
  return named === undefined ? null : named;
}

/**
 * Map an offset in `rendered` (the text content of a node) back to an offset
 * in `source.slice(from, to)` (the markdown source of that node).
 *
 * @param {string} source Full markdown source.
 * @param {number} from Source offset where the node starts.
 * @param {number} to Source offset where the node ends.
 * @param {string} rendered Rendered (plain) text of the node.
 * @param {number} renderedOffset Offset inside `rendered`.
 * @returns {number} Source offset, or -1 when alignment failed.
 */
export function alignOffset(source, from, to, rendered, renderedOffset) {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return -1;
  if (from < 0 || to < from || to > source.length) return -1;
  if (!rendered) return renderedOffset === 0 ? from : -1;

  const limit = from + (to - from);
  let i = from;
  let j = 0;

  if (renderedOffset <= 0) return from;

  while (i < limit && j < renderedOffset) {
    const ch = source[i];
    const target = rendered[j];

    if (ch === "&") {
      const match = /^&(?:#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]*);/.exec(
        source.slice(i, Math.min(limit, i + 32)),
      );
      if (match) {
        const decoded = decodeEntity(match[0]);
        i += match[0].length;
        if (decoded !== null && decoded === target) j += 1;
        continue;
      }
    }

    if (ch === "\\" && i + 1 < limit) {
      const next = source[i + 1];
      i += 2;
      if (next === target) j += 1;
      continue;
    }

    if (ch === "\r") {
      // CRLF: rendered text only ever contains "\n".
      i += 1;
      if (target === "\n" && source[i] === "\n") {
        i += 1;
        j += 1;
      }
      continue;
    }

    if (ch === target) {
      i += 1;
      j += 1;
      continue;
    }

    // Collapsed whitespace: skip all source whitespace if the rendered text
    // still expects whitespace here (HTML collapses runs, but mdast keeps
    // them, so this mainly covers hard breaks and tab expansion).
    if (/\s/.test(ch) && /\s/.test(target)) {
      i += 1;
      j += 1;
      continue;
    }

    i += 1;
  }

  if (j === renderedOffset) return i;
  // Callers ask for an end position past the last character often enough that
  // we accept a partial match at the very end of the slice.
  if (renderedOffset === rendered.length && j > 0) return i;
  return -1;
}

/** Strip leading/trailing blank lines from a copied source fragment. */
export function trimBlankLines(text) {
  return String(text)
    .replace(/^(?:[ \t]*\r?\n)+/, "")
    .replace(/(?:\r?\n[ \t]*)+$/, "");
}