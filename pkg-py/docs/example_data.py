"""Real data for the pages of the plotomics docs.

Every page loads its data through this module, so a renamed file changes
one line here. Most files sit in docs/data/ at the root of the repository,
and docs/data/README.md gives their sources, terms and rebuild scripts. Set
the environment variable PLOTOMICS_DOCS_DATA to read the same files from
another folder.

- airway: Himes et al. 2014, via Bioconductor, tested with DESeq2.
- TCGA LAML: the MAF, the clinical table and the protein domains, as
  shipped in maftools. The MAF and the clinical table are read from the
  maftools repository, the way a reader of the pages can read them.
- AML1: clonevol data(aml1), GPL-3, Ding et al. 2012.
- PBMC 3k: 10x Genomics, CC BY 4.0, as processed in the scanpy tutorial.
- Visium adult mouse brain: 10x Genomics, CC BY 4.0, as processed for the
  squidpy tutorials.
- HFF Micro-C: Krietenstein et al. 2020, from the cooltools test data.
- STRING: version 12.5, CC BY 4.0, Szklarczyk et al. 2025.
"""

from __future__ import annotations

import json
import os
from functools import cache
from pathlib import Path

import numpy as np
import pandas as pd

DOCS = Path(__file__).resolve().parent
DATA = Path(os.environ.get("PLOTOMICS_DOCS_DATA", DOCS.parents[1] / "docs" / "data"))
FILES = {
    "airway": "airway.json",
    "laml": "laml.json",
    "aml1": "aml1-clones.json",
    "pbmc": "pbmc.json",
    "visium": "visium.json",
    "visium_image": "visium-hne.jpg",
    "hic": "hic.json",
    "hic_counts": "hic-counts.u16",
    "pbmc_panel": "pbmc-panel.f32",
    "string": "string.json",
}
MAFTOOLS = "https://raw.githubusercontent.com/PoisonAlien/maftools/master/inst/extdata/"
# Where scanpy keeps the files it downloads for the single-cell page.
SCANPY_DIR = Path(os.environ.get("PLOTOMICS_SCANPY_DATA", DOCS / ".cache" / "scanpy"))
# scanpy makes this folder without its parents, and a fresh checkout has no
# .cache folder, so it is made here.
SCANPY_DIR.mkdir(parents=True, exist_ok=True)


@cache
def _json(name: str) -> dict:
    return json.loads((DATA / FILES[name]).read_text(encoding="utf-8"))


def airway_results() -> pd.DataFrame:
    """DESeq2 results of the airway study, dexamethasone against untreated.

    One row per gene that DESeq2 gave an adjusted p-value, with the columns
    of a DESeq2 results table: ``gene`` (the symbol), ``baseMean``,
    ``log2FoldChange``, ``padj`` and the chromosome ``chrom``.
    """
    v = _json("airway")["volcano"]
    return pd.DataFrame(
        {
            "gene": v["gene"],
            "baseMean": v["baseMean"],
            "log2FoldChange": v["lfc"],
            "padj": np.power(10.0, -np.asarray(v["nlp"], dtype=float)),
            "chrom": v["chrom"],
        }
    )


def airway_top_genes() -> tuple[pd.DataFrame, pd.DataFrame]:
    """The 40 airway genes with the smallest adjusted p-value.

    Returns their variance-stabilised expression, z-scored by gene, as a
    genes x samples frame, and the sample table with the ``cell`` line and
    the treatment ``dex`` (``trt`` or ``untrt``) of each sample.
    """
    h = _json("airway")["heat"]
    values = np.asarray(h["values"], dtype=float).reshape(
        len(h["genes"]), len(h["samples"])
    )
    expr = pd.DataFrame(values, index=h["genes"], columns=h["samples"])
    samples = pd.DataFrame({"cell": h["cell"], "dex": h["dex"]}, index=h["samples"])
    return expr, samples


def laml_maf() -> pd.DataFrame:
    """The somatic mutations of the TCGA LAML cohort, one row per mutation."""
    return pd.read_csv(MAFTOOLS + "tcga_laml.maf.gz", sep="\t", comment="#")


def laml_clinical() -> pd.DataFrame:
    """The clinical table of TCGA LAML: FAB subtype and overall survival."""
    return pd.read_csv(MAFTOOLS + "tcga_laml_annot.tsv", sep="\t")


