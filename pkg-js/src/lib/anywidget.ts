import {
  type LinkMessage,
  type PlotomicsFactory,
  autoResize,
  deliverLink,
  downloadBlob,
} from "../core/index.js";
import { linkPage } from "../core/link.js";
import { decodeModelData } from "./decode-model.js";
import { dropsOptionKeys } from "./rerender.js";

/**
 * Wrap a headless component {@link PlotomicsFactory} in the object anywidget
 * expects (`{ render }`). The entry of every Python component is one line:
 * `export default makeAnywidget(createX);`
 *
 * Traits (the Python side uses the same names):
 *   - `data`    Dict  : { columns?: {strCol: string[]}, meta?: {...} }
 *   - `buffer`  Bytes : packed numeric columns (optional, fast path)
 *   - `schema`  Dict  : BufferSchema describing `buffer` (optional)
 *   - `options` Dict  : component options
 *   - `_height` Int   : initial height hint in CSS px
 *   - `_link_out`, `_link_in` : link messages to and from the kernel, which
 *     Python's `link_plots()` passes between the widgets of a link group
 *   - `_link_pages` List : the pages the widget is shown in
 */
export function makeAnywidget<O>(factory: PlotomicsFactory<O>) {
  return {
    render({ model, el }: { model: AnyModel; el: HTMLElement }) {
      const host = document.createElement("div");
      const height = (model.get("_height") as number) || 480;
      host.style.cssText = `position:relative;width:100%;height:${height}px;`;
      el.appendChild(host);

      const readData = () =>
        decodeModelData({
          buffer: model.get("buffer") as DataView | null,
          schema: model.get("schema") as never,
          data: model.get("data") as never,
        });

      // JS -> Python: report the current lasso selection into the `selected`
      // trait. Merged into options; components without onSelect ignore the key.
      const onSelect = (indices: number[]) => {
        model.set("selected", indices);
        model.save_changes();
      };
      // JS -> Python: each link message the plot sends, for Python's
      // link_plots() to pass on to the other widgets of the group, which
      // may sit in other output frames. Python -> JS: a message from
      // another widget goes to the plots of the group in this page; a plot
      // that has seen it already does not take it again. `_link_pages`
      // names the pages the widget is shown in, so the kernel passes a
      // message on only to widgets shown in a page that has not had it.
      const page = linkPage();
      const pages = model.get("_link_pages");
      if (Array.isArray(pages) && !pages.includes(page)) {
        model.set("_link_pages", [...pages, page]);
        model.save_changes();
      }
      const relay = linkRelay(model);
      const onLink = (message: LinkMessage) => relay.send(message);
      const onLinkIn = () => {
        const group = (model.get("options") as { linkGroup?: unknown } | null)
          ?.linkGroup;
        if (typeof group === "string" && group) {
          deliverLink(model.get("_link_in"), group);
        }
      };
      model.on("change:_link_in", onLinkIn);
      const readOptions = () =>
        ({
          ...((model.get("options") as Partial<O>) ?? {}),
          onSelect,
          onLink,
        }) as Partial<O>;

      let inst = factory(host, { data: readData(), options: readOptions() });
      let lastOptions: unknown = model.get("options");

      // `buffer` and `schema` describe one dataset together, and `data`
      // carries its text columns. Python can send them in one message or
      // one at a time, so a change to any of the three draws the data
      // again: once per message, after all of its changes have landed, and
      // again when a schema arrives after its buffer.
      let pending = false;
      let closed = false;
      const onData = () => {
        if (pending) return;
        pending = true;
        queueMicrotask(() => {
          pending = false;
          if (!closed) inst.setData(readData());
        });
      };
      const onOptions = () => {
        const sent = model.get("options");
        // A key removed from the Python `options` dict would keep its old
        // value under a merge, so build the component again instead.
        if (dropsOptionKeys(lastOptions, sent)) {
          inst.destroy();
          inst = factory(host, { data: readData(), options: readOptions() });
          // The new instance starts with nothing selected; say so in Python:
          // [] after a lasso selection, None after a clicked node.
          const selected = model.get("selected");
          if (
            Array.isArray(selected) ? selected.length > 0 : selected != null
          ) {
            model.set("selected", Array.isArray(selected) ? [] : null);
            model.save_changes();
          }
        } else {
          inst.setOptions(readOptions());
        }
        lastOptions = sent;
      };
      model.on("change:data", onData);
      model.on("change:buffer", onData);
      model.on("change:schema", onData);
      model.on("change:options", onOptions);

      // Python to JS: `widget.export("svg"|"png")` posts a custom message; the
      // widget renders the current view and starts a browser download, with the
      // export methods of the PlotomicsInstance. Nothing returns to Python: the
      // figure is made in the browser.
      const onMsg = (msg: unknown) => {
        const m = msg as { plotomics?: string; format?: string } | null;
        if (!m || m.plotomics !== "export") return;
        // One model can drive several views (e.g. the widget shown in two
        // notebook cells) and the custom message reaches every view. A shared
        // per-tick lock keeps exactly one view from firing N duplicate
        // downloads; the microtask clears it after this synchronous dispatch.
        const lock = model as unknown as { __plotomicsExporting?: boolean };
        if (lock.__plotomicsExporting) return;
        lock.__plotomicsExporting = true;
        queueMicrotask(() => {
          lock.__plotomicsExporting = false;
        });
        if (m.format === "svg") {
          const svg = inst.exportSVG?.();
          if (svg)
            downloadBlob(
              new Blob([svg], { type: "image/svg+xml" }),
              "plotomics.svg",
            );
          else
            console.warn(
              "plotomics: this component does not support SVG export",
            );
        } else {
          const png = inst.exportPNG?.(2);
          if (png)
            png
              .then((blob) => blob && downloadBlob(blob, "plotomics.png"))
              .catch(() => {});
          else
            console.warn(
              "plotomics: this component does not support PNG export",
            );
        }
      };
      model.on("msg:custom", onMsg);

      // `inst` changes when the component is built again, so resize
      // whichever instance is current.
      const stopResize = autoResize(host, {
        resize: (w, h) => inst.resize(w, h),
      });

      // anywidget calls the returned function on teardown / re-render.
      return () => {
        closed = true;
        stopResize();
        model.off("change:data", onData);
        model.off("change:buffer", onData);
        model.off("change:schema", onData);
        model.off("change:options", onOptions);
        model.off("msg:custom", onMsg);
        model.off("change:_link_in", onLinkIn);
        relay.stop();
        inst.destroy();
      };
    },
  };
}

/** How long hovers and views wait to go to the kernel, in ms. */
const RELAY_MS = 40;

/**
 * Pass link messages to the kernel through the `_link_out` trait, each with
 * the name of the page it comes from. A selection goes at once. Hovers and
 * views come at the rate of the pointer, so each waits up to
 * {@link RELAY_MS} ms and only the latest of each goes.
 */
export function linkRelay(model: AnyModel): {
  send(message: LinkMessage): void;
  stop(): void;
} {
  const waiting = new Map<string, LinkMessage>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const page = linkPage();
  const out = (message: LinkMessage) => {
    model.set("_link_out", { ...message, page });
    model.save_changes();
  };
  return {
    send(message) {
      if (message.channel === "select") {
        out(message);
        return;
      }
      waiting.set(message.channel, message);
      if (timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        for (const m of waiting.values()) out(m);
        waiting.clear();
      }, RELAY_MS);
    },
    stop() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      waiting.clear();
    },
  };
}

/** The small part of the anywidget/Backbone model that this code uses. */
export interface AnyModel {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
  save_changes(): void;
  on(event: string, cb: (...args: unknown[]) => void): void;
  off(event: string, cb: (...args: unknown[]) => void): void;
}
