// Small DOM/bridge helpers shared by the viewer modules.

let toastTimer = 0;

export function nativeBridge() {
  return typeof window !== "undefined" ? window.Native : undefined;
}

export function postMessage(payload) {
  const native = nativeBridge();
  if (!native || typeof native.postMessage !== "function") return false;
  try {
    native.postMessage(JSON.stringify(payload));
    return true;
  } catch (err) {
    console.warn("[MarkLite] Native.postMessage failed", err);
    return false;
  }
}

export function toast(message, duration = 2400) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = String(message == null ? "" : message);
  el.classList.add("show");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove("show");
    toastTimer = 0;
  }, duration);
}

export function openExternal(url) {
  const native = nativeBridge();
  if (native && typeof native.openExternal === "function") {
    try {
      native.openExternal(url);
      return;
    } catch (err) {
      console.warn("[MarkLite] Native.openExternal failed", err);
    }
  }
  try {
    window.location.href = url;
  } catch {
    /* ignore */
  }
}

export function downloadDataUrl(dataUrl, fileName) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = fileName || "diagram.png";
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/** Returns true when the PNG was handed to the native layer or downloaded. */
export function savePng(fileName, dataUrl) {
  const native = nativeBridge();
  if (native && typeof native.savePng === "function") {
    try {
      return Boolean(native.savePng(fileName, dataUrl));
    } catch (err) {
      console.warn("[MarkLite] Native.savePng failed", err);
    }
  }
  try {
    downloadDataUrl(dataUrl, fileName);
    return true;
  } catch (err) {
    console.warn("[MarkLite] download failed", err);
    return false;
  }
}

function cleanFileName(value) {
  return String(value || "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function urlFileName(src) {
  try {
    const url = new URL(src, document.baseURI);
    const name = url.pathname.split("/").filter(Boolean).pop();
    if (!name) return "";
    try {
      return decodeURIComponent(name);
    } catch {
      return name;
    }
  } catch {
    return "";
  }
}

function extensionFromDataUrl(src) {
  const match = /^data:image\/([a-z0-9.+-]+)[;,]/i.exec(src);
  if (!match) return "";
  const subtype = match[1].toLowerCase();
  if (subtype === "jpeg") return ".jpg";
  if (subtype === "svg+xml") return ".svg";
  if (subtype === "x-icon") return ".ico";
  return "." + subtype.replace(/[^a-z0-9]/g, "");
}

/** File name for the `<a download>` fallback (native derives its own name). */
export function imageFileName(src, alt) {
  const cleanAlt = cleanFileName(alt);
  const isData = /^data:/i.test(src);
  const isBlob = /^blob:/i.test(src);
  const fromUrl = isData || isBlob ? "" : urlFileName(src);

  if (cleanAlt && /\.[a-z0-9]{2,5}$/i.test(cleanAlt)) return cleanAlt;

  const extensionMatch = /\.([a-z0-9]{2,5})$/i.exec(fromUrl);
  const extension =
    (extensionMatch ? "." + extensionMatch[1].toLowerCase() : "") ||
    extensionFromDataUrl(src) ||
    ".png";
  const base =
    cleanAlt ||
    cleanFileName(fromUrl.replace(/\.[^.]+$/, "")) ||
    "image";
  return base + extension;
}

/**
 * Share an image in its original format. The native side receives the exact
 * DOM src (local `/local/...`, remote URL or data URL) and the alt text.
 * Without a native bridge only data:/blob: URLs can be downloaded as-is.
 * @returns {boolean} whether the share/download was initiated
 */
export function shareImage(src, alt) {
  const value = String(src || "");
  if (!value) return false;
  const native = nativeBridge();
  if (native && typeof native.shareImage === "function") {
    try {
      const result = native.shareImage(value, String(alt == null ? "" : alt));
      return result === undefined || result === null ? true : Boolean(result);
    } catch (err) {
      console.warn("[MarkLite] Native.shareImage failed", err);
    }
  }
  if (/^(?:data:|blob:)/i.test(value)) {
    try {
      downloadDataUrl(value, imageFileName(value, alt));
      return true;
    } catch (err) {
      console.warn("[MarkLite] image download failed", err);
    }
  }
  return false;
}

export function safeFileBase(name) {
  const base = String(name || "diagram")
    .replace(/\.(md|markdown|mdown)$/i, "")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return base || "diagram";
}