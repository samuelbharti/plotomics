# plotomics embedding in a Posit `shiny-react` app

This minimal [shiny-react](https://github.com/wch/shiny-react) app renders the
plotomics embedding (UMAP/t-SNE) viewer in a React frontend that talks to an R
Shiny backend. It shows the full round trip:

- Data goes down: the R server sends a synthetic embedding as column-major JSON
  (`render_json` → `useShinyOutput("embedding_data")`).
- The selection goes up: the lasso sends the selected point indices back
  (`onSelect` → `useShinyInput("embedding_selected")`).
- A derived value comes down: the server echoes the selected count
  (`useShinyOutput("n_selected")`).

## The plotomics part

Only the npm package comes from plotomics. This path uses neither htmlwidgets
nor anywidget: you import the headless factory and drive it imperatively.

```tsx
import { createEmbedding } from "plotomics/embedding";
```

With the `/embedding` subpath (plus `sideEffects:false`), your esbuild bundle
pulls in only the embedding and `regl-scatterplot` (about 280 KB minified), and
none of the engines of the other sixteen components (gosling/igv/pixi/sigma).
The whole integration is the ~60-line
[`srcts/Embedding.tsx`](srcts/Embedding.tsx) wrapper: a `useRef` container plus
`useEffect`s that call `setData`/`setOptions`/`destroy`. The wrapper knows
nothing about Shiny. Everything else here
([`EmbeddingApp.tsx`](srcts/EmbeddingApp.tsx), [`r/app.R`](r/app.R)) is ordinary
shiny-react glue that you own.

## Run it

Prerequisites: Node, R with the `shiny` package, and (for `npm run app`)
`Rscript` on your PATH.

```bash
npm install
npm run build      # esbuild srcts/main.tsx -> r/www/main.{js,css}
npm run app        # Rscript shiny::runApp('r/app.R', port = 8000)
# or: npm run dev  # rebuild-on-change + live Shiny in one command
```

Then open http://localhost:8000. A drag pans the view until the lasso is
on: click **Lasso OFF** in the toolbar to turn it on, then drag a lasso
across the points. The count of selected points, which the R server sends
back, shows next to the button.

This example sits outside the pnpm workspace on purpose, so its shiny-react
dependencies stay out of the library's own build. It uses React 18, the range
plotomics accepts for its optional `react` peer. Only the Gosling component
uses React, but npm checks that range on every install, so in a React 19 app
`npm install` stops with an `ERESOLVE` error. Until
[#72](https://github.com/samuelbharti/plotomics/issues/72) lands, give a React
19 app an npm override, or pass `--legacy-peer-deps` on every install (or set
`legacy-peer-deps=true` in `.npmrc`), as the
[plotomics README](../../pkg-js/README.md#react-19) shows.

To run it against a local build of plotomics, build the library first and
install it from its folder:

```bash
pnpm dist                        # from the repository root
cd examples/shiny-react-embedding
npm install --no-save ../../pkg-js
```

npm links the folder, so `npm run build` bundles the local build. A later
plain `npm install` puts the published package back.

## Large data

The data here travels over Shiny's websocket as JSON. That works for tens of
thousands of points, but it skips the binary (anywidget) transport of
plotomics. For very large embeddings, downsample on the server, or serve a
binary blob that the client `fetch`es and decodes (`decodeColumns` from
`plotomics/core` can do the decoding). This is the one trade-off of the
React-in-Shiny path against the Python anywidget wrapper.

## Files

| File | Role |
|---|---|
| [`srcts/Embedding.tsx`](srcts/Embedding.tsx) | Reusable React wrapper around the plotomics factory (the transferable bit) |
| [`srcts/EmbeddingApp.tsx`](srcts/EmbeddingApp.tsx) | Wires `useShinyOutput`/`useShinyInput` to the wrapper |
| [`srcts/main.tsx`](srcts/main.tsx) | Mounts React into `#root` |
| [`r/app.R`](r/app.R) | Shiny server: generates data, reads selection, echoes count |
| [`r/shinyreact.R`](r/shinyreact.R) | `page_react()` + `render_json()` helpers (vendored from wch/shiny-react, MIT) |
