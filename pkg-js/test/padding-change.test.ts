import { describe, expect, it } from "vitest";
import { onlyPaddingChanged } from "../src/core/index.js";

describe("a change of the theme padding alone", () => {
  const onSelect = () => {};
  const base = {
    pointSize: 3,
    categories: ["a", "b"],
    linkChannels: ["select", "hover"],
    onSelect,
    theme: { categorical: ["#111111", "#222222"], padding: 10 },
  };

  it("is told from a change of another option", () => {
    expect(
      onlyPaddingChanged(base, {
        ...base,
        theme: { ...base.theme, padding: 30 },
      }),
    ).toBe(true);
    expect(
      onlyPaddingChanged(base, {
        ...base,
        theme: { ...base.theme, padding: { top: 40, left: 10 } },
      }),
    ).toBe(true);
    expect(
      onlyPaddingChanged(base, {
        ...base,
        pointSize: 4,
        theme: { ...base.theme, padding: 30 },
      }),
    ).toBe(false);
    expect(
      onlyPaddingChanged(base, {
        ...base,
        theme: { categorical: ["#111111"], padding: 30 },
      }),
    ).toBe(false);
  });

  it("reads lists and objects sent again with the same values as the same", () => {
    const resent = {
      ...base,
      categories: ["a", "b"],
      linkChannels: ["select", "hover"],
      theme: { categorical: ["#111111", "#222222"], padding: { top: 30 } },
    };
    expect(onlyPaddingChanged(base, resent)).toBe(true);
    // The same padding again is no change.
    expect(
      onlyPaddingChanged(base, { ...base, theme: { ...base.theme } }),
    ).toBe(false);
    expect(
      onlyPaddingChanged(
        { theme: { padding: { top: 5, left: 1 } } },
        { theme: { padding: { left: 1, top: 5 } } },
      ),
    ).toBe(false);
  });

  it("counts a new callback as another change", () => {
    expect(
      onlyPaddingChanged(base, {
        ...base,
        onSelect: () => {},
        theme: { ...base.theme, padding: 30 },
      }),
    ).toBe(false);
  });
});
