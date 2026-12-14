import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type LinkMessage,
  type LinkPort,
  createLinkPort,
  deliverLink,
  isLinkMessage,
  linkChannels,
  linkKeyColumn,
  linkKeys,
  linkPlots,
  sameKeys,
  sameView,
} from "../src/core/link.js";
import { insidePolygon } from "../src/components/spatial.js";
import { pointIndex } from "../src/core/link.js";
import { linkRelay } from "../src/lib/anywidget.js";

// The link registry: groups of plots on one page that share a selection,
// a hover and a view.

let ports: LinkPort[] = [];
afterEach(() => {
  for (const p of ports) p.leave();
  ports = [];
  vi.restoreAllMocks();
});

let groups = 0;
/** A group name no other test uses. */
const fresh = () => {
  groups += 1;
  return `test-group-${groups}`;
};

/** A port that records what it receives. */
function plot(
  group: string | null,
  channels?: ("select" | "hover" | "view")[],
) {
  const got: LinkMessage[] = [];
  const sent: LinkMessage[] = [];
  const port = createLinkPort({
    receive: (m) => got.push(m),
    sent: (m) => sent.push(m),
  });
  port.join(group, channels);
  ports.push(port);
  return { port, got, sent };
}

describe("link groups", () => {
  it("hands a selection to the other plots of the group, not back to its sender", () => {
    const g = fresh();
    const a = plot(g);
    const b = plot(g);
    const c = plot(g);
    a.port.send({ channel: "select", keys: ["c1", "c2"] });
    expect(a.got).toEqual([]);
    expect(b.got.map((m) => m.channel === "select" && m.keys)).toEqual([
      ["c1", "c2"],
    ]);
    expect(c.got).toHaveLength(1);
    expect(a.sent).toHaveLength(1);
    expect(a.sent[0]?.group).toBe(g);
  });

  it("keeps each group to its own plots", () => {
    const a = plot(fresh());
    const b = plot(fresh());
    a.port.send({ channel: "hover", key: "TP53" });
    expect(b.got).toEqual([]);
  });

  it("sends and takes only the channels a plot takes part in", () => {
    const g = fresh();
    const a = plot(g, ["select"]);
    const b = plot(g, ["select", "hover"]);
    // a takes no part in hover, so it sends none.
    expect(a.port.send({ channel: "hover", key: "x" })).toBeNull();
    b.port.send({ channel: "hover", key: "x" });
    expect(a.got).toEqual([]);
    b.port.send({ channel: "view", view: { x: [0, 1], y: [0, 1] } });
    expect(a.got).toEqual([]);
    expect(a.port.has("select")).toBe(true);
    expect(a.port.has("hover")).toBe(false);
  });

  it("sends nothing outside a group", () => {
    const a = plot(null);
    expect(a.port.send({ channel: "select", keys: ["k"] })).toBeNull();
    expect(a.sent).toEqual([]);
    expect(a.port.has("select")).toBe(false);
  });

  it("does not hear a plot that echoes what it takes", () => {
    const g = fresh();
    const a = plot(g);
    let echoed: LinkMessage | null | undefined;
    const b = createLinkPort({
      receive: (m) => {
        // A plot that sent on what it received would start a loop.
        if (m.channel === "select") {
          echoed = b.send({ channel: "select", keys: m.keys });
        }
      },
    });
    b.join(g);
    ports.push(b);
    a.port.send({ channel: "select", keys: ["k1"] });
    expect(echoed).toBeNull();
    expect(a.got).toEqual([]);
  });

  it("ignores a message older than the last one seen on its channel", () => {
    const g = fresh();
    const a = plot(g);
    const b = plot(g);
    const first = a.port.send({ channel: "hover", key: "one" });
    const second = a.port.send({ channel: "hover", key: "two" });
    expect(b.got).toHaveLength(2);
    // The same messages again, as the kernel passes them on later, and in
    // the wrong order.
    deliverLink(second, g);
    deliverLink(first, g);
    expect(b.got).toHaveLength(2);
    // Its own messages do not come back to the sender either.
    expect(a.got).toEqual([]);
  });

  it("gives a plot that joins later the selection of the group", () => {
    const g = fresh();
    const a = plot(g);
    a.port.send({ channel: "select", keys: ["k1"] });
    const late = plot(g);
    expect(late.got.map((m) => m.channel)).toEqual(["select"]);
    // A cleared selection is not given.
    a.port.send({ channel: "select", keys: [] });
    const later = plot(g);
    expect(later.got).toEqual([]);
  });

  it("stops handing messages to a plot that left", () => {
    const g = fresh();
    const a = plot(g);
    const b = plot(g);
    b.port.leave();
    a.port.send({ channel: "select", keys: ["k"] });
    expect(b.got).toEqual([]);
    expect(b.port.group).toBeNull();
  });

  it("clears the hover a plot showed when it leaves its group", () => {
    const g = fresh();
    const a = plot(g);
    const b = plot(g);
    a.port.send({ channel: "hover", key: "k" });
    b.port.join(null);
    const last = b.got[b.got.length - 1];
    expect(last?.channel === "hover" && last.key).toBeNull();
  });

  it("moves a plot from one group to another", () => {
    const g1 = fresh();
    const g2 = fresh();
    const a = plot(g1);
    const b = plot(g2);
    const c = plot(g1);
    c.port.join(g2);
    a.port.send({ channel: "select", keys: ["x"] });
    expect(c.got).toEqual([]);
    b.port.send({ channel: "select", keys: ["y"] });
    expect(c.got).toHaveLength(1);
  });

  it("gives stamps that grow while the clock stands still", () => {
    vi.spyOn(Date, "now").mockReturnValue(1000);
    const g = fresh();
    const a = plot(g);
    const b = plot(g);
    a.port.send({ channel: "hover", key: "one" });
    a.port.send({ channel: "hover", key: "two" });
    expect(b.got.map((m) => m.channel === "hover" && m.key)).toEqual([
      "one",
      "two",
    ]);
  });

  it("stamps a message sent after one from another frame as later", () => {
    const g = fresh();
    const a = plot(g);
    const b = plot(g);
    // A message from a plot in another frame, whose clock ran ahead.
    deliverLink(
      {
        channel: "select",
        keys: ["far"],
        group: g,
        source: "elsewhere",
        stamp: Date.now() + 60_000,
      },
      g,
    );
    expect(a.got).toHaveLength(1);
    a.port.send({ channel: "select", keys: ["near"] });
    expect(b.got.map((m) => m.channel === "select" && m.keys)).toEqual([
      ["far"],
      ["near"],
    ]);
  });

  it("finds the plots of another copy of the module", async () => {
    const g = fresh();
    const a = plot(g);
    // Each R and Python widget loads a bundle of its own, with its own copy
    // of this module; the registry is shared through the page.
    vi.resetModules();
    const copy = await import("../src/core/link.js");
    const got: LinkMessage[] = [];
    const b = copy.createLinkPort({ receive: (m) => got.push(m) });
    b.join(g);
    a.port.send({ channel: "select", keys: ["k"] });
    expect(got).toHaveLength(1);
    b.leave();
  });

  it("ignores a value from outside that is no link message", () => {
    const g = fresh();
    const a = plot(g);
    deliverLink({ channel: "select", keys: [1, 2], source: "x", stamp: 5 }, g);
    deliverLink({ channel: "zoom", source: "x", stamp: 5 }, g);
    deliverLink(null, g);
    expect(a.got).toEqual([]);
  });
});