def laml_protein(gene: str) -> tuple[int, pd.DataFrame]:
    """Length and Pfam domains of the longest RefSeq protein of ``gene``.

    The domains come from the protein domain table of maftools, kept for
    DNMT3A, FLT3, NPM1, IDH2, TP53 and RUNX1.
    """
    for entry in _json("laml")["lollipops"]:
        if entry["gene"] == gene:
            return int(entry["length"]), pd.DataFrame(entry["domains"])
    raise KeyError(f"no protein domains kept for {gene}")


def laml_survival() -> dict:
    """Kaplan-Meier fits of TCGA LAML by FAB subtype, from R's survival.

    A dict with the ``curves`` (time in months, survival, confidence band
    and subtype), the ``censored`` patients, the times and counts of the
    at-risk table, and the log-rank ``p_label``.
    """
    k = _json("laml")["km"]
    groups = k["groups"]
    times = k["riskTimes"]
    return {
        "curves": pd.DataFrame(
            {
                "time": k["time"],
                "surv": k["surv"],
                "lower": k["lower"],
                "upper": k["upper"],
                "group": k["group"],
            }
        ),
        "censored": pd.DataFrame(
            {"time": k["censorTime"], "surv": k["censorSurv"], "group": k["censorGroup"]}
        ),
        "groups": groups,
        "risk_times": times,
        "risk_counts": np.asarray(k["riskCounts"]).reshape(len(groups), len(times)),
        "p_label": k["pLabel"],
    }


def aml1_clones() -> dict:
    """The clones of AML1, a relapsed acute myeloid leukaemia (Ding et al. 2012).

    As clonevol ships it in ``data(aml1)``. A dict with the ``clones``, the
    five clones with their ``parent`` (missing for the founding clone) and the
    ``color`` clonevol gave them; the ``fractions``, the cell fraction of
    each clone in the primary tumour and at relapse in percent, clones by
    samples, from clonevol's ``generateFishplotInputs()``; and the
    ``variants``, the 378 variants with their ``cluster``, ``gene`` ("-"
    for none), ``driver`` flag and VAF in each sample in percent.
    """
    a = _json("aml1")
    c = a["clones"]
    v = a["variants"]
    return {
        "clones": pd.DataFrame(
            {"clone": c["id"], "parent": c["parent"], "color": c["color"]}
        ),
        "fractions": pd.DataFrame(
            c["fraction"], index=c["id"], columns=a["sampleNames"], dtype=float
        ),
        "variants": pd.DataFrame(
            {
                "cluster": v["cluster"],
                "gene": v["gene"],
                "driver": v["driver"],
                "vaf_primary": v["vafP"],
                "vaf_relapse": v["vafR"],
            }
        ),
    }


def pbmc_cells() -> pd.DataFrame:
    """The 2,638 cells of PBMC 3k, one row per cell.

    Columns: ``barcode``, the UMAP coordinates ``umap_1`` and ``umap_2``,
    ``cell_type`` (the louvain cell types of the scanpy tutorial),
    ``lineage``, the UMI count ``n_counts``, and the log-normalised
    expression of seven marker genes.
    """
    p = _json("pbmc")
    umap = np.asarray(p["umap"]).reshape(-1, 2)
    cells = pd.DataFrame(
        {
            "barcode": p["barcodes"],
            "umap_1": umap[:, 0],
            "umap_2": umap[:, 1],
            "cell_type": pd.Categorical(
                [p["types"][k] for k in p["type"]], categories=p["types"]
            ),
            "lineage": pd.Categorical(
                [p["lineages"][k] for k in p["lineage"]], categories=p["lineages"]
            ),
            "n_counts": p["nCounts"],
        }
    )
    for gene, values in p["markerValues"].items():
        cells[gene] = values
    return cells


def pbmc_marker_summary() -> pd.DataFrame:
    """Mean expression and percent of cells expressing, per gene and cell type.

    The genes are the top markers of each cell type in the scanpy tutorial.
    One row per gene and cell type, with ``gene``, ``cell_type``, ``mean``
    and ``pct``.
    """
    p = _json("pbmc")
    rows = []
    for t, means, pcts in zip(p["types"], p["typeMean"], p["typePct"]):
        for g, m, s in zip(p["panel"], means, pcts):
            rows.append((g, t, m, s))
    out = pd.DataFrame(rows, columns=["gene", "cell_type", "mean", "pct"])
    out["gene"] = pd.Categorical(out["gene"], categories=p["panel"])
    out["cell_type"] = pd.Categorical(out["cell_type"], categories=p["types"])
    return out


