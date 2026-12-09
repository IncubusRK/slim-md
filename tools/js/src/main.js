// Slim MD WebView renderer entry point: boot, rendering, ML API.

import DOMPurify from "dompurify";

import { renderMarkdown, resolveLocalUrl } from "./pipeline.js";
import {
  applyAppearance,
  applyFont,
  currentAppearance,
  defaultScheme,
  getFont,
  getTokens,
  loadThemes,
  normalizeFont,
  resolveAppearance,
  systemBrightness,
} from "./appearance.js";
import { highlightAll } from "./highlight.js";
import { configureMermaid, createDiagramController } from "./diagrams.js";
import { createOverlay } from "./overlay.js";
import { createSearch } from "./search.js";
import { createSelection } from "./selection.js";
import {
  getFontScale,
  getPosition,
  restorePosition,
  setFontScale,
} from "./position.js";
import { createScrollers } from "./scrollers.js";
import { openExternal, postMessage, shareImage, toast } from "./dom.js";
import { createLoadingSkeleton, LARGE_DOCUMENT_BYTES } from "./skeleton.js";

// Documents above this size are almost guaranteed to take longer than the
// skeleton reveal delay, so the skeleton is shown before the blocking parse.
const FORCE_SKELETON_BYTES = 200 * 1024;
const SKELETON_DELAY_MS = 120;

const DEFAULT_CFG = {
  docsUrl: "",
  name: "",
  docId: "",
  scheme: "",
  brightness: "",
  font: "sans",
  fontScale: 1,
  localImages: false,
  baseUrl: "/local/",
};

const SANITIZE_OPTIONS = {
  ADD_TAGS: [
    "details",
    "summary",
    "kbd",
    "mark",
    "input",
    "s",
    "del",
    "ins",
    "picture",
    "source",
    "figure",
    "figcaption",
    "abbr",
    "dl",
    "dt",
    "dd",
  ],
  ADD_ATTR: [
    "data-o",
    "data-e",
    "data-diagram",
    "data-open-diagram",
    "data-highlighted",
    "data-lang",
    "loading",
    "decoding",
    "id",
    "align",
    "checked",
    "disabled",
    "type",
    "start",
    "value",
    "colspan",
    "rowspan",
    "scope",
    "target",
    "rel",
    "open",
    "reversed",
  ],
  FORBID_TAGS: [
    "script",
    "style",
    "iframe",
    "object",
    "embed",
    "form",
    "link",
    "meta",
    "base",
    "template",
    "noscript",
  ],
  FORBID_ATTR: ["srcdoc", "formaction", "autofocus", "ping"],
  ALLOW_DATA_ATTR: true,
};

function postDocEvent(payload) {
  const docId = state.cfg && state.cfg.docId;
  const message =
    docId !== undefined && docId !== null && docId !== ""
      ? { ...payload, docId }
      : payload;
  postMessage(message);
}

const root = document.getElementById("content");
const state = {
  source: "",
  cfg: { ...DEFAULT_CFG },
  booting: false,
  rendered: false,
};

const scrollers = createScrollers(root);
const selection = createSelection({
  root,
  getSource: () => state.source,
});
const search = createSearch({ root });

let diagrams = null;
let overlay = null;
let appearanceQueue = Promise.resolve();

let lastPosition = null;
let positionCaptureTimer = 0;
let resizeRestoreTimer = 0;
let fontLayoutTimer = 0;
let lastViewportWidth = window.innerWidth;

function scheduleFontLayoutRefresh() {
  if (!diagrams) return;
  clearTimeout(fontLayoutTimer);
  fontLayoutTimer = setTimeout(() => {
    if (!state.rendered || state.booting) return;
    diagrams.refitAll();
    scrollers.refresh();
  }, 120);
}

function captureLastPosition() {
  if (!state.rendered || state.booting) return;
  if (document.getElementById("skeleton")) return;
  if (overlay && overlay.isOpen()) return;
  lastPosition = getPosition(root);
}

function schedulePositionCapture() {
  if (positionCaptureTimer) return;
  positionCaptureTimer = setTimeout(() => {
    positionCaptureTimer = 0;
    captureLastPosition();
  }, 150);
}

