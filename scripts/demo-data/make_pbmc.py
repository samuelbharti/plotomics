"""Build the PBMC 3k demo data in docs/data/.

Source: pbmc3k_processed, the 10x Genomics PBMC 3k data set (CC BY 4.0) as
processed in the scanpy PBMC 3k tutorial. scanpy downloads it with
scanpy.datasets.pbmc3k_processed().

Writes two files to <out_dir>:
  pbmc.json       cells (barcodes, UMAP, cell type, lineage, counts), seven
                  marker genes per cell, a 49-gene marker panel summed by
                  cell type, violin densities, UpSet sets, the correlation of
                  the panel genes and the neighbour graph
  pbmc-panel.f32  the 49-gene panel for every cell, cells x genes,
                  little-endian float32

Peak memory is under 1 GB: the log-normalised matrix is 2,638 x 13,714
float32 (145 MB dense), and the per-type sums make a few copies of it.

Usage:
  uv run --with anndata --with scipy python scripts/demo-data/make_pbmc.py \
      <pbmc3k_processed.h5ad> <out_dir>
"""

import json
import sys
from pathlib import Path

import anndata as ad
import numpy as np
import scipy.sparse as sp
from scipy.cluster.hierarchy import leaves_list, linkage
from scipy.spatial.distance import squareform
from scipy.stats import gaussian_kde

if len(sys.argv) != 3:
    sys.exit("usage: make_pbmc.py <pbmc3k_processed.h5ad> <out_dir>")
src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
a = ad.read_h5ad(src)

TYPES = [
    "CD4 T cells",
    "CD8 T cells",
    "NK cells",
    "B cells",
    "CD14+ Monocytes",
    "FCGR3A+ Monocytes",
    "Dendritic cells",
    "Megakaryocytes",
]
LINEAGE = {
    "CD4 T cells": "T and NK",
    "CD8 T cells": "T and NK",
    "NK cells": "T and NK",
    "B cells": "B",
    "CD14+ Monocytes": "Myeloid",
    "FCGR3A+ Monocytes": "Myeloid",
    "Dendritic cells": "Myeloid",
    "Megakaryocytes": "Megakaryocyte",
}
LINEAGES = ["T and NK", "B", "Myeloid", "Megakaryocyte"]
MARKERS = ["CD3E", "MS4A1", "CD14", "NKG7", "FCGR3A", "PPBP", "LYZ"]

ct = a.obs["louvain"].astype(str).to_numpy()
assert set(ct) <= set(TYPES), set(ct) - set(TYPES)
type_idx = np.array([TYPES.index(c) for c in ct])
lin_idx = np.array([LINEAGES.index(LINEAGE[c]) for c in ct])

raw = a.raw.X
raw = raw.toarray() if sp.issparse(raw) else np.asarray(raw)
raw = raw.astype(np.float32)
raw_genes = list(a.raw.var_names)
gi = {g: i for i, g in enumerate(raw_genes)}


def r(x, d=3):
    return [round(float(v), d) for v in x]


# Marker panel: the top 6 genes of each cell type from the tutorial's
# rank_genes_groups, without repeats, then the seven markers above.
rgg = a.uns["rank_genes_groups"]["names"]
groups = list(rgg.dtype.names)
panel: list[str] = []
cats = [str(c) for c in a.obs["louvain"].cat.categories]
for t in TYPES:
    # The ranking was run before the clusters got names, so its groups are
    # the category codes "0", "1", ... of louvain.
    key = t if t in groups else str(cats.index(t))
    if key not in groups:
        continue
    taken = 0
    for g in rgg[key]:
        g = str(g)
        # Ribosomal and mitochondrial genes top the T cell list; skip them.
        if g.startswith(("RPS", "RPL", "MT-")) or g not in gi or g in panel:
            continue
        panel.append(g)
        taken += 1
        if taken == 6:
            break
for g in MARKERS:
    if g not in panel:
        panel.append(g)
print("panel genes:", len(panel))
P = raw[:, [gi[g] for g in panel]]
(out / "pbmc-panel.f32").write_bytes(P.astype("<f4").tobytes())

