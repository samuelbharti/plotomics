"""Build the TCGA LAML variants along the genome in
docs/data/laml-variants.json.

Source: tcga_laml.maf.gz, the somatic mutations of the TCGA acute myeloid
leukaemia study as shipped in the R package maftools (MIT), on GRCh37
(hg19). Each variant keeps its chromosome, its start position, its gene,
its class, its patient and its protein change, as the file gives them.

Writes docs/data/laml-variants.json: the genes, classes and patients as
lists of names, and for each variant the index of its gene, class and
patient in them.

Peak memory is under 50 MB: the file holds 2,207 variants.

Usage:
  uv run python scripts/demo-data/make_laml_variants.py <maftools_extdata> <out_dir>

The maftools folder is the one that
  Rscript -e 'cat(system.file("extdata", package = "maftools"))'
prints.
"""

import csv
import gzip
import json
import sys
from pathlib import Path


def main() -> None:
    extdata, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    with gzip.open(extdata / "tcga_laml.maf.gz", "rt", encoding="utf-8") as f:
        rows = [
            r
            for r in csv.DictReader(
                (line for line in f if not line.startswith("#")), delimiter="\t"
            )
        ]
    genes: dict[str, int] = {}
    classes: dict[str, int] = {}
    samples: dict[str, int] = {}

    def code(levels: dict[str, int], name: str) -> int:
        return levels.setdefault(name, len(levels))

    out = {
        "genome": "hg19",
        "genes": [],
        "classes": [],
        "samples": [],
        "gene": [],
        "class": [],
        "sample": [],
        "chrom": [],
        "pos": [],
        "change": [],
    }
    for r in rows:
        assert r["NCBI_Build"] == "37", r["NCBI_Build"]
        out["gene"].append(code(genes, r["Hugo_Symbol"]))
        out["class"].append(code(classes, r["Variant_Classification"]))
        out["sample"].append(code(samples, r["Tumor_Sample_Barcode"]))
        out["chrom"].append(r["Chromosome"])
        out["pos"].append(int(r["Start_Position"]))
        change = r.get("Protein_Change") or ""
        out["change"].append("" if change in ("NA", ".") else change)
    out["genes"] = list(genes)
    out["classes"] = list(classes)
    out["samples"] = list(samples)
    path = out_dir / "laml-variants.json"
    path.write_bytes(json.dumps(out, separators=(",", ":")).encode("utf-8"))
    print(
        path,
        path.stat().st_size,
        "bytes:",
        len(rows),
        "variants,",
        len(samples),
        "patients,",
        len(genes),
        "genes",
    )


if __name__ == "__main__":
    main()