describe("linkPlots", () => {
  function fakePlot() {
    const calls: Record<string, unknown>[] = [];
    return { calls, setOptions: (o: Record<string, unknown>) => calls.push(o) };
  }

  it("puts every plot in one new group, and takes them out again", () => {
    const a = fakePlot();
    const b = fakePlot();
    const link = linkPlots([a, b], { channels: ["select", "view"] });
    expect(link.group).toMatch(/^plotomics-link-/);
    for (const p of [a, b]) {
      expect(p.calls[0]).toEqual({
        linkGroup: link.group,
        linkChannels: ["select", "view"],
      });
    }
    link.unlink();
    expect(a.calls[1]).toEqual({ linkGroup: null });
    expect(linkPlots([fakePlot()]).group).not.toBe(link.group);
  });

  it("takes select and hover by default, and a group name when given", () => {
    const a = fakePlot();
    const link = linkPlots([a], { group: "cells" });
    expect(link.group).toBe("cells");
    expect(a.calls[0]).toEqual({
      linkGroup: "cells",
      linkChannels: ["select", "hover"],
    });
  });

  it("refuses unknown channels and an empty group", () => {
    expect(() =>
      linkPlots([fakePlot()], { channels: ["zoom" as "view"] }),
    ).toThrow(/channels has to name/);
    expect(() => linkPlots([fakePlot()], { channels: [] })).toThrow(
      /channels has to name/,
    );
    expect(() => linkPlots([fakePlot()], { group: "" })).toThrow(/group/);
  });
});

