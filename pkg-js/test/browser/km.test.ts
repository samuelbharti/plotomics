import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { type KmOptions, createKm } from "../../src/components/km.js";
import {
  type PlotomicsData,
  type PlotomicsInstance,
  defaultTheme,
  textSizes,
} from "../../src/core/index.js";
import { PLOTS } from "./plots.js";

/** Time and survival labels, and the risk table counts, at the default theme. */
const { label: LABEL, small: SMALL } = textSizes(defaultTheme);

function container(width = 600, height = 400) {
  const el = document.createElement("div");
  el.style.cssText = `width:${width}px;height:${height}px;`;
  document.body.appendChild(el);
  return el;
}

/** x of the tick labelled `label` on the time axis. */
function tickX(el: HTMLElement, label: string): number {
  const t = Array.from(
    el.querySelectorAll('svg text[text-anchor="middle"]'),
  ).find((n) => n.textContent === label);
  return Number(t?.getAttribute("x"));
}

/** y of the survival tick labelled `label` (e.g. "50%"). */
function tickY(el: HTMLElement, label: string): number {
  const t = Array.from(el.querySelectorAll('svg text[text-anchor="end"]')).find(
    (n) => n.textContent === label,
  );
  return Number(t?.getAttribute("y")) - 0.35 * LABEL;
}

/** Hover the plot at time-axis x and return the tooltip text. */
function hoverAt(el: HTMLElement, x: number, y: number): string {
  const r = el.getBoundingClientRect();
  el.dispatchEvent(
    new MouseEvent("mousemove", {
      clientX: r.left + x,
      clientY: r.top + y,
      bubbles: true,
    }),
  );
  return (
    Array.from(el.children).find((c) => c.tagName === "DIV")?.textContent ?? ""
  );
}

let instances: PlotomicsInstance<unknown>[] = [];
afterEach(() => {
  for (const i of instances) i.destroy();
  instances = [];
  document.body.replaceChildren();
});

describe("km in a browser", () => {
  it("draws each group from its own rows when the table is sorted by time", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 0, 5, 7, 12, 15],
          surv: [1, 1, 0.9, 0.8, 0.7, 0.5],
          group: ["T", "C", "T", "C", "T", "C"],
        },
        meta: { riskTimes: [0, 4, 8, 12, 16] },
      },
    });
    instances.push(km);
    // At t = 8, T is at 90% (its step at 5) and C at 80% (its step at 7).
    // Before the fix, T's curve ran through C's point at 7 and read 80%.
    const tip = hoverAt(el, tickX(el, "8"), tickY(el, "50%"));
    expect(tip).toContain("T 90%");
    expect(tip).toContain("C 80%");
  });

  it("keeps the confidence band on the axis when y does not start at 0", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 5, 10],
          surv: [1, 0.6, 0.42],
          lower: [1, 0.4, 0.2],
          upper: [1, 0.8, 0.65],
        },
      },
      options: { yFromZero: false },
    });
    instances.push(km);
    const percents = Array.from(
      el.querySelectorAll('svg text[text-anchor="end"]'),
    )
      .map((t) => t.textContent ?? "")
      .filter((s) => s.endsWith("%"))
      .map((s) => Number(s.slice(0, -1)));
    // The axis starts at or below the lowest band value, 20%.
    expect(Math.min(...percents)).toBeLessThanOrEqual(20);
  });

  it("runs a curve on to its last censored subject", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: { time: [0, 5, 10], surv: [1, 0.8, 0.6] },
        meta: {
          censorTime: [20],
          censorSurv: [0.6],
          riskTimes: [0, 5, 10, 15, 20],
        },
      },
      options: { showCI: false },
    });
    instances.push(km);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    // 60% sits 40% of the way from 50% to 75%.
    const y =
      tickY(el, "50%") + ((tickY(el, "75%") - tickY(el, "50%")) * 10) / 25;
    const x = tickX(el, "15");
    // Look a few pixels around the expected line for the curve colour.
    let hit = false;
    for (let dy = -2; dy <= 2 && !hit; dy += 1) {
      const [r, g, b] = ctx.getImageData(
        Math.round(x * ratio),
        Math.round((y + dy) * ratio),
        1,
        1,
      ).data;
      hit = !(r === 255 && g === 255 && b === 255);
    }
    // Before the fix the curve stopped at 10 and this spot was background.
    expect(hit).toBe(true);
  });

  it("gives long stratum names room in the risk table", () => {
    const el = container(500, 420);
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 10, 0, 10],
          surv: [1, 0.5, 1, 0.8],
          group: ["intermediate risk", "intermediate risk", "low", "low"],
        },
        meta: { riskTimes: [0, 10], riskCounts: [140, 70, 170, 136] },
      },
    });
    instances.push(km);
    const name = Array.from(el.querySelectorAll("svg text")).find(
      (t) => t.textContent === "intermediate risk",
    ) as SVGTextElement;
    const count = Array.from(el.querySelectorAll("svg text")).find(
      (t) => t.textContent === "140",
    ) as SVGTextElement;
    const nb = name.getBBox();
    const cb = count.getBBox();
    expect(nb.x).toBeGreaterThanOrEqual(0);
    expect(nb.x + nb.width).toBeLessThan(cb.x);
  });

  it("shortens a stratum name too long for the gutter", () => {
    const el = container(300, 420);
    const long =
      "a very long stratum name, as survfit makes with two variables";
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 10, 0, 10],
          surv: [1, 0.5, 1, 0.8],
          group: [long, long, "b", "b"],
        },
        meta: { riskTimes: [0, 5, 10], riskCounts: [10, 8, 5, 10, 9, 7] },
      },
    });
    instances.push(km);
    const name = Array.from(el.querySelectorAll("svg text")).find((t) =>
      t.textContent?.endsWith("…"),
    ) as SVGTextElement;
    expect(name).toBeDefined();
    expect(name.getBBox().x).toBeGreaterThanOrEqual(0);
    // The panel keeps most of the width: ticks 0 and 10 are well spaced.
    expect(tickX(el, "10") - tickX(el, "0")).toBeGreaterThan(150);
  });

  it("draws the full stroke on the 100% line and a tick on the right edge", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: { time: [0, 10], surv: [1, 0.5] },
        meta: { censorTime: [3, 10], censorSurv: [1, 0.5] },
      },
      options: { showCI: false },
    });
    instances.push(km);
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    const inked = (x: number, y: number) => {
      const [r, g, b] = ctx.getImageData(
        Math.floor(x * ratio),
        Math.floor(y * ratio),
        1,
        1,
      ).data;
      return !(r === 255 && g === 255 && b === 255);
    };
    const top = tickY(el, "100%");
    // The upper half of the 2 px line sits above the panel's top edge.
    expect(inked(tickX(el, "6"), top - 0.5)).toBe(true);
    // The upper half of the censoring tick at t = 3, on the 100% line.
    const x3 = tickX(el, "0") + ((tickX(el, "10") - tickX(el, "0")) * 3) / 10;
    expect(inked(x3, top - 3)).toBe(true);
    // The right half of the censoring tick at t = 10, the right edge.
    const y50 = tickY(el, "50%");
    expect(inked(tickX(el, "10") + 0.25, y50 - 3)).toBe(true);
  });

  it("prints uneven risk times in full", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: { time: [0, 10], surv: [1, 0.5] },
        meta: { riskTimes: [0, 1, 2.5, 5, 10] },
      },
    });
    instances.push(km);
    const labels = Array.from(
      el.querySelectorAll('svg text[text-anchor="middle"]'),
    )
      .map((t) => t.textContent)
      .filter((s) => s && /^[0-9.]+$/.test(s));
    expect(labels).toEqual(["0.0", "1.0", "2.5", "5.0", "10.0"]);
  });

  it("ignores a lower edge without an upper one for the y floor", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 5, 10],
          surv: [1, 0.8, 0.7],
          lower: [1, 0.4, 0.2],
        },
      },
      options: { yFromZero: false },
    });
    instances.push(km);
    const percents = Array.from(
      el.querySelectorAll('svg text[text-anchor="end"]'),
    )
      .map((t) => t.textContent ?? "")
      .filter((s) => s.endsWith("%"))
      .map((s) => Number(s.slice(0, -1)));
    // No band is drawn, so the axis fits the curve (70%) alone.
    expect(Math.min(...percents)).toBeGreaterThan(50);
  });

  it("does not run every curve on to censoring ticks without a stratum", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 5, 0, 10],
          surv: [1, 0.9, 1, 0.8],
          group: ["T", "T", "C", "C"],
        },
        meta: {
          censorTime: [20],
          censorSurv: [0.8],
          riskTimes: [0, 5, 10, 15, 20],
        },
      },
    });
    instances.push(km);
    const tip = hoverAt(el, tickX(el, "15"), tickY(el, "50%"));
    // T's rows end at 5, so there is no T estimate to show at 15.
    expect(tip).not.toContain("T 90%");
  });

  it("draws no curve or tick for a missing group, and hovers without an error", () => {
    const errors: string[] = [];
    const onError = (e: ErrorEvent) => errors.push(e.message);
    window.addEventListener("error", onError);
    try {
      const el = container();
      const km = createKm(el, {
        data: {
          columns: {
            time: [0, 2, 0, 2],
            surv: [1, 0.9, 1, 0.5],
            group: ["a", "a", null, null] as unknown as string[],
          },
          meta: {
            groups: ["a"],
            censorTime: [4, 4],
            censorSurv: [0.9, 0.5],
            censorGroup: ["a", null] as unknown as string[],
          },
        },
        options: { showCI: false },
      });
      instances.push(km);
      const canvas = el.querySelector("canvas") as HTMLCanvasElement;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const ratio = canvas.width / canvas.clientWidth;
      // Ink is any colour but the white background and the grey of the
      // gridline, which the canvas draws under the curves: #e5e7eb at 0.6
      // opacity.
      const inkAt = (x: number, y: number) => {
        for (let dy = -3; dy <= 3; dy += 1) {
          const [r, g, b] = ctx.getImageData(
            Math.round(x * ratio),
            Math.round((y + dy) * ratio),
            1,
            1,
          ).data;
          const white = r === 255 && g === 255 && b === 255;
          const grid = r === 0xef && g === 0xf1 && b === 0xf3;
          if (!white && !grid) return true;
        }
        return false;
      };
      // Before the fix the missing group ran on at 50% with a grey tick at 4.
      expect(inkAt(tickX(el, "3"), tickY(el, "50%"))).toBe(false);
      expect(inkAt(tickX(el, "4"), tickY(el, "50%"))).toBe(false);
      const tip = hoverAt(el, tickX(el, "3"), tickY(el, "50%"));
      expect(tip).toContain("a 90%");

      // Every group missing: no curve, and hovering throws nothing.
      const none = container();
      const empty = createKm(none, {
        data: {
          columns: {
            time: [0, 2],
            surv: [1, 0.5],
            group: [null, null] as unknown as string[],
          },
          meta: { groups: [] },
        },
      });
      instances.push(empty);
      hoverAt(none, 300, 150);
      expect(none.querySelector("svg")?.textContent).not.toContain("null");
      expect(errors).toEqual([]);
    } finally {
      window.removeEventListener("error", onError);
    }
  });
});