// Paint-neutral palette chosen synchronously from the system brightness, so a
// dark document does not flash white while themes.json is being fetched.
applyAppearance(null, systemBrightness());

function sanitize(html) {
  return DOMPurify.sanitize(html, SANITIZE_OPTIONS);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextPaint() {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve();
    };
    requestAnimationFrame(() => setTimeout(finish, 0));
    setTimeout(finish, 120);
  });
}

function byteLength(text) {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return text.length;
  }
}

function clampScale(scale) {
  const value = Number(scale);
  if (!Number.isFinite(value)) return 1;
  return Math.min(2.2, Math.max(0.7, value));
}

function applyFontScale(scale) {
  const value = clampScale(scale);
  document.documentElement.style.setProperty(
    "--fs",
    (16 * value).toFixed(3) + "px",
  );
  return value;
}

function isNative() {
  return Boolean(window.Native);
}

function debugConfig() {
  let docsUrl = "";
  try {
    docsUrl = new URLSearchParams(window.location.search).get("doc") || "";
  } catch {
    docsUrl = "";
  }
  return {
    ...DEFAULT_CFG,
    docsUrl: docsUrl || "/docs/demo.md",
    name: docsUrl ? docsUrl.split("/").pop() : "demo.md",
    localImages: true,
  };
}

function snapshotScrollers() {
  const list = [];
  for (const el of root.querySelectorAll(".scroller")) {
    list.push({ el, left: el.scrollLeft, top: el.scrollTop });
  }
  return list;
}

function restoreScrollers(list) {
  for (const item of list) {
    if (!item.el || !item.el.isConnected) continue;
    item.el.scrollLeft = item.left;
    if (item.top) item.el.scrollTop = item.top;
  }
}

function queueDiagramRefresh(position, scrolls) {
  appearanceQueue = appearanceQueue
    .then(async () => {
      configureMermaid();
      await diagrams.rerenderAll();
      restoreScrollers(scrolls || []);
      if (position) restorePosition(root, position);
    })
    .catch((err) => {
      console.warn("[Slim MD] diagram refresh failed", err);
    });
  return appearanceQueue;
}

function scrollToAnchor(href) {
  let id = String(href || "").replace(/^#/, "");
  if (!id) return;
  try {
    id = decodeURIComponent(id);
  } catch {
    /* keep raw */
  }
  let target = document.getElementById(id);
  if (!target) {
    const normalized = id.replace(/^user-content-/, "");
    target = document.getElementById(normalized);
  }
  if (!target) {
    toast("Якорь не найден");
    return;
  }
  target.scrollIntoView({ behavior: "smooth", block: "start" });
}

function handleLinkClick(event) {
  const target = event.target;
  if (!target || typeof target.closest !== "function") return;
  // Image taps are handled separately (even inside a link).
  if (target.closest("img")) return;
  const anchor = target.closest("a[href]");
  if (!anchor || !root.contains(anchor)) return;
  const href = anchor.getAttribute("href") || "";
  if (!href) return;

  if (href.startsWith("#")) {
    event.preventDefault();
    scrollToAnchor(href);
    return;
  }
  if (/^https?:/i.test(href) || /^(?:mailto|tel):/i.test(href)) {
    // mailto:/tel: are passed to the native bridge as-is; the native side is
    // responsible for launching the intent.
    event.preventDefault();
    openExternal(href);
    return;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) {
    // Unknown scheme: let the WebView decide (usually nothing).
    return;
  }
  event.preventDefault();
  toast("Ссылка на другой файл не поддерживается");
}

function handleImageClick(event) {
  const target = event.target;
  if (!target || typeof target.closest !== "function") return;
  const img = target.closest("img");
  if (!img || !root.contains(img)) return;
  event.preventDefault();
  if (!overlay) return;
  overlay.openImage(img);
}

const IMAGE_TIMEOUT_MS = 20000;
const imageTimers = new WeakMap();
let imageObserver = null;

function clearImageTimer(img) {
  const timer = imageTimers.get(img);
  if (timer) {
    clearTimeout(timer);
    imageTimers.delete(img);
  }
}

function buildImageFallback(altText) {
  const fallback = document.createElement("span");
  fallback.className = "img-fallback";
  const text = document.createElement("span");
  text.className = "img-fallback-text";
  const altLine = document.createElement("span");
  altLine.className = "img-fallback-alt";
  altLine.textContent = altText || "Изображение";
  const note = document.createElement("span");
  note.className = "img-fallback-note";
  note.textContent = "изображение недоступно";
  text.append(altLine, note);
  fallback.appendChild(text);
  return fallback;
}

function replaceWithImageFallback(img) {
  if (!img || !img.isConnected || !root.contains(img)) return;
  clearImageTimer(img);
  if (imageObserver) {
    try {
      imageObserver.unobserve(img);
    } catch {
      /* ignore */
    }
  }
  const alt = (img.getAttribute("alt") || "").trim();
  img.replaceWith(buildImageFallback(alt));
  scrollers.refresh();
}

function startImageTimeout(img) {
  if (!img.isConnected || !root.contains(img)) return;
  if (img.complete && img.naturalWidth > 0) return;
  if (imageTimers.has(img)) return;
  const timer = setTimeout(() => {
    imageTimers.delete(img);
    if (!img.isConnected) return;
    // Images that finished successfully must never be replaced.
    if (img.complete && img.naturalWidth > 0) return;
    replaceWithImageFallback(img);
  }, IMAGE_TIMEOUT_MS);
  imageTimers.set(img, timer);
}

function watchImage(img) {
  if (img.complete && img.naturalWidth > 0) return;
  if (typeof IntersectionObserver !== "function") {
    startImageTimeout(img);
    return;
  }
  if (!imageObserver) {
    imageObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          imageObserver.unobserve(entry.target);
          startImageTimeout(entry.target);
        }
      },
      { rootMargin: "200px 0px" },
    );
  }
  imageObserver.observe(img);
}

