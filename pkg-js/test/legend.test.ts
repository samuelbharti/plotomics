import { describe, expect, it } from "vitest";
import {
  createEmphasis,
  defaultTheme,
  fitLegend,
  layoutLegend,
  legendCandidates,
  legendLabelsFit,
  textSizes,
} from "../src/core/index.js";

describe("legend rows that fit the height", () => {
  it("lists every entry and the NA entry when they fit", () => {
    expect(fitLegend(3, true, 4, 14)).toEqual({
      shown: 3,
      more: 0,
      missing: true,
    });
    expect(fitLegend(0, true, 1)).toEqual({ shown: 0, more: 0, missing: true });
  });

  it("puts entries past the room or the cap into a +N more row, NA last", () => {
    expect(fitLegend(5, true, 5, 14)).toEqual({
      shown: 3,
      more: 2,
      missing: true,
    });
    expect(fitLegend(20, true, 30, 14)).toEqual({
      shown: 14,
      more: 6,
      missing: true,
    });
    expect(fitLegend(20, false, 30, 14)).toEqual({
      shown: 14,
      more: 6,
      missing: false,
    });
  });

  it("leaves out the NA entry, then the +N more row, before running over", () => {
    // Groups A, B and C and an ungrouped node in two rows: before the fix
    // the legend took three.
    expect(fitLegend(3, true, 2, 14)).toEqual({
      shown: 1,
      more: 2,
      missing: false,
    });
    expect(fitLegend(2, true, 2, 14)).toEqual({
      shown: 2,
      more: 0,
      missing: false,
    });
    expect(fitLegend(1, true, 1, 14)).toEqual({
      shown: 1,
      more: 0,
      missing: false,
    });
  });

  it("shows nothing when not one entry and its +N more row fit", () => {
    const none = { shown: 0, more: 0, missing: false };
    expect(fitLegend(3, false, 1, 14)).toEqual(none);
    expect(fitLegend(3, true, 0, 14)).toEqual(none);
    expect(fitLegend(3, true, -2, 14)).toEqual(none);
  });

  it("never uses more rows than it has", () => {
    for (let n = 0; n <= 20; n += 1) {
      for (const missing of [false, true]) {
        for (let rows = -1; rows <= 22; rows += 1) {
          const f = fitLegend(n, missing, rows, 14);
          const used = f.shown + (f.more ? 1 : 0) + (f.missing ? 1 : 0);
          expect(used).toBeLessThanOrEqual(Math.max(0, rows));
          expect(f.shown + f.more).toBe(f.shown ? n : 0);
          expect(f.shown).toBeLessThanOrEqual(14);
        }
      }
    }
  });
});

describe("legend labels in a narrow gutter", () => {
  // Outside a browser textWidth takes 0.58 em a character: 6.38 px at 11 px.
  const fits = (labels: string[], room: number) =>
    legendLabelsFit(labels, room, 11, "sans-serif");

  it("takes labels cut after three characters or more", () => {
    // "Cyt" and the ellipsis: four characters, 25.5 px.
    expect(fits(["Cytotoxic T cells", "B cells"], 26)).toBe(true);
    expect(fits(["Cytotoxic T cells", "B cells"], 25)).toBe(false);
  });

  it("takes a short label only whole", () => {
    expect(fits(["NA"], 13)).toBe(true);
    expect(fits(["NA"], 12)).toBe(false);
    expect(fits([], 0)).toBe(true);
  });
});

describe("legend labels at any height", () => {
  it("lists the labels the legend can show, the widest +N more row and NA", () => {
    expect(legendCandidates(["B", "C", "Wolfram cells"], true, 14)).toEqual([
      "B",
      "C",
      "Wolfram cells",
      "+2 more",
      "NA",
    ]);
    const many = Array.from({ length: 20 }, (_, i) => `c${i}`);
    expect(legendCandidates(many, false, 14)).toEqual([
      ...many.slice(0, 14),
      "+19 more",
    ]);
    expect(legendCandidates(["only"], false)).toEqual(["only"]);
  });
});