describe("km rows with a missing time or survival", () => {
  /** Whether the canvas has curve ink within 2 px of (x, y). */
  function inkNear(el: HTMLElement, x: number, y: number): boolean {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    for (let dy = -2; dy <= 2; dy += 1) {
      const [r, g, b] = ctx.getImageData(
        Math.round(x * ratio),
        Math.round((y + dy) * ratio),
        1,
        1,
      ).data;
      const white = r === 255 && g === 255 && b === 255;
      const grid = r === 0xef && g === 0xf1 && b === 0xf3;
      if (!white && !grid) return true;
    }
    return false;
  }

  /** y at survival `v`, from the 50% and 75% tick positions. */
  function survY(el: HTMLElement, v: number): number {
    const y50 = tickY(el, "50%");
    const y75 = tickY(el, "75%");
    return y50 + ((v - 0.5) / 0.25) * (y75 - y50);
  }

  /** x at time `t`, from the 0 and 12 tick positions. */
  function timeX(el: HTMLElement, t: number): number {
    const x0 = tickX(el, "0");
    return x0 + ((tickX(el, "12") - x0) * t) / 12;
  }

  const riskTimes = [0, 2, 4, 6, 8, 10, 12];

  for (const [what, missing] of [
    ["NaN", Number.NaN],
    ["null, as R sends NA", null],
  ] as const) {
    it(`holds the step across a survival of ${what}`, () => {
      const el = container();
      const km = createKm(el, {
        data: {
          columns: {
            time: [0, 4, 8, 12],
            surv: [1, 0.8, missing, 0.4] as unknown as number[],
          },
          meta: { riskTimes },
        },
        options: { showCI: false },
      });
      instances.push(km);
      // The curve holds 80% from 4 to 12, then steps down to 40%. Before
      // the fix NaN drew a slope through 60% at 10, and null dropped the
      // curve to 0% at 8.
      expect(inkNear(el, timeX(el, 10), survY(el, 0.8))).toBe(true);
      expect(inkNear(el, timeX(el, 10), survY(el, 0.6))).toBe(false);
      expect(inkNear(el, timeX(el, 10), survY(el, 0))).toBe(false);
      expect(inkNear(el, timeX(el, 12), survY(el, 0.6))).toBe(true);
    });
  }

  for (const [what, missing] of [
    ["NaN", Number.NaN],
    ["null, as R sends NA", null],
  ] as const) {
    it(`leaves a gap in the band where a bound is ${what}`, () => {
      const el = container();
      const km = createKm(el, {
        data: {
          columns: {
            time: [0, 4, 8, 12],
            surv: [1, 0.8, 0.6, 0.4],
            lower: [1, 0.7, missing, 0.3] as unknown as number[],
            upper: [1, 0.9, 0.75, 0.5],
          },
          meta: { riskTimes },
        },
      });
      instances.push(km);
      // From 4 to 8 the band spans 70% to 90%.
      expect(inkNear(el, timeX(el, 6), survY(el, 0.85))).toBe(true);
      // From 8 to 12 the lower bound is missing: no band, and the curve
      // holds 60%. Before the fix null pulled the band down to 0 there, and
      // NaN drew it across the gap, through 70% at 10.
      expect(inkNear(el, timeX(el, 10), survY(el, 0.6))).toBe(true);
      expect(inkNear(el, timeX(el, 10), survY(el, 0.7))).toBe(false);
      expect(inkNear(el, timeX(el, 10), survY(el, 0.2))).toBe(false);
    });
  }

  it("sizes the time axis from the rows that are drawn", () => {
    // A row with no survival at time 100 is left out, and so is its time.
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 4, 8, 100],
          surv: [1, 0.8, 0.6, null] as unknown as number[],
        },
      },
      options: { showCI: false },
    });
    instances.push(km);
    const ticks = Array.from(
      el.querySelectorAll('svg text[text-anchor="middle"]'),
    )
      .map((t) => Number(t.textContent))
      .filter((v) => Number.isFinite(v));
    // Before the fix the time axis ran to 100.
    expect(ticks.length).toBeGreaterThan(1);
    expect(Math.max(...ticks)).toBeLessThanOrEqual(10);
  });

  it("sets the survival floor from the rows that are drawn", () => {
    // A row with no time, low on the curve, does not lower the y axis.
    const low = container();
    const km2 = createKm(low, {
      data: {
        columns: {
          time: [0, 4, null, 8] as unknown as number[],
          surv: [1, 0.8, 0.05, 0.6],
        },
      },
      options: { showCI: false, yFromZero: false },
    });
    instances.push(km2);
    const percents = Array.from(
      low.querySelectorAll('svg text[text-anchor="end"]'),
    )
      .map((t) => t.textContent ?? "")
      .filter((s) => s.endsWith("%"))
      .map((s) => Number(s.slice(0, -1)));
    // Before the fix the axis ran from 0% to fit the 5% of the left-out row.
    expect(Math.min(...percents)).toBeGreaterThanOrEqual(50);
  });

  it("leaves out a row with no time, and hovers at the step before it", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 4, null, 12, 0, 6] as unknown as number[],
          surv: [1, 0.8, 0.6, 0.4, 1, 0.9],
          group: ["T", "T", "T", "T", "C", "C"],
        },
        meta: { riskTimes },
      },
      options: { showCI: false },
    });
    instances.push(km);
    // Before the fix the row with no time sorted to 0, so T read 60% from
    // the start and ran back and forth.
    expect(inkNear(el, timeX(el, 10), survY(el, 0.8))).toBe(true);
    expect(inkNear(el, timeX(el, 2), survY(el, 0.6))).toBe(false);
    const tip = hoverAt(el, timeX(el, 5), survY(el, 0.5));
    expect(tip).toContain("T 80%");
    expect(tip).toContain("C 100%");
  });
});

