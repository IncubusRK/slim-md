// Horizontal scrollers (tables, code, wide diagrams).
//
// Responsibilities:
//  - edge fade classes, fade only when the content can actually scroll;
//  - a thin, transient scroll indicator pinned to the visible bottom edge;
//  - axis-lock for touch: vertical gestures belong to the page, horizontal
//    gestures scroll the block. Text selection is never hijacked.

const AXIS_THRESHOLD = 10;
const INDICATOR_VISIBLE_MS = 700;

export function createScrollers(root) {
  const known = new Set();
  const touched = new WeakSet();
  const hideTimers = new WeakMap();
  const fades = new WeakMap();
  let observer = null;

  function ensureFade(el) {
    const existing = fades.get(el);
    if (existing && existing.isConnected) return existing;
    const fade = document.createElement("div");
    fade.className = "scroller-fade";
    fade.setAttribute("aria-hidden", "true");
    el.appendChild(fade);
    fades.set(el, fade);
    return fade;
  }

  function markScrolling(el) {
    el.classList.add("is-scrolling");
    const previous = hideTimers.get(el);
    if (previous) clearTimeout(previous);
    hideTimers.set(
      el,
      setTimeout(() => {
        el.classList.remove("is-scrolling");
        hideTimers.delete(el);
      }, INDICATOR_VISIBLE_MS),
    );
  }

  function update(el) {
    if (!el || !el.isConnected) return;
    const max = el.scrollWidth - el.clientWidth;
    const canLeft = el.scrollLeft > 1;
    const canRight = max > 1 && el.scrollLeft < max - 1;
    el.classList.toggle("can-left", canLeft);
    el.classList.toggle("can-right", canRight);

    // The fade overlay is absolutely positioned inside the scrolling content,
    // so counter-translate it to keep it pinned to the visible viewport.
    const fade = ensureFade(el);
    fade.style.transform = "translate3d(" + el.scrollLeft + "px,0,0)";

    if (max > 0) {
      const fraction = Math.min(1, Math.max(0, el.scrollLeft / max));
      const thumb = Math.min(
        100,
        Math.max(8, (el.clientWidth / el.scrollWidth) * 100),
      );
      el.style.setProperty("--ind-w", thumb.toFixed(2) + "%");
      el.style.setProperty("--ind-x", (fraction * 100).toFixed(2) + "%");
    } else {
      el.style.setProperty("--ind-w", "100%");
      el.style.setProperty("--ind-x", "0%");
    }
  }

  function attachTouch(el) {
    if (touched.has(el)) return;
    touched.add(el);
    let start = null;

    el.addEventListener(
      "touchstart",
      (event) => {
        if (event.touches.length !== 1) {
          start = null;
          return;
        }
        const touch = event.touches[0];
        start = {
          x: touch.clientX,
          y: touch.clientY,
          left: el.scrollLeft,
          axis: null,
        };
      },
      { passive: true },
    );

    el.addEventListener(
      "touchmove",
      (event) => {
        if (!start || event.touches.length !== 1) return;

        // Never fight with an active text selection: the user is dragging a
        // selection handle or extending a long-press selection.
        try {
          const selection = window.getSelection();
          if (
            selection &&
            !selection.isCollapsed &&
            selection.anchorNode &&
            root.contains(selection.anchorNode)
          ) {
            return;
          }
        } catch {
          /* ignore */
        }

        const touch = event.touches[0];
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;

        if (!start.axis) {
          if (
            Math.abs(dx) < AXIS_THRESHOLD &&
            Math.abs(dy) < AXIS_THRESHOLD
          ) {
            return;
          }
          start.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        }

        // Vertical gesture: let the WebView scroll the page.
        if (start.axis !== "x") return;
        if (el.scrollWidth <= el.clientWidth) return;

        event.preventDefault();
        el.scrollLeft = start.left - dx;
        update(el);
        markScrolling(el);
      },
      { passive: false },
    );

    const finish = () => {
      start = null;
    };
    el.addEventListener("touchend", finish, { passive: true });
    el.addEventListener("touchcancel", finish, { passive: true });
  }

  function refresh() {
    for (const el of known) {
      if (!el.isConnected) {
        known.delete(el);
        continue;
      }
      update(el);
    }
  }

  function register(el) {
    if (!el || known.has(el)) return;
    known.add(el);
    attachTouch(el);
    update(el);
    if (observer) observer.observe(el);
  }

  function scan() {
    if (observer) {
      observer.disconnect();
      observer.observe(root);
    }
    known.clear();
    root.querySelectorAll(".scroller").forEach(register);
    refresh();
  }

  document.addEventListener(
    "scroll",
    (event) => {
      const target = event.target;
      if (target && target.classList && target.classList.contains("scroller")) {
        update(target);
        markScrolling(target);
      }
    },
    { capture: true, passive: true },
  );

  window.addEventListener("resize", refresh, { passive: true });

  if (typeof ResizeObserver === "function") {
    observer = new ResizeObserver(() => refresh());
    observer.observe(root);
  }

  return { scan, refresh, update, register };
}