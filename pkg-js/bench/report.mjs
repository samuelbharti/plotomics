// Writes bench/results.md, a table of bench/results.json.
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

// Rounded up, so that no time reads shorter than it was.
const fmt = (v) =>
  v === undefined || v === null
    ? ""
    : v < 10
      ? (Math.ceil(v * 10 - 1e-9) / 10).toFixed(1)
      : Math.ceil(v - 1e-9).toFixed(0);
const pair = (m, p) => (m === undefined ? "" : `${fmt(m)} (p95 ${fmt(p)})`);

function row(c) {
  return `| ${c.plot} | ${c.size} | ${fmt(c.firstDrawMs)} | ${pair(c.zoomMs, c.zoomP95Ms)} | ${pair(c.panMs, c.panP95Ms)} | ${pair(c.hoverMs, c.hoverP95Ms)} |`;
}

/** Write results.md in `dir` from its results.json. */
export function writeReport(dir) {
  const r = JSON.parse(readFileSync(path.join(dir, "results.json"), "utf8"));
  const m = r.machine;
  const loads = [...new Set(r.cases.map((c) => `${c.cpuUseAtStartPct}%`))];
  const runs = [...new Set(r.cases.map((c) => c.runs))].join(" or ");
  const head = [
    "| Plot | Size | First draw | Zoom frame | Pan frame | Hover frame |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
  ];
  const lines = [
    "# Drawing speed",
    "",
    `Measured on ${r.date} with \`pnpm bench\` in pkg-js: ${m.cpu}, ${m.threads} threads, ${m.ramGB} GB RAM, ${m.os}; WebGL on ${m.gpu}; ${m.browser}, headless, 1280 x 1024 px at a device pixel ratio of 1. CPU use of the machine over 5 s before the run: ${loads.join(", ")}.`,
    "",
    `Times in ms, rounded up, each the median of ${runs} runs after one warm-up.`,
    "",
    "First draw runs from the call that creates the plot to the end of the first frame that shows its marks. A frame time is the work of one frame of a scripted wheel zoom (90 frames), drag (a press and 90 moves) or pointer move (60 frames), with the wait for the GPU: the median, and the 95th percentile in brackets. The frame clock of the browser runs at 60 Hz, 16.7 ms a frame.",
    "",
    ...head,
    ...r.cases.map(row),
  ];
  for (const c of r.cases.filter((c) => c.extra)) {
    lines.push("");
    for (const [k, v] of Object.entries(c.extra)) {
      lines.push(`${c.plot}, ${c.size}: ${k}, ${fmt(v)} ms.`);
    }
  }
  if (r.oneOff?.length) {
    lines.push(
      "",
      "## The whole GWAS, once",
      "",
      "Not part of `pnpm bench`: it needs the summary statistics file of the GWAS Catalog, which is not in the repository. `node bench/full-gwas.mjs <path to GCST90468151.h.tsv.gz>` reads it and times the plot the same way.",
      "",
      ...r.oneOff.map(
        (c) =>
          `Measured on ${c.date}, WebGL on ${c.gpu}, the median of ${c.runs} runs after one warm-up. CPU use of the machine over 5 s before the run: ${c.cpuUseAtStartPct}%.`,
      ),
      "",
      ...head,
      ...r.oneOff.map(row),
    );
  }
  writeFileSync(path.join(dir, "results.md"), `${lines.join("\n")}\n`);
}