describe("link keys", () => {
  it("reads keys from a column, leaving out missing ones", () => {
    const keys = linkKeys(["a", null, "b", "a", "", Number.NaN], 6);
    expect(keys.keyOf(0)).toBe("a");
    expect(keys.keyOf(1)).toBeNull();
    expect(keys.keyOf(4)).toBeNull();
    expect(keys.keyOf(5)).toBeNull();
    expect(keys.keyOf(9)).toBeNull();
    // A key that names several rows gives them all, in row order.
    expect(keys.rowsOf(["b", "a", "missing"])).toEqual([0, 2, 3]);
  });

  it("matches numbers by their text", () => {
    const keys = linkKeys([10, 20, 30], 3);
    expect(keys.keyOf(1)).toBe("20");
    expect(keys.rowsOf(["30"])).toEqual([2]);
  });

  it("takes the row number counted from 0 without a column", () => {
    const keys = linkKeys(null, 4);
    expect(keys.keyOf(2)).toBe("2");
    expect(keys.keyOf(4)).toBeNull();
    expect(keys.rowsOf(["3", "0", "4", "01", "-1", "x"])).toEqual([0, 3]);
  });

  it("takes the column linkKey names, else the label column", () => {
    const data = { columns: { label: ["g1", "g2"], id: ["a", "b"] } };
    expect(linkKeyColumn(data, "id", "volcano")).toEqual(["a", "b"]);
    expect(linkKeyColumn(data, null, "volcano")).toEqual(["g1", "g2"]);
    expect(linkKeyColumn({ columns: {} }, null, "volcano")).toBeNull();
  });

  it("warns once when linkKey names a column the data lacks", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const data = { columns: { label: ["g1"] } };
    expect(linkKeyColumn(data, "barcode", "embedding")).toBeNull();
    expect(linkKeyColumn(data, "barcode", "embedding")).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toMatch(/"barcode"/);
  });
});

describe("link helpers", () => {
  it("reads the channels it knows, in order", () => {
    expect(linkChannels(["view", "select", "zoom", "select"])).toEqual([
      "select",
      "view",
    ]);
    expect(linkChannels(undefined)).toEqual(["select", "hover"]);
  });

  it("checks the shape of a message read from JSON", () => {
    const base = { group: "g", source: "s", stamp: 1 };
    expect(isLinkMessage({ ...base, channel: "select", keys: ["a"] })).toBe(
      true,
    );
    expect(isLinkMessage({ ...base, channel: "hover", key: null })).toBe(true);
    expect(
      isLinkMessage({
        ...base,
        channel: "view",
        view: { x: [0, 1], y: [2, 3] },
      }),
    ).toBe(true);
    expect(
      isLinkMessage({ ...base, channel: "view", view: { x: [0], y: [2, 3] } }),
    ).toBe(false);
    expect(
      isLinkMessage({ ...base, stamp: "1", channel: "hover", key: null }),
    ).toBe(false);
    expect(isLinkMessage({ ...base, channel: "hover", key: 3 })).toBe(false);
  });

  it("compares keys as sets and views to a fine tolerance", () => {
    expect(sameKeys(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameKeys(["a"], ["b"])).toBe(false);
    expect(sameKeys(null, null)).toBe(true);
    expect(sameKeys(null, [])).toBe(false);
    const v = { x: [0, 10] as [number, number], y: [5, 6] as [number, number] };
    expect(sameView(v, { x: [0, 10.0001], y: [5, 6] })).toBe(true);
    expect(sameView(v, { x: [0, 10.1], y: [5, 6] })).toBe(false);
    expect(sameView(v, null)).toBe(false);
  });
});

describe("insidePolygon", () => {
  const square: [number, number][] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  it("tells points inside a lasso from points outside", () => {
    expect(insidePolygon(5, 5, square)).toBe(true);
    expect(insidePolygon(11, 5, square)).toBe(false);
    expect(insidePolygon(5, -1, square)).toBe(false);
  });
  it("leaves out the notch of a lasso that is not convex", () => {
    const notched: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [5, 4],
      [0, 10],
    ];
    expect(insidePolygon(5, 8, notched)).toBe(false);
    expect(insidePolygon(5, 2, notched)).toBe(true);
  });
  it("holds nothing with fewer than three corners", () => {
    expect(insidePolygon(0, 0, [[0, 0]])).toBe(false);
    expect(
      insidePolygon(1, 1, [
        [0, 0],
        [2, 2],
      ]),
    ).toBe(false);
  });
});

