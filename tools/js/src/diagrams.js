// Mermaid diagrams: lazy rendering, theme re-rendering, PNG export.

import { currentAppearance } from "./appearance.js";
import { safeFileBase, savePng } from "./dom.js";
import { configureMermaid, renderMermaid } from "./mermaid.js";
import { renderDiagramPng } from "./png.js";

export { configureMermaid };

function pixelSize(raw) {
  const match = /^\s*([\d.]+)(?:px)?\s*$/.exec(raw || "");
  return match ? parseFloat(match[1]) : 0;
}

const FIT_MIN_RATIO = 0.62;

// Diagrams that are only slightly wider than the container are scaled down to
// fit; much wider ones keep their natural width and scroll horizontally.
function applyFit(wrap) {
  const svg = wrap.querySelector(".diagram-svg > svg");
  const naturalWidth = Number(wrap.dataset.w);
  if (!svg || !naturalWidth) return;
  const holder = svg.parentElement;
  const containerWidth =
    (holder && holder.clientWidth) || wrap.clientWidth || 0;

  if (containerWidth > 0 && containerWidth / naturalWidth >= FIT_MIN_RATIO) {
    svg.style.width = "100%";
    svg.style.height = "auto";
    svg.style.maxWidth = "100%";
    wrap.classList.add("diagram-fit");
  } else {
    svg.style.width = naturalWidth + "px";
    svg.style.height = "auto";
    svg.style.maxWidth = "none";
    wrap.classList.remove("diagram-fit");
  }
}

function clearHintTimer(wrap) {
  if (wrap.__hintTimer) {
    clearTimeout(wrap.__hintTimer);
    wrap.__hintTimer = 0;
  }
}

function scrollFor(wrap) {
  return wrap.querySelector(":scope > .diagram-scroll") || wrap;
}

// Subtle "scrollable" affordance for diagrams that keep their natural width.
function updateOverflowHint(wrap) {
  const scroll = scrollFor(wrap);
  const wide =
    !wrap.classList.contains("diagram-fit") &&
    scroll.scrollWidth > scroll.clientWidth + 1;
  const existing = wrap.querySelector(":scope > .diagram-hint");

  if (!wide) {
    if (existing) existing.remove();
    clearHintTimer(wrap);
    return;
  }

  let hint = existing;
  if (!hint) {
    hint = document.createElement("span");
    hint.className = "diagram-hint";
    hint.setAttribute("aria-hidden", "true");
    wrap.appendChild(hint);
  }

  if (!wrap.__hintBound) {
    wrap.__hintBound = true;
    scroll.addEventListener(
      "scroll",
      () => {
        wrap.__hintUsed = true;
        const current = wrap.querySelector(".diagram-hint");
        if (current) current.classList.remove("show");
      },
      { passive: true },
    );
  }

  if (!wrap.__hintUsed) {
    hint.classList.add("show");
    clearHintTimer(wrap);
    wrap.__hintTimer = setTimeout(() => {
      hint.classList.remove("show");
    }, 3000);
  }
}

function normalizeSvg(svgEl, wrap) {
  let width = 0;
  let height = 0;
  const viewBox = svgEl.viewBox && svgEl.viewBox.baseVal;
  if (viewBox && viewBox.width && viewBox.height) {
    width = viewBox.width;
    height = viewBox.height;
  }
  if (!width || !height) {
    width = pixelSize(svgEl.getAttribute("width"));
    height = pixelSize(svgEl.getAttribute("height"));
  }
  if (!width || !height) {
    const rect = svgEl.getBoundingClientRect();
    width = rect.width || 600;
    height = rect.height || 400;
  }

  width = Math.max(40, Math.round(width));
  height = Math.max(30, Math.round(height));

  svgEl.removeAttribute("style");
  svgEl.setAttribute("width", String(width));
  svgEl.setAttribute("height", String(height));
  wrap.dataset.w = String(width);
  wrap.dataset.h = String(height);
  wrap.classList.add("diagram-rendered");
  wrap.classList.remove("diagram-error");
  return { width, height };
}