describe("layoutLegend", () => {
  // Outside a browser, textWidth estimates 0.58 em a character: 6.38 px a
  // character at the label size of 11 px.
  const items = ["A", "B", "C"].map((k) => ({
    key: k,
    label: k,
    color: "#000",
  }));
  const room = { maxWidth: 600, maxHeight: 200, theme: defaultTheme };
  const many = Array.from({ length: 20 }, (_, i) => ({
    key: `g${i + 1}`,
    label: `group ${i + 1}`,
    color: "#000",
  }));
  // The first baseline, and the room under the last one.
  // The label size of the default theme, 13 px.
  const size = textSizes(defaultTheme).label;
  const ascent = Math.ceil(1.08 * size);
  const descent = Math.ceil(0.26 * size);
  // A row of entries across the plot is 4 px taller than the text, and a
  // row in a column 6 px taller.
  const rowStep = Math.round(size + 4);
  const columnStep = Math.round(size + 6);

  it("lays out nothing for no position, no entries or no room", () => {
    const empty = (b: ReturnType<typeof layoutLegend>) => [
      b.width,
      b.height,
      b.entries.length,
    ];
    expect(empty(layoutLegend({ ...room, items, position: "none" }))).toEqual([
      0, 0, 0,
    ]);
    expect(
      empty(layoutLegend({ ...room, items: [], position: "top" })),
    ).toEqual([0, 0, 0]);
    expect(
      empty(layoutLegend({ ...room, items, position: "top", maxHeight: 5 })),
    ).toEqual([0, 0, 0]);
    // Too narrow for a swatch and a letter.
    expect(
      empty(layoutLegend({ ...room, items, position: "right", maxWidth: 12 })),
    ).toEqual([0, 0, 0]);
  });

  it("sets the entries on a row after an inline title with a colon", () => {
    const box = layoutLegend({
      ...room,
      items,
      position: "top",
      title: "Group",
      shape: "circle",
    });
    expect(box.entries.map((e) => [e.kind, e.text])).toEqual([
      ["title", "Group:"],
      ["item", "A"],
      ["item", "B"],
      ["item", "C"],
    ]);
    expect(new Set(box.entries.map((e) => e.y))).toEqual(new Set([ascent]));
    expect(box.height).toBe(ascent + descent);
    // The first entry follows the title, and each next one the last.
    const [title, a, b] = box.entries;
    expect(a?.x).toBeCloseTo((title?.width ?? 0) + 6, 6);
    expect(b?.x).toBeCloseTo((a?.x ?? 0) + (a?.width ?? 0) + 12, 6);
    const last = box.entries[3];
    expect(box.width).toBe(Math.ceil((last?.x ?? 0) + (last?.width ?? 0)));
    expect(box.entries.slice(1).map((e) => e.shape)).toEqual([
      "circle",
      "circle",
      "circle",
    ]);
    // A title that ends in a colon keeps one.
    const colon = layoutLegend({
      ...room,
      items,
      position: "bottom",
      title: "Group:",
    });
    expect(colon.entries[0]?.text).toBe("Group:");
  });

  it('wraps the entries onto rows, and counts the rest in "+N more"', () => {
    // Room for two rows, 200 px wide.
    const box = layoutLegend({
      ...room,
      items: many,
      position: "top",
      maxWidth: 200,
      maxHeight: ascent + rowStep + descent,
    });
    expect(box.height).toBe(ascent + rowStep + descent);
    const more = box.entries[box.entries.length - 1];
    expect(more?.kind).toBe("more");
    expect(more?.text).toBe(`+${box.more} more`);
    expect(box.shown + box.more).toBe(20);
    expect(box.shown).toBeGreaterThan(1);
    for (const e of box.entries) expect(e.x + e.width).toBeLessThanOrEqual(200);
    // The items shown are the first ones, in order.
    expect(
      box.entries.filter((e) => e.kind === "item").map((e) => e.key),
    ).toEqual(many.slice(0, box.shown).map((it) => it.key));
  });

  it("lists at most `max` entries", () => {
    const box = layoutLegend({ ...room, items: many, position: "top", max: 5 });
    expect([box.shown, box.more]).toEqual([5, 15]);
  });

  it("puts the missing entry last, and leaves it out first when the room is short", () => {
    const missing = { key: "NA", label: "NA", color: "#999" };
    const all = layoutLegend({ ...room, items, missing, position: "top" });
    expect(all.entries.map((e) => e.kind)).toEqual([
      "item",
      "item",
      "item",
      "missing",
    ]);
    expect(all.entries[3]?.key).toBe("NA");
    // One row of 60 px: one entry and "+2 more", with no room for NA.
    const short = layoutLegend({
      ...room,
      items: many.slice(0, 3),
      missing,
      position: "top",
      maxWidth: 140,
      maxHeight: ascent + descent,
    });
    expect(short.entries.map((e) => [e.kind, e.text])).toEqual([
      ["item", "group 1"],
      ["more", "+2 more"],
    ]);
    expect([short.shown, short.more]).toEqual([1, 2]);
  });

  it("lists the entries one under the other at the right, the title above them", () => {
    const box = layoutLegend({
      ...room,
      items,
      position: "right",
      title: "Group",
    });
    expect(box.entries.map((e) => [e.kind, e.text, e.x, e.y])).toEqual([
      ["title", "Group", 0, ascent],
      ["item", "A", 0, ascent + columnStep],
      ["item", "B", 0, ascent + 2 * columnStep],
      ["item", "C", 0, ascent + 3 * columnStep],
    ]);
    expect(box.height).toBe(ascent + 3 * columnStep + descent);
    // As wide as its widest entry: the title.
    expect(box.width).toBe(Math.ceil(5 * 0.58 * size));
  });

  it('fits a column as fitLegend does: "+N more", then the missing entry', () => {
    const missing = { key: "NA", label: "NA", color: "#999" };
    // Four rows under no title.
    const box = layoutLegend({
      ...room,
      items: many,
      missing,
      position: "right",
      maxHeight: ascent + 3 * columnStep + descent,
    });
    expect(box.entries.map((e) => e.kind)).toEqual([
      "item",
      "item",
      "more",
      "missing",
    ]);
    expect(box.entries[2]?.text).toBe("+18 more");
  });

  it("cuts a label wider than the room with an ellipsis", () => {
    const box = layoutLegend({
      ...room,
      items: [
        { key: "x", label: "a very long group name indeed", color: "#000" },
      ],
      position: "right",
      maxWidth: 80,
    });
    expect(box.entries[0]?.text.endsWith("…")).toBe(true);
    expect(box.width).toBeLessThanOrEqual(80);
  });
});

