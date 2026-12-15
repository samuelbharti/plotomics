/**
 * The stack as the R and Python bindings draw it: one widget whose data
 * holds the plots to stack, each as its own widget would draw it.
 *
 * Both bindings send the plots in `meta.plots`, top (or left) first, each
 * as a {@link StackChild}: the name of its component, and its data and
 * options as its own widget sends them. R sends the data as JSON; Python
 * sends the numeric columns of each plot packed in a buffer, with the
 * schema that describes it. A child named "stack" is a stack in the stack,
 * with its own plots in its `data.meta.plots`.
 */

import {
  type StackEntry,
  type StackInstance,
  type StackOptions,
  type StackablePlot,
  createStack,
} from "../core/stack.js";
import type { BufferSchema } from "../core/transport.js";
import type {
  PlotomicsData,
  PlotomicsFactory,
  PlotomicsInstance,
} from "../core/types.js";
import { decodeModelData } from "./decode-model.js";

/** A factory of any component, as a stack calls it. */
export type AnyPlotFactory = PlotomicsFactory<never, StackablePlot>;

/** One plot of a stack as a binding sends it. */
export interface StackChild {
  /** The component: "heatmap", "track", "stack" and so on. */
  name: string;
  /** Its data: text columns and metadata, or every column from R. */
  data?: {
    columns?: Record<string, unknown>;
    meta?: Record<string, unknown>;
  } | null;
  /** Its numeric columns, packed, from Python. */
  buffer?: DataView | ArrayBuffer | Uint8Array | null;
  /** The columns in `buffer`, from Python. */
  schema?: BufferSchema | null;
  /** Its options, as its own widget sends them. */
  options?: Record<string, unknown> | null;
}

/** The plots of a stack's data, as the bindings send them. */
export function stackChildren(data: PlotomicsData | undefined): StackChild[] {
  const plots = data?.meta?.plots;
  if (!Array.isArray(plots)) return [];
  return plots.filter(
    (p): p is StackChild =>
      !!p &&
      typeof p === "object" &&
      typeof (p as StackChild).name === "string",
  );
}

/** The data of a child, its packed columns decoded. */
export function childData(child: StackChild): PlotomicsData {
  return decodeModelData({
    buffer: child.buffer ?? null,
    schema: child.schema ?? null,
    data: child.data ?? null,
  });
}

/** What a stack widget's handle has: a stack's, made again on new data. */
export type StackHostInstance = PlotomicsInstance<Record<string, unknown>> &
  Pick<
    StackInstance,
    "plotArea" | "leafOrder" | "resetView" | "stackLegend" | "focusGroup"
  > & {
    /** The stack the widget draws. */
    readonly stack: StackInstance;
  };

/**
 * A factory of stack widgets: each plot in `meta.plots` of the data is
 * made by `entryOf`, which a binding gives. New data makes the stack
 * again; new options go to the stack as they are.
 */
export function stackHost(
  entryOf: (child: StackChild) => StackEntry,
): PlotomicsFactory<Record<string, unknown>, StackHostInstance> {
  return (el, initial) => {
    let data = initial.data;
    let options: Record<string, unknown> = { ...(initial.options ?? {}) };
    const build = () =>
      createStack(el, {
        ...(options as Partial<StackOptions>),
        plots: stackChildren(data).map(entryOf),
      });
    let stack = build();
    const host: StackHostInstance = {
      get stack() {
        return stack;
      },
      setData(next) {
        data = next;
        stack.destroy();
        stack = build();
      },
      setOptions(next) {
        options = { ...options, ...(next ?? {}) };
        stack.setOptions(next as Partial<StackOptions>);
      },
      resize(w, h) {
        stack.resize(w, h);
      },
      plotArea: () => stack.plotArea(),
      leafOrder: () => stack.leafOrder(),
      resetView: () => stack.resetView(),
      stackLegend: () => stack.stackLegend(),
      focusGroup: (key) => stack.focusGroup(key),
      exportSVG: () => stack.exportSVG?.() ?? null,
      exportPNG: (scale) => stack.exportPNG?.(scale) ?? Promise.resolve(null),
      destroy() {
        stack.destroy();
      },
    };
    return host;
  };
}

/**
 * A plot of a stack made in a box of its own inside the stack's cell, which
 * the stack places: a binding may set the position of the element it draws
 * in.
 */
export function inBox(
  cell: HTMLElement,
  make: (box: HTMLElement) => StackablePlot,
): StackablePlot {
  const box = document.createElement("div");
  box.style.cssText = "position:relative;width:100%;height:100%;";
  cell.appendChild(box);
  return make(box);
}

// ---------------------------------------------------------------------------
// R: each plot through its own htmlwidgets binding
// ---------------------------------------------------------------------------

/** The part of `window.plotomics` the R stack uses. */
interface UmdGlobal {
  components: Record<string, AnyPlotFactory>;
  htmlwidget(name: string): {
    factory(
      el: HTMLElement,
      width: number,
      height: number,
    ): { renderValue(x: unknown): void };
  };
}

/**
 * Draw `child` in `el` through the htmlwidgets binding of its component, as
 * R draws the widget alone, and give the plot it made. The binding reads
 * the data as R sends it, so the stack draws each plot as its own widget
 * does. The component's bundle has to be in the page: R adds it with the
 * stack.
 */
export function renderUmdChild(
  el: HTMLElement,
  child: StackChild,
): StackablePlot {
  const g = (window as unknown as { plotomics?: UmdGlobal }).plotomics;
  const factory = g?.components[child.name];
  if (!g || !factory) {
    throw new Error(`plotomics: component "${child.name}" not registered`);
  }
  let made: StackablePlot | null = null;
  // The binding calls the factory once; keep the plot it makes.
  g.components[child.name] = (box, initial) => {
    made = factory(box, initial);
    return made;
  };
  try {
    g.htmlwidget(child.name)
      .factory(el, 0, 0)
      .renderValue({
        data: child.data ?? { columns: {} },
        options: child.options ?? {},
      });
  } finally {
    g.components[child.name] = factory;
  }
  if (!made) {
    throw new Error(`plotomics: the "${child.name}" plot was not drawn`);
  }
  return made;
}

/** The stack factory R draws: each plot through its own binding. */
export const createUmdStack = stackHost(
  (child) => (cell) => inBox(cell, (box) => renderUmdChild(box, child)),
);

// ---------------------------------------------------------------------------
// Python: each plot from a factory in the bundle
// ---------------------------------------------------------------------------

/**
 * The stack factory Python draws: each plot made by the factory of its
 * component in `factories`, from its packed columns. A child named "stack"
 * is a stack in the stack. A component not in `factories` stops with an
 * error that names it.
 */
export function anywidgetStack(
  factories: Record<string, AnyPlotFactory>,
): PlotomicsFactory<Record<string, unknown>, StackHostInstance> {
  const entryOf = (child: StackChild): StackEntry => {
    const options = child.options ?? {};
    if (child.name === "stack") {
      return (cell) => self(cell, { data: childData(child), options });
    }
    const factory = factories[child.name];
    if (!factory) {
      throw new Error(`plotomics: a stack cannot hold a "${child.name}" plot`);
    }
    return (cell) =>
      factory(cell, { data: childData(child), options: options as never });
  };
  const self = stackHost(entryOf);
  return self;
}