function addOpenButton(wrap, n) {
  const previous = wrap.querySelector(":scope > .diagram-open");
  if (previous) previous.remove();
  const button = document.createElement("button");
  button.type = "button";
  button.className = "diagram-open";
  button.dataset.openDiagram = String(n);
  button.setAttribute("aria-label", "Открыть диаграмму на весь экран");
  button.innerHTML =
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">' +
    '<path d="M4 9V4h5M20 15v5h-5M15 4h5v5M9 20H4v-5" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  wrap.appendChild(button);
}

export function createDiagramController({
  root,
  openOverlay,
  notify,
  onLayoutChange,
}) {
  let sources = [];
  const states = new Map(); // n -> 'pending' | 'rendering' | 'done' | 'error'
  const pending = new Map(); // n -> Promise<boolean>
  let observer = null;
  let seq = 0;
  let pointer = null;
  let generation = 0;

  function wrapFor(n) {
    return root.querySelector('.diagram-wrap[data-diagram="' + n + '"]');
  }

  function showError(n, wrap, err) {
    const message = document.createElement("div");
    message.className = "diagram-error-msg";
    message.textContent =
      "Не удалось отрисовать диаграмму" +
      (err && err.message ? ": " + err.message : "");
    const pre = document.createElement("pre");
    pre.className = "diagram-source";
    const code = document.createElement("code");
    code.textContent = sources[n] || "";
    pre.appendChild(code);
    const scroll = scrollFor(wrap);
    scroll.replaceChildren(message, pre);
    const button = wrap.querySelector(":scope > .diagram-open");
    if (button) button.remove();
    const hint = wrap.querySelector(":scope > .diagram-hint");
    if (hint) hint.remove();
    clearHintTimer(wrap);
    wrap.classList.remove("diagram-rendered");
    wrap.classList.add("diagram-error");
    states.set(n, "error");
  }

  function render(n, options = {}) {
    const wrap = wrapFor(n);
    const source = sources[n];
    if (!wrap || source == null) return Promise.resolve(false);
    const state = states.get(n);
    if (!options.force && state === "done") return Promise.resolve(true);
    if (pending.has(n)) {
      if (!options.force) return pending.get(n);
      // A render with the previous theme is in flight: wait, then redo it.
      return pending.get(n).then(() => render(n, { force: true }));
    }

    const kickoff = (async () => {
      if (!window.mermaid) {
        showError(n, wrap, new Error("Mermaid не загружен"));
        return false;
      }
      const myGeneration = generation;
      states.set(n, "rendering");
      const scroll = scrollFor(wrap);
      const placeholder = scroll.querySelector(".diagram-pending");
      if (placeholder) placeholder.textContent = "Диаграмма…";
      const oldScrollLeft = scroll.scrollLeft;

      try {
        const id = "mmd-" + n + "-" + ++seq;
        const { svg } = await renderMermaid(id, source);
        if (myGeneration !== generation || wrapFor(n) !== wrap) return false;

        const holder = document.createElement("div");
        holder.className = "diagram-svg";
        holder.innerHTML = svg;
        const svgEl = holder.querySelector("svg");
        if (!svgEl) throw new Error("пустой SVG");

        normalizeSvg(svgEl, wrap);
        scroll.replaceChildren(holder);
        addOpenButton(wrap, n);
        applyFit(wrap);
        updateOverflowHint(wrap);
        scroll.scrollLeft = oldScrollLeft;
        states.set(n, "done");
        if (onLayoutChange) onLayoutChange(wrap);
        return true;
      } catch (err) {
        console.warn("[Slim MD] mermaid render failed", n, err);
        if (myGeneration === generation) showError(n, wrap, err);
        return false;
      }
    })();

    pending.set(n, kickoff);
    const cleanup = () => {
      if (pending.get(n) === kickoff) pending.delete(n);
    };
    kickoff.then(cleanup, cleanup);
    return kickoff;
  }

  function observeVisible() {
    if (observer) observer.disconnect();
    const wraps = root.querySelectorAll(".diagram-wrap[data-diagram]");
    if (!wraps.length) return;
    if (typeof IntersectionObserver !== "function") {
      wraps.forEach((wrap) => render(Number(wrap.dataset.diagram)));
      return;
    }
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          render(Number(entry.target.dataset.diagram));
        }
      },
      { rootMargin: "600px 0px" },
    );
    wraps.forEach((wrap) => observer.observe(wrap));
  }

  function setSources(list) {
    generation += 1;
    sources = Array.isArray(list) ? list.slice() : [];
    states.clear();
    pending.clear();
    if (observer) {
      observer.disconnect();
      observer = null;
    }
  }

  async function ensure(n) {
    if (states.get(n) === "done") return true;
    await render(n, { force: true });
    return states.get(n) === "done";
  }

  async function rerenderAll() {
    configureMermaid();
    const done = [];
    for (const [n, state] of states) {
      if (state === "done" || state === "rendering") done.push(n);
    }
    done.sort((a, b) => a - b);
    for (const n of done) {
      await render(n, { force: true });
    }
    return done.length;
  }

  async function exportPng(n, name) {
    const source = sources[n];
    if (source == null) return false;
    const tokens = currentAppearance().tokens;
    try {
      const dataUrl = await renderDiagramPng(source, tokens, {
        idPrefix: "mlpng-" + n,
      });
      const fileName = safeFileBase(name) + "-" + n + ".png";
      const ok = savePng(fileName, dataUrl);
      if (!ok && notify) notify("Не удалось сохранить PNG");
      return ok;
    } catch (err) {
      console.warn("[Slim MD] PNG export failed", err);
      if (notify) {
        notify(
          err && err.tooLarge
            ? "Диаграмма слишком большая для PNG"
            : "Не удалось экспортировать PNG",
        );
      }
      return false;
    }
  }

  // Delegated clicks: tap (or the expand button) opens the fullscreen view.
  root.addEventListener(
    "pointerdown",
    (event) => {
      const wrap = event.target.closest && event.target.closest(".diagram-wrap");
      if (!wrap) {
        pointer = null;
        return;
      }
      pointer = { x: event.clientX, y: event.clientY, moved: 0 };
    },
    { passive: true },
  );

  root.addEventListener(
    "pointermove",
    (event) => {
      if (!pointer) return;
      pointer.moved = Math.max(
        pointer.moved,
        Math.abs(event.clientX - pointer.x) + Math.abs(event.clientY - pointer.y),
      );
    },
    { passive: true },
  );

  root.addEventListener("click", (event) => {
    const target = event.target;
    if (!target || typeof target.closest !== "function") return;

    const button = target.closest(".diagram-open");
    if (button) {
      const wrap = button.closest(".diagram-wrap");
      const n = wrap ? Number(wrap.dataset.diagram) : NaN;
      pointer = null;
      if (Number.isFinite(n) && states.get(n) === "done") openOverlay(n);
      return;
    }

    const scroll = target.closest(".diagram-scroll");
    if (!scroll) return;
    const wrap = scroll.closest(".diagram-wrap");
    if (!wrap) return;
    const n = Number(wrap.dataset.diagram);
    if (!Number.isFinite(n)) return;
    const moved = pointer ? pointer.moved : 0;
    pointer = null;
    if (moved > 10) return; // horizontal scroll drag, not a tap
    if (states.get(n) === "done") {
      openOverlay(n);
    } else {
      render(n);
    }
  });

  function refitAll() {
    root
      .querySelectorAll(".diagram-wrap.diagram-rendered")
      .forEach((wrap) => {
        applyFit(wrap);
        updateOverflowHint(wrap);
      });
    if (onLayoutChange) onLayoutChange(null);
  }

  window.addEventListener("resize", refitAll, { passive: true });

  const api = {
    setSources,
    refitAll,
    observeVisible,
    render,
    ensure,
    rerenderAll,
    exportPng,
    count: () => sources.length,
    isReady: (n) => states.get(n) === "done",
    source: (n) => sources[n],
    dimensions(n) {
      const wrap = wrapFor(n);
      if (!wrap) return null;
      const width = Number(wrap.dataset.w);
      const height = Number(wrap.dataset.h);
      if (!width || !height) return null;
      return { width, height };
    },
    svgFor(n) {
      const wrap = wrapFor(n);
      if (!wrap) return null;
      const svg = wrap.querySelector(".diagram-svg > svg");
      return svg ? svg.cloneNode(true) : null;
    },
    reset() {
      setSources([]);
    },
  };

  return api;
}