describe("km survival ticks on a short panel", () => {
  // The km of the padding tests: three strata and a risk table, which
  // leave a panel 40 px high in a widget of 200 or 160 px at a 16 px font.
  const km = PLOTS.find((p) => p.name === "km");

  /** The survival tick labels, top first. */
  const survival = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('svg text[text-anchor="end"]')).filter((t) =>
      /%$/.test(t.textContent ?? ""),
    ) as SVGTextElement[];

  it("keeps the labels clear at 200 and 160 px, with a gridline for each", () => {
    // Before the fix the five labels from 0 to 100% stayed, 10 px from each
    // other in a 40 px panel at a 16 px font.
    for (const height of [200, 160]) {
      const el = container(640, height);
      instances.push(
        km?.make(el, { fontSize: 16 }) as PlotomicsInstance<unknown>,
      );
      const labels = survival(el);
      expect(labels.map((t) => t.textContent)).toContain("100%");
      const ys = labels.map((t) => Number(t.getAttribute("y")));
      for (let i = 1; i < ys.length; i += 1) {
        // 14.7 px labels, with 2 px between them at the least.
        expect(
          Math.abs((ys[i] as number) - (ys[i - 1] as number)),
        ).toBeGreaterThanOrEqual(16.7);
      }
      // The canvas draws one gridline for each label, in a column at time
      // 19, where no curve crosses a tick.
      const canvas = el.querySelector("canvas") as HTMLCanvasElement;
      const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
      const ratio = canvas.width / canvas.clientWidth;
      const x = Math.floor(
        (tickX(el, "0") + 1.9 * (tickX(el, "10") - tickX(el, "0"))) * ratio,
      );
      const column = ctx.getImageData(x, 0, 1, canvas.height).data;
      let runs = 0;
      let inRun = false;
      for (let i = 0; i < column.length; i += 4) {
        const grid =
          column[i] === 0xef &&
          column[i + 1] === 0xf1 &&
          column[i + 2] === 0xf3;
        if (grid && !inRun) runs += 1;
        inRun = grid;
      }
      expect(runs, `${height} px`).toBe(labels.length);
    }
  });
});

/** Eight strata, some with long names, as in a table with two variables. */
const EIGHT_LONG = [
  "other",
  "Stage I adenocarcinoma, never smoker",
  "Stage II squamous, former smoker",
  "Stage III",
  "Stage IIIB",
  "Stage IV metastatic disease with brain involvement",
  "T4N2M0",
  "unknown",
];

/**
 * A km plot of `names`, each falling from 100% at its own pace, with
 * censoring ticks, a confidence band, a log-rank p and a risk table on
 * `riskTimes`.
 */
function strataData(
  names: readonly string[],
  riskTimes: number[] = [0, 200, 400, 600, 800, 1000],
): PlotomicsData {
  const time: number[] = [];
  const surv: number[] = [];
  const lower: number[] = [];
  const upper: number[] = [];
  const group: string[] = [];
  const riskCounts: number[] = [];
  for (let g = 0; g < names.length; g += 1) {
    const name = names[g] as string;
    for (let k = 0; k <= 10; k += 1) {
      const s = Math.max(0.02, 1 - k * (0.06 + 0.012 * g));
      time.push(k * 100);
      surv.push(s);
      lower.push(Math.max(0, s - 0.1));
      upper.push(Math.min(1, s + 0.1));
      group.push(name);
    }
    for (let j = 0; j < riskTimes.length; j += 1) {
      riskCounts.push(Math.max(0, 140 - 7 * g - j * 6));
    }
  }
  return {
    columns: { time, surv, lower, upper, group },
    meta: {
      groups: [...names],
      riskTimes,
      riskCounts,
      censorTime: [150, 550],
      censorSurv: [0.9, 0.6],
      censorGroup: [names[0] as string, names[0] as string],
      pLabel: "log-rank p = 0.003",
    },
  };
}

/** The SVG texts of a plot. */
function svgTexts(el: HTMLElement): SVGTextElement[] {
  return Array.from(el.querySelectorAll("svg text")) as SVGTextElement[];
}

/** The curve panel, from the time axis line and the "100%" label. */
function panel(el: HTMLElement) {
  const axis = Array.from(el.querySelectorAll("svg line")).find(
    (l) =>
      l.getAttribute("y1") === l.getAttribute("y2") &&
      Number(l.getAttribute("x2")) - Number(l.getAttribute("x1")) > 50,
  ) as SVGLineElement;
  const top = svgTexts(el).find((t) => t.textContent === "100%");
  const size = Number(top?.getAttribute("font-size"));
  return {
    x0: Number(axis.getAttribute("x1")),
    x1: Number(axis.getAttribute("x2")),
    y0: Number(top?.getAttribute("y")) - 0.35 * size,
    y1: Number(axis.getAttribute("y1")),
  };
}

/** The box of an SVG element, in the coordinates of the plot's layers. */
function boxIn(el: HTMLElement, node: Element) {
  const svg = el.querySelector("svg") as SVGSVGElement;
  const s = svg.getBoundingClientRect();
  const r = node.getBoundingClientRect();
  return {
    x0: r.left - s.left,
    x1: r.right - s.left,
    y0: r.top - s.top,
    y1: r.bottom - s.top,
  };
}

