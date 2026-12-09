// Fullscreen viewer overlay for mermaid diagrams and document images:
// pan, pinch zoom, fit, double-tap reset, sharing.

const MAX_SCALE = 12;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function createOverlay({ getDiagram, shareDiagram, shareImage, toast }) {
  const el = document.getElementById("diagram-overlay");
  const stage = document.getElementById("overlay-stage");
  const canvas = document.getElementById("overlay-canvas");
  const bar = el ? el.querySelector(".overlay-bar") : null;
  const shareButton = bar
    ? bar.querySelector('button[data-act="share"]')
    : null;

  if (!el || !stage || !canvas || !bar) {
    return {
      open: () => false,
      openImage: () => false,
      close: () => false,
      isOpen: () => false,
      activeId: () => -1,
      kind: () => null,
      refit: () => {},
    };
  }

  let open = false;
  let kind = null; // 'diagram' | 'image'
  let activeDiagram = -1;
  let activeImage = null; // {src, alt}
  let maxFitScale = 4;
  let baseW = 1;
  let baseH = 1;
  let scale = 1;
  let tx = 0;
  let ty = 0;
  let fitScale = 1;
  let minScale = 0.2;

  const pointers = new Map();
  let drag = null;
  let pinch = null;
  let moved = 0;
  let lastTap = 0;

  function apply() {
    canvas.style.transform =
      "translate3d(" + tx + "px," + ty + "px,0) scale(" + scale + ")";
  }

  function stageSize() {
    const rect = stage.getBoundingClientRect();
    return { width: rect.width || 1, height: rect.height || 1 };
  }

  function fit() {
    const { width, height } = stageSize();
    const pad = 16;
    const raw = Math.min(
      (width - pad * 2) / baseW,
      (height - pad * 2) / baseH,
    );
    // Diagrams may be upscaled to fill the screen; images stay at natural
    // size unless they are larger than the viewport.
    fitScale = clamp(raw, 0.02, maxFitScale);
    minScale = Math.min(0.2, fitScale);
    scale = clamp(fitScale, minScale, MAX_SCALE);
    tx = (width - baseW * scale) / 2;
    ty = (height - baseH * scale) / 2;
    apply();
  }

  function zoomAt(factor, px, py) {
    const next = clamp(scale * factor, minScale, MAX_SCALE);
    const k = next / scale;
    tx = px - (px - tx) * k;
    ty = py - (py - ty) * k;
    scale = next;
    apply();
  }

  function zoomCenter(factor) {
    const { width, height } = stageSize();
    zoomAt(factor, width / 2, height / 2);
  }

  function setShareLabel(mode) {
    if (!shareButton) return;
    const isImage = mode === "image";
    const label = isImage ? "Поделиться файлом" : "Поделиться PNG";
    shareButton.textContent = isImage ? "Файл" : "PNG";
    shareButton.setAttribute("aria-label", label);
    shareButton.setAttribute("title", label);
  }

  function showContent(content, width, height, fitMax) {
    baseW = Math.max(1, width);
    baseH = Math.max(1, height);
    maxFitScale = fitMax;
    canvas.replaceChildren(content);
    el.hidden = false;
    document.documentElement.classList.add("overlay-open");
    open = true;
    pointers.clear();
    drag = null;
    pinch = null;
    lastTap = 0;
    // Fit immediately (layout is available as soon as the overlay is shown)
    // and once more on the next frame in case fonts/layout settle late.
    fit();
    requestAnimationFrame(() => {
      if (open) fit();
    });
  }

  function openDiagram(n) {
    const data = getDiagram(n);
    if (!data) {
      toast("Диаграмма ещё не готова");
      return false;
    }
    kind = "diagram";
    activeDiagram = n;
    activeImage = null;
    setShareLabel("diagram");
    const width = Math.max(
      1,
      data.width || data.svg.viewBox?.baseVal?.width || 600,
    );
    const height = Math.max(
      1,
      data.height || data.svg.viewBox?.baseVal?.height || 400,
    );
    const svg = data.svg;
    svg.removeAttribute("style");
    svg.setAttribute("width", String(width));
    svg.setAttribute("height", String(height));
    svg.style.maxWidth = "none";
    svg.style.display = "block";
    showContent(svg, width, height, 4);
    return true;
  }

  function openImage(img) {
    if (!img || !img.isConnected) return false;
    const src = img.getAttribute("src") || img.currentSrc || img.src;
    if (!src) return false;
    const alt = img.getAttribute("alt") || "";
    const rect = img.getBoundingClientRect();
    const width = img.naturalWidth || Math.round(rect.width) || 1;
    const height = img.naturalHeight || Math.round(rect.height) || 1;

    const image = document.createElement("img");
    image.className = "overlay-image";
    image.src = src;
    image.alt = alt;
    image.draggable = false;
    image.decoding = "async";
    image.style.width = width + "px";
    image.style.height = height + "px";
    image.style.maxWidth = "none";
    image.style.display = "block";
    image.addEventListener("error", () => {
      toast("Не удалось открыть изображение");
    });

    kind = "image";
    activeImage = { src, alt };
    activeDiagram = -1;
    setShareLabel("image");
    showContent(image, width, height, 1);
    return true;
  }

  function close() {
    if (!open) return false;
    open = false;
    kind = null;
    activeDiagram = -1;
    activeImage = null;
    el.hidden = true;
    canvas.replaceChildren();
    canvas.style.transform = "";
    document.documentElement.classList.remove("overlay-open");
    pointers.clear();
    drag = null;
    pinch = null;
    return true;
  }

  function pointFrom(event) {
    return { x: event.clientX, y: event.clientY };
  }

  function pinchGeometry() {
    const points = [...pointers.values()];
    if (points.length < 2) return null;
    const [a, b] = points;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return {
      dist: Math.max(1, Math.hypot(dx, dy)),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
    };
  }

  stage.addEventListener("pointerdown", (event) => {
    if (!open) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    try {
      stage.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    pointers.set(event.pointerId, pointFrom(event));
    if (pointers.size === 1) {
      drag = { x: event.clientX, y: event.clientY, tx, ty };
      moved = 0;
    } else if (pointers.size === 2) {
      const geometry = pinchGeometry();
      const rect = stage.getBoundingClientRect();
      pinch = {
        dist: geometry.dist,
        scale,
        tx,
        ty,
        midX: geometry.midX - rect.left,
        midY: geometry.midY - rect.top,
      };
      drag = null;
      moved = 100;
    }
  });

  stage.addEventListener("pointermove", (event) => {
    if (!open || !pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, pointFrom(event));

    if (pointers.size === 1 && drag) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = Math.max(moved, 6);
      tx = drag.tx + dx;
      ty = drag.ty + dy;
      apply();
    } else if (pointers.size === 2 && pinch) {
      const points = [...pointers.values()];
      const [a, b] = points;
      const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
      const rect = stage.getBoundingClientRect();
      const midX = (a.x + b.x) / 2 - rect.left;
      const midY = (a.y + b.y) / 2 - rect.top;
      const next = clamp(pinch.scale * (dist / pinch.dist), minScale, MAX_SCALE);
      const k = next / pinch.scale;
      tx = midX + (pinch.tx - pinch.midX) * k;
      ty = midY + (pinch.ty - pinch.midY) * k;
      scale = next;
      apply();
    }
  });

  function endPointer(event) {
    if (!pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1) {
      const remaining = [...pointers.values()][0];
      drag = { x: remaining.x, y: remaining.y, tx, ty };
      moved = 100;
    } else if (pointers.size === 0) {
      if (moved < 8) {
        const now = performance.now();
        if (now - lastTap < 320) {
          fit();
          lastTap = 0;
        } else {
          lastTap = now;
        }
      }
      drag = null;
    }
  }

  stage.addEventListener("pointerup", endPointer);
  stage.addEventListener("pointercancel", endPointer);

  stage.addEventListener(
    "wheel",
    (event) => {
      if (!open) return;
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      let delta = event.deltaY;
      if (event.deltaMode === 1) delta *= 16;
      else if (event.deltaMode === 2) delta *= 400;
      const factor = Math.exp(-delta * 0.0015);
      zoomAt(factor, event.clientX - rect.left, event.clientY - rect.top);
    },
    { passive: false },
  );

  bar.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-act]");
    if (!button || !open) return;
    const action = button.dataset.act;
    if (action === "zoom-in") zoomCenter(1.3);
    else if (action === "zoom-out") zoomCenter(1 / 1.3);
    else if (action === "fit") fit();
    else if (action === "close") close();
    else if (action === "share") {
      if (kind === "diagram" && activeDiagram >= 0) {
        button.disabled = true;
        try {
          const ok = await shareDiagram(activeDiagram);
          toast(ok ? "PNG сохранён" : "Не удалось сохранить PNG");
        } finally {
          button.disabled = false;
        }
      } else if (kind === "image" && activeImage) {
        let ok = false;
        try {
          ok = await shareImage(activeImage.src, activeImage.alt);
        } catch {
          ok = false;
        }
        if (!ok) toast("Недоступно");
      }
    }
  });

  window.addEventListener(
    "resize",
    () => {
      if (open) fit();
    },
    { passive: true },
  );

  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && open) close();
  });

  return {
    open: openDiagram,
    openImage,
    close,
    isOpen: () => open,
    activeId: () => activeDiagram,
    kind: () => kind,
    refit() {
      if (open) fit();
    },
  };
}