import { describe, expect, it } from "vitest";
import { addHalo, HALO_WIDTH } from "../src/core/index.js";

/** A stand-in for an SVG text that keeps its attributes. */
function fakeText() {
  const attrs = new Map<string, string>();
  return {
    attrs,
    setAttribute(name: string, value: string) {
      attrs.set(name, value);
    },
  } as unknown as Element & { attrs: Map<string, string> };
}

describe("addHalo", () => {
  it("strokes the text in the background under its fill, with round joins", () => {
    const t = fakeText();
    expect(addHalo(t, "#ffffff")).toBe(t);
    expect(Object.fromEntries(t.attrs)).toEqual({
      stroke: "#ffffff",
      "stroke-width": "3",
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      "paint-order": "stroke",
    });
    expect(HALO_WIDTH).toBe(3);
  });

  it("keeps a CSS custom property, and takes another width", () => {
    const t = fakeText();
    addHalo(t, "var(--plot-bg)", 2);
    expect(t.attrs.get("stroke")).toBe("var(--plot-bg)");
    expect(t.attrs.get("stroke-width")).toBe("2");
  });
});
