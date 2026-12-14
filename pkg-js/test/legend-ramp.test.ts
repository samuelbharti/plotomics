import { describe, expect, it } from "vitest";
import {
  type RampLegendSpec,
  defaultTheme,
  layoutRampLegend,
  linearRampTicks,
  textSizes,
} from "../src/core/index.js";

const grey = (t: number) => `rgb(${Math.round(255 * t)}, 0, 0)`;

function spec(over: Partial<RampLegendSpec> = {}): RampLegendSpec {
  return {
    position: "right",
    color: grey,
    ticks: linearRampTicks(0, 100),
    title: "expression",
    maxWidth: 200,
    maxHeight: 400,
    theme: defaultTheme,
    ...over,
  };
}

describe("linear ticks of a colour bar", () => {
  const room = {
    gapPx: 18,
    endGapPx: 13,
    roomPx: 100,
    labelPx: (s: string) => s.length * 6,
  };

  it("labels round values at their place along the bar", () => {
    const ticks = linearRampTicks(0, 100)(160, room);
    expect(ticks.map((t) => t.label)).toEqual([
      "0",
      "20",
      "40",
      "60",
      "80",
      "100",
    ]);
    for (const t of ticks) expect(t.at).toBeCloseTo(Number(t.label) / 100, 9);
  });

  it("places the values of a reversed scale from its low end", () => {
    const ticks = linearRampTicks(10, 0)(160, room);
    for (const t of ticks) {
      expect(t.at).toBeCloseTo((Number(t.label) - 10) / -10, 9);
    }
  });

  it("takes a coarser step when the labels are wider than the room", () => {
    const wide = linearRampTicks(0, 123456.5)(400, { ...room, roomPx: 40 });
    expect(wide.every((t) => t.label.length * 6 <= 40)).toBe(true);
  });

  it("gives a flat scale one tick in the middle, and no scale none", () => {
    expect(linearRampTicks(3, 3)(100, room)).toEqual([{ at: 0.5, label: "3" }]);
    expect(linearRampTicks(Number.NaN, 1)(100, room)).toEqual([]);
  });
});

describe("a colour bar at the right", () => {
  it("stands the bar upright under its title, the high end at the top", () => {
    const box = layoutRampLegend(spec());
    expect(box.upright).toBe(true);
    expect(box.title?.text).toBe("expression");
    expect(box.bar.height).toBe(160);
    expect(box.bar.y).toBeGreaterThan(box.title?.y as number);
    // The tick of 100 is at the top of the bar, the one of 0 at the bottom.
    const top = box.ticks.find((t) => t.text === "100");
    const bottom = box.ticks.find((t) => t.text === "0");
    expect(top?.along).toBe(160);
    expect(bottom?.along).toBe(0);
    expect(top?.y as number).toBeLessThan(bottom?.y as number);
    expect(box.height).toBeLessThanOrEqual(400);
    expect(box.width).toBeLessThanOrEqual(200);
  });

  it("shortens the bar to the room and keeps the swatch for missing values under it", () => {
    const box = layoutRampLegend(
      spec({ maxHeight: 120, missing: { label: "NA", color: "#ccc" } }),
    );
    expect(box.bar.height).toBeLessThan(160);
    expect(box.height).toBeLessThanOrEqual(120);
    expect(box.missing?.y).toBeGreaterThan(box.bar.y + box.bar.height);
    expect(box.missing?.label.text).toBe("NA");
  });

  it("draws nothing with no room, and nothing for none", () => {
    expect(layoutRampLegend(spec({ maxHeight: 30 })).width).toBe(0);
    expect(layoutRampLegend(spec({ position: "none" })).height).toBe(0);
    expect(layoutRampLegend(spec({ maxWidth: 0 })).width).toBe(0);
  });

  it("cuts a long title to the width", () => {
    const box = layoutRampLegend(
      spec({ title: "a very long title for a small legend", maxWidth: 60 }),
    );
    expect(box.title?.text.endsWith("…")).toBe(true);
    expect(box.width).toBeLessThanOrEqual(60);
  });
});

describe("a colour bar at the top or the bottom", () => {
  it("lays the bar flat after its title, the low end at the left", () => {
    const box = layoutRampLegend(spec({ position: "bottom", maxWidth: 400 }));
    const size = textSizes(defaultTheme).label;
    expect(box.upright).toBe(false);
    expect(box.title?.text).toBe("expression:");
    expect(box.bar.width).toBe(200);
    expect(box.bar.x).toBeGreaterThan(0);
    const low = box.ticks.find((t) => t.text === "0");
    const high = box.ticks.find((t) => t.text === "100");
    expect(low?.x as number).toBeLessThan(high?.x as number);
    // The labels go under the bar.
    expect(low?.y as number).toBeGreaterThan(box.bar.y + box.bar.height);
    expect(box.height).toBeLessThan(4 * size);
  });

  it("keeps the labels from touching on a short bar", () => {
    const box = layoutRampLegend(
      spec({
        position: "top",
        ticks: linearRampTicks(0, 1234567),
        maxWidth: 160,
      }),
    );
    const xs = box.ticks.map((t) => t.x).sort((a, b) => a - b);
    const widest = Math.max(...box.ticks.map((t) => t.text.length)) * 0.58;
    const size = textSizes(defaultTheme).label;
    for (let i = 1; i < xs.length; i += 1) {
      expect((xs[i] as number) - (xs[i - 1] as number)).toBeGreaterThanOrEqual(
        widest * size,
      );
    }
    expect(box.width).toBeLessThanOrEqual(160);
  });

  it("puts the swatch for missing values after the bar", () => {
    const box = layoutRampLegend(
      spec({ position: "top", missing: { label: "NA", color: "#ccc" } }),
    );
    expect(box.missing?.x).toBeGreaterThan(box.bar.x + box.bar.width);
    expect(box.width).toBeGreaterThan(box.missing?.label.x as number);
  });
});