type_mean = []
type_pct = []
for k in range(len(TYPES)):
    m = type_idx == k
    type_mean.append(r(P[m].mean(axis=0)))
    type_pct.append(r((P[m] > 0).mean(axis=0) * 100, 1))

# Violins: density of each marker in each cell type on a 64-point grid.
N = 64
vio_feature, vio_group, density, median, grids = [], [], [], [], []
for g in MARKERS:
    v = raw[:, gi[g]]
    hi = float(v.max()) * 1.05
    grid = np.linspace(0, hi, N)
    grids.extend(r(grid))
    for k, t in enumerate(TYPES):
        x = v[type_idx == k]
        vio_feature.append(g)
        vio_group.append(t)
        if np.ptp(x) > 0 and len(x) > 2:
            d = gaussian_kde(x, bw_method=0.25)(grid)
        else:
            d = np.where(np.abs(grid - x.mean()) < hi / N, 1.0, 0.0)
        density.extend(r(d / max(d.max(), 1e-12), 4))
        median.append(round(float(np.median(x)), 3))

# Genes detected in at least 20 percent of the cells of each type.
det = []
for k in range(len(TYPES)):
    det.append((raw[type_idx == k] > 0).mean(axis=0) >= 0.2)
det = np.array(det)  # types x genes
keys = {}
for j in np.where(det.any(axis=0))[0]:
    key = tuple(int(b) for b in det[:, j])
    keys[key] = keys.get(key, 0) + 1
rows = sorted(keys.items(), key=lambda kv: (-kv[1], kv[0]))
upset = {
    "sets": TYPES,
    "setSizes": [int(s) for s in det.sum(axis=1)],
    "size": [c for _, c in rows],
    "membership": [b for key, _ in rows for b in key],
    "total": int(det.any(axis=0).sum()),
}
print("upset intersections:", len(rows), "genes:", upset["total"])

# Gene-gene correlation of the panel, in the order of an average-linkage
# tree. Single cells are sparse, so each cell is first averaged with its
# neighbours in the tutorial's graph (two steps); raw single-cell
# correlations are weak.
W = a.obsp["connectivities"].tocsr().astype(np.float32) + sp.identity(
    a.n_obs, dtype=np.float32, format="csr"
)
W = sp.diags(1 / np.asarray(W.sum(axis=1)).ravel()) @ W
C = np.nan_to_num(np.corrcoef(np.asarray(W @ (W @ P)).T))
D = np.clip(1 - C, 0, 2)
np.fill_diagonal(D, 0)
order = leaves_list(linkage(squareform(D, checks=False), method="average"))
corr = {
    "genes": [panel[i] for i in order],
    "values": r(C[np.ix_(order, order)].ravel()),
}

# Neighbour graph of the tutorial (scanpy pp.neighbors), each edge once.
conn = a.obsp["connectivities"].tocoo()
keep = conn.row < conn.col
src_i, dst_i = conn.row[keep], conn.col[keep]
print("graph edges:", int(keep.sum()))

data = {
    "barcodes": list(a.obs_names),
    "umap": r(a.obsm["X_umap"].ravel()),
    "types": TYPES,
    "type": type_idx.tolist(),
    "lineages": LINEAGES,
    "lineage": lin_idx.tolist(),
    "nCounts": a.obs["n_counts"].astype(int).tolist(),
    "markers": MARKERS,
    "markerValues": {g: r(raw[:, gi[g]], 2) for g in MARKERS},
    "panel": panel,
    "typeMean": type_mean,
    "typePct": type_pct,
    "violin": {
        "feature": vio_feature,
        "group": vio_group,
        "grids": grids,
        "density": density,
        "median": median,
        "n": N,
    },
    "upset": upset,
    "corr": corr,
    "edges": {"source": src_i.tolist(), "target": dst_i.tolist()},
}
(out / "pbmc.json").write_text(json.dumps(data, separators=(",", ":")))
for f in ["pbmc.json", "pbmc-panel.f32"]:
    print(f, round((out / f).stat().st_size / 1e6, 2), "MB")