def pbmc_neighbors() -> pd.DataFrame:
    """The nearest-neighbour graph of the scanpy tutorial, each edge once."""
    p = _json("pbmc")
    barcodes = np.asarray(p["barcodes"])
    return pd.DataFrame(
        {
            "source": barcodes[p["edges"]["source"]],
            "target": barcodes[p["edges"]["target"]],
        }
    )


def pbmc_panel() -> pd.DataFrame:
    """The log-normalised expression of 49 marker genes in every cell of PBMC 3k.

    A cells x genes frame with the barcodes as the index.
    """
    p = _json("pbmc")
    values = np.fromfile(DATA / FILES["pbmc_panel"], dtype="<f4")
    return pd.DataFrame(
        values.reshape(-1, len(p["panel"])), index=p["barcodes"], columns=p["panel"]
    )


def pbmc_shared_genes() -> dict:
    """Genes detected in at least 20 percent of the cells of each cell type.

    The intersections of those gene sets, ready for ``Upset``: ``size``,
    ``membership``, ``sets``, ``set_sizes`` and ``total``.
    """
    u = _json("pbmc")["upset"]
    n_sets = len(u["sets"])
    return {
        "size": np.asarray(u["size"]),
        "membership": np.asarray(u["membership"], dtype=bool).reshape(-1, n_sets),
        "sets": u["sets"],
        "set_sizes": np.asarray(u["setSizes"]),
        "total": u["total"],
    }


def visium_mouse_brain() -> tuple[pd.DataFrame, Path, float]:
    """A Visium section of an adult mouse brain, with its H&E image.

    Returns the spots, the path of the image and the spot diameter. The
    spots have ``x`` and ``y`` in pixels of the image, the brain ``region``
    of the squidpy tutorial, and the log-normalised expression of Hpca and
    Mbp.
    """
    v = _json("visium")
    spots = pd.DataFrame(
        {
            "x": v["x"],
            "y": v["y"],
            "region": pd.Categorical(
                [v["regions"][k] for k in v["region"]], categories=v["regions"]
            ),
            **v["genes"],
        }
    )
    return spots, DATA / FILES["visium_image"], float(v["spotDiameter"])


def string_network() -> tuple[pd.DataFrame, pd.DataFrame]:
    """The STRING network of the airway genes that respond to dexamethasone.

    STRING version 12.5, human, the functional network at a combined score
    of 0.7 or more, for the airway genes at an adjusted p-value under 0.01
    with an absolute log2 fold change of 1 or more, as the STRING API
    returned it. Returns the genes STRING mapped, with ``gene`` and
    ``string_id``, and the edges, each pair of genes once, with ``source``,
    ``target`` and the combined ``score`` from 0 to 1.
    """
    s = _json("string")
    genes = np.asarray(s["genes"])
    return (
        pd.DataFrame({"gene": s["genes"], "string_id": s["stringId"]}),
        pd.DataFrame(
            {
                "source": genes[s["edges"]["a"]],
                "target": genes[s["edges"]["b"]],
                "score": s["edges"]["score"],
            }
        ),
    )


def hic_region() -> dict:
    """Balanced Micro-C contacts of human foreskin fibroblasts on chr17.

    A dict with the ``matrix`` (512 x 512 bins of 10 kb, balanced as cooler
    balances it, NaN for a masked bin), the ``chrom``, the ``start`` of the
    first bin and the ``bin_size``.
    """
    h = _json("hic")
    n = int(h["n"])
    counts = np.fromfile(DATA / FILES["hic_counts"], dtype="<u2").astype(float)
    matrix = np.zeros((n, n))
    matrix[np.triu_indices(n)] = counts
    matrix = matrix + np.triu(matrix, 1).T
    weight = np.asarray(h["weight"], dtype=float)
    return {
        "matrix": matrix * weight[:, None] * weight[None, :],
        "chrom": h["chrom"],
        "start": int(h["start"]),
        "bin_size": int(h["binSize"]),
    }
