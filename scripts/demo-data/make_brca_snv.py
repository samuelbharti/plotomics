"""Build docs/data/brca-snv.json, the SNVs of one breast cancer for the
rainfall plot.

Source: brca.maf.gz as shipped in the R package maftools (MIT), the
somatic mutations of the TCGA breast cancer TCGA-A8-A08B, all single
nucleotide variants. maftools draws them on hg19 in the rainfall plot
example of its vignette.

Writes <out_dir>/brca-snv.json with the sample, and the chromosome,
position, reference base and alternate base of each SNV, in the order of
the file. Nothing is changed. It adds the kataegis foci of the SNVs, as
`kataegis()` of the Python package finds them: the chromosome, start,
end, size and number of SNVs of each.

Peak memory is under 50 MB: the file holds 1,913 rows.

Usage:
  uv run python scripts/demo-data/make_brca_snv.py <brca.maf.gz> <out_dir>

The maftools folder is the one that
  Rscript -e 'cat(system.file("extdata", package = "maftools"))'
prints.
"""

import csv
import gzip
import importlib.util
import json
import sys
from pathlib import Path

# The kataegis rule of the Python package, a file with no other import.
_spec = importlib.util.spec_from_file_location(
    "plotomics_kataegis",
    Path(__file__).resolve().parents[2] / "pkg-py/src/plotomics/_kataegis.py",
)
_kataegis = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_kataegis)

maf, out_dir = sys.argv[1], Path(sys.argv[2])
with gzip.open(maf, "rt", encoding="utf-8") as f:
    rows = [
        r
        for r in csv.DictReader((x for x in f if not x.startswith("#")), delimiter="\t")
    ]
snv = [r for r in rows if r["Variant_Type"] == "SNP"]
samples = sorted({r["Tumor_Sample_Barcode"] for r in snv})
assert len(samples) == 1, samples
data = {
    "sample": samples[0],
    "genome": "hg19",
    "chrom": [r["Chromosome"] for r in snv],
    "pos": [int(r["Start_Position"]) for r in snv],
    "ref": [r["Reference_Allele"] for r in snv],
    "alt": [r["Tumor_Seq_Allele2"] for r in snv],
}
foci = _kataegis.kataegis_foci(data["chrom"], data["pos"])
data["kataegis"] = {k: foci[k] for k in ("chrom", "start", "end", "size", "snvs")}
(out_dir / "brca-snv.json").write_text(json.dumps(data, separators=(",", ":")))
print(
    f"{len(snv)} SNVs of {samples[0]}: {(out_dir / 'brca-snv.json').stat().st_size:,} B"
)
