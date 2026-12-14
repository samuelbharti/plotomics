import { describe, expect, it } from "vitest";
import { placeAxisTitle } from "../src/core/axis.js";
import {
  axisStyle,
  darkTheme,
  defaultTheme,
  GRID_OPACITY,
  TICK_LENGTH,
} from "../src/core/index.js";

describe("axisStyle", () => {
  it("gives 4 px outward ticks, a 1 px domain line, muted labels and light grids", () => {
    expect(axisStyle(defaultTheme)).toEqual({
      tickLength: 4,
      tickWidth: 1,
      tickPadding: 3,
      tickColor: defaultTheme.axis,
      domainWidth: 1,
      domainColor: defaultTheme.axis,
      labelColor: defaultTheme.muted,
      gridWidth: 1,
      gridColor: defaultTheme.grid,
      gridOpacity: 0.6,
    });
    expect([TICK_LENGTH, GRID_OPACITY]).toEqual([4, 0.6]);
  });

  it("takes the colours of the theme, dark or a custom property", () => {
    const dark = axisStyle(darkTheme);
    expect([dark.tickColor, dark.labelColor, dark.gridColor]).toEqual([
      darkTheme.axis,
      darkTheme.muted,
      darkTheme.grid,
    ]);
    const custom = axisStyle({
      axis: "var(--a)",
      muted: "var(--m)",
      grid: "var(--g)",
    });
    expect([custom.domainColor, custom.labelColor, custom.gridColor]).toEqual([
      "var(--a)",
      "var(--m)",
      "var(--g)",
    ]);
  });
});

// Outside a browser textWidth takes 0.58 em per character: at 10 px a
// title of n characters is 5.8 n px long.
describe("placeAxisTitle", () => {
  const family = "sans-serif";

  it("centres a title on the plot area when it fits there", () => {
    // 10 characters, 58 px, centred at 100 in a room from 0 to 300.
    const p = placeAxisTitle("0123456789", 100, 0, 300, 10, family);
    expect(p).toEqual({ text: "0123456789", at: 100 });
  });

  it("moves a longer title along the axis into the room on one side", () => {
    // 58 px centred at 20 would start at -9; it moves to start 2 px in.
    const down = placeAxisTitle("0123456789", 20, 0, 300, 10, family);
    expect(down.text).toBe("0123456789");
    expect(down.at).toBeCloseTo(2 + 29);
    // And from the other end, up to 2 px short of the end.
    const up = placeAxisTitle("0123456789", 290, 0, 300, 10, family);
    expect(up.at).toBeCloseTo(300 - 2 - 29);
    // A room that starts before 0, as in the gap under a subtitle.
    const gap = placeAxisTitle("0123456789", 10, -10, 300, 10, family);
    expect(gap.at).toBeCloseTo(-8 + 29);
  });

  it("cuts only a title longer than the whole room, to fit in it", () => {
    // 58 px in a room of 62 px less 2 px at each end: whole.
    const whole = placeAxisTitle("0123456789", 10, 0, 62, 10, family);
    expect(whole.text).toBe("0123456789");
    expect(whole.at).toBeCloseTo(31);
    // 58 px in 50 px: cut, and kept inside the room.
    const cut = placeAxisTitle("0123456789", 10, 0, 54, 10, family);
    expect(cut.text.endsWith("…")).toBe(true);
    expect(cut.text.length).toBeLessThan(10);
    expect(cut.text.length * 5.8).toBeLessThanOrEqual(50);
    expect(cut.at).toBeCloseTo(2 + (cut.text.length * 5.8) / 2);
  });

  it("shows nothing in a room too short for an ellipsis", () => {
    expect(placeAxisTitle("0123456789", 10, 0, 5, 10, family).text).toBe("");
    expect(placeAxisTitle("0123456789", 10, 40, 20, 10, family).text).toBe("");
  });
});
