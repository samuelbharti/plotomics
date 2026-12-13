# plotomics in Shiny for Python

A gallery app with one tab per component, the Python counterpart of
[../r-shiny](../r-shiny). Each widget is an anywidget, so it renders in Shiny
for Python through [shinywidgets](https://github.com/posit-dev/py-shinywidgets):
`output_widget()` in the UI and `@render_widget` on the server, driven by
reactive controls.

| Tab | Widget | Reactive controls |
|---|---|---|
| Volcano | `Volcano` | fold-change and p thresholds, top-N labels |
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

Then open <http://localhost:8002>. With a released plotomics, `pip install
plotomics shiny shinywidgets pandas numpy` takes the place of the first line.

## Selections

A selection in the browser comes back to the server as the widget's
`selected` trait, which `reactive_read()` turns into a reactive value:

- In the Embedding tab, switch Drag mode to Lasso and drag across points. The
  sidebar shows how many points the lasso holds.
- In the Network tab, click a node. The sidebar shows its id, and a click on
  the empty canvas clears it.

## Data

Each dataset is synthetic and built once at startup. The controls change
widget options only, so each render builds its widget again from the same
data. The same pattern covers the components this app does not show
(`Clustermap`, `Dotplot`, `Violin`, `Spatial`, `Oncoplot`, `Lollipop`, `Km`,
`Profile`, `Upset`, `HiC`, `IGV` and `Gosling`): add a tab with an
`output_widget()` and a `@render_widget` function that returns the widget.
