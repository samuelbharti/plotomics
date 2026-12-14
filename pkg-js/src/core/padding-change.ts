/**
 * A change of options that moves the theme padding and nothing else, as
 * the title wrapper sends when its title block changes height. A plot
 * handles it as a resize, and keeps the data it has drawn.
 */

/** Whether two option values are the same, lists and plain objects by their entries. */
function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    return (
      Array.isArray(a) &&
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((v, i) => sameValue(v, b[i]))
    );
  }
  if (
    a !== null &&
    b !== null &&
    typeof a === "object" &&
    typeof b === "object" &&
    Object.getPrototypeOf(a) === Object.prototype &&
    Object.getPrototypeOf(b) === Object.prototype
  ) {
    return sameExcept(
      a as Record<string, unknown>,
      b as Record<string, unknown>,
      null,
    );
  }
  return false;
}

/** Whether `a` and `b` hold the same value at every key but `skip`. */
function sameExcept(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  skip: string | null,
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) {
    if (k !== skip && !sameValue(a[k], b[k])) return false;
  }
  return true;
}

/**
 * Whether the options `next` differ from `prev` in the theme padding
 * alone. Both are a plot's options as it keeps them, merged, with the
 * theme as an object. Options that hold the same values count as the
 * same, as the R and Python wrappers send every option again on each
 * update; options with no change at all give false.
 */
export function onlyPaddingChanged(
  prev: { theme?: object },
  next: { theme?: object },
): boolean {
  const a = (prev.theme ?? {}) as Record<string, unknown>;
  const b = (next.theme ?? {}) as Record<string, unknown>;
  return (
    !sameValue(a.padding, b.padding) &&
    sameExcept(a, b, "padding") &&
    sameExcept(
      prev as Record<string, unknown>,
      next as Record<string, unknown>,
      "theme",
    )
  );
}
