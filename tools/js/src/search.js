// In-page search highlighting.
//
// Primary path: CSS Custom Highlight API (does not touch the DOM, therefore
// keeps data-o offsets and selection intact). Fallback: <mark> wrapping with
// full DOM restore on close.

const HIGHLIGHT_ALL = "ml-find";
const HIGHLIGHT_CURRENT = "ml-find-current";

// Hard cap on created Range/Highlight objects. Protects the WebView from
// pathological documents (e.g. millions of one-character matches).
export const MAX_SEARCH_MATCHES = 2000;

const BLOCK_SELECTOR =
  "p, li, td, th, h1, h2, h3, h4, h5, h6, pre, blockquote, figcaption, dd, dt";

function supportsHighlights() {
  return (
    typeof window.Highlight === "function" &&
    typeof window.CSS !== "undefined" &&
    CSS.highlights &&
    typeof CSS.highlights.set === "function"
  );
}

export function createSearch({ root }) {
  let query = "";
  let ranges = [];
  let marks = [];
  let current = 0;
  let total = 0;
  let capped = false;

  const canHighlight = supportsHighlights();

  function clearHighlights() {
    if (canHighlight) {
      try {
        CSS.highlights.delete(HIGHLIGHT_ALL);
        CSS.highlights.delete(HIGHLIGHT_CURRENT);
      } catch {
        /* ignore */
      }
    }
    if (marks.length) {
      const parents = new Set();
      for (const list of marks) {
        if (!list) continue;
        for (const mark of list) {
          const parent = mark.parentNode;
          if (!parent) continue;
          parents.add(parent);
          parent.replaceChild(
            document.createTextNode(mark.textContent || ""),
            mark,
          );
        }
      }
      for (const parent of parents) {
        if (parent && typeof parent.normalize === "function") parent.normalize();
      }
      marks = [];
    }
  }

  function reset() {
    clearHighlights();
    ranges = [];
    current = 0;
    total = 0;
    capped = false;
  }

  /** Group text nodes by their nearest block so matches may span inline nodes. */
  function blockMap() {
    const blocks = new Map();
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (
          parent.closest("script, style, .diagram-wrap, .diagram-pending, .skeleton")
        ) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let node = walker.nextNode();
    while (node) {
      const block = node.parentElement.closest(BLOCK_SELECTOR) || root;
      let entry = blocks.get(block);
      if (!entry) {
        entry = { text: "", nodes: [] };
        blocks.set(block, entry);
      }
      const start = entry.text.length;
      entry.text += node.nodeValue;
      entry.nodes.push({ node, start, end: entry.text.length });
      node = walker.nextNode();
    }
    return blocks;
  }

  function offsetToPoint(entry, offset) {
    for (const item of entry.nodes) {
      if (offset >= item.start && offset <= item.end) {
        return { node: item.node, offset: offset - item.start };
      }
    }
    const last = entry.nodes[entry.nodes.length - 1];
    return last
      ? { node: last.node, offset: last.node.nodeValue.length }
      : null;
  }

  function collect(needle) {
    const found = [];
    const lowerNeedle = needle.toLowerCase();
    const blocks = [...blockMap().values()];

    outer: for (const entry of blocks) {
      const haystack = entry.text.toLowerCase();
      let from = 0;
      for (;;) {
        const at = haystack.indexOf(lowerNeedle, from);
        if (at < 0) break;
        if (found.length >= MAX_SEARCH_MATCHES) {
          capped = true;
          break outer;
        }
        const startPoint = offsetToPoint(entry, at);
        const endPoint = offsetToPoint(entry, at + lowerNeedle.length);
        if (startPoint && endPoint) {
          try {
            const range = document.createRange();
            range.setStart(startPoint.node, startPoint.offset);
            range.setEnd(endPoint.node, endPoint.offset);
            found.push(range);
          } catch {
            /* ignore malformed range */
          }
        }
        from = at + Math.max(lowerNeedle.length, 1);
      }
    }
    return found;
  }

  function rangeSegments(range) {
    const ancestor = range.commonAncestorContainer;
    const treeRoot = ancestor.nodeType === 3 ? ancestor.parentNode : ancestor;
    if (!treeRoot) return [];
    const segments = [];
    const walker = document.createTreeWalker(treeRoot, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      let intersects = false;
      try {
        intersects = range.intersectsNode(node);
      } catch {
        intersects = false;
      }
      if (intersects) {
        const start = node === range.startContainer ? range.startOffset : 0;
        const end = node === range.endContainer ? range.endOffset : node.nodeValue.length;
        if (end > start) segments.push({ node, start, end });
      }
      node = walker.nextNode();
    }
    return segments;
  }

  function wrapFallback() {
    marks = new Array(ranges.length);
    const byNode = new Map();

    ranges.forEach((range, index) => {
      for (const segment of rangeSegments(range)) {
        let list = byNode.get(segment.node);
        if (!list) {
          list = [];
          byNode.set(segment.node, list);
        }
        list.push({ ...segment, index });
      }
    });

    for (const [node, segments] of byNode) {
      const parent = node.parentNode;
      if (!parent) continue;
      segments.sort((a, b) => a.start - b.start);
      const text = node.nodeValue;
      const fragment = document.createDocumentFragment();
      let pos = 0;
      for (const segment of segments) {
        if (segment.start > pos) {
          fragment.appendChild(document.createTextNode(text.slice(pos, segment.start)));
        }
        const mark = document.createElement("mark");
        mark.className = "ml-find";
        mark.textContent = text.slice(segment.start, segment.end);
        fragment.appendChild(mark);
        if (!marks[segment.index]) marks[segment.index] = [];
        marks[segment.index].push(mark);
        pos = segment.end;
      }
      if (pos < text.length) {
        fragment.appendChild(document.createTextNode(text.slice(pos)));
      }
      parent.replaceChild(fragment, node);
    }
  }

  function paintCurrent() {
    if (!total || current < 1) return;
    const index = current - 1;
    if (canHighlight) {
      try {
        CSS.highlights.delete(HIGHLIGHT_ALL);
        CSS.highlights.delete(HIGHLIGHT_CURRENT);
        const all = new Highlight();
        for (const range of ranges) all.add(range);
        CSS.highlights.set(HIGHLIGHT_ALL, all);
        const range = ranges[index];
        if (range) CSS.highlights.set(HIGHLIGHT_CURRENT, new Highlight(range));
      } catch (err) {
        console.warn("[Slim MD] highlight paint failed", err);
      }
    } else {
      marks.forEach((list) => {
        if (!list) return;
        for (const mark of list) mark.classList.remove("ml-find-current");
      });
      const list = marks[index];
      if (list) for (const mark of list) mark.classList.add("ml-find-current");
    }
  }

  function reveal(index) {
    if (!canHighlight) {
      const list = marks[index];
      if (list && list.length) {
        list[0].scrollIntoView({ block: "center", behavior: "auto" });
        return;
      }
    }
    const range = ranges[index];
    if (!range) return;
    let rect = null;
    try {
      rect = range.getBoundingClientRect();
    } catch {
      rect = null;
    }
    if (rect && (rect.width || rect.height)) {
      const target =
        rect.top + rect.height / 2 - (window.innerHeight || 0) / 2;
      window.scrollBy({ top: target, left: 0, behavior: "auto" });
      return;
    }
    const node = range.startContainer;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "center", behavior: "auto" });
    }
  }

  function stats() {
    return {
      total,
      index: total ? current : 0,
      capped,
      limit: MAX_SEARCH_MATCHES,
    };
  }

  function search(nextQuery) {
    reset();
    query = String(nextQuery == null ? "" : nextQuery);
    if (!query.trim()) return stats();
    ranges = collect(query);
    total = ranges.length;
    if (!total) return stats();
    current = 1;
    if (canHighlight) {
      // ranges are already attached to live text nodes
    } else {
      wrapFallback();
    }
    paintCurrent();
    reveal(current - 1);
    return stats();
  }

  function next() {
    if (!total) return stats();
    current = (current % total) + 1;
    paintCurrent();
    reveal(current - 1);
    return stats();
  }

  function prev() {
    if (!total) return stats();
    current = ((current + total - 2) % total) + 1;
    paintCurrent();
    reveal(current - 1);
    return stats();
  }

  function close() {
    reset();
    query = "";
  }

  return {
    search,
    next,
    prev,
    close,
    stats,
    get query() {
      return query;
    },
    isOpen: () => Boolean(query),
  };
}