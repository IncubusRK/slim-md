// Bundles the WebView renderer (ESM sources -> one IIFE asset) and copies the
// third-party UMD file for mermaid.
import { build } from "esbuild";
import { copyFile, mkdir, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const assets = resolve(here, "../../app/src/main/assets");
const viewerDir = resolve(assets, "viewer");
const vendorDir = resolve(assets, "vendor");

async function main() {
  await mkdir(viewerDir, { recursive: true });
  await mkdir(vendorDir, { recursive: true });

  await build({
    entryPoints: [resolve(here, "src/main.js")],
    bundle: true,
    format: "iife",
    globalName: "MLBundle",
    target: ["chrome110"],
    minify: true,
    sourcemap: false,
    legalComments: "none",
    outfile: resolve(viewerDir, "viewer.js"),
    loader: { ".css": "text" },
    logLevel: "info",
  });

  const mermaidCandidates = [
    "node_modules/mermaid/dist/mermaid.min.js",
    "node_modules/mermaid/dist/mermaid.js",
  ];
  let copied = false;
  for (const candidate of mermaidCandidates) {
    const src = resolve(here, candidate);
    try {
      await stat(src);
      await copyFile(src, resolve(vendorDir, "mermaid.min.js"));
      copied = true;
      console.log("mermaid:", candidate);
      break;
    } catch {
      /* try next */
    }
  }
  if (!copied) throw new Error("mermaid dist file not found");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});