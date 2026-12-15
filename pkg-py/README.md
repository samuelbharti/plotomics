# plotomics (Python)

<!-- badges: start -->
[![Lifecycle: stable](https://img.shields.io/badge/lifecycle-stable-brightgreen.svg)](https://lifecycle.r-lib.org/articles/stages.html#stable)
[![PyPI](https://img.shields.io/pypi/v/plotomics)](https://pypi.org/project/plotomics/)
[![DOI](https://img.shields.io/badge/DOI-10.5281%2Fzenodo.21926306-1682D4)](https://doi.org/10.5281/zenodo.21926306)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/samuelbharti/plotomics/blob/main/LICENSE)
<!-- badges: end -->

<img src="https://raw.githubusercontent.com/samuelbharti/plotomics/main/assets/logo.png" align="right" width="140" alt="" />


plotomics brings GPU-accelerated, interactive bioinformatics plots to Python
through [anywidget](https://anywidget.dev). A shared JavaScript core draws
them.

The widgets work in Jupyter, JupyterLab, marimo, Google Colab, VS Code, Shiny
for Python and Streamlit. Large numeric columns go to the browser as a single
binary buffer instead of JSON, so several hundred thousand points stay
interactive. On a desktop with an NVIDIA GeForce RTX 4060 Ti, once the data is in the
browser, an embedding of 1,000,000 cells draws in 747 ms and pans at 2.4 ms a frame.

The package has twenty components, the same ones as the R and JavaScript
packages.

## Installation

```bash
pip install plotomics
```

The examples below build their data with pandas, which plotomics does not
install. To run them, install it too:

```bash
pip install plotomics pandas
```

A dict of NumPy arrays works in place of a pandas DataFrame.

## Quick start

```python
import numpy as np, pandas as pd
from plotomics import Volcano

n = 200_000
df = pd.DataFrame({
    "x": np.random.randn(n),                 # log2 fold change
    "y": np.abs(np.random.randn(n)) * 3,     # -log10 p-value
    "label": [f"GENE{i}" for i in range(n)],
})
Volcano(df, fc_threshold=1.0, p_threshold=0.05)
```

### Zoom

`Volcano`, `Embedding`, `Network`, `Heatmap` and `HiC` zoom with the mouse
wheel and pan by drag. Zooming out stops at the view of all the data and
zooming in at 1/10,000 of it. Once the view moves, a **Reset view** button shows
in the top right corner of the plot, and a double-click also brings the whole
plot back. `bounded_view=False` turns the limits off on the volcano, embedding
and network.

`CopyNumber`, `CopyNumberHeatmap`, `Gistic`, `Manhattan` and `Rainfall`
zoom and pan along the genome axis only, from the whole genome down to
10 kb. A double-click on a chromosome fills the plot with it, and a second
double-click shows the whole genome again.

### Stacking

`stack_plots()` puts plots in one widget, lined up on a shared axis: one
under the other on the x axis, or side by side on the y axis with
`direction="horizontal"`. A zoom in one plot moves the others, the stack
draws one legend, and the export holds the whole figure. `Heatmap`,
`Clustermap`, `HiC`, `Lollipop`, `Track` and another stack can go in a
stack. `Track` draws the bars, line or area that sit over or beside the
other plots, such as library size over the columns of a heatmap or coverage
over a Hi-C map.

```python
import numpy as np
from plotomics import Heatmap, Track, stack_plots

rng = np.random.default_rng(1)
m = rng.normal(size=(40, 24))
reads = rng.uniform(20, 40, 24)
stack_plots(
    Track(reads, group=["treated"] * 12 + ["control"] * 12, y_label="reads (M)"),
    Heatmap(m),
    sizes=[1, 4],
)
```

### Shiny for Python

The widgets are anywidgets, so they render in Shiny for Python through
[`shinywidgets`](https://github.com/posit-dev/py-shinywidgets): `output_widget`
goes in the UI and `@render_widget` on the server. Install both with
`pip install shiny shinywidgets`:

```python
from shiny import App, ui
from shinywidgets import output_widget, render_widget
from plotomics import Volcano
import numpy as np, pandas as pd

app_ui = ui.page_fluid(output_widget("plot"))

def server(input, output, session):
    @render_widget
    def plot():
        n = 100_000
        df = pd.DataFrame({"x": np.random.randn(n), "y": np.abs(np.random.randn(n)) * 3})
        return Volcano(df)

app = App(app_ui, server)
```

[examples/py-shiny](https://github.com/samuelbharti/plotomics/tree/main/examples/py-shiny)
is a gallery app with a tab for each of five components, and it sends
selections back to the server.

## Documentation

- [Reference](https://www.samuelbharti.com/plotomics/py/) for every component
- [Project overview](https://www.samuelbharti.com/plotomics/): why the package
  exists, the R and JavaScript packages, and when an established package such as
  `scanpy` or `plotly` is the better choice

## Contributing

See [CONTRIBUTING.md](https://github.com/samuelbharti/plotomics/blob/main/CONTRIBUTING.md).

## License

MIT. See [LICENSE](https://github.com/samuelbharti/plotomics/blob/main/LICENSE).

## Acknowledgements

Barret Schloerke and Carson Sievert are the thesis advisors for this work.
Posit Software, PBC funded early work on this package and holds copyright
together with the author.
