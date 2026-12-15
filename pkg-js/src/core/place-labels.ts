/**
 * Labels placed next to their marks: each label tries places around its
 * point, nearest first, and takes the first one that keeps clear of the
 * labels placed before it, with a leader line when it sits away from its
 * point. The volcano labels its genes with it, and the network the nodes
 * whose labels always show.
 */

/** A label box in pixels, for overlap checks. */
export interface LabelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A gene label to place, from {@link placeLabels}: its point and its text. */
export interface LabelItem {
  /** The point, in px. */
  x: number;
  y: number;
  /** The width of the text, in px. */
  width: number;
  /** The radius of the point, in px; 0 when left out. */
  r?: number;
  /** Whether the label is drawn even with no free place: a gene asked for by name. */
  force?: boolean;
}

/** Where {@link placeLabels} puts a label. */
export interface LabelSpot {
  /** The x of the text anchor and the baseline, in px. */
  x: number;
  y: number;
  anchor: "start" | "middle" | "end";
  /** The box the letters take. */
  box: LabelBox;
  /**
   * The leader line from the edge of the point to the nearest point of the
   * label, for a label set away from its point; null for one next to it.
   */
  leader: { x1: number; y1: number; x2: number; y2: number } | null;
}

/** Rings of places a label tries around its point; the first is next to it. */
export const LABEL_RINGS = 8;

/** Options of {@link placeLabels}. */
export interface LabelLayoutOptions {
  /** How many rings of places a label tries; {@link LABEL_RINGS} by default. */
  rings?: number;
  /** The height of the text above its baseline, in px; 0.92 of the font size by default. */
  ascent?: number;
  /** The depth of the text below its baseline, in px; 0.24 of the font size by default. */
  descent?: number;
}

/**
 * Place gene labels so that no two overlap, and no label covers a labelled
 * point, its own included. The layout is deterministic: each label, in the
 * order given, tries eight places around its point (right above, left
 * above, right below, left below, right, left, above, below), first next
 * to the point and then on rings further out, each one text line wider, and
 * takes the first place that stays inside `bounds` and clears the labels
 * and leader lines placed before it, every labelled point and every box in
 * `taken`, such as the reset button. A label set away from its point gets a
 * leader line, which crosses no label and no other leader line. A label
 * with no free place on any ring is left out, unless it is `force`d: it
 * then tries the rings again, first letting the label cover another point
 * and its leader line cross another leader line, then keeping clear of the
 * other labels only, and with no place even so it takes the first place
 * next to its point inside `bounds`, over the labels there. Labels are
 * placed in the order given, so pass the most important first: when the
 * labels do not all fit, the last ones are left out.
 */
