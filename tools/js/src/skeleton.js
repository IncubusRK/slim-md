// Loading skeleton for slow documents.
//
// The skeleton lives in its own `#skeleton` container inside #content, has no
// source offsets and is always removed before the real HTML is inserted, so it
// cannot influence search, selection or scroll anchors.

export const LARGE_DOCUMENT_BYTES = 400 * 1024;
export const SHOW_DELAY_MS = 120;
export const FADE_MS = 150;
const MIN_VISIBLE_MS = 180;

function make(tagName, className) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  return node;
}

function statusLine() {
  const line = make("div", "skeleton-status");
  line.textContent = "Рендеринг документа…";
  return line;
}

function buildSkeleton(large) {
  const wrap = make("div", "skeleton");
  wrap.id = "skeleton";
  wrap.setAttribute("aria-hidden", "true");
  wrap.setAttribute("role", "presentation");

  const card = make("div", "skeleton-card");

  const title = make("div", "sk-title");
  title.style.width = "60%";
  card.appendChild(title);

  for (const width of ["100%", "94%", "86%"]) {
    const line = make("div", "sk-line");
    line.style.width = width;
    card.appendChild(line);
  }

  const table = make("div", "sk-table");
  for (let i = 0; i < 9; i += 1) table.appendChild(make("span", "sk-cell"));
  card.appendChild(table);

  const code = make("div", "sk-code");
  for (const width of ["62%", "48%", "70%", "38%"]) {
    const line = make("span", "sk-code-line");
    line.style.width = width;
    code.appendChild(line);
  }
  card.appendChild(code);

  if (large) card.appendChild(statusLine());

  wrap.appendChild(card);
  return wrap;
}

/**
 * @param {HTMLElement} root Content container.
 * @param {number} [delay] Delay before the skeleton may appear.
 */
export function createLoadingSkeleton(root, delay = SHOW_DELAY_MS) {
  let element = null;
  let timer = 0;
  let visible = false;
  let destroyed = false;
  let large = false;
  let revealedAt = 0;

  function updateStatus() {
    if (!element) return;
    const card = element.querySelector(".skeleton-card");
    if (!card) return;
    const existing = card.querySelector(".skeleton-status");
    if (large && !existing) card.appendChild(statusLine());
    if (!large && existing) existing.remove();
  }

  function reveal() {
    if (destroyed || visible) return;
    element = buildSkeleton(large);
    visible = true;
    revealedAt = performance.now();
    root.replaceChildren(element);
  }

  function destroy() {
    destroyed = true;
    if (timer) clearTimeout(timer);
    timer = 0;
    if (element) element.remove();
    element = null;
    visible = false;
  }

  return {
    schedule() {
      if (destroyed) return;
      timer = setTimeout(() => {
        timer = 0;
        reveal();
      }, Math.max(0, delay));
    },
    /** Show immediately (used before a known-heavy parse). */
    show() {
      if (destroyed) return;
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      reveal();
    },
    setLarge(value) {
      large = Boolean(value);
      updateStatus();
    },
    isVisible() {
      return visible;
    },
    async hide() {
      if (timer) {
        clearTimeout(timer);
        timer = 0;
      }
      if (!visible || !element) {
        destroy();
        return;
      }
      const age = performance.now() - revealedAt;
      if (age < MIN_VISIBLE_MS) {
        await new Promise((resolve) =>
          setTimeout(resolve, MIN_VISIBLE_MS - age),
        );
      }
      if (element) element.classList.add("skeleton-hide");
      await new Promise((resolve) => setTimeout(resolve, FADE_MS));
      destroy();
    },
    destroy,
  };
}