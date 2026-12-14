import { describe, expect, it } from "vitest";
import { fitText } from "../src/core/dom.js";
import { defaultTheme, textSizes } from "../src/core/theme.js";

describe("textSizes", () => {
  it("gives 13, 15, 18, 14, 12 and 11 px for the default font size", () => {
    expect(defaultTheme.fontSize).toBe(14);
    expect(textSizes(defaultTheme)).toEqual({
      label: 13,
      axisTitle: 15,
      title: 18,
      subtitle: 14,
      caption: 12,
      small: 11,
    });
  });

  it("scales every role with theme.fontSize", () => {
    expect(textSizes({ fontSize: 28 })).toEqual({
      label: 26,
      axisTitle: 30,
      title: 36,
      subtitle: 28,
      caption: 24,
      small: 22,
    });
    // Other sizes round to a tenth of a px.
    expect(textSizes({ fontSize: 16 }).label).toBeCloseTo(14.9, 5);
    expect(textSizes({ fontSize: 12 })).toEqual({
      label: 11.1,
      axisTitle: 12.9,
      title: 15.4,
      subtitle: 12,
      caption: 10.3,
      small: 9.4,
    });
  });

  it("reads a size that is not a positive number as 14", () => {
    for (const fontSize of [0, -3, Number.NaN]) {
      expect(textSizes({ fontSize }).label).toBe(13);
    }
  });
});

describe("fitText", () => {
  // Outside a browser, textWidth estimates 0.58 em a character: 5.8 px at
  // 10 px.
  it("keeps text that fits", () => {
    expect(fitText("abcde", 29, 10, "sans-serif")).toBe("abcde");
  });

  it("cuts longer text with an ellipsis to the width", () => {
    expect(fitText("abcdefghij", 35, 10, "sans-serif")).toBe("abcde\u2026");
  });

  it("drops a space left before the ellipsis", () => {
    expect(fitText("ab cdefgh", 23.2, 10, "sans-serif")).toBe("ab\u2026");
  });

  it("returns nothing when not even the ellipsis fits", () => {
    expect(fitText("abc", 3, 10, "sans-serif")).toBe("");
  });
});
