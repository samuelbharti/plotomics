# plotomics embedding in a Posit `shiny-react` app

This minimal [shiny-react](https://github.com/wch/shiny-react) app renders the
plotomics embedding (UMAP/t-SNE) viewer in a React front end that talks to an
R Shiny server. Data goes both ways:

- The R server sends a generated UMAP of 8,000 cells in 12 cell types as
  column-major JSON, from `render_json()` to
  `useShinyOutput("embedding_data")`.
- The lasso sends the indices of the selected points back, from `onSelect` to
  `useShinyInput("embedding_selected")`.
- The server sends the count of selected points to
  `useShinyOutput("n_selected")`.

The cells are laid out like a UMAP of a cortex sample, with the generator
of the examples on the plotomics help pages. No cell in them is real.

## The plotomics part

Only the npm package comes from plotomics. This path uses neither htmlwidgets
nor anywidget: the app imports the headless factory and calls its methods.

```tsx
import { createEmbedding } from "plotomics/embedding";
```

With the `/embedding` subpath (and `sideEffects: false`), your esbuild bundle
holds only the embedding and `regl-scatterplot` (about 280 KB minified), and
none of the engines of the other components, such as igv or sigma.
The plotomics code of the app is the wrapper in
[`srcts/Embedding.tsx`](srcts/Embedding.tsx), about 60 lines: a `useRef`
container and `useEffect` hooks that call `setData`, `setOptions` and
`destroy`. The wrapper does not use Shiny. The rest
([`EmbeddingApp.tsx`](srcts/EmbeddingApp.tsx), [`r/app.R`](r/app.R)) is
ordinary shiny-react code, yours to change.

## Run

Prerequisites: Node, R with the `shiny` package, and (for `npm run app`)
`Rscript` on your PATH.

```bash
npm install
npm run build      # esbuild srcts/main.tsx -> r/www/main.{js,css}
npm run app        # Rscript shiny::runApp('r/app.R', port = 8000)
# or: npm run dev  # rebuild-on-change + live Shiny in one command
```

Then open http://localhost:8000. A drag pans the view until the lasso is
on: click the **Lasso off** button in the toolbar to turn it on, then drag a
lasso across the points. The count of selected points, which the R server sends
back, shows next to the button.

This example sits outside the pnpm workspace on purpose, so its shiny-react
dependencies stay out of the library's own build.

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

The data here travels over the Shiny websocket as JSON. That works for tens
of thousands of points, but it skips the binary transport of plotomics,
which the R and Python wrappers use. For very large embeddings, downsample
on the server, or serve a binary file that the client fetches and decodes
with `decodeColumns` from `plotomics/core`.

## Files

| File | Role |
|---|---|
| [`srcts/Embedding.tsx`](srcts/Embedding.tsx) | React wrapper around the plotomics factory, usable in any React app |
| [`srcts/EmbeddingApp.tsx`](srcts/EmbeddingApp.tsx) | Connects `useShinyOutput` and `useShinyInput` to the wrapper |
| [`srcts/main.tsx`](srcts/main.tsx) | Mounts React into `#root` |
| [`r/app.R`](r/app.R) | Shiny server: generates the data, reads the selection, sends back the count |
| [`r/shinyreact.R`](r/shinyreact.R) | `page_react()` and `render_json()` helpers, vendored from wch/shiny-react (MIT) |