describe("km y ticks when y does not start at 0", () => {
  it("labels round percentages, each on its gridline", () => {
    // The lowest estimate is 25%, so the axis starts at 15%. Before the fix
    // the ticks sat at 15, 36.25, 57.5, 78.75 and 100% and read 15, 36, 58,
    // 79 and 100%.
    const el = container(800, 520);
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 10, 20, 30, 0, 10, 20, 30],
          surv: [1, 0.8, 0.5, 0.25, 1, 0.9, 0.7, 0.6],
          group: ["a", "a", "a", "a", "b", "b", "b", "b"],
        },
      },
      options: { yFromZero: false },
    });
    instances.push(km);
    const labels = Array.from(
      el.querySelectorAll('svg text[text-anchor="end"]'),
    ).filter((t) => /%$/.test(t.textContent ?? "")) as SVGTextElement[];
    expect(labels.map((t) => t.textContent)).toEqual([
      "20%",
      "40%",
      "60%",
      "80%",
      "100%",
    ]);
    // Each label is centred on its gridline, which the canvas draws at
    // time 25, where no curve crosses one.
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    const x = Math.round(tickX(el, "25") * ratio);
    for (const t of labels) {
      const y = Number(t.getAttribute("y")) - 0.35 * LABEL;
      const [r, g, b] = ctx.getImageData(x, Math.round(y * ratio), 1, 1).data;
      expect([r, g, b], t.textContent ?? "").toEqual([0xef, 0xf1, 0xf3]);
    }
  });
});

describe("km risk table at short heights", () => {
  it("keeps every text inside the plot box, leaving the table out when it cannot fit", () => {
    // Before the fix the panel kept 40 px and the rows ran past the bottom
    // edge: below 160 px with 2 strata, 180 px with 4 and 240 px with 8.
    const cases: [string[], number[]][] = [
      [
        ["1", "2"],
        [140, 150],
      ],
      [
        ["0", "1", "2", "3"],
        [160, 170],
      ],
      [EIGHT_LONG, [200, 220, 230]],
    ];
    for (const [names, heights] of cases) {
      for (const h of heights) {
        const el = container(800, h);
        instances.push(createKm(el, { data: strataData(names) }));
        const box = (
          el.querySelector("canvas") as HTMLCanvasElement
        ).getBoundingClientRect();
        const outside = svgTexts(el)
          .filter((t) => {
            const r = t.getBoundingClientRect();
            return (
              r.top < box.top - 0.5 ||
              r.bottom > box.bottom + 0.5 ||
              r.left < box.left - 0.5 ||
              r.right > box.right + 0.5
            );
          })
          .map((t) => t.textContent);
        expect(outside, `${names.length} strata, ${h} px`).toEqual([]);
      }
    }
  });
});

describe("km time labels on a narrow axis", () => {
  it("thins the time labels and the counts under them so none run together", () => {
    // risk_times = seq(0, 1000, 50) at 400 px. Before the fix all 21 labels
    // and counts were drawn, as "0 50100150..." and "138128114102...".
    const times = Array.from({ length: 21 }, (_, i) => i * 50);
    const el = container(400, 520);
    instances.push(createKm(el, { data: strataData(["1", "2"], times) }));
    const numbers = (size: number) =>
      svgTexts(el).filter(
        (t) =>
          t.getAttribute("text-anchor") === "middle" &&
          /^\d+$/.test(t.textContent ?? "") &&
          Number(t.getAttribute("font-size")) === size,
      );
    const labels = numbers(LABEL);
    const counts = numbers(SMALL);
    expect(labels[0]?.textContent).toBe("0");
    expect(labels.length).toBeGreaterThan(3);
    expect(labels.length).toBeLessThan(21);
    /** Texts of one row whose letters come within 2 px of the next. */
    const crowded = (row: SVGTextElement[]) => {
      const spans = row
        .map((t) => {
          const x = Number(t.getAttribute("x"));
          const w = t.getComputedTextLength();
          return { s: t.textContent, x0: x - w / 2, x1: x + w / 2 };
        })
        .sort((a, b) => a.x0 - b.x0);
      const out: string[] = [];
      for (let i = 1; i < spans.length; i += 1) {
        const [a, b] = [spans[i - 1], spans[i]];
        if (a && b && b.x0 - a.x1 < 2) out.push(`${a.s}/${b.s}`);
      }
      return out;
    };
    expect(crowded(labels)).toEqual([]);
    const rows = new Map<string, SVGTextElement[]>();
    for (const c of counts) {
      const y = c.getAttribute("y") ?? "";
      rows.set(y, [...(rows.get(y) ?? []), c]);
    }
    expect(rows.size).toBe(2);
    const xs = labels.map((t) => t.getAttribute("x"));
    for (const row of rows.values()) {
      expect(crowded(row)).toEqual([]);
      // A count under each time label, centred on it.
      expect(row.map((t) => t.getAttribute("x"))).toEqual(xs);
    }
  });
});

describe("km legend", () => {
  it("keeps the legend off the curve panel with many long strata names", () => {
    // Before the fix the legend sat in the top-right corner of the panel
    // and, with eight strata at 400 px, covered the curves.
    for (const [w, h] of [
      [400, 520],
      [800, 520],
      [400, 300],
    ] as const) {
      const el = container(w, h);
      instances.push(createKm(el, { data: strataData(EIGHT_LONG) }));
      const p = panel(el);
      const covering = Array.from(el.querySelectorAll("svg text, svg rect"))
        .filter((n) => !(n.textContent ?? "").startsWith("log-rank"))
        .filter((n) => {
          const b = boxIn(el, n);
          return (
            b.x0 < p.x1 - 1 &&
            b.x1 > p.x0 + 1 &&
            b.y0 < p.y1 - 1 &&
            b.y1 > p.y0 + 1
          );
        })
        .map((n) => n.textContent || n.getAttribute("fill"));
      expect(covering, `${w} x ${h} px`).toEqual([]);
      // Every stratum is in the legend, or counted in its "+N more" note.
      const legend = svgTexts(el).filter(
        (t) => Number(t.getAttribute("y")) < p.y0,
      );
      const note = legend.find((t) => /^\+\d+ more$/.test(t.textContent ?? ""));
      const more = note ? Number(note.textContent?.slice(1, -5)) : 0;
      expect(legend.length - (note ? 1 : 0) + more, `${w} x ${h} px`).toBe(8);
      if (h === 300) expect(more).toBeGreaterThan(0);
    }
  });
});

