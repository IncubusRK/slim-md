// Scroll anchor persistence and font scaling.

const BLOCK_SELECTOR =
  "p, h1, h2, h3, h4, h5, h6, li, pre, table, td, th, blockquote, " +
  "div.diagram-wrap, div.code-scroller";

const MIN_SCALE = 0.7;
const MAX_SCALE = 2.2;
const BASE_FONT_PX = 16;

function blockElements(root) {
  const elements = root.querySelectorAll(BLOCK_SELECTOR);
  const result = [];
  for (const el of elements) {
    if (el.dataset && el.dataset.o != null && el.dataset.o !== "") {
      result.push(el);
    }
  }
  return result;
}

export function getPosition(root) {
  const vh = window.innerHeight || document.documentElement.clientHeight || 0;
  const scrollY = window.scrollY || window.pageYOffset || 0;
  const doc = document.documentElement;
  const max = Math.max(0, (doc ? doc.scrollHeight : 0) - vh);
  const ratio = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;

  let anchorEl = null;
  let delta = 0;
  const blocks = blockElements(root);
  for (const el of blocks) {
    const rect = el.getBoundingClientRect();
    if (rect.height === 0 && rect.width === 0) continue;
    if (rect.top <= 1) {
      anchorEl = el;
      delta = rect.top;
    } else {
      if (!anchorEl) {
        anchorEl = el;
        delta = rect.top;
      }
      break;
    }
  }

  return {
    anchor: anchorEl ? Number(anchorEl.dataset.o) : -1,
    delta,
    ratio,
    y: scrollY,
  };
}

export function restorePosition(root, position) {
  if (!position || typeof position !== "object") return;
  const anchor = Number(position.anchor);
  if (Number.isFinite(anchor) && anchor >= 0) {
    const el = root.querySelector('[data-o="' + Math.round(anchor) + '"]');
    if (el) {
      const delta = Number(position.delta) || 0;
      const top = el.getBoundingClientRect().top + window.scrollY - delta;
      window.scrollTo(0, Math.max(0, top));
      return;
    }
  }
  const ratio = Number(position.ratio);
  if (Number.isFinite(ratio)) {
    const max = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight,
    );
    const y = Number(position.y);
    window.scrollTo(0, Math.max(0, Number.isFinite(y) ? y : ratio * max));
  }
}

export function getFontScale() {
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue("--fs")
    .trim();
  const px = parseFloat(raw);
  if (!Number.isFinite(px) || px <= 0) return 1;
  return Math.round((px / BASE_FONT_PX) * 100) / 100;
}

/**
 * Change the base font size while keeping the content under `focusY` in place.
 * @returns {number} applied scale
 */
export function setFontScale(root, scale, focusY) {
  const numeric = Number(scale);
  const target = Math.min(
    MAX_SCALE,
    Math.max(MIN_SCALE, Number.isFinite(numeric) ? numeric : 1),
  );
  const vh = window.innerHeight || 0;
  const y = Number.isFinite(Number(focusY))
    ? Math.min(vh - 1, Math.max(0, Number(focusY)))
    : vh / 2;

  let tracked = null;
  try {
    const hit = document.elementFromPoint(window.innerWidth / 2, y);
    if (hit && root.contains(hit)) tracked = hit;
  } catch {
    tracked = null;
  }

  const before = tracked ? tracked.getBoundingClientRect().top : 0;
  document.documentElement.style.setProperty(
    "--fs",
    (BASE_FONT_PX * target).toFixed(3) + "px",
  );
  // Force a synchronous layout so `after` reflects the new font size.
  void document.documentElement.offsetHeight;
  if (tracked) {
    const after = tracked.getBoundingClientRect().top;
    const shift = after - before;
    if (Math.abs(shift) > 0.5) window.scrollBy(0, shift);
  }
  return target;
}