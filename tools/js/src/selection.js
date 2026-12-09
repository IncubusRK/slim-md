// Selection -> original Markdown mapping.
//
// Every mdast node carries data-o/data-e (source character offsets); text nodes
// are wrapped in <span data-o data-e>. A DOM selection boundary is mapped to
// the nearest carrier, then to a source offset by aligning the carrier's
// rendered text with its source slice (see align.js). Boundaries that sit
// exactly at the start/end of a formatting element are widened to include the
// markdown delimiters.

import { alignOffset, trimBlankLines } from "./align.js";

const FORMATTING = new Set([
  "STRONG",
  "B",
  "EM",
  "I",
  "DEL",
  "S",
  "STRIKE",
  "CODE",
  "A",
]);

const BLOCK_TAGS = new Set([
  "P",
  "LI",
  "TD",
  "TH",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "PRE",
  "BLOCKQUOTE",
  "TABLE",
  "DIV",
]);

function hasOffsets(el) {
  return (
    el &&
    el.dataset &&
    el.dataset.o != null &&
    el.dataset.e != null &&
    el.dataset.o !== ""
  );
}

function carrierFor(el, root) {
  let node = el;
  while (node && node !== root) {
    if (hasOffsets(node)) return node;
    node = node.parentElement;
  }
  return null;
}

function withinOffset(carrier, container, offset) {
  try {
    const range = document.createRange();
    range.setStart(carrier, 0);
    range.setEnd(container, offset);
    return range.toString().length;
  } catch {
    return -1;
  }
}

function isFormattingElement(el) {
  return el && FORMATTING.has(el.tagName);
}

function blockFor(container, root) {
  let el = container.nodeType === 1 ? container : container.parentElement;
  while (el && el !== root) {
    if (BLOCK_TAGS.has(el.tagName) && hasOffsets(el)) return el;
    el = el.parentElement;
  }
  return null;
}

export function createSelection({ root, getSource }) {
  let savedRange = null;

  document.addEventListener("selectionchange", () => {
    try {
      const selection = window.getSelection();
      if (!selection || !selection.rangeCount) return;
      const range = selection.getRangeAt(0);
      if (range.collapsed) return;
      if (!root.contains(range.commonAncestorContainer)) return;
      savedRange = range.cloneRange();
    } catch {
      /* ignore */
    }
  });

  function pickRange() {
    try {
      const selection = window.getSelection();
      if (selection && selection.rangeCount) {
        const live = selection.getRangeAt(0);
        if (!live.collapsed && root.contains(live.commonAncestorContainer)) {
          return live;
        }
      }
    } catch {
      /* fall through to the saved range */
    }
    if (savedRange) {
      try {
        if (
          !savedRange.collapsed &&
          root.contains(savedRange.commonAncestorContainer)
        ) {
          return savedRange.cloneRange();
        }
      } catch {
        savedRange = null;
      }
    }
    return null;
  }

  function resolveBoundary(container, offset, side) {
    const el = container.nodeType === 1 ? container : container.parentElement;
    if (!el || !root.contains(el)) return null;
    const carrier = carrierFor(el, root);
    if (!carrier) return null;
    // Rendered mermaid SVG has no source-level text mapping; use the whole
    // fenced block as a fallback (contract allows this for diagrams).
    if (carrier.closest && carrier.closest(".diagram-wrap")) return null;

    const text = carrier.textContent || "";
    const within = withinOffset(carrier, container, offset);
    if (within < 0) return null;

    const source = getSource();
    const start = Number(carrier.dataset.o);
    const end = Number(carrier.dataset.e);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return null;

    let position = alignOffset(source, start, end, text, within);
    if (position < 0) return null;

    // Inline code / any formatting carrier: the carrier itself owns delimiters.
    if (side === "end" && within === text.length && isFormattingElement(carrier)) {
      position = Math.max(position, end);
    }

    // Widen into enclosing formatting elements when the boundary is exactly at
    // their rendered start/end (strong, em, del, a, inline code).
    let node = carrier;
    while (node && node !== root) {
      const parent = node.parentElement;
      if (!parent || parent === root) break;
      if (!hasOffsets(parent) || !isFormattingElement(parent)) break;
      const parentWithin = withinOffset(parent, container, offset);
      if (parentWithin < 0) break;
      if (side === "start") {
        if (parentWithin !== 0) break;
        position = Math.min(position, Number(parent.dataset.o));
      } else {
        const parentLength = (parent.textContent || "").length;
        if (parentWithin !== parentLength) break;
        position = Math.max(position, Number(parent.dataset.e));
      }
      node = parent;
    }

    return position;
  }

  function blockFallback(range) {
    const block =
      blockFor(range.startContainer, root) ||
      blockFor(range.endContainer, root);
    if (!block) return "";
    const start = Number(block.dataset.o);
    const end = Number(block.dataset.e);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return "";
    return trimBlankLines(getSource().slice(start, end));
  }

  function getSelectionMarkdown() {
    const range = pickRange();
    if (!range) return "";

    const start = resolveBoundary(
      range.startContainer,
      range.startOffset,
      "start",
    );
    const end = resolveBoundary(range.endContainer, range.endOffset, "end");
    const source = getSource();

    if (start == null || end == null || end < start) {
      return blockFallback(range);
    }

    const text = trimBlankLines(source.slice(start, end));
    if (!text.trim()) return blockFallback(range);
    return text;
  }

  function getSelectionText() {
    const range = pickRange();
    if (!range) return "";
    try {
      return range.toString();
    } catch {
      return "";
    }
  }

  return { getSelectionMarkdown, getSelectionText };
}