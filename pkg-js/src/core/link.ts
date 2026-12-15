/**
 * Linked plots: a selection, a hover or a view made in one plot shows in the
 * other plots of its link group.
 *
 * Plots match their marks by key. Each linked plot names the key of each mark
 * (its `linkKey`: a column such as a cell barcode, a gene or a sample, or the
 * row or column labels of a heatmap), and a group carries three channels:
 *
 * - `select`: a set of keys. The marks with those keys keep their colour and
 *   the others fade.
 * - `hover`: one key, or none. The mark with that key gets an outline.
 * - `view`: the x and y range in view, for plots that show the same
 *   coordinates, such as two embeddings of the same cells. A pan or zoom in
 *   one moves the others.
 *
 * The groups live in one registry per page, kept on `globalThis`, so plots
 * from separate bundles find each other: each R and Python widget loads a
 * bundle of its own. A plot sends only what its user does in it, never what
 * it receives, and a plot takes a message only when it is newer than the
 * last one it saw on that channel, so no message goes back and forth.
 *
 * @module
 */

import type { PlotomicsData } from "./types.js";

/** The kinds of event a link group carries. */
export type LinkChannel = "select" | "hover" | "view";

/** Every link channel. */
export const LINK_CHANNELS: readonly LinkChannel[] = [
  "select",
  "hover",
  "view",
];

/**
 * The channels a linked plot takes part in when none are given: selection
 * and hover. A view is shared only when asked for, since two plots in one
 * group seldom show the same coordinates.
 */
export const DEFAULT_LINK_CHANNELS: readonly LinkChannel[] = [
  "select",
  "hover",
];

/** The data range a plot shows, for the `view` channel. */
export interface LinkView {
  x: [number, number];
  y: [number, number];
}

/**
 * One event in a link group: the keys selected (none clears the selection),
 * the key hovered (null when the pointer leaves), or the range in view.
 */
export type LinkEvent =
  | { channel: "select"; keys: string[] }
  | { channel: "hover"; key: string | null }
  | { channel: "view"; view: LinkView };

/** A link event as it travels: with its group, its sender and its time. */
export type LinkMessage = LinkEvent & {
  /** The name of the link group. */
  group: string;
  /** An id of the plot that sent it, unique in its page. */
  source: string;
  /** When it was sent, in ms; a later message wins over an earlier one. */
  stamp: number;
};

/** A plot in a link group, as the registry keeps it. */
interface Member {
  readonly id: string;
  channels: Set<LinkChannel>;
  /** The stamp of the newest message seen on each channel. */
  seen: Record<LinkChannel, number>;
  receive(message: LinkMessage): void;
}

interface Group {
  members: Set<Member>;
  /** The current selection, which a plot that joins later is given. */
  selection: LinkMessage | null;
}

interface Registry {
  version: number;
  groups: Map<string, Group>;
  /** The last stamp given out, so stamps only grow. */
  stamp: number;
  /** A count for ids and group names. */
  count: number;
  /** The group and channel of each delivery under way. */
  busy: Set<string>;
  /** The name of the page, made on first use. */
  page?: string;
}

const REGISTRY = Symbol.for("plotomics.link");

/** The registry of the page, made on first use. */
function registry(): Registry {
  const g = globalThis as unknown as Record<symbol, Registry | undefined>;
  let r = g[REGISTRY];
  if (!r) {
    r = {
      version: 1,
      groups: new Map(),
      stamp: 0,
      count: 0,
      busy: new Set(),
    };
    g[REGISTRY] = r;
  }
  return r;
}

/**
 * The name of this page: one per page, or per frame, since a frame has a
 * registry of its own. The Python binding tells the kernel the pages a
 * widget is shown in, so a message goes through the kernel only to a page
 * that has not had it.
 */