describe("linkRelay", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A model that keeps each value set on `_link_out`. */
  function model() {
    const out: LinkMessage[] = [];
    const saves = { count: 0 };
    return {
      out,
      saves,
      model: {
        get: () => null,
        set: (key: string, value: unknown) => {
          if (key === "_link_out") out.push(value as LinkMessage);
        },
        save_changes: () => {
          saves.count += 1;
        },
        on() {},
        off() {},
      },
    };
  }
  const message = (event: object, stamp: number) =>
    ({ ...event, group: "g", source: "p", stamp }) as LinkMessage;

  it("sends a selection at once", () => {
    vi.useFakeTimers();
    const m = model();
    const relay = linkRelay(m.model);
    relay.send(message({ channel: "select", keys: ["a"] }, 1));
    expect(m.out.map((x) => x.stamp)).toEqual([1]);
    expect(m.saves.count).toBe(1);
  });

  it("sends only the latest hover and view of a burst", () => {
    vi.useFakeTimers();
    const m = model();
    const relay = linkRelay(m.model);
    relay.send(message({ channel: "hover", key: "a" }, 1));
    relay.send(message({ channel: "view", view: { x: [0, 1], y: [0, 1] } }, 2));
    relay.send(message({ channel: "hover", key: "b" }, 3));
    expect(m.out).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(m.out.map((x) => x.stamp).sort()).toEqual([2, 3]);
    // The next burst goes too.
    relay.send(message({ channel: "hover", key: null }, 4));
    vi.advanceTimersByTime(100);
    expect(m.out.map((x) => x.stamp)).toContain(4);
  });

  it("drops what waits when it stops", () => {
    vi.useFakeTimers();
    const m = model();
    const relay = linkRelay(m.model);
    relay.send(message({ channel: "hover", key: "a" }, 1));
    relay.stop();
    vi.advanceTimersByTime(100);
    expect(m.out).toEqual([]);
  });
});

describe("linkKeys with many keys", () => {
  it("finds the rows of many keys in row order, each once", () => {
    // Each key names two rows, i and i + 500.
    const column = Array.from({ length: 1000 }, (_, i) => `k${i % 500}`);
    const keys = Array.from({ length: 400 }, (_, i) => `k${399 - i}`);
    const rows = linkKeys(column, 1000).rowsOf([...keys, "k0", "none"]);
    const half = Array.from({ length: 400 }, (_, i) => i);
    expect(rows).toEqual([...half, ...half.map((i) => i + 500)]);
  });

  it("finds many rows by their numbers, and only by plain numbers", () => {
    const keys = Array.from({ length: 50 }, (_, i) => String(99 - 2 * i));
    const rows = linkKeys(null, 100).rowsOf([
      ...keys,
      "07",
      "1e1",
      "-1",
      "100",
    ]);
    expect(rows).toEqual(Array.from({ length: 50 }, (_, i) => 2 * i + 1));
  });
});

describe("pointIndex", () => {
  it("gives the drawn point of each row, and -1 for a row not drawn", () => {
    expect(Array.from(pointIndex([3, 0, 2], 5))).toEqual([1, -1, 2, 0, -1]);
  });
});
