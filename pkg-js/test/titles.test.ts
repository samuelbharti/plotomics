import { describe, expect, it } from "vitest";
import { defaultTheme, layoutTitles, wrapText } from "../src/core/index.js";

// Outside a browser, textWidth estimates 0.58 em a character: 5.8 px a
// character at 10 px.

describe("wrapText", () => {
  it("breaks text at spaces into lines that fit", () => {
    // 10 characters fit in 58 px.
    expect(wrapText("aaaa bbbb cccc", 58, 10, "sans-serif")).toEqual([
      "aaaa bbbb",
      "cccc",
    ]);
  });

  it("reads runs of white space, line breaks among them, as one space", () => {
    expect(wrapText("  aaaa \n\t bbbb  ", 100, 10, "sans-serif")).toEqual([
      "aaaa bbbb",
    ]);
  });

  it("cuts the last line the room allows with an ellipsis", () => {
    const lines = wrapText("aaaa bbbb cccc dddd eeee", 58, 10, "sans-serif", 2);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe("aaaa bbbb");
    expect(lines[1]?.endsWith("…")).toBe(true);
    expect(lines[1]?.startsWith("cccc")).toBe(true);
  });

  it("cuts a word wider than a line, and gives nothing for no text or no room", () => {
    expect(wrapText("abcdefghijklmnop", 35, 10, "sans-serif")).toEqual([
      "abcde…",
    ]);
    expect(wrapText("", 100, 10, "sans-serif")).toEqual([]);
    expect(wrapText("   ", 100, 10, "sans-serif")).toEqual([]);
    expect(wrapText("abc", 0, 10, "sans-serif")).toEqual([]);
    expect(wrapText("abc", 100, 10, "sans-serif", 0)).toEqual([]);
  });
});

describe("layoutTitles", () => {
  const theme = defaultTheme;

  it("takes no room and places nothing with no text", () => {
    expect(layoutTitles({}, 600, 400, theme)).toEqual({
      lines: [],
      top: 0,
      bottom: 0,
    });
    expect(
      layoutTitles({ title: " ", subtitle: "", caption: "" }, 600, 400, theme),
    ).toEqual({ lines: [], top: 0, bottom: 0 });
  });

  it("puts the title at the top padding, left-aligned with the left padding", () => {
    const l = layoutTitles({ title: "Overall survival" }, 600, 400, theme);
    expect(l.lines).toHaveLength(1);
    const t = l.lines[0];
    expect(t).toMatchObject({
      role: "title",
      text: "Overall survival",
      x: 10,
      size: 15,
    });
    // The font box of the title starts at the top padding.
    expect((t?.y ?? 0) - 1.08 * 15).toBeGreaterThanOrEqual(10);
    // The plot starts under the title's font box and a 10 px gap.
    expect(l.top).toBe(Math.ceil(1.08 * 15) + Math.ceil(0.26 * 15) + 10);
    expect(l.bottom).toBe(0);
  });

  it("puts the subtitle under the title on up to two lines", () => {
    const words = Array.from({ length: 80 }, () => "word").join(" ");
    const l = layoutTitles({ title: "T", subtitle: words }, 600, 400, theme);
    const subs = l.lines.filter((x) => x.role === "subtitle");
    expect(subs).toHaveLength(2);
    expect(subs[0]?.size).toBe(12);
    const title = l.lines[0];
    expect(subs[0]?.y).toBeGreaterThan(title?.y ?? 0);
    expect(subs[1]?.y).toBeGreaterThan(subs[0]?.y ?? 0);
    expect(subs[1]?.text.endsWith("…")).toBe(true);
    // Each line fits between the left and the right padding.
    for (const s of subs) {
      expect(s.text.length * 12 * 0.58).toBeLessThanOrEqual(580);
    }
    // The block grows by the second line.
    const one = layoutTitles({ title: "T", subtitle: "word" }, 600, 400, theme);
    expect(l.top - one.top).toBe(Math.ceil(1.34 * 12));
  });

  it("starts the subtitle at the top padding when there is no title", () => {
    const l = layoutTitles({ subtitle: "n = 412" }, 600, 400, theme);
    expect(l.lines).toHaveLength(1);
    expect(l.lines[0]?.y).toBe(10 + Math.ceil(1.08 * 12));
  });

  it("puts the caption at the bottom padding, and takes its room from the bottom", () => {
    const l = layoutTitles({ caption: "Source: TCGA" }, 600, 400, theme);
    const c = l.lines[0];
    expect(c).toMatchObject({ role: "caption", x: 10, size: 10.5 });
    // Its font box ends at the bottom padding.
    expect((c?.y ?? 0) + Math.ceil(0.26 * 10.5)).toBe(390);
    expect(l.top).toBe(0);
    expect(l.bottom).toBe(8 + Math.ceil(1.08 * 10.5) + Math.ceil(0.26 * 10.5));
  });

  it("follows the theme padding and font size", () => {
    const l = layoutTitles({ title: "T", caption: "C" }, 600, 400, {
      ...theme,
      padding: { left: 30, top: 20, bottom: 5 },
      fontSize: 24,
    });
    expect(l.lines[0]).toMatchObject({ x: 30, size: 30 });
    expect((l.lines[0]?.y ?? 0) - Math.ceil(1.08 * 30)).toBe(20);
    expect(l.lines[1]).toMatchObject({ x: 30, size: 21 });
    expect((l.lines[1]?.y ?? 0) + Math.ceil(0.26 * 21)).toBe(395);
  });

  it("cuts a long title to one line with an ellipsis", () => {
    const l = layoutTitles({ title: "x ".repeat(200) }, 300, 400, theme);
    expect(l.lines).toHaveLength(1);
    expect(l.lines[0]?.text.endsWith("…")).toBe(true);
  });
});
