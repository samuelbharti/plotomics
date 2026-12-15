/**
 * Timing for the drawing benchmark, run in the browser.
 *
 * - First draw: from the call that creates the plot to the end of the
 *   first frame that shows its marks, with the GPU done drawing them. A
 *   plot that draws its points a frame later, as the embedding and the
 *   volcano do, counts until the frame with the draw call of its points.
 * - Frame time: the work the browser does for one frame of a scripted
 *   drag, wheel or pointer move: the input handler, the animation frame
 *   callbacks, style, layout and paint, and for WebGL the wait until the
 *   GPU has drawn. A frame starts at the time its animation frame
 *   callbacks are given and ends when the task after its paint runs. The
 *   idle time to the next frame is left out, so a frame that takes 3 ms
 *   reads 3 ms and not the 16.7 ms of a 60 Hz frame clock. The time from
 *   one frame to the next is kept too, as `intervalMs`.
 *
 * Every case runs once to warm up and then `RUNS` times on a new plot;
 * each number is the median of those runs.
 */
/** Runs per case after the warm-up; VITE_BENCH_RUNS=1 for a quick try. */
export const RUNS = Number(import.meta.env.VITE_BENCH_RUNS) || 5;

type GL = WebGLRenderingContext | WebGL2RenderingContext;

// The WebGL context of each canvas, so a frame can wait for the GPU
// without making a context on a canvas that has none.
const contexts = new Map<HTMLCanvasElement, GL>();
const getContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (
  this: HTMLCanvasElement,
  type: string,
  attrs?: unknown,
) {
  const ctx = (getContext as (t: string, a?: unknown) => unknown).call(
    this,
    type,
    attrs,
  );
  if (ctx && /webgl/.test(type)) contexts.set(this, ctx as GL);
  return ctx;
} as typeof getContext;

// The largest draw call since the last reset, in vertices times
// instances, and the number of draw calls.
const gl = { largest: 0, calls: 0 };
function count(n: number) {
  gl.calls += 1;
  if (n > gl.largest) gl.largest = n;
}
function wrap<T extends object>(
  proto: T,
  name: string,
  vertices: (a: number[]) => number,
) {
  const p = proto as Record<string, unknown>;
  const f = p[name] as ((...a: unknown[]) => unknown) | undefined;
  if (!f || (f as { wrapped?: boolean }).wrapped) return;
  const g = function (this: unknown, ...a: number[]) {
    count(vertices(a));
    return f.apply(this, a);
  };
  (g as { wrapped?: boolean }).wrapped = true;
  p[name] = g;
}
for (const proto of [
  WebGLRenderingContext.prototype,
  WebGL2RenderingContext.prototype,
]) {
  wrap(proto, "drawArrays", (a) => a[2] as number);
  wrap(proto, "drawElements", (a) => a[1] as number);
  wrap(
    proto,
    "drawArraysInstanced",
    (a) => (a[2] as number) * (a[3] as number),
  );
  wrap(
    proto,
    "drawElementsInstanced",
    (a) => (a[1] as number) * (a[4] as number),
  );
  const getExtension = proto.getExtension;
  (proto as { getExtension: unknown }).getExtension = function (
    this: GL,
    name: string,
  ) {
    const ext = getExtension.call(this, name);
    if (ext && name.toLowerCase() === "angle_instanced_arrays") {
      const ep = Object.getPrototypeOf(ext) as object;
      wrap(
        ep,
        "drawArraysInstancedANGLE",
        (a) => (a[2] as number) * (a[3] as number),
      );
      wrap(
        ep,
        "drawElementsInstancedANGLE",
        (a) => (a[1] as number) * (a[4] as number),
      );
    }
    return ext;
  };
}

/** The GPU and the browser, as WebGL and the user agent name them. */
export function renderer(): { renderer: string; vendor: string } {
  const c = document.createElement("canvas");
  const ctx = getContext.call(c, "webgl") as WebGLRenderingContext | null;
  if (!ctx) return { renderer: "no WebGL", vendor: "" };
  const ext = ctx.getExtension("WEBGL_debug_renderer_info");
  const out = {
    renderer: String(
      ext
        ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL)
        : ctx.getParameter(ctx.RENDERER),
    ),
    vendor: String(
      ext
        ? ctx.getParameter(ext.UNMASKED_VENDOR_WEBGL)
        : ctx.getParameter(ctx.VENDOR),
    ),
  };
  ctx.getExtension("WEBGL_lose_context")?.loseContext();
  return out;
}

/** Wait for the GPU to finish what the WebGL canvases in `el` sent it. */
export function syncGPU(el: Element) {
  const px = new Uint8Array(4);
  for (const c of Array.from(el.querySelectorAll("canvas"))) {
    const ctx = contexts.get(c);
    if (!ctx || ctx.isContextLost()) continue;
    // readPixels returns only once the GPU has drawn; the framebuffer
    // bound by the plot goes back after it.
    const bound = ctx.getParameter(ctx.FRAMEBUFFER_BINDING);
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, null);
    ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, px);
    ctx.bindFramebuffer(ctx.FRAMEBUFFER, bound);
  }
}