describe("km at the smallest heights", () => {
  it("draws no text outside the plot box at any height", () => {
    // Before the fix the panel kept 40 px at any height, so in an element
    // shorter than about 115 px the time labels and the x title ran past
    // the bottom of the plot box, and below 75 px the survival labels too.
    const single: PlotomicsData = {
      columns: { time: [0, 300, 700, 1000], surv: [1, 0.8, 0.5, 0.3] },
      meta: { pLabel: "log-rank p = 0.003" },
    };
    const plots: [string, PlotomicsData][] = [
      ["one curve", single],
      ["2 strata", strataData(["1", "2"])],
      ["8 strata", strataData(EIGHT_LONG)],
    ];
    const outside: string[] = [];
    let drawn = 0;
    for (const fontSize of [12, 16]) {
      for (const [name, data] of plots) {
        // From an element with no room inside its padding upwards.
        for (let h = 20; h <= 200; h += 2) {
          const el = container(600, h);
          const km = createKm(el, { data, options: { theme: { fontSize } } });
          const box = (
            el.querySelector("canvas") as HTMLCanvasElement
          ).getBoundingClientRect();
          for (const t of svgTexts(el)) {
            if (!t.textContent) continue;
            drawn += 1;
            const r = t.getBoundingClientRect();
            if (
              r.top < box.top - 0.5 ||
              r.bottom > box.bottom + 0.5 ||
              r.left < box.left - 0.5 ||
              r.right > box.right + 0.5
            ) {
              outside.push(`${name}, ${fontSize}, ${h} px: "${t.textContent}"`);
            }
          }
          km.destroy();
          el.remove();
        }
      }
    }
    expect(drawn).toBeGreaterThan(1000);
    expect(outside.slice(0, 12), `${outside.length} texts outside`).toEqual([]);
  });

  it("drops the x title, then the time labels, before the panel shrinks", () => {
    const el = container(600, 105);
    instances.push(
      createKm(el, {
        data: { columns: { time: [0, 10], surv: [1, 0.5] } },
      }),
    );
    const shown = svgTexts(el).map((t) => t.textContent);
    // 85 px inside the padding: room for the time labels, not the title.
    expect(shown).not.toContain("time");
    expect(shown).toContain("10");
    expect(shown).toContain("100%");
  });
});

/** The numbers drawn centred at `size` px: time labels or risk counts. */
function numberTexts(el: HTMLElement, size: number): SVGTextElement[] {
  return svgTexts(el).filter(
    (t) =>
      t.getAttribute("text-anchor") === "middle" &&
      /^\d+$/.test(t.textContent ?? "") &&
      Number(t.getAttribute("font-size")) === size,
  );
}

/** The rows of the risk table, top first, each sorted left to right. */
function countRows(el: HTMLElement, size = SMALL): SVGTextElement[][] {
  const rows = new Map<number, SVGTextElement[]>();
  for (const t of numberTexts(el, size)) {
    const y = Number(t.getAttribute("y"));
    rows.set(y, [...(rows.get(y) ?? []), t]);
  }
  const x = (t: SVGTextElement) => Number(t.getAttribute("x"));
  return [...rows.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, row]) => row.sort((a, b) => x(a) - x(b)));
}

describe("km time labels from risk times in any order", () => {
  const cases: [number[], string[]][] = [
    [
      [0, 7, 30, 90, 180, 365, 730],
      ["0", "30", "90", "180", "365", "730"],
    ],
    [
      [1000, 750, 500, 250, 0],
      ["0", "250", "500", "750", "1000"],
    ],
    [
      [0, 500, 250, 1000, 750],
      ["0", "250", "500", "750", "1000"],
    ],
    [
      [0, 250, 250, 500, 1000],
      ["0", "250", "500", "1000"],
    ],
  ];
  for (const [given, shown] of cases) {
    it(`labels the times that clear their neighbours from ${given.join(", ")}`, () => {
      // Before the fix one stride in the given order kept 0, 30, 180 and
      // 730 of the first; 1000 alone of the second; 0, 250 and 750 of the
      // third; and dropped 500 from the fourth.
      // Wide enough that 30 clears 0 with the fonts of any machine, while 7
      // stays too close to 0.
      const el = container(1200, 520);
      instances.push(createKm(el, { data: strataData(["1", "2"], given) }));
      const x = (t: SVGTextElement) => Number(t.getAttribute("x"));
      const labels = numberTexts(el, LABEL).sort((a, b) => x(a) - x(b));
      expect(labels.map((t) => t.textContent)).toEqual(shown);
      // Under each label, the counts given for its time, at its first place
      // in the risk times: strataData counts 140 - 7 g - 6 j.
      const rows = countRows(el);
      expect(rows.length).toBe(2);
      for (let g = 0; g < rows.length; g += 1) {
        const row = rows[g] as SVGTextElement[];
        expect(row.map(x)).toEqual(labels.map(x));
        expect(row.map((t) => t.textContent)).toEqual(
          shown.map((s) => String(140 - 7 * g - 6 * given.indexOf(Number(s)))),
        );
      }
    });
  }

  it("thins an even grid to a round one", () => {
    // seq(0, 1000, 50) at 300 px, where the labels need three steps. The
    // pass one by one kept 0, 150, 300 and so on.
    const times = Array.from({ length: 21 }, (_, i) => i * 50);
    const el = container(300, 520);
    instances.push(createKm(el, { data: strataData(["1", "2"], times) }));
    const x = (t: SVGTextElement) => Number(t.getAttribute("x"));
    const labels = numberTexts(el, LABEL).sort((a, b) => x(a) - x(b));
    expect(labels.map((t) => t.textContent)).toEqual([
      "0",
      "200",
      "400",
      "600",
      "800",
      "1000",
    ]);
    const rows = countRows(el);
    expect(rows.length).toBe(2);
    for (const row of rows) expect(row.map(x)).toEqual(labels.map(x));
  });
});

describe("km risk table before the legend", () => {
  it("keeps the table and leaves the legend out of a short plot", () => {
    // Two strata with risk times 0 to 1000 by 50, at 800 x 160 px. Before
    // the fix the legend took its row first and the table was left out,
    // although the table fits with no legend.
    const times = Array.from({ length: 21 }, (_, i) => i * 50);
    const el = container(800, 160);
    instances.push(createKm(el, { data: strataData(["1", "2"], times) }));
    expect(countRows(el).length).toBe(2);
    expect(el.querySelectorAll("svg rect").length).toBe(0);
  });

  it("keeps a table of seven strata at a large font size", () => {
    // Strata of sex and ph.ecog at 600 x 300 px with fontSize 20. Before
    // the fix the legend showed six entries and the table was left out.
    const names = [
      "sex=1, ph.ecog=0",
      "sex=1, ph.ecog=1",
      "sex=1, ph.ecog=2",
      "sex=1, ph.ecog=3",
      "sex=2, ph.ecog=0",
      "sex=2, ph.ecog=1",
      "sex=2, ph.ecog=2",
    ];
    const el = container(600, 300);
    instances.push(
      createKm(el, {
        data: strataData(names),
        options: { theme: { fontSize: 20 } },
      }),
    );
    expect(countRows(el, textSizes({ fontSize: 20 }).small).length).toBe(7);
  });

  it("leaves the panel two thirds of the height it has with no legend", () => {
    // Eight long strata at 800 x 300 px. Before the fix the legend took
    // three rows and left the panel 53 px of the 102 it has without them.
    const panelHeight = (showLegend: boolean) => {
      const el = container(800, 300);
      instances.push(
        createKm(el, { data: strataData(EIGHT_LONG), options: { showLegend } }),
      );
      const p = panel(el);
      return p.y1 - p.y0;
    };
    const alone = panelHeight(false);
    const shared = panelHeight(true);
    expect(shared).toBeLessThan(alone);
    expect(shared).toBeGreaterThanOrEqual((2 / 3) * alone - 0.5);
  });
});

