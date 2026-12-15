# Architecture

## Goals

1. A component's logic lives once, in TypeScript. R and Python are thin
   wrappers, not reimplementations.
2. Large datasets stay smooth to interact with: rendering runs on the GPU or a
   canvas, data from Python travels as a binary buffer, and typed arrays run
   end to end.
3. Figures are ready for publication: axes, labels and legends are vector
   overlays, and plots export to SVG and PNG, not only as screenshots.
4. Components can be built in parallel, because adding one touches almost only
   new files.

## Layers

```
                    ┌───────────────────────────┐
   R (htmlwidgets)  │  window.plotomics.htmlwidget  │  JSON + base64 columns
                    └─────────────┬─────────────-┘
                                  │  registerComponent()
      ┌───────────────────────────▼───────────────────────────┐
      │        plotomics  (headless factories)         │
      │   create<Name>(el, {data, options}) -> PlotomicsInstance   │
      └───────────────────────────▲───────────────────────────┘
                                  │  makeAnywidget()
                    ┌─────────────┴─────────────┐
 Python (anywidget) │   export default {render} │  binary buffer + schema
                    └───────────────────────────┘
                                  │
                    ┌─────────────▼─────────────┐
                    │        plotomics/core        │
                    │ contract · theme · color · │
                    │ transport · dom · export   │
                    └───────────────────────────┘
```

## The interface (`plotomics/core`)

```ts
type PlotomicsData = {
  columns: Record<string, ArrayLike<number> | string[]>;
  meta?: Record<string, unknown>;
};

interface PlotomicsInstance<O> {
  setData(d: PlotomicsData): void;
  setOptions(o: Partial<O>): void;
  resize(w: number, h: number): void;
  exportSVG?(): string | null;
  exportPNG?(scale?: number): Promise<Blob | null>;
  destroy(): void;
}
```

A factory is `(el, {data, options}) => PlotomicsInstance`. Nothing in a
component refers to a widget host, so the same code runs in a Jupyter cell, a
Shiny app, an RStudio viewer or a plain web page.

## Option parity, and the one exception

Option keys are camelCase and the same in the JS options object, the R
`options` list and the Python `options` dict. The arguments that users type are
snake_case in both wrappers (`fc_threshold` becomes `fcThreshold`). Every JS
option can be set from R and Python.

The exception is `onSelect`, which is a JS callback and cannot cross the wire.
Each host supplies it instead:

- **R.** `registerComponent()` wraps every widget in `withShinySelection()`
  (`pkg-js/src/lib/umd.ts`). Under `HTMLWidgets.shinyMode` it
  injects an `onSelect` that pushes the selected row indices to
  `input$<outputId>_selected` with `priority: "event"`. Outside Shiny it is a
  no-op, and components without a selection ignore the extra key. A lasso in
  `embeddingOutput("umap")` therefore arrives as `input$umap_selected`, a
  0-based integer vector. The payload is whatever the component reports: the
  scatter components send row indices, and `network` sends the clicked node's
  id as a character scalar.
- **Python.** Selection is a synced anywidget trait: read `w.selected` (a list
  of 0-based indices) or watch it with `w.observe(fn, names="selected")`.

## Data transport

| Path | Numeric columns | String columns / metadata |
|---|---|---|
| Python → JS | binary buffer + `schema` (`decodeColumns` → typed arrays, zero-copy) | `data.columns` / `data.meta` (JSON) |
| R → JS | vectors of 1,000 values or more: base64 `buffer` + `schema` (`decodeHtmlwidgetData` → typed arrays); shorter ones as JSON arrays | `data.columns` / `data.meta` (JSON); a text column with many repeats as numbered levels in the buffer |

Both paths end in the same `PlotomicsData`. The binary path exists because a
million floats as JSON is ~20 MB of text to parse, while a `Float32Array`
buffer holds them in 4 MB, delivered as a `DataView`. htmlwidgets sends one
JSON document, so R writes its bytes as base64 text in it, a third larger than
the bytes and about a quarter of the size of JSON numbers; see
`bv_binary_payload()` in `pkg-r/R/utils.R` for which vectors go as binary and
at which precision. See
`pkg-js/src/core/transport.ts` and
`pkg-py/src/plotomics/_base.py::pack_columns`.

## Build & sync

`pkg-js/build.mjs` (esbuild) globs `src/entries/{anywidget,umd}/*.ts`
and emits one self-contained bundle per component per target. `scripts/sync-assets.mjs`
copies them into `pkg-r/inst/htmlwidgets/lib/plotomics/` and
`pkg-py/src/plotomics/static/`. These synced folders are tracked in git, and
`pnpm dist` regenerates them (CI does too). Each R widget's dependency sets
`all_files: false`, so a page or a saved widget gets only the bundle that
widget loads, not the whole folder.

## Rendering strategy per component

The data layer always draws on the GPU or a canvas. SVG is kept for the
overlay, which has few elements (axes, guides, labels, legends). This split
keeps interaction smooth on large data, and the figures keep crisp vector
output. By component:

| Component | Data layer | External engine |
|---|---|---|
| volcano, embedding | WebGL point sprites | `regl-scatterplot`, `d3-scale`, `d3-array` |
| heatmap | WebGL: the matrix is a float texture sampled in a shader | `regl` |
| hic | WebGL plus a level-of-detail pyramid, no tile server | `regl` |
| network | WebGL graph rendering | `sigma` v3, `graphology`, `graphology-layout-forceatlas2` |
| igv | streams and tiles internally | `igv.js` |
| clustermap | canvas 2-D `ImageData`, one pixel per cell, then scaled | none: its own nearest-neighbour chain clustering |
| treemap | canvas 2-D | `d3-hierarchy` for the squarified layout |
| genome | canvas 2-D; past one mark per pixel, the bars of a pixel column draw as one and segments on the same pixels draw once. A matrix of one row per sample draws as an `ImageData` of one pixel per row and column, each pixel the value farthest from 0 of the segments on it. Points draw with WebGL, each genome position split in two float32 parts so a point stays on its base pair at 10 kb | `regl` for points |
| karyotype | canvas 2-D; the ticks of one pixel in one colour draw once | none |
| oncoplot, lollipop, km, profile, fishplot, upset, violin, dotplot, spatial | canvas 2-D | none |

Two things in that table surprise people.

First, not every large figure needs WebGL. The last row is the omics gallery.
These figures are bounded in one dimension (a gene panel, a set count, 96
contexts, a protein length) and only grow in the other, so a plain 2-D canvas
is the right tool: it draws a 60 by 1,200 oncoplot, 72,000 cells, without ever
creating a GPU context. What counts is that nothing is per-datum DOM, whether
or not a shader does the drawing.

Second, `clustermap` draws on a canvas, without WebGL. It writes one pixel per
cell into an `ImageData` at the matrix's native size and lets the browser scale
that up, a cheap way to get a correct large heatmap without a shader.
`heatmap` does use `regl` and a float texture. The two look alike but are built
differently, so do not assume one from the other.

The per-spot cost in the last row is real, though, and it bounds `spatial`: one
canvas arc per spot suits Visium-scale slides of a few thousand spots. It is
not the path for Xenium-scale single cells. Those go through `embedding`, which
is built on `regl-scatterplot`, at the cost of the image underlay.
