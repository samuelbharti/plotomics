/**
 * Runs in Node around the benchmark: before it, the CPU use of the machine
 * over five seconds; after it, the results of every case gathered with
 * the machine in results.json, and results.md written from them.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeReport } from "./report.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, ".out");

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

/** The share of CPU time in use over `ms`, in percent. */
async function cpuUse(ms: number): Promise<number> {
  const a = cpuTimes();
  await new Promise((r) => setTimeout(r, ms));
  const b = cpuTimes();
  const busy = 1 - (b.idle - a.idle) / (b.total - a.total);
  return Math.round(busy * 1000) / 10;
}

let started = { date: "", cpuUsePct: 0 };

export async function setup() {
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  started = {
    date: new Date().toISOString().slice(0, 10),
    cpuUsePct: await cpuUse(5000),
  };
}

export async function teardown() {
  if (!existsSync(out)) return;
  const files = readdirSync(out).filter((f) => f.endsWith(".json"));
  if (!files.length) return;
  const fresh = files.map((f) =>
    JSON.parse(readFileSync(path.join(out, f), "utf8")),
  );
  // A run of some of the cases keeps the others from the last full run.
  const file = path.join(here, "results.json");
  const old = existsSync(file)
    ? (JSON.parse(readFileSync(file, "utf8")).cases ?? [])
    : [];
  const keys = new Set(fresh.map((c) => c.key));
  const cases = [
    ...old.filter((c: { key: string }) => !keys.has(c.key)),
    ...fresh.map(({ renderer, userAgent, browser, ...c }) => ({
      ...c,
      date: started.date,
      cpuUseAtStartPct: started.cpuUsePct,
    })),
  ].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const first = fresh[0] ?? {};
  const machine = {
    cpu: os.cpus()[0]?.model.trim() ?? "",
    threads: os.cpus().length,
    ramGB: Math.round(os.totalmem() / 2 ** 30),
    os: `${os.version()} ${os.release()}`,
    gpu: first.renderer ?? "",
    browser: first.browser ?? first.userAgent ?? "",
  };
  const oneOff = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8")).oneOff
    : undefined;
  const result = {
    date: started.date,
    machine,
    cases,
    ...(oneOff ? { oneOff } : {}),
  };
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  writeReport(here);
  rmSync(out, { recursive: true, force: true });
}
