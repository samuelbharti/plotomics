"""plotomics in Shiny for Python: a gallery with one tab per plot.

The same gallery as ../r-shiny, on the Python path: each widget is an
anywidget, rendered by shinywidgets (`output_widget` in the UI,
`@render_widget` on the server) and driven by reactive controls.

Run from the repository root:
    pip install -e pkg-py shiny shinywidgets pandas numpy
    shiny run examples/py-shiny/app.py --port 8002
"""

import math

import numpy as np
import pandas as pd
from plotomics import Embedding, Heatmap, Network, Treemap, Volcano
from shiny import App, render, ui
from shinywidgets import output_widget, reactive_read, render_widget

rng = np.random.default_rng(1)

# ---- generated data (built once; the controls change only options)
#
# The generators are those of the R gallery app (../r-shiny), which come
# from the examples of the R help pages. The data are shaped like real omics
# data, but no gene, cell or sample in them is real.


def generate_de(n):
    """Differential expression results shaped like a DESeq2 test of four
    samples against four.

    Each gene has a mean count (log-normal) and a dispersion, and its
    standard error grows as the mean falls. About 6 percent of the genes
    change; the p-values come from each fold change and its error, and are
    adjusted by Benjamini-Hochberg.
    """
    base_mean = 10 ** rng.normal(2.4, 0.8, n)
    dispersion = 10 ** rng.normal(-1.3, 0.3, n)
    se = np.sqrt((1 / base_mean + dispersion) / 2) / math.log(2)
    effect = np.where(
        rng.random(n) < 0.06,
        rng.choice([-1.0, 1.0], n) * rng.gamma(2, 1 / 1.8, n),
        0.0,
    )
    lfc = rng.normal(effect, se)
    # The two-sided p-value of a normal z is erfc(|z| / sqrt(2)).
    pvalue = np.array([math.erfc(abs(z) / math.sqrt(2)) for z in lfc / se])
    # Benjamini-Hochberg, as R's p.adjust(method = "BH").
    order = np.argsort(pvalue)[::-1]
    ranked = np.minimum.accumulate(pvalue[order] * n / np.arange(n, 0, -1))
    padj = np.empty(n)
    padj[order] = np.minimum(ranked, 1)
    return pd.DataFrame(
        {
            "gene": [f"gene{i:05d}" for i in range(1, n + 1)],
            "baseMean": base_mean,
            "log2FoldChange": lfc,
            "pvalue": pvalue,
            "padj": padj,
        }
    )


# The cell types of a cortex sample: the share of the cells, a stretch of
# the map from (x0, y0) to (x1, y1), bent sideways by `bend` and blurred by
# `width`, and the median UMI count. With `skew` above 1 most cells sit at
# the end of the stretch and a thin trail leads back to its start: here the
# trail from OPC to Oligo is the path of maturing oligodendrocytes.
CELL_TYPES = pd.DataFrame(
    [
        ("L2/3 IT", "excitatory", 0.17, -9.0, 1.0, -5.5, 5.5, 1.2, 0.55, 1, 9000),
        ("L4/5 IT", "excitatory", 0.10, -5.0, 6.0, -1.0, 7.5, 0.3, 0.50, 1, 10000),
        ("L6 IT", "excitatory", 0.06, -0.5, 7.5, 2.5, 6.0, 0.3, 0.45, 1, 9500),
        ("L5 ET", "excitatory", 0.02, -3.0, 11.0, -3.0, 11.0, 0.0, 0.45, 1, 14000),
        ("L6 CT", "excitatory", 0.08, 4.5, 9.0, 6.5, 7.0, 0.0, 0.65, 1, 8500),
        ("Pvalb", "inhibitory", 0.05, -8.0, -1.5, -6.5, -3.5, 0.3, 0.60, 1, 8000),
        ("Sst", "inhibitory", 0.04, -5.5, -4.0, -4.5, -6.0, 0.0, 0.60, 1, 7500),
        ("Vip", "inhibitory", 0.04, -9.5, -6.0, -10.0, -8.5, 0.0, 0.55, 1, 7000),
        ("Astro", "glia", 0.09, 6.0, 1.0, 8.0, -2.0, 0.8, 0.80, 1, 4500),
        ("OPC", "glia", 0.04, 3.0, -5.5, 3.0, -5.5, 0.0, 0.60, 1, 4000),
        ("Oligo", "glia", 0.28, 3.5, -6.0, 10.5, -9.0, -1.0, 0.65, 3, 3500),
        ("Micro", "glia", 0.03, 11.5, 4.5, 11.5, 4.5, 0.0, 0.40, 1, 3000),
    ],
    columns=[
        "type",
        "class",
        "share",
        "x0",
        "y0",
        "x1",
        "y1",
        "bend",
        "width",
        "skew",
        "umi",
    ],
)


