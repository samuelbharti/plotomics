import { describe, expect, it } from "vitest";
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
