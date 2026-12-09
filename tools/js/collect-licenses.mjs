// Collects license information for the bundled JS dependencies and writes a single
// aggregated file shipped inside the APK (About -> licenses).
//
//   node tools/js/collect-licenses.mjs
import { readFile, writeFile, readdir, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const modules = resolve(here, "node_modules");
const out = resolve(here, "../../app/src/main/assets/licenses/THIRD_PARTY_LICENSES.txt");

const LICENSE_FILES = ["LICENSE", "LICENSE.md", "LICENSE.txt", "license", "LICENCE", "COPYING"];

async function readPackageDir(dir) {
  try {
    const pkg = JSON.parse(await readFile(join(dir, "package.json"), "utf8"));
    if (!pkg.name || !pkg.version) return null;
    let text = "";
    for (const file of LICENSE_FILES) {
      try {
        text = await readFile(join(dir, file), "utf8");
        break;
      } catch {
        /* next */
      }
    }
    const license =
      typeof pkg.license === "string"
        ? pkg.license
        : pkg.license?.type || (Array.isArray(pkg.licenses) ? pkg.licenses.map((l) => l.type).join(" OR ") : "");
    const inferred = license || inferLicense(text);
    return { name: pkg.name, version: pkg.version, license: inferred || "UNKNOWN", text: text.trim() };
  } catch {
    return null;
  }
}

function inferLicense(text) {
  if (!text) return "";
  const head = text.slice(0, 400).toLowerCase();
  if (head.includes("mit license") || head.includes("the mit license")) return "MIT";
  if (head.includes("isc license")) return "ISC";
  if (head.includes("apache license")) return "Apache-2.0";
  if (head.includes("bsd 3-clause") || head.includes("redistribution and use in source")) return "BSD";
  if (head.includes("eclipse public license")) return "EPL-2.0";
  if (head.includes("mozilla public license")) return "MPL-2.0";
  return "";
}

async function collect() {
  const found = [];
  const root = await readdir(modules, { withFileTypes: true });
  for (const entry of root) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    if (entry.name.startsWith("@")) {
      const scoped = await readdir(join(modules, entry.name), { withFileTypes: true });
      for (const sub of scoped) {
        if (!sub.isDirectory()) continue;
        const info = await readPackageDir(join(modules, entry.name, sub.name));
        if (info) found.push(info);
      }
    } else {
      const info = await readPackageDir(join(modules, entry.name));
      if (info) found.push(info);
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

function isPermissive(license) {
  return /MIT|ISC|BSD|Apache|MPL|CC0|Unlicense|0BSD/i.test(license);
}

async function main() {
  const packages = await collect();
  const groups = new Map();
  for (const pkg of packages) {
    const text = pkg.text || `(no license text shipped in the package; declared license: ${pkg.license})`;
    const hash = createHash("sha1").update(text).digest("hex");
    if (!groups.has(hash)) groups.set(hash, { text, packages: [] });
    groups.get(hash).packages.push(pkg);
  }

  const suspicious = packages.filter((p) => !isPermissive(p.license));
  const lines = [];
  lines.push("MarkLite — лицензии сторонних компонентов");
  lines.push("========================================");
  lines.push("");
  lines.push("Собственный код MarkLite распространяется по лицензии MIT (см. LICENSE).");
  lines.push("Сторонние компоненты ниже сохраняют свои лицензии.");
  lines.push("");
  lines.push("Примечания:");
  lines.push("  * DOMPurify: выбрана лицензия Apache-2.0 (из MPL-2.0 OR Apache-2.0).");
  lines.push("  * elkjs 0.12.2 (внутри mermaid.min.js, без модификаций): EPL-2.0.");
  lines.push("    Исходный код: https://github.com/kieler/elkjs/tree/0.12.2");
  lines.push("    Архив: https://codeload.github.com/kieler/elkjs/zip/refs/tags/0.12.2");
  lines.push("  * Тексты лицензий Mermaid/Lucide/OpenCode приведены ниже и в lucide.txt.");
  lines.push("");
  lines.push(`Всего пакетов: ${packages.length}.`);
  lines.push("");
  lines.push("Сводка:");
  for (const pkg of packages) {
    lines.push(`  ${pkg.name} ${pkg.version} — ${pkg.license}`);
  }
  lines.push("");
  lines.push("Полные тексты (сгруппированы по идентичным лицензиям):");
  lines.push("");
  for (const group of groups.values()) {
    const names = group.packages.map((p) => `${p.name} ${p.version}`).join(", ");
    lines.push("----------------------------------------------------------------------");
    lines.push(names);
    lines.push("----------------------------------------------------------------------");
    lines.push(group.text);
    lines.push("");
  }

  lines.push("");
  lines.push("----------------------------------------------------------------------");
  lines.push("OpenCode (цветовые схемы) — MIT, Copyright (c) 2025 opencode");
  lines.push("https://github.com/anomalyco/opencode");
  lines.push("----------------------------------------------------------------------");
  lines.push(`MIT License

Copyright (c) 2025 opencode

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`);
  lines.push("");

  await writeFile(out, lines.join("\n"), "utf8");
  console.log(`packages: ${packages.length}, unique license texts: ${groups.size}`);
  if (suspicious.length) {
    console.log("check these:");
    for (const p of suspicious) console.log(`  ${p.name}@${p.version}: ${p.license}`);
  } else {
    console.log("all licenses look permissive");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});