def generate_cells(n):
    """Single-cell data laid out like a UMAP of a cortex sample, with the
    log-normalised expression of MBP, a gene of the oligodendrocytes."""
    share = CELL_TYPES["share"].to_numpy()
    ty = CELL_TYPES.iloc[rng.choice(len(CELL_TYPES), n, p=share / share.sum())]
    col = {name: ty[name].to_numpy() for name in ty.columns}
    # Place along the stretch, bend sideways, then blur within a disc.
    t = rng.random(n) ** (1 / col["skew"])
    dx = col["x1"] - col["x0"]
    dy = col["y1"] - col["y0"]
    length = np.maximum(np.sqrt(dx**2 + dy**2), 1e-9)
    side = col["bend"] * np.sin(np.pi * t)
    r = col["width"] * (1.6 * np.sqrt(rng.random(n)) + np.abs(rng.normal(0, 0.3, n)))
    a = rng.uniform(0, 2 * np.pi, n)
    n_umi = np.round(rng.lognormal(np.log(col["umi"]), 0.35))
    # MBP in UMIs per 10,000: high in mature Oligo, rising along the trail
    # from OPC, and a trace in the other types. Negative binomial counts give
    # the zeros of single-cell data.
    rate = np.select(
        [col["type"] == "Oligo", col["type"] == "OPC"], [30 * t, 1.0], 0.05
    )
    mu = rate * n_umi / 1e4
    counts = rng.negative_binomial(1.5, 1.5 / (1.5 + mu))
    return pd.DataFrame(
        {
            "barcode": [f"cell{i:04d}" for i in range(1, n + 1)],
            "x": col["x0"] + t * dx - side * dy / length + r * np.cos(a),
            "y": col["y0"] + t * dy + side * dx / length + r * np.sin(a),
            "cell_type": pd.Categorical(col["type"], categories=CELL_TYPES["type"]),
            "class": col["class"],
            "MBP": np.round(np.log1p(counts / n_umi * 1e4), 3),
        }
    )


def generate_bulk():
    """The log2 expression of 200 genes in 16 samples, from 4 donors sampled
    before a treatment and 2, 8 and 24 hours after it.

    The genes fall in modules that move together: an early response that
    peaks at 2 hours, a late response that builds up to 24 hours, cell cycle
    genes that fall, genes on the sex chromosomes that split the donors, and
    stable genes. Each gene also differs a little by donor, and its noise
    grows as its expression falls.
    """
    donors = np.tile(["D1", "D2", "D3", "D4"], 4)
    hour = np.repeat(np.arange(4), 4)
    samples = [
        f"{d} {t}" for d, t in zip(donors, np.array(["0h", "2h", "8h", "24h"])[hour])
    ]
    # The log2 change of each module in each sample.
    activity = {
        "early response": np.array([0, 3, 1.2, 0.3])[hour],
        "late response": np.array([0, 0.3, 1.8, 2.8])[hour],
        "cell cycle": np.array([0, 0, -0.7, -2])[hour],
        "sex-linked": np.where(np.isin(donors, ["D1", "D3"]), 2.0, -2.0),
        "stable": np.zeros(16),
    }
    module = np.repeat(list(activity), [40, 50, 50, 12, 48])
    n = len(module)
    base = rng.normal(7, 1.8, n)
    # Genes on the X go up where genes on the Y go down.
    loading = rng.uniform(0.6, 1.4, n) * np.where(
        module == "sex-linked", rng.choice([-1, 1], n), 1
    )
    donor = rng.normal(0, 0.25, (n, 4))[:, np.tile(np.arange(4), 4)]
    noise = rng.normal(size=(n, 16)) * (0.15 + 1.5 / np.maximum(base, 1))[:, None]
    change = np.stack([activity[m] for m in module])
    expr = base[:, None] + loading[:, None] * change + donor + noise
    return pd.DataFrame(
        np.round(expr, 3),
        index=[f"gene{i:03d}" for i in range(1, n + 1)],
        columns=samples,
    )


