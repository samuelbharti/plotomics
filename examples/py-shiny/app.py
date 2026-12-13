"""plotomics in Shiny for Python: a gallery with one tab per component.

The same gallery as ../r-shiny, on the Python path: each widget is an
anywidget, rendered by shinywidgets (`output_widget` in the UI,
`@render_widget` on the server) and driven by reactive controls.

Run from the repository root:
    pip install -e pkg-py shiny shinywidgets pandas numpy
    shiny run examples/py-shiny/app.py --port 8002
"""

import numpy as np
import pandas as pd
from plotomics import Embedding, Heatmap, Network, Treemap, Volcano
from shiny import App, render, ui
from shinywidgets import output_widget, reactive_read, render_widget

rng = np.random.default_rng(1)

# ---- fixed synthetic datasets (built once; the controls only change options)

# Volcano: effect size (x = log2FC) against significance (y = -log10 p).
n = 20_000
fc = rng.normal(scale=2.2, size=n)
volcano_df = pd.DataFrame(
    {
        "x": fc,
        "y": np.maximum(0, np.abs(fc) * 0.9 + rng.normal(scale=1.2, size=n)),
        "label": [f"GENE{i + 1}" for i in range(n)],
    }
)

# Embedding: six gaussian blobs on a ring, with a cluster label and a
# continuous value so both colour modes can be shown.
ne, k = 8_000, 6
cl = rng.integers(1, k + 1, size=ne)
embedding_df = pd.DataFrame(
    {
        "x": np.cos(2 * np.pi * cl / k) * 6 + rng.normal(scale=1.2, size=ne),
        "y": np.sin(2 * np.pi * cl / k) * 6 + rng.normal(scale=1.2, size=ne),
        "cluster": [f"cluster {c}" for c in cl],
        "value": cl + rng.normal(scale=0.4, size=ne),
        "label": [f"cell{i + 1}" for i in range(ne)],
    }
)

# Heatmap: genes by samples with a raised block diagonal and noise.
nr, nc, blocks = 200, 80, 5
row_block = np.floor(np.arange(nr) / nr * blocks)
col_block = np.floor(np.arange(nc) / nc * blocks)
heatmap_mat = pd.DataFrame(
    np.where(row_block[:, None] == col_block[None, :], 2.5, 0.0)
    + rng.normal(size=(nr, nc)),
    index=[f"gene{i + 1}" for i in range(nr)],
    columns=[f"S{j + 1}" for j in range(nc)],
)

# Network: communities with dense edges inside and sparse edges between.
nn, n_comm = 1_500, 6
group = rng.integers(1, n_comm + 1, size=nn)
ids = [f"N{i + 1}" for i in range(nn)]
net_nodes = pd.DataFrame(
    {
        "id": ids,
        "size": rng.uniform(2, 8, size=nn),
        "group": [f"module {g}" for g in group],
    }
)
members = {g: np.flatnonzero(group == g) for g in range(1, n_comm + 1)}
source, target = [], []
for i in np.repeat(np.arange(nn), 3):
    j = rng.integers(nn) if rng.random() < 0.05 else rng.choice(members[group[i]])
    if j != i:
        source.append(ids[i])
        target.append(ids[j])
net_edges = pd.DataFrame({"source": source, "target": target})

# Treemap: pathways to genes (flat id, parent, value, label).
rows = [("root", "", 0, "All pathways")]
for p in range(1, 11):
    pid = f"P{p}"
    rows.append((pid, "root", 0, f"Pathway {p}"))
    count = max(1, round(300 * rng.uniform(0.4, 1.6)))
    for g in range(1, count + 1):
        gid = f"g{p}_{g}"
        rows.append((gid, pid, round(1 + rng.random() ** 3 * 400), gid))
tree_df = pd.DataFrame(rows, columns=["id", "parent", "value", "label"])


# ---- UI ----
def side(*controls):
    return ui.sidebar(*controls, width=300)


