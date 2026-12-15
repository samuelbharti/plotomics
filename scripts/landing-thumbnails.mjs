// Draws the gallery thumbnails of the landing page into docs/gallery/, one
// WebP per component. Each component is rendered with the demo data in
// headless Chromium and exported with its own exportPNG, so a thumbnail
// shows what the component draws, axes and legends included. The IGV
// thumbnail is its exportSVG drawn to a canvas, once a track name in the SVG
// shows that igv.js has loaded the tracks. The per-component setup is in
// docs/landing/gallery.ts.
//
//   node scripts/landing-thumbnails.mjs [name ...]
//
// With no names it draws all 24. The data comes from docs/data, served at
// data/ as on the landing page. Only the IGV thumbnail needs the network:
// igv.js loads hg38 from igv.org and a CTCF track from ENCODE.
//
// Playwright and esbuild come from pkg-js. The browser comes from
// Playwright's usual folder, or from PLAYWRIGHT_BROWSERS_PATH. Install it
// once with:
//   pnpm --filter plotomics exec playwright install --only-shell chromium

import {
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fromPkgJs = createRequire(path.join(repo, "pkg-js/package.json"));
const load = (name) => import(pathToFileURL(fromPkgJs.resolve(name)).href);
const { build } = await load("esbuild");
// Playwright is CommonJS: its exports arrive as the default export.
const { chromium } = (await load("playwright")).default;

/** The size of a thumbnail in CSS px. At 2x it stays sharp in a card. */
const WIDTH = 400;
const HEIGHT = 300;
const SCALE = 2;
/** The largest file to write. The encoder lowers the quality to fit. */
const MAX_BYTES = 58_000;

const outDir = path.join(repo, "docs/gallery");
const work = await mkdtemp(path.join(os.tmpdir(), "plotomics-thumbs-"));

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".jpg": "image/jpeg",
};

try {
  // The page: the gallery entry, and the data files in data/, where
  // real-data.ts looks for them.
  await build({
    entryPoints: [path.join(repo, "docs/landing/gallery.ts")],
    outfile: path.join(work, "gallery.js"),
    bundle: true,
    format: "esm",
    target: ["es2020"],
    logLevel: "warning",
  });
  await mkdir(path.join(work, "data"));
  for (const f of await readdir(path.join(repo, "docs/data"))) {
    if (!f.endsWith(".md")) {
      await cp(path.join(repo, "docs/data", f), path.join(work, "data", f));
    }
  }
  await writeFile(
    path.join(work, "index.html"),
    '<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff">' +
      '<script type="module" src="gallery.js"></script>',
  );

  const server = createServer(async (req, res) => {
    const name = new URL(req.url ?? "/", "http://localhost").pathname;
    const file = path.join(work, name === "/" ? "index.html" : name);
    try {
      const body = await readFile(file);
      res.writeHead(200, {
        "content-type": TYPES[path.extname(file)] ?? "application/octet-stream",
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 1024 },
      deviceScaleFactor: SCALE,
    });
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(
      () => typeof window.renderThumbnail === "function",
    );
    const all = await page.evaluate(() => window.thumbnailNames);
    const wanted = process.argv.slice(2);
    const unknown = wanted.filter((n) => !all.includes(n));
    if (unknown.length > 0)
      throw new Error(`no thumbnail named ${unknown.join(", ")}`);

    await mkdir(outDir, { recursive: true });
    for (const name of wanted.length > 0 ? wanted : all) {
      const out = await page.evaluate(
        ([n, w, h, max]) => window.renderThumbnail(n, w, h, max),
        [name, WIDTH, HEIGHT, MAX_BYTES],
      );
      await writeFile(
        path.join(outDir, `${name}.webp`),
        Buffer.from(out.base64, "base64"),
      );
      console.log(
        `${name.padEnd(11)} ${out.width}x${out.height}  ` +
          `${(out.bytes / 1024).toFixed(1)} KB  quality ${out.quality}`,
      );
    }
    if (errors.length > 0) {
      console.warn(`The page logged ${errors.length} error(s):`);
      for (const e of errors) console.warn(`  ${e}`);
    }
  } finally {
    await browser.close();
    server.close();
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
