# plotomics

<!-- badges: start -->
[![Lifecycle: stable](https://img.shields.io/badge/lifecycle-stable-brightgreen.svg)](https://lifecycle.r-lib.org/articles/stages.html#stable)
[![npm](https://img.shields.io/npm/v/plotomics)](https://www.npmjs.com/package/plotomics)
[![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.21926306-1682D4)](https://doi.org/10.5281/zenodo.21926306)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/samuelbharti/plotomics/blob/main/LICENSE)
<!-- badges: end -->

<img src="https://raw.githubusercontent.com/samuelbharti/plotomics/main/assets/logo.png" align="right" width="140" alt="" />

plotomics is a set of headless, framework-agnostic components for
bioinformatics figures. Each component is a factory:
`createX(element, { data, options })` returns an instance with `setData` /
`setOptions` / `resize` / `destroy` (and `exportSVG` / `exportPNG` where
supported). The R (htmlwidgets) and Python (anywidget) wrappers call the same
factories, so a figure looks and behaves the same in all three languages.

## Install

```sh
npm install plotomics
```

The package has the same name on every registry: `npm install plotomics`,
`pip install plotomics`, `install.packages("plotomics")`.

## Subpath imports

Import each component from its own subpath. The bundle then holds that
component and its engine, and the build needs only the peers of that
component (see [Optional engine peer dependencies](#optional-engine-peer-dependencies)):

```js
import { createEmbedding } from "plotomics/embedding";

// 3,000 cells in three clusters.
const centres = { "T cell": [0, 0], "B cell": [4, 1], NK: [2, 4] };
const x = [];
const y = [];
const color = [];
for (const [type, [cx, cy]] of Object.entries(centres)) {
  for (let i = 0; i < 1000; i += 1) {
    x.push(cx + Math.random() + Math.random() - 1);
    y.push(cy + Math.random() + Math.random() - 1);
    color.push(type);
  }
}

// An element on the page, such as <div id="plot"></div>.
const el = document.getElementById("plot");
const inst = createEmbedding(el, {
  data: { columns: { x, y, color } },
  options: {
    pointSize: 4,
    mouseMode: "lasso",
    onSelect: (idx) => console.log(`${idx.length} cells selected`),
  },
});
```

The barrel import (`import { createVolcano } from "plotomics"`) loads every
component, so the bundler has to resolve all four optional peers, including
those of components you never use. The package sets `"sideEffects": false`,
which lets a bundler drop the unused code, but only after it has resolved
those imports. Without the peers the build stops: esbuild cannot resolve
`igv/dist/igv.esm.js`, `graphology`, `graphology-layout-forceatlas2`, `sigma`
and `sigma/rendering`, and Vite reports exports missing from them. Use the
barrel only when all the peers are installed.

## Browser and bundler

The components draw into the page, so they need a browser (or another DOM),
and the package ships ES modules for a bundler such as Vite or esbuild. Five
entries cannot be imported in plain Node, so a server-side render cannot
import them either:

| Import | Fails in plain Node through |
| --- | --- |
| `plotomics/volcano`, `plotomics/embedding` | `regl-scatterplot` |
| `plotomics/igv` | `igv` |
| `plotomics/network` | `sigma` |
| `plotomics` (the barrel) | all of the above |

In an app that renders on the server, import these components only in code
that runs in the browser, for example with `await import("plotomics/volcano")`
inside an effect.

## Sizing

A plot fills the padding box of its element, inside any border, so give the
element a CSS height. An element with no height of its own gets a content
height of 480 px, so that the plot does not cover the content below it. The
same goes for an element added to the page after the plot is drawn, and for
one inside a shadow root. The 480 px comes from a CSS rule in its own cascade
layer, at the lowest priority, so any height your CSS sets wins over it: in a
layer or not, and even when it is set later. `destroy()` removes the rule
again.

The R and Python wrappers resize their plots when the page changes size. In
plain JavaScript, `autoResize` passes each new size of the element to the
plot. It also gives the 480 px to an element that was hidden when the plot
was made, such as one in a tab, if it has no height once shown. A plot drawn
before its element is in the page keeps the size it was first drawn at until
`autoResize` or a `resize()` call runs. Before `destroy()`, call the function
that `autoResize` returns. An observer still running after `destroy()` gives
the empty element the 480 px again:

```js
import { createVolcano } from "plotomics/volcano";
import { autoResize } from "plotomics/core";

const plot = createVolcano(el, { data: { columns: { x, y } } });
const stop = autoResize(el, plot);

// When the plot is removed:
stop();
plot.destroy();
```

## Zoom

The volcano, embedding, network, heatmap and Hi-C plots zoom with the mouse
wheel and pan by drag. Zooming out stops at the view of all the data and
zooming in at 1/10,000 of it. Once the view moves, a **Reset view** button
shows in the top right corner of the plot, and a double-click also brings the
whole plot back. `resetView()` on those five instances does the same from
code, and `boundedView: false` turns the limits off on the volcano, embedding
and network:

```js
const plot = createVolcano(el, {
  data: { columns: { x, y } },
  options: { boundedView: false },
});
plot.resetView();
```

`createGenome()` zooms and pans along the genome axis only, from the whole
genome down to 10 kb. A double-click on a chromosome fills the plot with it,
and a second double-click or `resetView()` shows the whole genome again.

## Stacking

`createStack()` from `plotomics/core` puts plots in one element, lined up on
a shared axis: one under the other on the x axis, or side by side on the y
axis with `direction: "horizontal"`. Each entry of `plots` makes a plot in
the cell the stack gives it. A zoom in one plot moves the others, the stack
draws one legend, and `exportSVG()` and `exportPNG()` hold the whole figure.
The heatmap, clustermap, Hi-C map, lollipop plot, track and another stack
can go in a stack. `createTrack()` draws the bars, line or area that sit over
or beside the other plots:

```js
import { createStack } from "plotomics/core";
import { createHeatmap } from "plotomics/heatmap";
import { createTrack } from "plotomics/track";

const nrows = 40;
const ncols = 24;
const values = Float32Array.from({ length: nrows * ncols }, () => Math.random() * 4 - 2);
const reads = Array.from({ length: ncols }, () => 20 + Math.random() * 20);
const group = reads.map((_, j) => (j < 12 ? "treated" : "control"));

const stack = createStack(document.getElementById("plot"), {
  sizes: [1, 4],
  plots: [
    (el) =>
      createTrack(el, {
        data: { columns: { y: reads, group } },
        options: { yLabel: "reads (M)" },
      }),
    (el) => createHeatmap(el, { data: { columns: { values }, meta: { nrows, ncols } } }),
  ],
});
```

`stack.plots` gives the handle of each plot; a `setData()` or `setOptions()`
on one lines the stack up again.

## The shared core

`plotomics/core` exports the pieces that every component is built on: the
component interface (`PlotomicsFactory`, `PlotomicsInstance`), theming
(`defaultTheme`, `darkTheme`, `TOL_BRIGHT`, `OKABE_ITO`, `PALETTE_20`,
`PALETTE_28`, `PALETTE_100`, and `MISSING_GREY` for missing values), the
title, subtitle and caption of every plot (`withTitles`), a legend
(`layoutLegend`, `drawLegend`), colour ramps and palettes (`viridis`, `rdbu`,
`ltc`, `ltcdiv`, `categoricalColors`, `categoricalScale`), the binary column
transport (`decodeColumns`), the export
helpers (`serializeSVG`, `canvasToPNG`, and `compositePNG`, which draws the
canvases and the SVG overlay into one PNG) and the sizing helpers (`measure`,
`autoResize`).

```js
import { defaultTheme, categoricalScale } from "plotomics/core";
```

Import it directly to build a component on the same interface, or just to
reuse the colour scales.

## Optional engine peer dependencies

The heavy rendering engines are optional `peerDependencies`, so
`npm install plotomics` does not pull them all in. Eighteen of the twenty
components render on `regl`, the canvas 2-D context or `d3`, all bundled as
regular dependencies, and need nothing extra. The other two need an engine
installed alongside:

| Import | Install alongside |
| --- | --- |
| `/volcano`, `/embedding`, `/heatmap`, `/clustermap`, `/hic`, `/treemap`, `/dotplot`, `/violin`, `/spatial`, `/oncoplot`, `/lollipop`, `/km`, `/profile`, `/fishplot`, `/upset`, `/track`, `/genome`, `/karyotype` | *(nothing extra)* |
| `plotomics/igv` | `igv` |
| `plotomics/network` | `sigma graphology graphology-layout-forceatlas2` |

If you import a component without its engine, your bundler reports the missing
module at build time. Install only the engines your app uses:

```sh
# e.g. an app that uses the network graph
npm install plotomics sigma graphology graphology-layout-forceatlas2
```

## Documentation

- [Reference](https://www.samuelbharti.com/plotomics/js/) for every factory,
  options type and core helper
- [Project overview](https://www.samuelbharti.com/plotomics/): every component,
  and the R and Python packages

Types ship with the package, so an editor shows the full API inline.

## License

MIT. See [LICENSE](https://github.com/samuelbharti/plotomics/blob/main/LICENSE).

## Acknowledgements

Barret Schloerke and Carson Sievert are the thesis advisors for this work.
Posit Software, PBC funded early work on this package and holds copyright
together with the author.