export function linkPage(): string {
  const r = registry();
  r.page ??= `page-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
  return r.page;
}

/** A stamp later than every stamp given out or seen in this page. */
function nextStamp(r: Registry): number {
  r.stamp = Math.max(Date.now(), r.stamp + 0.001);
  return r.stamp;
}

/** Hand `message` to `member` when it takes the channel and has not seen it. */
function take(member: Member, message: LinkMessage): void {
  const channel = message.channel;
  if (!member.channels.has(channel)) return;
  if (!(message.stamp > member.seen[channel])) return;
  member.seen[channel] = message.stamp;
  try {
    member.receive(message);
  } catch (err) {
    console.error("plotomics: a linked plot could not show a link event", err);
  }
}

/**
 * Hand `message` to every member of the group `name`. A plot that sends on
 * a channel while it takes a message on that channel is not heard, so a
 * plot that echoed what it took could not start a loop.
 */
function deliver(r: Registry, name: string, message: LinkMessage): void {
  const group = r.groups.get(name);
  if (!group) return;
  if (message.channel === "select") {
    const now = group.selection;
    if (!now || message.stamp > now.stamp) {
      group.selection = message.keys.length ? message : null;
    }
  }
  const busy = `${name}\u0000${message.channel}`;
  if (r.busy.has(busy)) return;
  r.busy.add(busy);
  try {
    for (const member of Array.from(group.members)) take(member, message);
  } finally {
    r.busy.delete(busy);
  }
}

/** Whether `group` names a link group: text that is not empty. */
function isGroup(group: unknown): group is string {
  return typeof group === "string" && group.length > 0;
}

/** The link channels in `channels` that are known, without repeats. */
export function linkChannels(channels: unknown): LinkChannel[] {
  if (!Array.isArray(channels)) return [...DEFAULT_LINK_CHANNELS];
  return LINK_CHANNELS.filter((c) => channels.includes(c));
}

/**
 * A plot's place in a link group. A plot makes one, and calls `join()` with
 * its `linkGroup` and `linkChannels` options whenever they may have changed.
 */
export interface LinkPort {
  /** The group the plot is in, or null. */
  readonly group: string | null;
  /** Whether the plot is in a group and takes part in `channel`. */
  has(channel: LinkChannel): boolean;
  /**
   * Join the group `group` on `channels`, leaving any other. A null or
   * empty group leaves. Joining a group that has a selection gives the
   * plot that selection. The same group and channels again do nothing.
   */
  join(group: string | null, channels?: readonly LinkChannel[]): void;
  /**
   * Send an event that the user made in this plot to the other plots of
   * its group. Nothing is sent outside a group, or on a channel the plot
   * does not take part in. Returns the message sent, or null.
   */
  send(event: LinkEvent): LinkMessage | null;
  /** Leave the group. Call it in `destroy()`. */
  leave(): void;
}

/**
 * Make a plot's place in the link groups of the page. `receive` shows an
 * event from another plot of the group. It is called with a hover of null
 * when the plot leaves a group whose hover it showed. `sent`, when given, is
 * told each message the plot sends, as the `onLink` option is.
 */
export function createLinkPort(handlers: {
  receive(message: LinkMessage): void;
  sent?(message: LinkMessage): void;
}): LinkPort {
  const r = registry();
  r.count += 1;
  const member: Member = {
    id: `plot-${r.count}-${Math.random().toString(36).slice(2, 8)}`,
    channels: new Set(),
    seen: { select: 0, hover: 0, view: 0 },
    receive: (message) => handlers.receive(message),
  };
  let group: string | null = null;

  function leave() {
    if (group === null) return;
    const g = r.groups.get(group);
    g?.members.delete(member);
    if (g && g.members.size === 0) r.groups.delete(group);
    const showedHover = member.seen.hover > 0;
    group = null;
    member.seen = { select: 0, hover: 0, view: 0 };
    if (showedHover) {
      handlers.receive({
        channel: "hover",
        key: null,
        group: "",
        source: member.id,
        stamp: 0,
      });
    }
  }

  return {
    get group() {
      return group;
    },
    has(channel) {
      return group !== null && member.channels.has(channel);
    },
    join(next, channels = DEFAULT_LINK_CHANNELS) {
      const want = new Set(linkChannels(channels));
      const name = isGroup(next) ? next : null;
      const same =
        name === group &&
        want.size === member.channels.size &&
        [...want].every((c) => member.channels.has(c));
      if (same) return;
      if (name !== group) leave();
      member.channels = want;
      if (name === null) return;
      if (group === null) {
        group = name;
        let g = r.groups.get(name);
        if (!g) {
          g = { members: new Set(), selection: null };
          r.groups.set(name, g);
        }
        g.members.add(member);
      }
      const selection = r.groups.get(name)?.selection;
      if (selection) take(member, selection);
    },
    send(event) {
      if (group === null || !member.channels.has(event.channel)) return null;
      const busy = `${group}\u0000${event.channel}`;
      if (r.busy.has(busy)) return null;
      const message = {
        ...event,
        group,
        source: member.id,
        stamp: nextStamp(r),
      } as LinkMessage;
      member.seen[event.channel] = message.stamp;
      deliver(r, group, message);
      handlers.sent?.(message);
      return message;
    },
    leave,
  };
}

/**
 * Whether `value` is a link message as {@link LinkPort.send} makes them,
 * read from JSON: a known channel, a finite stamp and a payload of the
 * right shape.
 */
export function isLinkMessage(value: unknown): value is LinkMessage {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  if (typeof m.stamp !== "number" || !Number.isFinite(m.stamp)) return false;
  if (typeof m.source !== "string") return false;
  const pair = (v: unknown) =>
    Array.isArray(v) &&
    v.length === 2 &&
    v.every((n) => typeof n === "number" && Number.isFinite(n));
  switch (m.channel) {
    case "select":
      return (
        Array.isArray(m.keys) && m.keys.every((k) => typeof k === "string")
      );
    case "hover":
      return m.key === null || typeof m.key === "string";
    case "view": {
      const v = m.view as Record<string, unknown> | null | undefined;
      return !!v && pair(v.x) && pair(v.y);
    }
    default:
      return false;
  }
}

/**
 * Hand a message from outside the page to the plots of the group `group` in
 * it. The Python binding uses this for messages that pass through the
 * kernel, from a plot in another output frame. A plot that has seen the
 * message, such as one in this page that it came from, does not take it
 * again. A value that is not a link message is ignored.
 */
export function deliverLink(message: unknown, group?: string): void {
  if (!isLinkMessage(message)) return;
  const name = group ?? (message as { group?: unknown }).group;
  if (!isGroup(name)) return;
  const r = registry();
  r.stamp = Math.max(r.stamp, message.stamp);
  deliver(r, name, { ...message, group: name } as LinkMessage);
}

/** A plot whose link options can be set, as every linked plot's handle. */
export interface LinkablePlot {
  setOptions(options: {
    linkGroup?: string | null;
    linkChannels?: LinkChannel[];
  }): void;
}

/** What {@link linkPlots} returns. */
export interface LinkedPlots {
  /** The name of the link group the plots share. */
  readonly group: string;
  /** Take the plots out of the group. */
  unlink(): void;
}

/**
 * Link plots on a page: a selection, hover or view made in one shows in the
 * others. It puts every plot in one new link group (or the one `group`
 * names) on `channels`: `["select", "hover"]` by default, and add `"view"`
 * for plots that show the same coordinates. The plot handles take part
 * when their component does: the embedding, spatial map, volcano,
 * heatmap and network.
 *
 * Plots match their marks by key: each plot's `linkKey` option. The
 * embedding, spatial map and volcano name a data column, and by default
 * take the `label` column, or the row number when there is none. The
 * heatmap takes its row labels, or with `linkKey: "column"` its column
 * labels. The network names a node column, and by default takes the node
 * id.
 *
 * ```ts
 * const umap = createEmbedding(a, { data: cells });
 * const tissue = createSpatial(b, { data: spots });
 * const link = linkPlots([umap, tissue]);
 * // later
 * link.unlink();
 * ```
 *
 * Plots made with a `linkGroup` option of the same name are linked the same
 * way, without this call.
 */
export function linkPlots(
  plots: readonly LinkablePlot[],
  options: { channels?: readonly LinkChannel[]; group?: string } = {},
): LinkedPlots {
  const channels = options.channels ?? DEFAULT_LINK_CHANNELS;
  const unknown = channels.filter((c) => !LINK_CHANNELS.includes(c));
  if (unknown.length || channels.length === 0) {
    throw new Error(
      `plotomics linkPlots: channels has to name one or more of select, hover and view; got ${JSON.stringify(channels)}.`,
    );
  }
  let group = options.group;
  if (group === undefined) {
    const r = registry();
    r.count += 1;
    group = `plotomics-link-${r.count}-${Math.random().toString(36).slice(2, 8)}`;
  } else if (!isGroup(group)) {
    throw new Error(
      "plotomics linkPlots: group has to be text that is not empty.",
    );
  }
  const name = group;
  for (const plot of plots) {
    plot.setOptions({ linkGroup: name, linkChannels: [...channels] });
  }
  return {
    group: name,
    unlink() {
      for (const plot of plots) plot.setOptions({ linkGroup: null });
    },
  };
}

/** The keys of a plot's marks, and the marks of each key. */
export interface LinkKeys {
  /** The key of row `row`, or null when it has none. */
  keyOf(row: number): string | null;
  /** The rows whose key is one of `keys`, in row order, each once. */
  rowsOf(keys: readonly string[]): number[];
}

/** Whether a key value is missing: null, undefined, NaN or empty text. */
function noKey(v: unknown): boolean {
  return v == null || v === "" || (typeof v === "number" && Number.isNaN(v));
}

/**
 * `rows`, rows below `n` in any order and maybe more than once, in row
 * order, each once. Many rows are marked in a byte per row and read back in
 * one pass, which takes linear time; a few are sorted.
 */
function inRowOrder(rows: number[], n: number): number[] {
  if (rows.length * 8 < n) {
    return [...new Set(rows)].sort((a, b) => a - b);
  }
  const mark = new Uint8Array(n);
  for (const row of rows) mark[row] = 1;
  const out: number[] = [];
  for (let row = 0; row < n; row += 1) if (mark[row]) out.push(row);
  return out;
}

/**
 * Keys for `n` rows: the values of `column` as text, where a missing value
 * (null, NaN or empty text) gives a row no key; or with no column, the row
 * number counted from 0, as text. The rows of each key are found once, on
 * the first call to `rowsOf`.
 */
export function linkKeys(
  column: ArrayLike<unknown> | null | undefined,
  n: number,
): LinkKeys {
  if (!column) {
    return {
      keyOf: (row) => (row >= 0 && row < n ? String(row) : null),
      rowsOf(keys) {
        const rows: number[] = [];
        for (const k of keys) {
          // Only the plain text of a row number names a row: "7", not
          // "07", "7.0" or " 7".
          const row = Number(k);
          if (
            Number.isInteger(row) &&
            row >= 0 &&
            row < n &&
            String(row) === k
          ) {
            rows.push(row);
          }
        }
        return inRowOrder(rows, n);
      },
    };
  }
  const len = Math.min(n, column.length);
  // The first row of each key, and the rows of a key that more rows share.
  let index: Map<string, number> | null = null;
  let shared: Map<string, number[]> | null = null;
  const build = () => {
    const first = new Map<string, number>();
    const more = new Map<string, number[]>();
    for (let row = 0; row < len; row += 1) {
      const v = column[row];
      if (noKey(v)) continue;
      const key = String(v);
      const had = first.get(key);
      if (had === undefined) first.set(key, row);
      else {
        const rows = more.get(key);
        if (rows) rows.push(row);
        else more.set(key, [had, row]);
      }
    }
    index = first;
    shared = more;
    return first;
  };
  return {
    keyOf(row) {
      if (!(row >= 0 && row < len)) return null;
      const v = column[row];
      return noKey(v) ? null : String(v);
    },
    rowsOf(keys) {
      const first = index ?? build();
      const more = shared as Map<string, number[]>;
      const rows: number[] = [];
      for (const k of keys) {
        const row = first.get(k);
        if (row === undefined) continue;
        const all = more.size ? more.get(k) : undefined;
        if (all) for (const r of all) rows.push(r);
        else rows.push(row);
      }
      return inRowOrder(rows, len);
    },
  };
}

/**
 * The drawn point of each data row: `points[row]` is the place of `row` in
 * `rows`, the rows in drawing order, or -1 for a row not drawn. For the `n`
 * rows of the data.
 */
export function pointIndex(rows: ArrayLike<number>, n: number): Int32Array {
  const points = new Int32Array(n).fill(-1);
  for (let k = 0; k < rows.length; k += 1) {
    const row = rows[k] as number;
    if (row >= 0 && row < n) points[row] = k;
  }
  return points;
}

/**
 * Run `fn` when the page is idle, or soon after where the browser cannot
 * say. Returns a function that cancels it.
 */
export function whenIdle(fn: () => void): () => void {
  const g = globalThis as {
    requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (g.requestIdleCallback && g.cancelIdleCallback) {
    const id = g.requestIdleCallback(fn, { timeout: 2000 });
    const cancel = g.cancelIdleCallback;
    return () => cancel(id);
  }
  const id = setTimeout(fn, 50);
  return () => clearTimeout(id);
}

// The data whose missing key column a plot has warned about.
const warnedKeys = new WeakSet<PlotomicsData>();

/**
 * The key column of a plot's data: the column `linkKey` names, else the
 * `label` column, or null for keys by row number. A `linkKey` that names no
 * column is said once per dataset in a console warning, and the plot then
 * links by row number.
 */
export function linkKeyColumn(
  data: PlotomicsData,
  linkKey: string | null | undefined,
  plot: string,
): ArrayLike<unknown> | null {
  if (typeof linkKey === "string" && linkKey) {
    const col = data.columns[linkKey];
    if (col) return col;
    if (!warnedKeys.has(data)) {
      warnedKeys.add(data);
      console.warn(
        `plotomics ${plot}: linkKey names the column "${linkKey}", which the data does not have; the plot links its marks by row number.`,
      );
    }
    return null;
  }
  return data.columns.label ?? null;
}

/** Whether two key lists hold the same keys, in any order. */
export function sameKeys(
  a: readonly string[] | null,
  b: readonly string[] | null,
): boolean {
  if (!a || !b) return a === b;
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((k) => set.has(k));
}

/**
 * Whether two views show the same range, to a ten-thousandth of their
 * span on each axis.
 */
export function sameView(a: LinkView | null, b: LinkView | null): boolean {
  if (!a || !b) return false;
  const close = (p: [number, number], q: [number, number]) => {
    const span = Math.max(Math.abs(p[1] - p[0]), Math.abs(q[1] - q[0]));
    const tol = 1e-4 * (span || 1);
    return Math.abs(p[0] - q[0]) <= tol && Math.abs(p[1] - q[1]) <= tol;
  };
  return close(a.x, b.x) && close(a.y, b.y);
}

/** How much the marks outside a linked selection keep of their opacity. */
export const LINK_FADE = 0.15;

/** A shape the link layer outlines: a circle or a rectangle, in px. */
export type LinkShape =
  | { x: number; y: number; r: number }
  | { x: number; y: number; width: number; height: number };

/**
 * An SVG layer over a plot for the hover a plot receives from its group.
 * It sits over the other layers, takes no pointer events, and is left out
 * of the exports, as the pointer is.
 */
export interface LinkLayer {
  readonly element: SVGSVGElement;
  /** Size the layer to the plot box. */
  size(width: number, height: number): void;
  /**
   * Outline `shapes` in `colour`, over a halo of `halo` so the outline
   * reads on any mark, and remove the shapes drawn before.
   */
  draw(shapes: readonly LinkShape[], colour: string, halo: string): void;
  remove(): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";

/** Make a {@link LinkLayer} in `box`, the plot box of a component. */
export function createLinkLayer(box: HTMLElement): LinkLayer {
  const element = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  element.style.cssText =
    "position:absolute;inset:0;pointer-events:none;overflow:visible;";
  element.setAttribute("data-plotomics-link", "hover");
  box.appendChild(element);
  return {
    element,
    size(width, height) {
      element.setAttribute("width", String(width));
      element.setAttribute("height", String(height));
    },
    draw(shapes, colour, halo) {
      while (element.firstChild) element.removeChild(element.firstChild);
      for (const [stroke, w] of [
        [halo, 4],
        [colour, 2],
      ] as const) {
        for (const s of shapes) {
          const node =
            "r" in s
              ? document.createElementNS(SVG_NS, "circle")
              : document.createElementNS(SVG_NS, "rect");
          if ("r" in s) {
            node.setAttribute("cx", String(s.x));
            node.setAttribute("cy", String(s.y));
            node.setAttribute("r", String(s.r));
          } else {
            node.setAttribute("x", String(s.x));
            node.setAttribute("y", String(s.y));
            node.setAttribute("width", String(s.width));
            node.setAttribute("height", String(s.height));
          }
          node.setAttribute("fill", "none");
          node.setAttribute("stroke", stroke);
          node.setAttribute("stroke-width", String(w));
          element.appendChild(node);
        }
      }
    },
    remove() {
      element.remove();
    },
  };
}