describe("createEmphasis", () => {
  it("emphasizes the hovered group, and a pinned one over it", () => {
    const seen: (string | null)[] = [];
    const e = createEmphasis((key) => seen.push(key));
    e.hover("A");
    expect(e.active).toBe("A");
    e.hover(null);
    expect(e.active).toBeNull();
    e.click("B");
    expect([e.active, e.pinned]).toEqual(["B", "B"]);
    // Hovering another group leaves the pinned one emphasized.
    e.hover("C");
    expect(e.active).toBe("B");
    // A second click on it clears the pin; the hovered group shows.
    e.click("B");
    expect([e.active, e.pinned]).toEqual(["C", null]);
    expect(seen).toEqual(["A", null, "B", "C"]);
  });

  it("clears the pin on a click on no group, and everything on clear()", () => {
    const seen: (string | null)[] = [];
    const e = createEmphasis((key) => seen.push(key));
    e.click("A");
    e.click(null);
    expect(e.active).toBeNull();
    e.hover("B");
    e.click("A");
    e.clear();
    expect([e.active, e.pinned]).toEqual([null, null]);
    expect(seen).toEqual(["A", null, "B", "A", null]);
    // No call when nothing changes.
    e.hover(null);
    expect(seen).toHaveLength(5);
  });
});
