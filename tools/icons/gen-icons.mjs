// Downloads Lucide icons (ISC license) and converts them into Android vector
// drawables used by the app chrome.
//
//   node tools/icons/gen-icons.mjs
//
// Output: app/src/main/res/drawable/ic_ml_*.xml + assets/licenses/lucide.txt
// The set is committed; the app itself has no network dependency for icons.

import { writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const res = resolve(here, "../../app/src/main/res/drawable");
const assets = resolve(here, "../../app/src/main/assets/licenses");
const CDN = "https://cdn.jsdelivr.net/npm/lucide-static@latest/icons";

/** slot -> lucide icon name (first existing one wins). */
const ICONS = {
  settings: ["settings"],
  search: ["search"],
  share: ["share-2", "share"],
  rotate: ["rotate-cw", "screen-rotate", "smartphone"],
  copy: ["copy"],
  close: ["x"],
  chevron_up: ["chevron-up"],
  chevron_down: ["chevron-down"],
  back: ["arrow-left"],
  overflow: ["ellipsis-vertical", "more-vertical"],
  file: ["file-text", "file"],
  open: ["folder-open", "folder"],
  fullscreen: ["maximize-2", "expand"],
  zoom_in: ["zoom-in"],
  zoom_out: ["zoom-out"],
  fit: ["scan", "minimize-2"],
  download: ["download"],
  sun: ["sun"],
  moon: ["moon"],
  auto: ["monitor", "sun-moon"],
  font: ["type"],
  check: ["check"],
  delete: ["trash-2", "trash"],
  image: ["image"],
  error: ["circle-alert", "alert-circle"],
  retry: ["refresh-cw"],
  palette: ["palette"],
  remove: ["circle-x", "x-circle"],
  info: ["info"],
  external: ["external-link"],
};

const NUM = "-?\\d+(?:\\.\\d+)?";
const nums = (attrs) => (attrs.match(new RegExp(NUM, "g")) || []).map(Number);

function round(v) {
  return Number.parseFloat(Number(v).toFixed(3));
}

function circleToPath(cx, cy, r) {
  const x = round(cx);
  const y = round(cy);
  const rr = round(r);
  // two half arcs make a full circle
  return `M${x - rr},${y}a${rr},${rr} 0 1,0 ${rr * 2},0a${rr},${rr} 0 1,0 ${-rr * 2},0Z`;
}

function rectToPath(x, y, w, h, rx) {
  const r = Math.min(round(rx || 0), round(w / 2), round(h / 2));
  if (r <= 0) return `M${x},${y}h${w}v${h}h${-w}Z`;
  return (
    `M${round(x + r)},${y}h${round(w - 2 * r)}a${r},${r} 0 0,1 ${r},${r}v${round(h - 2 * r)}` +
    `a${r},${r} 0 0,1 ${-r},${r}h${round(-(w - 2 * r))}a${r},${r} 0 0,1 ${-r},${-r}` +
    `v${round(-(h - 2 * r))}a${r},${r} 0 0,1 ${r},${-r}Z`
  );
}

function polyToPath(points, close) {
  const p = nums(points);
  const parts = [];
  for (let i = 0; i + 1 < p.length; i += 2) parts.push(`${i === 0 ? "M" : "L"}${round(p[i])},${round(p[i + 1])}`);
  return parts.join("") + (close ? "Z" : "");
}

function svgToPaths(svg) {
  const paths = [];
  const elements = svg.match(/<(path|circle|rect|line|polyline|polygon)\b[^>]*\/?>/g) || [];
  for (const el of elements) {
    const tag = el.match(/^<(\w+)/)[1];
    const attr = (name) => {
      const m = el.match(new RegExp(`${name}="([^"]*)"`));
      return m ? m[1] : undefined;
    };
    if (tag === "path") {
      const d = attr("d");
      if (d) paths.push({ d, fill: attr("fill") === "currentColor" });
    } else if (tag === "circle") {
      paths.push({ d: circleToPath(nums(attr("cx"))[0], nums(attr("cy"))[0], nums(attr("r"))[0]) });
    } else if (tag === "rect") {
      const rx = attr("rx") ? nums(attr("rx"))[0] : 0;
      paths.push({ d: rectToPath(nums(attr("x"))[0], nums(attr("y"))[0], nums(attr("width"))[0], nums(attr("height"))[0], rx) });
    } else if (tag === "line") {
      const [x1, y1, x2, y2] = nums(`${attr("x1")} ${attr("y1")} ${attr("x2")} ${attr("y2")}`);
      paths.push({ d: `M${round(x1)},${round(y1)}L${round(x2)},${round(y2)}` });
    } else if (tag === "polyline" || tag === "polygon") {
      paths.push({ d: polyToPath(attr("points"), tag === "polygon") });
    }
  }
  return paths;
}

function vectorXml(paths, opts = {}) {
  const stroke = opts.strokeWidth ?? 2;
  const body = paths
    .map((p) =>
      p.fill
        ? `    <path\n        android:fillColor="#FF000000"\n        android:pathData="${p.d}" />`
        : `    <path\n        android:fillColor="@android:color/transparent"\n        android:pathData="${p.d}"\n        android:strokeColor="?attr/colorControlNormal"\n        android:strokeLineCap="round"\n        android:strokeLineJoin="round"\n        android:strokeWidth="${stroke}" />`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="utf-8"?>\n<!-- Lucide icon (ISC license), see assets/licenses/lucide.txt -->\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="24dp"\n    android:height="24dp"\n    android:viewportWidth="24"\n    android:viewportHeight="24">\n${body}\n</vector>\n`;
}

async function fetchSvg(name) {
  const res = await fetch(`${CDN}/${name}.svg`);
  if (!res.ok) return null;
  return res.text();
}

async function main() {
  await mkdir(res, { recursive: true });
  await mkdir(assets, { recursive: true });

  const manifest = {};
  for (const [slot, candidates] of Object.entries(ICONS)) {
    let used = null;
    for (const name of candidates) {
      const svg = await fetchSvg(name);
      if (!svg) continue;
      const paths = svgToPaths(svg);
      if (!paths.length) continue;
      const strokeWidth = Number((svg.match(/stroke-width="([^"]+)"/) || [])[1] || 2);
      await writeFile(resolve(res, `ic_ml_${slot}.xml`), vectorXml(paths, { strokeWidth }), "utf8");
      used = name;
      break;
    }
    if (!used) {
      console.warn(`missing icon for ${slot}`);
      continue;
    }
    manifest[slot] = used;
  }

  const license = await fetch("https://cdn.jsdelivr.net/npm/lucide-static@latest/LICENSE");
  await writeFile(resolve(assets, "lucide.txt"), await license.text(), "utf8");
  await writeFile(resolve(here, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  console.log(JSON.stringify(manifest, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});