function handleImageError(event) {
  const img = event.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (!root.contains(img)) return;
  replaceWithImageFallback(img);
}

function handleImageLoaded(event) {
  const img = event.target;
  if (!(img instanceof HTMLImageElement)) return;
  clearImageTimer(img);
  if (imageObserver) {
    try {
      imageObserver.unobserve(img);
    } catch {
      /* ignore */
    }
  }
}

const ABSOLUTE_URL = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/|\/|#)/;

function decorateImages() {
  const localImages = Boolean(state.cfg.localImages);
  const baseUrl = state.cfg.baseUrl || "/local/";
  if (imageObserver) {
    imageObserver.disconnect();
    imageObserver = null;
  }
  const images = [...root.querySelectorAll("img")];
  for (const img of images) {
    if (!img.hasAttribute("loading")) img.setAttribute("loading", "lazy");
    if (!img.hasAttribute("decoding")) img.setAttribute("decoding", "async");
    const src = img.getAttribute("src") || "";
    if (localImages && src && !ABSOLUTE_URL.test(src)) {
      img.setAttribute("src", resolveLocalUrl(baseUrl, src));
    }
    watchImage(img);
  }
}

/** Wrap tables that did not come from the markdown pipeline (raw HTML). */
function decorateTables() {
  for (const table of root.querySelectorAll("table")) {
    if (table.closest(".scroller")) continue;
    const wrapper = document.createElement("div");
    wrapper.className = "scroller table-scroller";
    table.replaceWith(wrapper);
    wrapper.appendChild(table);
  }
}

function pickTitle(headings) {
  const heading = headings.find((item) => item.level === 1) || headings[0];
  if (heading && heading.text) return heading.text.trim();
  const name = (state.cfg.name || "").replace(/\.(md|markdown|mdown)$/i, "");
  return name || "Slim MD";
}

function renderErrorBlock(message) {
  const box = document.createElement("div");
  box.className = "doc-error";
  const title = document.createElement("div");
  title.className = "doc-error-title";
  title.textContent = "Не удалось открыть документ";
  const detail = document.createElement("div");
  detail.className = "doc-error-detail";
  detail.textContent = message;
  box.append(title, detail);
  root.replaceChildren(box);
}

function resetBeforeRender() {
  search.close();
  if (overlay && overlay.isOpen()) overlay.close();
  if (diagrams) diagrams.setSources([]);
}