/** Resolves after the next frame has been drawn: style, layout and paint. */
export function afterFrame(): Promise<number> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      const ch = new MessageChannel();
      ch.port1.onmessage = () => resolve(performance.now());
      ch.port2.postMessage(0);
    });
  });
}

export const wait = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));

export function median(a: readonly number[]): number {
  const s = [...a].sort((x, y) => x - y);
  if (!s.length) return Number.NaN;
  const m = s.length >> 1;
  return s.length % 2
    ? (s[m] as number)
    : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

export function p95(a: readonly number[]): number {
  const s = [...a].sort((x, y) => x - y);
  if (!s.length) return Number.NaN;
  return s[Math.min(s.length - 1, Math.ceil(0.95 * s.length) - 1)] as number;
}

const round = (v: number) => Math.round(v * 100) / 100;

/**
 * The time from `make` to the end of the first frame with the marks drawn
 * and the GPU done. With `minVertices`, the frame has to hold a draw call of
 * at least that many vertices, such as the points of an embedding.
 */
export async function firstDraw<T>(
  el: HTMLElement,
  make: () => T,
  minVertices = 0,
): Promise<{ ms: number; plot: T }> {
  gl.largest = 0;
  const t0 = performance.now();
  const plot = make();
  const until = t0 + 60_000;
  do {
    await afterFrame();
  } while (gl.largest < minVertices && performance.now() < until);
  if (gl.largest < minVertices) {
    throw new Error(`no draw of ${minVertices} vertices within 60 s`);
  }
  syncGPU(el);
  return { ms: performance.now() - t0, plot };
}

export interface FrameStats {
  frames: number;
  medianMs: number;
  p95Ms: number;
  intervalMs: number;
  glCalls: number;
}

/**
 * Run `step(k)` for `n` frames, one input per frame as a pointer gives
 * them, and time each frame (see the top of this file).
 */
export async function frameTimes(
  el: HTMLElement,
  n: number,
  step: (k: number) => void,
): Promise<FrameStats> {
  const work: number[] = [];
  const gaps: number[] = [];
  let lastA = Number.NaN;
  const calls0 = gl.calls;
  for (let k = 0; k < n; k += 1) {
    await new Promise<void>((resolve) => {
      const t0 = performance.now();
      let t1 = t0;
      // The frame starts at the time its animation frame callbacks get,
      // which is before any of them runs, those of the plot among them.
      requestAnimationFrame((ts) => {
        if (!Number.isNaN(lastA)) gaps.push(ts - lastA);
        lastA = ts;
        const start = Math.max(ts, t1);
        const ch = new MessageChannel();
        ch.port1.onmessage = () => {
          syncGPU(el);
          work.push(t1 - t0 + (performance.now() - start));
          resolve();
        };
        ch.port2.postMessage(0);
      });
      step(k);
      t1 = performance.now();
    });
  }
  return {
    frames: n,
    medianMs: round(median(work)),
    p95Ms: round(p95(work)),
    intervalMs: round(median(gaps)),
    glCalls: gl.calls - calls0,
  };
}

// ---- input, as a mouse gives it: each event goes to the element under
// the pointer and bubbles from there ----

function target(x: number, y: number): Element {
  return document.elementFromPoint(x, y) ?? document.body;
}

export function mouse(
  type: string,
  x: number,
  y: number,
  init: MouseEventInit = {},
) {
  target(x, y).dispatchEvent(
    new MouseEvent(type, {
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
      view: window,
      ...init,
    }),
  );
}

export function wheel(x: number, y: number, deltaY: number) {
  target(x, y).dispatchEvent(
    new WheelEvent("wheel", {
      deltaY,
      deltaMode: 0,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
      view: window,
    }),
  );
}

export interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The data area of a plot: its plotArea(), else its largest canvas. */
export function areaOf(el: HTMLElement, plot: unknown): Area {
  const r = el.getBoundingClientRect();
  const pa = (plot as { plotArea?: () => Area }).plotArea;
  if (typeof pa === "function") {
    const a = pa.call(plot);
    return { ...a, left: r.left + a.left, top: r.top + a.top };
  }
  let best: DOMRect | null = null;
  for (const c of Array.from(el.querySelectorAll("canvas"))) {
    const b = c.getBoundingClientRect();
    if (!best || b.width * b.height > best.width * best.height) best = b;
  }
  const b = best ?? r;
  return { left: b.left, top: b.top, width: b.width, height: b.height };
}

/** Whether the tooltip of the plot shows. */
export function tipShown(el: HTMLElement): boolean {
  return Array.from(el.children).some(
    (c) => c.tagName === "DIV" && (c as HTMLElement).style.opacity === "1",
  );
}

// ---- a case: a plot of real data at scale, created again for each run ----

export interface Case<T> {
  /** The plot, such as "volcano". */
  plot: string;
  /** What it holds, such as "200,000 genes". */
  size: string;
  width: number;
  height: number;
  make: (el: HTMLElement) => T;
  /** A draw call this large shows the marks; 0 when they draw at once. */
  minVertices?: number;
  zoom?: boolean;
  pan?: boolean;
  hover?: boolean;
  /** The band of heights the pointer moves over, as shares from the top. */
  hoverBand?: [number, number];
  /** Wheel steps in before the drag, so the view has room to move. */
  zoomBeforePan?: number;
  /** The wheel delta of one zoom frame. */
  wheelDelta?: number;
  /** Times of its own, such as the layout of a network, in ms. */
  extra?: () => Promise<Record<string, number>> | Record<string, number>;
  destroy: (plot: T) => void;
}

export interface RunResult {
  firstDrawMs: number;
  zoom?: FrameStats;
  pan?: FrameStats;
  hover?: FrameStats & { tooltipShown: number };
  extra?: Record<string, number>;
}

async function runOnce<T>(c: Case<T>): Promise<RunResult> {
  const el = document.createElement("div");
  el.style.cssText = `width:${c.width}px;height:${c.height}px;position:relative;`;
  document.body.appendChild(el);
  const { ms, plot } = await firstDraw(el, () => c.make(el), c.minVertices);
  const out: RunResult = { firstDrawMs: round(ms) };
  for (let k = 0; k < 3; k += 1) await afterFrame();
  const a = areaOf(el, plot);
  const cx = a.left + a.width / 2;
  const cy = a.top + a.height / 2;
  const d = c.wheelDelta ?? 100;
  if (c.zoom) {
    // 45 frames in, 45 out, at the middle of the plot.
    out.zoom = await frameTimes(el, 90, (k) => wheel(cx, cy, k < 45 ? -d : d));
    await wait(400);
  }
  if (c.pan) {
    for (let k = 0; k < (c.zoomBeforePan ?? 0); k += 1) {
      wheel(cx, cy, -d);
      await afterFrame();
    }
    await wait(400);
    // A drag back and forth over a fifth of the width, 90 moves.
    const amp = 0.2 * a.width;
    const xAt = (k: number) => cx + amp * Math.sin((2 * Math.PI * k) / 45);
    out.pan = await frameTimes(el, 91, (k) => {
      if (k === 0) mouse("mousedown", cx, cy, { button: 0, buttons: 1 });
      else mouse("mousemove", xAt(k), cy, { button: 0, buttons: 1 });
    });
    mouse("mouseup", xAt(90), cy, { button: 0, buttons: 0 });
    await wait(400);
  }
  if (c.hover) {
    // Across the plot and back, over the data.
    let shown = 0;
    const stats = await frameTimes(el, 60, (k) => {
      const t = k / 59;
      const x = a.left + a.width * (0.1 + 0.8 * (k < 30 ? 2 * t : 2 - 2 * t));
      const [b0, b1] = c.hoverBand ?? [0.2, 0.8];
      const s = 0.5 + 0.5 * Math.sin(2 * Math.PI * t * 3);
      const y = a.top + a.height * (b0 + (b1 - b0) * s);
      mouse("mousemove", x, y);
      if (tipShown(el)) shown += 1;
    });
    out.hover = { ...stats, tooltipShown: shown };
    mouse("mouseleave", a.left - 5, a.top - 5);
  }
  if (c.extra) out.extra = await c.extra();
  c.destroy(plot);
  el.remove();
  await wait(300);
  return out;
}

export interface CaseResult {
  plot: string;
  size: string;
  width: number;
  height: number;
  runs: number;
  firstDrawMs: number;
  zoomMs?: number;
  zoomP95Ms?: number;
  panMs?: number;
  panP95Ms?: number;
  hoverMs?: number;
  hoverP95Ms?: number;
  frameIntervalMs?: number;
  extra?: Record<string, number>;
  perRun: RunResult[];
}

/** One warm-up run, then `RUNS` runs; each number their median. */
export async function runCase<T>(c: Case<T>): Promise<CaseResult> {
  await runOnce(c);
  const runs: RunResult[] = [];
  for (let i = 0; i < RUNS; i += 1) runs.push(await runOnce(c));
  const med = (f: (r: RunResult) => number | undefined) => {
    const v = runs.map(f).filter((x): x is number => typeof x === "number");
    return v.length ? round(median(v)) : undefined;
  };
  const extra: Record<string, number> = {};
  for (const k of Object.keys(runs[0]?.extra ?? {})) {
    extra[k] = med((r) => r.extra?.[k]) as number;
  }
  return {
    plot: c.plot,
    size: c.size,
    width: c.width,
    height: c.height,
    runs: RUNS,
    firstDrawMs: med((r) => r.firstDrawMs) as number,
    zoomMs: med((r) => r.zoom?.medianMs),
    zoomP95Ms: med((r) => r.zoom?.p95Ms),
    panMs: med((r) => r.pan?.medianMs),
    panP95Ms: med((r) => r.pan?.p95Ms),
    hoverMs: med((r) => r.hover?.medianMs),
    hoverP95Ms: med((r) => r.hover?.p95Ms),
    frameIntervalMs: med((r) => r.pan?.intervalMs ?? r.zoom?.intervalMs),
    ...(Object.keys(extra).length ? { extra } : {}),
    perRun: runs,
  };
}
