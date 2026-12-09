// PNG export for mermaid diagrams.
//
// Re-renders the diagram source (htmlLabels:false is always on), clones the
// SVG, paints the scheme background and rasterises through <canvas>.

import { renderMermaid } from "./mermaid.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export const PNG_MAX_SIDE = 8000;
export const PNG_MAX_PIXELS = 24_000_000;
export const PNG_MIN_SCALE = 0.05;
const PREFERRED_SCALE = 3;

function tooLargeError() {
  const error = new Error("Диаграмма слишком большая для PNG");
  error.tooLarge = true;
  return error;
}

/**
 * Compute the raster size for a diagram, honouring the hard limits.
 * Throws an error with `tooLarge === true` when the diagram cannot be exported
 * within 8000 px per side / 24 MP.
 *
 * @param {number} naturalWidth
 * @param {number} naturalHeight
 * @param {number} [preferredScale]
 * @returns {{pxWidth: number, pxHeight: number, scale: number}}
 */
export function computePngSize(
  naturalWidth,
  naturalHeight,
  preferredScale = PREFERRED_SCALE,
) {
  const width = Number(naturalWidth);
  const height = Number(naturalHeight);
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error("Некорректный размер диаграммы");
  }

  let scale = Math.min(
    preferredScale,
    PNG_MAX_SIDE / width,
    PNG_MAX_SIDE / height,
    Math.sqrt(PNG_MAX_PIXELS / (width * height)),
  );

  if (!Number.isFinite(scale) || scale <= 0 || scale < PNG_MIN_SCALE) {
    throw tooLargeError();
  }

  // Never round up past a hard limit.
  let pxWidth = Math.max(1, Math.floor(width * scale));
  let pxHeight = Math.max(1, Math.floor(height * scale));

  if (pxWidth > PNG_MAX_SIDE) pxWidth = PNG_MAX_SIDE;
  if (pxHeight > PNG_MAX_SIDE) pxHeight = PNG_MAX_SIDE;

  if (pxWidth * pxHeight > PNG_MAX_PIXELS) {
    const k = Math.sqrt(PNG_MAX_PIXELS / (pxWidth * pxHeight));
    pxWidth = Math.max(1, Math.floor(pxWidth * k));
    pxHeight = Math.max(1, Math.floor(pxHeight * k));
  }

  if (
    pxWidth > PNG_MAX_SIDE ||
    pxHeight > PNG_MAX_SIDE ||
    pxWidth * pxHeight > PNG_MAX_PIXELS
  ) {
    throw tooLargeError();
  }

  return { pxWidth, pxHeight, scale: pxWidth / width };
}

function pixelSize(raw) {
  const match = /^\s*([\d.]+)(?:px)?\s*$/.exec(raw || "");
  if (!match) return 0;
  const value = parseFloat(match[1]);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function svgDimensions(svgEl) {
  const viewBox = svgEl.viewBox && svgEl.viewBox.baseVal;
  let width = positiveNumber(viewBox && viewBox.width);
  let height = positiveNumber(viewBox && viewBox.height);

  if (!width) width = pixelSize(svgEl.getAttribute("width"));
  if (!height) height = pixelSize(svgEl.getAttribute("height"));

  if (!width || !height) {
    const rect = svgEl.getBoundingClientRect();
    if (!width) width = positiveNumber(rect.width) || 600;
    if (!height) height = positiveNumber(rect.height) || 400;
  }

  return { width, height };
}

function stripExternalImages(svgEl) {
  const images = svgEl.querySelectorAll("image");
  for (const image of images) {
    const href =
      image.getAttribute("href") ||
      image.getAttributeNS("http://www.w3.org/1999/xlink", "href") ||
      "";
    if (href && !href.startsWith("data:")) image.remove();
  }
}

/**
 * Render a mermaid source to a PNG data URL.
 *
 * @param {string} source Mermaid source.
 * @param {{bg: string}} tokens Current scheme tokens (only bg is needed here).
 * @param {{idPrefix?: string}} [options]
 * @returns {Promise<string>} `data:image/png;base64,...`
 */
export async function renderDiagramPng(source, tokens, options = {}) {
  if (!window.mermaid || typeof window.mermaid.render !== "function") {
    throw new Error("Mermaid не загружен");
  }

  const id =
    (options.idPrefix || "mlpng") +
    "-" +
    Math.random().toString(36).slice(2, 9);

  const { svg } = await renderMermaid(id, source);

  const holder = document.createElement("div");
  holder.setAttribute(
    "style",
    "position:fixed;left:-100000px;top:0;width:1px;height:1px;overflow:hidden;visibility:hidden;pointer-events:none",
  );
  holder.innerHTML = svg;
  document.body.appendChild(holder);

  try {
    const svgEl = holder.querySelector("svg");
    if (!svgEl) throw new Error("пустой SVG");

    const { width, height } = svgDimensions(svgEl);
    const { pxWidth, pxHeight } = computePngSize(width, height);

    svgEl.setAttribute("xmlns", SVG_NS);
    svgEl.setAttribute("width", String(pxWidth));
    svgEl.setAttribute("height", String(pxHeight));
    svgEl.removeAttribute("style");
    stripExternalImages(svgEl);

    const viewBox = svgEl.viewBox && svgEl.viewBox.baseVal;
    const background = document.createElementNS(SVG_NS, "rect");
    background.setAttribute("x", String(viewBox ? viewBox.x : 0));
    background.setAttribute("y", String(viewBox ? viewBox.y : 0));
    background.setAttribute("width", String(width));
    background.setAttribute("height", String(height));
    background.setAttribute("fill", tokens.bg);
    svgEl.insertBefore(background, svgEl.firstChild);

    const xml = new XMLSerializer().serializeToString(svgEl);
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(xml);

    const image = new Image();
    image.decoding = "sync";
    await new Promise((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () =>
        reject(new Error("SVG не удалось загрузить как изображение"));
      image.src = url;
    });

    const canvas = document.createElement("canvas");
    canvas.width = pxWidth;
    canvas.height = pxHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas недоступен");
    ctx.fillStyle = tokens.bg;
    ctx.fillRect(0, 0, pxWidth, pxHeight);
    ctx.drawImage(image, 0, 0, pxWidth, pxHeight);

    return canvas.toDataURL("image/png");
  } finally {
    holder.remove();
  }
}