async function loadMarkdown(cfg) {
  if (!cfg.docsUrl) return "";
  const response = await fetch(cfg.docsUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.text();
}

async function boot(userCfg = {}) {
  if (!initialized) init();
  if (state.booting) return { ok: false, ms: 0, diagrams: 0, warnings: ["boot already running"] };
  state.booting = true;
  state.rendered = false;
  const started = performance.now();
  const loading = createLoadingSkeleton(root, SKELETON_DELAY_MS);
  loading.schedule();

  try {
    const cfg = { ...DEFAULT_CFG, ...(userCfg || {}) };
    state.cfg = cfg;

    await loadThemes();
    const brightness =
      cfg.brightness === "light" || cfg.brightness === "dark"
        ? cfg.brightness
        : systemBrightness();
    const scheme = cfg.scheme || defaultScheme(brightness);
    applyAppearance(scheme, brightness);
    applyFont(cfg.font || "sans");
    applyFontScale(cfg.fontScale || 1);

    resetBeforeRender();

    const text = await loadMarkdown(cfg);
    state.source = text;

    const bytes = byteLength(text);
    loading.setLarge(bytes > LARGE_DOCUMENT_BYTES);
    if (!loading.isVisible() && bytes > FORCE_SKELETON_BYTES) {
      // Heavy parse is coming: reveal the skeleton at the normal threshold and
      // let the browser paint it before we block the main thread.
      const elapsed = performance.now() - started;
      if (elapsed < SKELETON_DELAY_MS) {
        await sleep(SKELETON_DELAY_MS - elapsed);
      }
      loading.show();
      await nextPaint();
    } else if (loading.isVisible()) {
      await nextPaint();
    }

    const result = renderMarkdown(text, {
      baseUrl: cfg.baseUrl || "/local/",
      localImages: Boolean(cfg.localImages),
    });

    const html = sanitize(result.html);
    await loading.hide();
    root.innerHTML = html;

    highlightAll(root);
    decorateImages();
    decorateTables();
    scrollers.scan();

    diagrams.setSources(result.diagrams);
    configureMermaid();
    diagrams.observeVisible();

    state.rendered = true;
    lastPosition = getPosition(root);
    lastViewportWidth = window.innerWidth;

    const title = pickTitle(result.headings);
    postDocEvent({ type: "title", title });

    const ms = Math.round(performance.now() - started);
    postDocEvent({ type: "rendered", ms, diagrams: result.diagrams.length });
    if (!isNative()) {
      console.info(
        "[Slim MD] rendered",
        ms + "ms",
        result.diagrams.length + " diagram(s)",
        scheme + "/" + brightness,
      );
    }
    return {
      ok: true,
      ms,
      diagrams: result.diagrams.length,
      warnings: result.warnings,
    };
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    console.warn("[Slim MD] boot failed", err);
    state.rendered = false;
    state.source = "";
    if (diagrams) diagrams.setSources([]);
    await loading.hide();
    renderErrorBlock(message);
    const ms = Math.round(performance.now() - started);
    postDocEvent({ type: "error", message });
    return { ok: false, ms, diagrams: 0, warnings: [message] };
  } finally {
    loading.destroy();
    state.booting = false;
  }
}

function setAppearance(schemeId, brightness) {
  const current = currentAppearance();
  const target = resolveAppearance(
    schemeId || current.id,
    brightness || current.brightness,
  );
  if (
    target.id === current.id &&
    target.brightness === current.brightness
  ) {
    return target;
  }
  applyAppearance(target.id, target.brightness);
  if (diagrams && state.rendered) {
    // Scheme colors do not change layout; capture the position as a safety net
    // for slightly different diagram sizes and restore it after re-rendering.
    const position = getPosition(root);
    queueDiagramRefresh(position, snapshotScrollers());
  }
  return target;
}

function setTheme(brightness) {
  setAppearance(currentAppearance().id, brightness);
}

function setFont(family) {
  const next = normalizeFont(family);
  if (next === getFont()) return next;
  const hasDiagrams = Boolean(diagrams && state.rendered);
  const position = getPosition(root);
  const scrolls = snapshotScrollers();
  const applied = applyFont(next);
  // Font metrics change the layout immediately; keep the anchored content in
  // place right away, then again after diagram re-rendering.
  void document.documentElement.offsetHeight;
  restorePosition(root, position);
  if (hasDiagrams) queueDiagramRefresh(position, scrolls);
  return applied;
}

async function shareDiagram(id) {
  const index = Number(id);
  if (!Number.isFinite(index) || index < 0 || index >= diagrams.count()) {
    return false;
  }
  return diagrams.exportPng(index, state.cfg.name || "diagram");
}

async function openDiagram(id) {
  const index = Number(id);
  if (!Number.isFinite(index) || index < 0 || index >= diagrams.count()) {
    toast("Диаграмма не найдена");
    return;
  }
  const ready = await diagrams.ensure(index);
  if (!ready) {
    toast("Не удалось отрисовать диаграмму");
    return;
  }
  overlay.open(index);
}

const ML = {
  boot(cfg) {
    return boot(cfg);
  },
  setAppearance(schemeId, brightness) {
    setAppearance(schemeId, brightness);
  },
  setTheme(brightness) {
    setTheme(brightness);
  },
  setFont(family) {
    setFont(family);
  },
  setFontScale(scale, focusY) {
    const applied = setFontScale(root, scale, focusY);
    scheduleFontLayoutRefresh();
    return applied;
  },
  getFontScale() {
    return getFontScale();
  },
  getSelectionMarkdown() {
    return selection.getSelectionMarkdown();
  },
  getSelectionText() {
    return selection.getSelectionText();
  },
  search(query) {
    return search.search(query);
  },
  findNext() {
    return search.next();
  },
  findPrev() {
    return search.prev();
  },
  closeSearch() {
    search.close();
  },
  getPosition() {
    return getPosition(root);
  },
  restorePosition(position) {
    restorePosition(root, position);
  },
  closeTopOverlay() {
    if (overlay && overlay.isOpen()) {
      overlay.close();
      return true;
    }
    if (search.isOpen()) {
      search.close();
      return true;
    }
    return false;
  },
  shareDiagram(id) {
    return shareDiagram(id);
  },
  openDiagram(id) {
    // Contract says void: kick off rendering/opening without exposing a promise.
    openDiagram(id);
  },
  toast(message) {
    toast(message);
  },
};

let initialized = false;

function init() {
  if (initialized || !root) return;
  initialized = true;
  diagrams = createDiagramController({
    root,
    openOverlay: (id) => {
      openDiagram(id);
    },
    notify: toast,
    onLayoutChange: () => scrollers.refresh(),
  });
  overlay = createOverlay({
    getDiagram: (id) => {
      const index = Number(id);
      if (!Number.isFinite(index)) return null;
      const svg = diagrams.svgFor(index);
      const size = diagrams.dimensions(index);
      if (!svg || !size) return null;
      return { svg, width: size.width, height: size.height };
    },
    shareDiagram,
    shareImage,
    toast,
  });

  root.addEventListener("click", handleImageClick);
  root.addEventListener("click", handleLinkClick);
  document.addEventListener("error", handleImageError, true);
  document.addEventListener("load", handleImageLoaded, true);

  window.addEventListener("scroll", schedulePositionCapture, {
    passive: true,
  });
  window.addEventListener(
    "resize",
    () => {
      clearTimeout(resizeRestoreTimer);
      resizeRestoreTimer = setTimeout(() => {
        const width = window.innerWidth;
        if (Math.abs(width - lastViewportWidth) <= 24) return;
        lastViewportWidth = width;
        if (!state.rendered || state.booting) return;
        if (overlay && overlay.isOpen()) return;
        if (!lastPosition) return;
        restorePosition(root, lastPosition);
      }, 120);
    },
    { passive: true },
  );

  postMessage({ type: "ready" });

  if (!isNative()) {
    // Debug mode in a normal browser: boot with a sensible default config.
    const cfg = debugConfig();
    boot(cfg).catch((err) => console.error("[Slim MD] debug boot failed", err));
  }
}

// The API is available immediately (the script is loaded at the end of body);
// native code calls it after onPageFinished, i.e. after init().
window.ML = ML;

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}

// Keep the exported helper reachable for debugging from the console.
window.__SlimMD = { state, getTokens };