app_ui = ui.page_navbar(
    ui.nav_panel(
        "Volcano",
        ui.layout_sidebar(
            side(
                ui.input_slider("v_fc", "|log2FC| threshold", 0, 4, 1, step=0.1),
                ui.input_slider(
                    "v_p", "p-value threshold", 0.001, 0.1, 0.05, step=0.001
                ),
                ui.input_slider("v_top", "Label top N", 0, 30, 8, step=1),
            ),
            output_widget("volcano", height="640px"),
        ),
    ),
    ui.nav_panel(
        "Embedding",
        ui.layout_sidebar(
            side(
                ui.input_radio_buttons(
                    "e_by",
                    "Color by",
                    {
                        "cluster": "Cluster (categorical)",
                        "value": "Value (continuous)",
                    },
                ),
                ui.input_radio_buttons(
                    "e_mode",
                    "Drag mode",
                    {
                        "panZoom": "Pan / zoom",
                        "lasso": "Lasso select",
                    },
                ),
                ui.input_slider("e_ps", "Point size", 1, 8, 3, step=0.5),
                ui.input_checkbox("e_leg", "Show legend", True),
                ui.hr(),
                ui.strong("Lasso selection (server-side)"),
                ui.output_text("emb_sel"),
            ),
            output_widget("embedding", height="600px"),
        ),
    ),
    ui.nav_panel(
        "Heatmap",
        ui.layout_sidebar(
            side(
                ui.input_select("h_cm", "Colormap", ["viridis", "rdbu"]),
                ui.input_checkbox("h_z", "Row z-score", False),
            ),
            output_widget("heatmap", height="640px"),
        ),
    ),
    ui.nav_panel(
        "Network",
        ui.layout_sidebar(
            side(
                ui.input_slider("n_it", "Layout iterations", 0, 400, 200, step=20),
                ui.input_slider("n_lbl", "Label threshold", 0, 20, 4, step=1),
                ui.hr(),
                ui.strong("Clicked node (server-side)"),
                ui.output_text("net_sel"),
            ),
            output_widget("network", height="640px"),
        ),
    ),
    ui.nav_panel(
        "Treemap",
        ui.layout_sidebar(
            side(
                ui.input_select("t_tile", "Tiling", ["squarify", "binary"]),
                ui.input_select("t_by", "Color by", ["parent", "value"]),
            ),
            output_widget("treemap", height="640px"),
        ),
    ),
    title="plotomics · Shiny for Python gallery",
)


# ---- server: each render builds its widget again when a control changes ----
def server(input, output, session):
    @render_widget
    def volcano():
        return Volcano(
            volcano_df,
            fc_threshold=input.v_fc(),
            p_threshold=input.v_p(),
            label_top_n=input.v_top(),
            height=640,
        )

    @render_widget
    def embedding():
        df = embedding_df.copy()
        df["color"] = df["value"] if input.e_by() == "value" else df["cluster"]
        return Embedding(
            df,
            point_size=input.e_ps(),
            show_legend=input.e_leg(),
            mouse_mode=input.e_mode(),
            height=600,
        )

    # A lasso selection comes back from the browser as the widget's
    # `selected` trait: the indices of the selected points.
    @render.text
    def emb_sel():
        widget = embedding.widget
        if widget is None:
            return ""
        idx = reactive_read(widget, "selected") or []
        if not idx:
            return "none yet - switch Drag mode to Lasso and drag across points"
        return f"{len(idx)} point(s) selected"

    @render_widget
    def heatmap():
        return Heatmap(
            heatmap_mat, colormap=input.h_cm(), z_score=input.h_z(), height=640
        )

    @render_widget
    def network():
        return Network(
            net_nodes,
            net_edges,
            iterations=input.n_it(),
            label_threshold=input.n_lbl(),
            height=640,
        )

    # A click on a node sends its id back as `selected`; the empty canvas
    # sends None.
    @render.text
    def net_sel():
        widget = network.widget
        if widget is None:
            return ""
        node = reactive_read(widget, "selected")
        return node if isinstance(node, str) and node else "none - click a node"

    @render_widget
    def treemap():
        return Treemap(tree_df, tile=input.t_tile(), color_by=input.t_by(), height=640)


app = App(app_ui, server)
