# plotomics in Shiny for Python

This gallery app is the Python counterpart of [../r-shiny](../r-shiny), with
a tab for each of five plots. Each widget is an anywidget, so it renders in
Shiny for Python through
[shinywidgets](https://github.com/posit-dev/py-shinywidgets):
`output_widget()` goes in the UI and `@render_widget` on the server. Reactive
controls drive each widget.

| Tab | Widget | Reactive controls |
|---|---|---|
| Volcano | `Volcano` | fold-change and adjusted p-value thresholds, top-N labels |
| Embedding | `Embedding` | categorical or continuous colour, drag mode, point size, legend |
| Heatmap | `Heatmap` | colormap, row z-score |
| Network | `Network` | layout iterations, label threshold |
| Treemap | `Treemap` | tiling, colour by |

## Run

From the repository root, install the Python package from this checkout
with the app's dependencies, then start the app:

```bash
pip install -e pkg-py shiny shinywidgets pandas numpy
shiny run examples/py-shiny/app.py --port 8002
```

Then open <http://localhost:8002>. To use a released plotomics, replace the
first line with `pip install plotomics shiny shinywidgets pandas numpy`.

## Selections

A selection in the browser comes back to the server as the widget's
`selected` trait, which `reactive_read()` turns into a reactive value:

- In the Embedding tab, switch Drag mode to Lasso and drag across points. The
  sidebar shows how many points the lasso holds.
- In the Network tab, click a node. The sidebar shows its id, and a click on
  the empty canvas clears it.

## Data

The app generates each data set once at startup, with the generators of the
R gallery app written in NumPy. The data are shaped like real omics data: a
DESeq2-like test of 20,000 genes, 8,000 cells in 12 cell types, gene modules
over a time course, and a gene network with hubs. No gene, cell or sample in
them is real. The controls change only the widget options, so each render
builds its widget again from the same data. The plots this app does not
show (`Clustermap`, `Dotplot`, `Violin`, `Spatial`, `Oncoplot`, `Lollipop`,
`Km`, `Profile`, `Fishplot`, `Upset`, `CopyNumber`, `CopyNumberHeatmap`,
`Gistic`, `Manhattan`, `Rainfall`, `Karyotype`, `HiC` and `IGV`) follow the
same pattern: add a tab with an `output_widget()` and a `@render_widget`
function that returns the widget.
