// PNG export for mermaid diagrams.
//
// Re-renders the diagram source (htmlLabels:false is always on), clones the
// SVG, paints the scheme background and rasterises through <canvas>.

import { renderMermaid } from "./mermaid.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const MAX_SIDE = 8000;
const MAX_PIXELS = 24_000_000;

function pixelSize(raw) {
  const match = /^\s*([\d.]+)(?:px)?\s*$/.exec(raw || "");
  return match ? parseFloat(match[1]) : 0;
}

function svgDimensions(svgEl) {
  const viewBox = svgEl.viewBox && svgEl.viewBox.baseVal;
  let width = viewBox && viewBox.width ? viewBox.width : 0;
  let height = viewBox && viewBox.height ? viewBox.height : 0;
  if (!width || !height) {
    width = pixelSize(svgEl.getAttribute("width"));
    height = pixelSize(svgEl.getAttribute("height"));
  }
  if (!width || !height) {
    const rect = svgEl.getBoundingClientRect();
    width = rect.width || 600;
    height = rect.height || 400;
  }
  return { width: Math.max(1, width), height: Math.max(1, height) };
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
    let scale = 3;
    scale = Math.min(scale, MAX_SIDE / width, MAX_SIDE / height);
    scale = Math.min(scale, Math.sqrt(MAX_PIXELS / (width * height)));
    scale = Math.max(scale, 0.2);

    const pxWidth = Math.max(1, Math.round(width * scale));
    const pxHeight = Math.max(1, Math.round(height * scale));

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
      image.onerror = () => reject(new Error("SVG не удалось загрузить как изображение"));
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