describe("km censoring ticks with a missing time or survival", () => {
  // R's JSON sends a missing value as null. Before the fix a tick with a
  // null time was drawn at time 0, one with a null survival at 0%, and one
  // at an infinite time stretched the time axis until no curve was drawn.
  /** The canvas pixels of a curve with the censoring ticks given. */
  function canvasPixels(censorTime: unknown[], censorSurv: unknown[]) {
    const el = container();
    instances.push(
      createKm(el, {
        data: {
          columns: { time: [0, 5, 10, 20], surv: [1, 0.9, 0.7, 0.5] },
          meta: {
            censorTime: censorTime as number[],
            censorSurv: censorSurv as number[],
          },
        },
        options: { showCI: false },
      }),
    );
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    return Array.from(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
  }

  it("draws no tick for it, as if it were not given", () => {
    const want = canvasPixels([7], [0.9]);
    const cases: [unknown[], unknown[]][] = [
      [
        [7, null],
        [0.9, 0.6],
      ],
      [
        [7, 12],
        [0.9, null],
      ],
      [
        [7, Number.NaN],
        [0.9, 0.6],
      ],
      [
        [7, Number.POSITIVE_INFINITY],
        [0.9, 0.6],
      ],
    ];
    for (const [ct, cs] of cases) {
      expect(canvasPixels(ct, cs), JSON.stringify([ct, cs])).toEqual(want);
    }
  });
});

describe("km tooltip with a colour that paints nothing", () => {
  it("leaves out the stratum whose curve is left out", () => {
    // "grey50" is R's name, which CSS lacks. Before the fix the tooltip
    // listed its stratum with a white square, though its curve and legend
    // key were left out.
    const km = PLOTS.find((p) => p.name === "km");
    if (!km) throw new Error("no km plot");
    for (const second of ["grey50", "none", "#12345"]) {
      const el = container(640, km.height);
      instances.push(
        km.make(el, { categorical: ["#e6194b", second, "#4363d8"] }),
      );
      const tip = hoverAt(el, tickX(el, "10"), tickY(el, "75%"));
      expect(tip, second).toContain("low risk");
      expect(tip, second).toContain("high risk");
      expect(tip, second).not.toContain("intermediate risk");
    }
  });
});

describe("km start, tooltip, risk counts and legend title", () => {
  /** Whether the canvas has curve ink within 2 px of (x, y). */
  function inkNear(el: HTMLElement, x: number, y: number): boolean {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    for (let dy = -2; dy <= 2; dy += 1) {
      const [r, g, b] = ctx.getImageData(
        Math.round(x * ratio),
        Math.round((y + dy) * ratio),
        1,
        1,
      ).data;
      const white = r === 255 && g === 255 && b === 255;
      const grid = r === 0xef && g === 0xf1 && b === 0xf3;
      if (!white && !grid) return true;
    }
    return false;
  }
  function survY(el: HTMLElement, v: number): number {
    const y50 = tickY(el, "50%");
    const y75 = tickY(el, "75%");
    return y50 + ((v - 0.5) / 0.25) * (y75 - y50);
  }
  function timeX(el: HTMLElement, t: number): number {
    const x0 = tickX(el, "0");
    return x0 + ((tickX(el, "12") - x0) * t) / 12;
  }
  const riskTimes = [0, 2, 4, 6, 8, 10, 12];

  it("starts a curve with no time-0 row at 100% at time 0", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: { time: [4, 8, 12], surv: [0.8, 0.6, 0.4] },
        meta: { riskTimes },
      },
      options: { showCI: false },
    });
    instances.push(km);
    // Before the fix the curve began at time 4, partway down.
    expect(inkNear(el, timeX(el, 2), survY(el, 1))).toBe(true);
    expect(inkNear(el, timeX(el, 4), survY(el, 0.9))).toBe(true);
    expect(hoverAt(el, timeX(el, 2), survY(el, 0.5))).toContain("100%");
  });

  it("starts the band at 100% with the curve", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [4, 8, 12],
          surv: [0.8, 0.6, 0.4],
          lower: [0.6, 0.4, 0.2],
          upper: [0.9, 0.8, 0.6],
        },
        meta: { riskTimes },
      },
    });
    instances.push(km);
    // No band under the 100% line before the first row.
    expect(inkNear(el, timeX(el, 2), survY(el, 0.8))).toBe(false);
    expect(inkNear(el, timeX(el, 6), survY(el, 0.65))).toBe(true);
  });

  it("names the time with the axis label, and shows the CI and the number at risk", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 4, 8, 12],
          surv: [1, 0.8, 0.6, 0.4],
          lower: [1, 0.7, 0.5, 0.3],
          upper: [1, 0.9, 0.7, 0.5],
          risk: [20, 20, 15, 10],
        },
        meta: { riskTimes },
      },
      options: { xLabel: "months" },
    });
    instances.push(km);
    const tip = hoverAt(el, timeX(el, 5), survY(el, 0.5));
    // Before the fix the label read as a unit after the time: "5 months".
    expect(tip).toMatch(/^months: \d/);
    // The first row at or after time 5 is that of time 8, with 15 at risk.
    expect(tip).toContain("80%, CI 70-90%, 15 at risk");
  });

  it("leaves the number at risk out of the tooltip where it is not known", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 4, 8, 12],
          surv: [1, 0.8, 0.6, 0.4],
          risk: [20, 20, null, 10] as unknown as number[],
        },
        meta: { riskTimes },
      },
      options: { showCI: false },
    });
    instances.push(km);
    const tip = hoverAt(el, timeX(el, 5), survY(el, 0.5));
    expect(tip).toContain("80%");
    expect(tip).not.toContain("at risk");
    expect(tip).not.toContain("CI");
  });

  it("prints a missing risk count as NA", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: { time: [0, 6, 12], surv: [1, 0.8, 0.5] },
        meta: {
          riskTimes: [0, 6, 12],
          riskCounts: [20, null, 5] as unknown as number[],
        },
      },
    });
    instances.push(km);
    const texts = Array.from(el.querySelectorAll("svg text")).map(
      (n) => n.textContent,
    );
    // Before the fix the count read "null".
    expect(texts).toContain("NA");
    expect(texts).not.toContain("null");
    expect(texts).toContain("20");
  });

  it("draws the legend title in bold before the first stratum", () => {
    const el = container();
    const km = createKm(el, {
      data: {
        columns: {
          time: [0, 6, 12, 0, 6, 12],
          surv: [1, 0.8, 0.5, 1, 0.9, 0.7],
          group: ["T", "T", "T", "C", "C", "C"],
        },
        meta: { riskTimes },
      },
      options: { legendTitle: "Arm" },
    });
    instances.push(km);
    const starts = Array.from(
      el.querySelectorAll('svg text[text-anchor="start"]'),
    );
    // A legend in a row writes its title with a colon.
    const title = starts.find((n) => n.textContent === "Arm:");
    const first = starts.find((n) => n.textContent === "T");
    expect(title?.getAttribute("font-weight")).toBe("600");
    expect(title?.getAttribute("y")).toBe(first?.getAttribute("y"));
    const titleBox = (title as SVGTextElement).getBBox();
    expect(titleBox.x + titleBox.width).toBeLessThan(
      Number(first?.getAttribute("x")),
    );
    // Without a title the first stratum starts the legend.
    km.setOptions({ legendTitle: "" });
    const again = Array.from(
      el.querySelectorAll('svg text[text-anchor="start"]'),
    ).map((n) => n.textContent);
    expect(again).not.toContain("Arm:");
    expect(again).toContain("T");
  });
});