export function placeLabels(
  items: readonly LabelItem[],
  bounds: LabelBox,
  fontSize: number,
  taken: readonly LabelBox[] = [],
  options: LabelLayoutOptions = {},
): (LabelSpot | null)[] {
  const placed: LabelBox[] = [...taken];
  const leaders: { x1: number; y1: number; x2: number; y2: number }[] = [];
  const rings = options.rings ?? LABEL_RINGS;
  // Room the halo of a label takes past its letters, which a label keeps
  // clear of the letters of another.
  const pad = 1;
  // The box of a line of text above and below its baseline, as the font
  // gives it.
  const ascent = options.ascent ?? fontSize * 0.92;
  const descent = options.descent ?? fontSize * 0.24;
  const step = ascent + descent;
  const points = items.map((it) => ({
    x: it.x,
    y: it.y,
    r: Math.max(0, it.r ?? 0),
  }));
  const overlaps = (a: LabelBox, b: LabelBox, room: number) =>
    a.left < b.right + room &&
    a.right > b.left - room &&
    a.top < b.bottom + room &&
    a.bottom > b.top - room;
  const inside = (b: LabelBox) =>
    b.left >= bounds.left &&
    b.right <= bounds.right &&
    b.top >= bounds.top &&
    b.bottom <= bounds.bottom;

  /** The box of a label `width` px wide with its anchor at x and baseline at y. */
  const boxAt = (
    x: number,
    y: number,
    width: number,
    anchor: LabelSpot["anchor"],
  ): LabelBox => {
    const left =
      anchor === "start" ? x : anchor === "end" ? x - width : x - width / 2;
    return { left, right: left + width, top: y - ascent, bottom: y + descent };
  };

  /** The places a label tries, nearest first. */
  const places = (it: LabelItem) => {
    const out: { x: number; y: number; anchor: LabelSpot["anchor"] }[] = [];
    const r = Math.max(0, it.r ?? 0);
    for (let ring = 0; ring < rings; ring += 1) {
      // The room between the point's centre and the label.
      const g = r + 2 + ring * step;
      const d = g * Math.SQRT1_2;
      const mid = it.y + ascent / 2 - descent / 2;
      out.push(
        { x: it.x + d, y: it.y - d - descent, anchor: "start" },
        { x: it.x - d, y: it.y - d - descent, anchor: "end" },
        { x: it.x + d, y: it.y + d + ascent, anchor: "start" },
        { x: it.x - d, y: it.y + d + ascent, anchor: "end" },
        { x: it.x + g, y: mid, anchor: "start" },
        { x: it.x - g, y: mid, anchor: "end" },
        { x: it.x, y: it.y - g - descent, anchor: "middle" },
        { x: it.x, y: it.y + g + ascent, anchor: "middle" },
      );
    }
    return out;
  };

  /**
   * The first place of label `k` that keeps the rules of `level`: 0 keeps
   * them all; 1 lets the label cover another point and its leader line
   * cross another leader line; 2 keeps the label clear of the other labels
   * only. A label never covers its own point.
   */
  const find = (
    k: number,
    tries: ReturnType<typeof places>,
    level: number,
  ): LabelSpot | null => {
    const it = items[k] as LabelItem;
    const own = points[k] as (typeof points)[number];
    for (let t = 0; t < tries.length; t += 1) {
      const p = tries[t] as (typeof tries)[number];
      const box = boxAt(p.x, p.y, it.width, p.anchor);
      if (!inside(box)) continue;
      if (placed.some((q) => overlaps(box, q, pad))) continue;
      if (circleHitsBox(own, box)) continue;
      if (level < 1 && points.some((q) => circleHitsBox(q, box))) continue;
      if (level < 2 && leaders.some((l) => segmentHitsBox(l, box, pad))) {
        continue;
      }
      let leader: LabelSpot["leader"] = null;
      if (t >= 8) {
        const line = leaderLine(it.x, it.y, own.r, box);
        // The line crosses no label, and no other leader line.
        if (level < 2 && placed.some((q) => segmentHitsBox(line, q, 0))) {
          continue;
        }
        if (level < 1 && leaders.some((l) => segmentsCross(l, line))) {
          continue;
        }
        leader = line;
      }
      return { ...p, box, leader };
    }
    return null;
  };

  /** The first place next to the point of label `k` inside the bounds. */
  const nextTo = (
    k: number,
    tries: ReturnType<typeof places>,
  ): LabelSpot | null => {
    const it = items[k] as LabelItem;
    for (let t = 0; t < Math.min(8, tries.length); t += 1) {
      const p = tries[t] as (typeof tries)[number];
      const box = boxAt(p.x, p.y, it.width, p.anchor);
      if (inside(box)) return { ...p, box, leader: null };
    }
    return null;
  };

  return items.map((it, k) => {
    const tries = places(it);
    let spot = find(k, tries, 0);
    // A forced label with no free place tries again with fewer rules, and
    // at last takes the first place next to its point inside the bounds.
    if (!spot && it.force) {
      spot = find(k, tries, 1) ?? find(k, tries, 2) ?? nextTo(k, tries);
    }
    if (!spot) return null;
    placed.push(spot.box);
    if (spot.leader) leaders.push(spot.leader);
    return spot;
  });
}

/**
 * The leader line from the edge of a point at x, y of radius r to the
 * nearest point of `box`.
 */
function leaderLine(
  x: number,
  y: number,
  r: number,
  box: LabelBox,
): { x1: number; y1: number; x2: number; y2: number } {
  const x2 = Math.min(Math.max(x, box.left), box.right);
  const y2 = Math.min(Math.max(y, box.top), box.bottom);
  const len = Math.hypot(x2 - x, y2 - y) || 1;
  const k = (r + 1) / len;
  return { x1: x + (x2 - x) * k, y1: y + (y2 - y) * k, x2, y2 };
}

/** Whether a segment passes through `box` grown by `room`. */
export function segmentHitsBox(
  s: { x1: number; y1: number; x2: number; y2: number },
  box: LabelBox,
  room: number,
): boolean {
  const left = box.left - room;
  const right = box.right + room;
  const top = box.top - room;
  const bottom = box.bottom + room;
  // Clip the segment to the box (Liang-Barsky).
  let t0 = 0;
  let t1 = 1;
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const edges: [number, number][] = [
    [-dx, s.x1 - left],
    [dx, right - s.x1],
    [-dy, s.y1 - top],
    [dy, bottom - s.y1],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  // A line that only touches the box at its end, where it meets its own
  // label, does not count.
  return t1 - t0 > 1e-6;
}

/** Whether a point, a circle at x, y of radius r, covers part of `box`. */
function circleHitsBox(
  c: { x: number; y: number; r: number },
  box: LabelBox,
): boolean {
  const dx = c.x - Math.min(Math.max(c.x, box.left), box.right);
  const dy = c.y - Math.min(Math.max(c.y, box.top), box.bottom);
  return dx * dx + dy * dy < c.r * c.r;
}

/** Whether two segments cross. */
function segmentsCross(
  a: { x1: number; y1: number; x2: number; y2: number },
  b: { x1: number; y1: number; x2: number; y2: number },
): boolean {
  const side = (
    px: number,
    py: number,
    qx: number,
    qy: number,
    rx: number,
    ry: number,
  ) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  const d1 = side(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1);
  const d2 = side(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2);
  const d3 = side(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1);
  const d4 = side(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2);
  return d1 * d2 < 0 && d3 * d4 < 0;
}