def generate_network(n):
    """A gene network: genes in modules, with a few hubs.

    Each gene joins the network with links to 1 to 3 genes already in it,
    mostly of its own module, and more often to genes that have many links
    already, so a few genes collect most of them, as in real networks. No
    gene links to itself, and no pair of genes links twice.
    """
    modules = [
        "interferon",
        "cell cycle",
        "ribosome",
        "extracellular matrix",
        "oxidative phosphorylation",
        "unfolded protein",
    ]
    module = rng.choice(modules, n, p=[0.25, 0.2, 0.2, 0.15, 0.12, 0.08])
    degree = np.zeros(n, dtype=int)
    source, target = [], []
    for i in range(1, n):
        pool = np.arange(i)
        own = pool[module[pool] == module[i]]
        if len(own) > 0 and rng.random() < 0.9:
            pool = own
        k = min(len(pool), rng.choice([1, 2, 3], p=[0.5, 0.3, 0.2]))
        weight = degree[pool] + 1.0
        pick = rng.choice(pool, k, replace=False, p=weight / weight.sum())
        source += [i] * k
        target += list(pick)
        degree[i] += k
        degree[pick] += 1
    ids = np.array([f"gene{i:03d}" for i in range(1, n + 1)])
    nodes = pd.DataFrame(
        {
            "id": ids,
            "group": pd.Categorical(module, categories=modules),
            "size": np.round(2 + 1.2 * np.sqrt(degree), 1),
        }
    )
    edges = pd.DataFrame({"source": ids[source], "target": ids[target]})
    return nodes, edges


# Volcano: a DESeq2-like test of 20,000 genes, 4 samples against 4.
de = generate_de(20_000)
volcano_df = pd.DataFrame(
    {"x": de["log2FoldChange"], "y": -np.log10(de["padj"]), "label": de["gene"]}
)

# Embedding: 8,000 cells in 12 types, with the cell type for categorical
# colour and MBP, a gene of the oligodendrocytes, for continuous colour.
cells = generate_cells(8_000)
embedding_df = pd.DataFrame(
    {
        "x": cells["x"],
        "y": cells["y"],
        "cluster": cells["cell_type"],
        "value": cells["MBP"],
        "label": cells["barcode"],
    }
)

# Heatmap: 200 genes in modules, in 16 samples from 4 donors at 4 times.
heatmap_mat = generate_bulk()

# Network: 1,500 genes in 6 modules, with hubs.
net_nodes, net_edges = generate_network(1_500)

# Treemap: the cells of the embedding, by class and then by type.
counts = cells["cell_type"].value_counts(sort=False)
class_of = cells.drop_duplicates("cell_type").set_index("cell_type")["class"]
type_class = [class_of[t] for t in counts.index]
classes = list(dict.fromkeys(type_class))
tree_df = pd.DataFrame(
    {
        "id": ["root", *classes, *counts.index.astype(str)],
        "parent": ["", *["root"] * len(classes), *type_class],
        "value": [0] * (1 + len(classes)) + counts.tolist(),
        "label": ["All cells", *classes, *counts.index.astype(str)],
    }
)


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
                    "v_p", "Adjusted p-value threshold", 0.001, 0.1, 0.05, step=0.001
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
                    "Colour by",
                    {
                        "cluster": "Cell type (categorical)",
                        "value": "MBP expression (continuous)",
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
                ui.input_select("t_by", "Colour by", ["parent", "value"]),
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
            y_label="-log10 adjusted p-value",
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