describe("km after new data and new options", () => {
  // The plot keeps the curves and the axis ends between hovers. Each has
  // to follow setData() and setOptions().
  const arm = (end: number, mid: number): PlotomicsData => ({
    columns: {
      time: [0, end / 2, end],
      surv: [1, mid, 0.3],
      group: ["T", "T", "T"],
    },
    meta: { riskTimes: [0, end / 2, end] },
  });
  const timeLabels = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('svg text[text-anchor="middle"]'))
      .map((t) => t.textContent ?? "")
      .filter((s) => /^\d+$/.test(s));

  it("follows new data after a hover", () => {
    const el = container();
    const km = createKm(el, { data: arm(12, 0.8) });
    instances.push(km);
    const between = (a: string, b: string) => (tickX(el, a) + tickX(el, b)) / 2;
    expect(hoverAt(el, between("6", "12"), tickY(el, "50%"))).toContain(
      "T 80%",
    );
    km.setData(arm(60, 0.7));
    expect(timeLabels(el)).toEqual(["0", "30", "60"]);
    expect(hoverAt(el, between("30", "60"), tickY(el, "50%"))).toContain(
      "T 70%",
    );
  });

  it("follows yFromZero after a hover", () => {
    const el = container();
    const km = createKm(el, { data: arm(12, 0.8) });
    instances.push(km);
    hoverAt(el, tickX(el, "6"), tickY(el, "50%"));
    const floor = () =>
      Math.min(
        ...Array.from(el.querySelectorAll('svg text[text-anchor="end"]'))
          .map((t) => t.textContent ?? "")
          .filter((s) => s.endsWith("%"))
          .map((s) => Number(s.slice(0, -1))),
      );
    expect(floor()).toBe(0);
    km.setOptions({ yFromZero: false });
    expect(floor()).toBeGreaterThan(0);
  });

  it("keeps the curves through new padding, and scans again for a new floor", () => {
    // The strata and the curves come from the data alone: new padding
    // reads no survival again, and the curves still answer a hover.
    let reads = 0;
    const counted = (d: PlotomicsData): PlotomicsData => ({
      ...d,
      columns: new Proxy(d.columns, {
        get(target, key, receiver) {
          if (key === "surv") reads += 1;
          return Reflect.get(target, key, receiver);
        },
      }),
    });
    const el = container();
    const km = createKm(el, { data: counted(arm(12, 0.8)) });
    instances.push(km);
    expect(reads).toBeGreaterThan(0);
    reads = 0;
    km.setOptions({ theme: { padding: 24 } });
    expect(reads).toBe(0);
    const between = (tickX(el, "6") + tickX(el, "12")) / 2;
    expect(hoverAt(el, between, tickY(el, "50%"))).toContain("T 80%");
    // The floor of the survival axis reads the options, and the survival.
    km.setOptions({ yFromZero: false });
    expect(reads).toBeGreaterThan(0);
  });
});

describe("km legend positions and emphasis", () => {
  const T = "#4477aa";
  const C = "#ee6677";
  const arms = (): PlotomicsData => ({
    columns: {
      time: [0, 6, 12, 0, 4, 10],
      surv: [1, 0.8, 0.5, 1, 0.9, 0.7],
      group: ["T", "T", "T", "C", "C", "C"],
    },
    meta: { riskTimes: [0, 6, 12] },
  });
  const make = (options: Partial<KmOptions> = {}) => {
    const el = container(640, 420);
    const km = createKm(el, { data: arms(), options });
    instances.push(km);
    return { el, km };
  };
  const entries = (el: HTMLElement) =>
    Array.from(el.querySelectorAll("[data-legend-key]")) as SVGGElement[];
  const entry = (el: HTMLElement, key: string) =>
    el.querySelector(`[data-legend-key="${key}"]`) as SVGGElement;
  const faded = (el: HTMLElement) =>
    entries(el)
      .filter((g) => g.getAttribute("opacity") === "0.25")
      .map((g) => g.getAttribute("data-legend-key"));

  /**
   * Canvas pixels within 12 per channel of `hex`, and where the lowest is:
   * on the last step of its curve, which no other curve crosses here.
   */
  function colourPixels(el: HTMLElement, hex: string) {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    const want = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    const d = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let n = 0;
    let at: { x: number; y: number } | null = null;
    for (let i = 0; i < d.length; i += 4) {
      const near = [0, 1, 2].every(
        (k) => Math.abs((d[i + k] as number) - (want[k] as number)) <= 12,
      );
      if (!near) continue;
      n += 1;
      const p = i / 4;
      at = {
        x: (p % canvas.width) / ratio,
        y: Math.floor(p / canvas.width) / ratio,
      };
    }
    return { n, at };
  }

  /**
   * A pointer event at (x, y) px from the top left corner of the canvas,
   * or of the SVG overlay with `inSvg`.
   */
  function pointer(
    el: HTMLElement,
    type: string,
    x: number,
    y: number,
    inSvg = false,
  ) {
    const r = (
      el.querySelector(inSvg ? "svg" : "canvas") as Element
    ).getBoundingClientRect();
    el.dispatchEvent(
      new MouseEvent(type, {
        clientX: r.left + x,
        clientY: r.top + y,
        bubbles: true,
      }),
    );
  }

  it("lists the strata in a row above the curves by default", () => {
    const { el } = make();
    const p = panel(el);
    const boxes = entries(el).map((g) => boxIn(el, g));
    expect(entries(el).map((g) => g.textContent)).toEqual(["T", "C"]);
    expect(boxes[0]?.y0).toBeCloseTo(boxes[1]?.y0 ?? 0, 0);
    for (const b of boxes) expect(b.y1).toBeLessThanOrEqual(p.y0);
    // Each swatch is a line in the colour of its curve.
    const swatches = entries(el).map((g) =>
      g.querySelector("line")?.getAttribute("stroke")?.toLowerCase(),
    );
    expect(swatches).toEqual([T, C]);
  });

  it("puts the legend under the plot, at the right or nowhere", () => {
    const bottom = make({ legendPosition: "bottom" }).el;
    const others = svgTexts(bottom).filter(
      (t) => !t.closest("[data-legend-key]"),
    );
    const lowest = Math.max(...others.map((t) => boxIn(bottom, t).y1));
    for (const g of entries(bottom)) {
      expect(boxIn(bottom, g).y0).toBeGreaterThanOrEqual(lowest);
    }
    expect(entries(bottom)).toHaveLength(2);

    const right = make({ legendPosition: "right" }).el;
    const p = panel(right);
    const [a, b] = entries(right).map((g) => boxIn(right, g));
    expect(a?.x0).toBeCloseTo(b?.x0 ?? 0, 0);
    expect(b?.y0).toBeGreaterThan(a?.y1 ?? 0);
    expect(a?.x0).toBeGreaterThanOrEqual(p.x1);

    expect(entries(make({ legendPosition: "none" }).el)).toHaveLength(0);
    expect(entries(make({ showLegend: false }).el)).toHaveLength(0);
  });

  it("fades the other strata while a legend entry is hovered", async () => {
    const { el } = make();
    expect(colourPixels(el, C).n).toBeGreaterThan(20);
    // A real pointer: the entry takes it through the overlay.
    await userEvent.hover(entry(el, "T"));
    expect(faded(el)).toEqual(["C"]);
    expect(colourPixels(el, C).n).toBe(0);
    expect(colourPixels(el, T).n).toBeGreaterThan(20);
    await userEvent.unhover(entry(el, "T"));
    expect(faded(el)).toEqual([]);
    expect(colourPixels(el, C).n).toBeGreaterThan(20);
  });

  it("fades the other strata while a curve is hovered", () => {
    const { el } = make();
    const at = colourPixels(el, C).at as { x: number; y: number };
    pointer(el, "mousemove", at.x, at.y);
    expect(faded(el)).toEqual(["T"]);
    expect(colourPixels(el, T).n).toBe(0);
    pointer(el, "mouseleave", at.x, at.y);
    expect(faded(el)).toEqual([]);
  });

  it("pins a stratum on a click, and clears it on a second click or on empty space", async () => {
    const { el } = make();
    await userEvent.click(entry(el, "C"));
    await userEvent.unhover(entry(el, "C"));
    // Pinned: it stays with the pointer gone.
    expect(faded(el)).toEqual(["T"]);
    await userEvent.click(entry(el, "C"));
    await userEvent.unhover(entry(el, "C"));
    expect(faded(el)).toEqual([]);

    // A click on a curve pins it, and a click on empty space clears it.
    const at = colourPixels(el, T).at as { x: number; y: number };
    pointer(el, "click", at.x, at.y);
    pointer(el, "mouseleave", at.x, at.y);
    expect(faded(el)).toEqual(["C"]);
    const p = panel(el);
    pointer(el, "click", p.x1 - 5, p.y0 + 5, true);
    expect(faded(el)).toEqual([]);
  });

  it("clears the emphasis when the data changes", async () => {
    const { el, km } = make();
    await userEvent.click(entry(el, "C"));
    km.setData(arms());
    await userEvent.unhover(entry(el, "C"));
    expect(faded(el)).toEqual([]);
  });

  it("draws a y axis line with a 4 px tick out of the panel at each label", () => {
    const { el } = make();
    const p = panel(el);
    const lines = Array.from(el.querySelectorAll("svg line")).filter(
      (l) => !l.closest("[data-legend-key]"),
    );
    const n = (l: Element, a: string) => Number(l.getAttribute(a));
    const domain = lines.filter(
      (l) =>
        n(l, "x1") === n(l, "x2") && Math.abs(n(l, "y2") - n(l, "y1")) > 50,
    );
    expect(domain).toHaveLength(1);
    const x = n(domain[0] as Element, "x1");
    expect(Math.abs(x - p.x0)).toBeLessThanOrEqual(1);
    const ticks = lines.filter(
      (l) =>
        n(l, "y1") === n(l, "y2") && n(l, "x2") === x && n(l, "x1") === x - 4,
    );
    const labels = svgTexts(el).filter((t) => /%$/.test(t.textContent ?? ""));
    expect(ticks).toHaveLength(labels.length);
    expect(labels.length).toBeGreaterThan(2);
  });
});

