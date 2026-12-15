// One run on the whole type 2 diabetes GWAS, outside `pnpm bench`: the
// 12,781,522 variants of the summary statistics of GCST90468151 in the
// GWAS Catalog, which are not in the repository. It reads the file, draws
// every variant as a Manhattan plot in headless Chromium on the GPU, times
// it as genome.bench.ts times its case, and adds the result to
// results.json and results.md as a one-off.
//
//   node bench/full-gwas.mjs path/to/GCST90468151.h.tsv.gz
//
// The file: https://ftp.ebi.ac.uk/pub/databases/gwas/summary_statistics/GCST90468001-GCST90469000/GCST90468151/harmonised/GCST90468151.h.tsv.gz
// Peak memory: about 4.1 GB for Node and the browser together, measured
// with 5 runs after the warm-up.
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { createGunzip } from "node:zlib";
import { build } from "esbuild";
import { chromium } from "playwright";
import { writeReport } from "./report.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const file = process.argv[2];
if (!file) {
  console.error("usage: node bench/full-gwas.mjs <GCST90468151.h.tsv.gz>");
  process.exit(1);
}

function cpuTimes() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.irq + t.idle;
  }
  return { idle, total };
}

// -log10 p from the text, so that a p value under the smallest double,
// such as 1e-400, keeps its value.
function nlog10(text) {
  const m = /^([0-9.]+)[eE]([-+]?[0-9]+)$/.exec(text);
  if (m) return -Math.log10(Number(m[1])) - Number(m[2]);
  return -Math.log10(Number(text));
}

// The chromosome, position and -log10 p of every variant.
let skipped = 0;
const names = [];
const index = new Map();
let n = 0;
let code = new Uint8Array(1 << 24);
let pos = new Uint32Array(1 << 24);
let nlp = new Float32Array(1 << 24);
let cols;
const lines = readline.createInterface({
  input: createReadStream(file).pipe(createGunzip()),
  crlfDelay: Number.POSITIVE_INFINITY,
});
for await (const line of lines) {
  const f = line.split("\t");
  if (!cols) {
    cols = ["chromosome", "base_pair_location", "p_value"].map((k) =>
      f.indexOf(k),
    );
    continue;
  }
  const y = nlog10(f[cols[2]]);
  if (!(y >= 0 && y < Number.POSITIVE_INFINITY)) {
    skipped += 1;
    continue;
  }
  const c = f[cols[0]];
  let k = index.get(c);
  if (k === undefined) {
    k = names.length;
    names.push(c);
    index.set(c, k);
  }
  if (n === code.length) {
    const grow = (a, T) => {
      const b = new T(a.length * 2);
      b.set(a);
      return b;
    };
    code = grow(code, Uint8Array);
    pos = grow(pos, Uint32Array);
    nlp = grow(nlp, Float32Array);
  }
  code[n] = k;
  pos[n] = Number(f[cols[1]]);
  nlp[n] = y;
  n += 1;
}
console.log(
  `read ${n.toLocaleString("en-US")} variants, left out ${skipped} without a p value`,
);

const bundle = await build({
  entryPoints: [path.join(here, "full-gwas-page.ts")],
  write: false,
  outfile: "page.js",
  bundle: true,
  format: "esm",
  target: ["es2022"],
  logLevel: "warning",
  // The runs after the warm-up, as in `pnpm bench`.
  define: {
    "import.meta.env.VITE_BENCH_RUNS": JSON.stringify(
      process.env.VITE_BENCH_RUNS ?? "5",
    ),
  },
});
const bodies = {
  "/meta.json": Buffer.from(JSON.stringify({ chromosomes: names })),
  "/codes": Buffer.from(code.buffer, 0, n),
  "/pos": Buffer.from(pos.buffer, 0, 4 * n),
  "/nlp": Buffer.from(nlp.buffer, 0, 4 * n),
  "/page.js": Buffer.from(bundle.outputFiles[0].contents),
};
const server = createServer((rq, rs) => {
  const body = bodies[rq.url ?? ""];
  if (body) {
    rs.writeHead(200, {
      "content-type":
        rq.url === "/page.js" ? "text/javascript" : "application/octet-stream",
    });
    rs.end(body);
    return;
  }
  rs.writeHead(200, { "content-type": "text/html" });
  rs.end(
    '<!doctype html><meta charset="utf-8"><body style="margin:0"><script type="module" src="/page.js"></script>',
  );
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const a = cpuTimes();
await new Promise((r) => setTimeout(r, 5000));
const b = cpuTimes();
const cpuUseAtStartPct =
  Math.round((1 - (b.idle - a.idle) / (b.total - a.total)) * 1000) / 10;

// The same flags as vitest.bench.config.ts.
const browser = await chromium.launch({
  args: [
    "--enable-gpu",
    "--ignore-gpu-blocklist",
    "--use-angle=d3d11",
    "--force_high_performance_gpu",
  ],
});
const tab = await browser.newPage({ viewport: { width: 1280, height: 1024 } });
await tab.goto(`http://127.0.0.1:${server.address().port}/`);
await tab.waitForFunction(() => window.result, null, { timeout: 900_000 });
const result = await tab.evaluate(() => window.result);
await browser.close();
server.close();
if (result.error) throw new Error(result.error);

const out = path.join(here, "results.json");
const all = JSON.parse(readFileSync(out, "utf8"));
const { renderer, ...rest } = result;
all.oneOff = [
  {
    key: "manhattan-full",
    ...rest,
    gpu: renderer,
    date: new Date().toISOString().slice(0, 10),
    cpuUseAtStartPct,
  },
];
writeFileSync(out, `${JSON.stringify(all, null, 2)}\n`);
writeReport(here);
console.log(JSON.stringify(rest, null, 2));