describe("km log-rank label", () => {
  /** Two strata, each a step curve with a band of +/- 0.08. */
  function twoCurves(
    a: [number[], number[]],
    b: [number[], number[]],
  ): PlotomicsData {
    const time: number[] = [];
    const surv: number[] = [];
    const lower: number[] = [];
    const upper: number[] = [];
    const group: string[] = [];
    for (const [name, [t, s]] of [
      ["A", a],
      ["B", b],
    ] as const) {
      t.forEach((v, i) => {
        const p = s[i] as number;
        time.push(v);
        surv.push(p);
        lower.push(Math.max(0, p - 0.08));
        upper.push(Math.min(1, p + 0.08));
        group.push(name);
      });
    }
    return {
      columns: { time, surv, lower, upper, group },
      meta: { pLabel: "log-rank p = 2.1e-06" },
    };
  }
  /** Curves that fall to 0% early, then run along the axis. */
  const falling = twoCurves(
    [
      [0, 5, 10, 20, 30, 40, 60],
      [1, 0.7, 0.45, 0.25, 0.1, 0.05, 0],
    ],
    [
      [0, 3, 6, 10, 15, 25, 60],
      [1, 0.5, 0.25, 0.1, 0.03, 0, 0],
    ],
  );
  /** Curves that stay above 80%. */
  const high = twoCurves(
    [
      [0, 10, 30, 60],
      [1, 0.95, 0.9, 0.85],
    ],
    [
      [0, 15, 40, 60],
      [1, 0.92, 0.85, 0.8],
    ],
  );

  function label(el: HTMLElement): SVGTextElement {
    return svgTexts(el).find((t) =>
      t.textContent?.startsWith("log-rank"),
    ) as SVGTextElement;
  }

  /** The corner of the panel the label sits in. */
  function cornerOf(el: HTMLElement): string {
    const p = panel(el);
    const b = boxIn(el, label(el));
    const v = (b.y0 + b.y1) / 2 < (p.y0 + p.y1) / 2 ? "top" : "bottom";
    const h = (b.x0 + b.x1) / 2 < (p.x0 + p.x1) / 2 ? "left" : "right";
    return `${v}-${h}`;
  }

  /** Canvas pixels under the label that are far from the white page. */
  function inkUnder(el: HTMLElement): number {
    const canvas = el.querySelector("canvas") as HTMLCanvasElement;
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
    const ratio = canvas.width / canvas.clientWidth;
    const b = boxIn(el, label(el));
    const x = Math.floor(b.x0 * ratio);
    const y = Math.floor(b.y0 * ratio);
    const w = Math.ceil((b.x1 - b.x0) * ratio);
    const h = Math.ceil((b.y1 - b.y0) * ratio);
    const d = ctx.getImageData(x, y, w, h).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const far = Math.max(
        255 - (d[i] as number),
        255 - (d[i + 1] as number),
        255 - (d[i + 2] as number),
      );
      // A band is pale; a curve or a tick is not.
      if (far > 90) n += 1;
    }
    return n;
  }

  it("moves to the top right when the curves fall to 0%", () => {
    // The label sat at the bottom left, where curves that reach 0% early
    // run along the axis through it.
    const el = container(700, 460);
    instances.push(createKm(el, { data: falling }));
    expect(cornerOf(el)).toBe("top-right");
    expect(label(el).getAttribute("text-anchor")).toBe("end");
    expect(inkUnder(el)).toBe(0);
  });

  it("stays at the bottom left when the curves stay high", () => {
    const el = container(700, 460);
    instances.push(createKm(el, { data: high }));
    expect(cornerOf(el)).toBe("bottom-left");
    expect(label(el).getAttribute("text-anchor")).toBe("start");
    expect(inkUnder(el)).toBe(0);
  });

  it("goes to the corner pLabelPosition names, and back to auto", () => {
    const el = container(700, 460);
    const km = createKm(el, {
      data: falling,
      options: { pLabelPosition: "bottom-left" },
    });
    instances.push(km);
    expect(cornerOf(el)).toBe("bottom-left");
    for (const corner of [
      "top-left",
      "bottom-right",
      "top-right",
      "bottom-left",
    ] as const) {
      km.setOptions({ pLabelPosition: corner });
      expect(cornerOf(el)).toBe(corner);
    }
    km.setOptions({ pLabelPosition: "auto" });
    expect(cornerOf(el)).toBe("top-right");
    // An unknown value reads as "auto".
    km.setOptions({ pLabelPosition: "middle" } as unknown as KmOptions);
    expect(cornerOf(el)).toBe("top-right");
  });
});
