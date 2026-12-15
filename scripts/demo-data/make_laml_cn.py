"""Build the TCGA LAML copy number data in docs/data/laml-cn.json and
docs/data/laml-gistic.json.

Sources: the copy number files of TCGA LAML as shipped in the R package
maftools (MIT), all on hg19 (GRCh37):

- TCGA.AB.3009.hg19.seg.txt: the CBS segments of one patient, with the
  number of probes and the mean log2 ratio of each.
- LAML_CBS_segments.tsv.gz: the CBS segments of the cohort, with the
  number of markers and the segment mean of each.
- scores.gistic: the GISTIC 2.0 G-score and -log10 q-value of each region,
  for amplifications and deletions.
- all_lesions.conf_99.txt, amp_genes.conf_99.txt and
  del_genes.conf_99.txt: the GISTIC peaks, their cytobands and q-values,
  and the genes in each wide peak.

The files number chromosome X as 23 in some places and name it X in
others; both are written as X here. Nothing else is changed: positions
and values are those of the files.

Writes to <out_dir>:
- laml-cn.json: the segments of TCGA-AB-3009 and of the cohort.
- laml-gistic.json: the GISTIC regions and peaks.

Peak memory is under 100 MB: the largest input holds 6,470 rows.

Usage:
  uv run python scripts/demo-data/make_laml_cn.py <maftools_extdata> <out_dir>

The maftools folder is the one that
  Rscript -e 'cat(system.file("extdata", package = "maftools"))'
prints.
"""

import csv
import gzip
import json
import re
import sys
from pathlib import Path

if len(sys.argv) != 3:
    sys.exit("usage: make_laml_cn.py <maftools_extdata> <out_dir>")
src, out = (Path(a) for a in sys.argv[1:])
out.mkdir(parents=True, exist_ok=True)

# hg19 lengths, the ends of the last cytoband of each chromosome in
# maftools' hg19_cytobands.tsv.gz, to check that the files are on hg19.
lengths = {}
with gzip.open(src / "hg19_cytobands.tsv.gz", "rt") as f:
    for r in csv.DictReader(f, delimiter="\t"):
        c = r["#chrom"].removeprefix("chr")
        lengths[c] = max(lengths.get(c, 0), int(r["chromEnd"]))


def chrom(c: str) -> str:
    c = c.strip().removeprefix("chr")
    return {"23": "X", "24": "Y"}.get(c, c)


def rows(path: Path):
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", newline="") as f:
        yield from csv.DictReader(f, delimiter="\t")


def check(name: str, ch: list, end: list) -> int:
    """The rows past the end of their hg19 chromosome."""
    past = sum(1 for c, e in zip(ch, end) if e > lengths[c])
    print(f"{name}: {len(ch)} rows, {past} past the end of hg19")
    return past


# One patient.
seg = list(rows(src / "TCGA.AB.3009.hg19.seg.txt"))
sample = {
    "name": seg[0]["Sample"],
    "chrom": [chrom(r["Chromosome"]) for r in seg],
    "start": [int(r["Start"]) for r in seg],
    "end": [int(r["End"]) for r in seg],
    "probes": [int(r["Num_Probes"]) for r in seg],
    "value": [float(r["Segment_Mean"]) for r in seg],
}
check("TCGA-AB-3009", sample["chrom"], sample["end"])

# The cohort, in the order of the file.
cbs = list(rows(src / "LAML_CBS_segments.tsv.gz"))
names = list(dict.fromkeys(r["Sample"] for r in cbs))
index = {s: i for i, s in enumerate(names)}
cohort = {
    "samples": names,
    "sample": [index[r["Sample"]] for r in cbs],
    "chrom": [chrom(r["Chromosome"]) for r in cbs],
    "start": [int(r["Start.bp"]) for r in cbs],
    "end": [int(r["End.bp"]) for r in cbs],
    "markers": [int(r["Num.Markers"]) for r in cbs],
    "value": [float(r["Seg.CN"]) for r in cbs],
}
check("cohort", cohort["chrom"], cohort["end"])
print(f"cohort: {len(names)} patients")

# GISTIC regions, amplifications and deletions.
scores = list(rows(src / "scores.gistic"))
gistic = {
    "type": [r["Type"] for r in scores],
    "chrom": [chrom(r["Chromosome"]) for r in scores],
    "start": [int(r["Start"]) for r in scores],
    "end": [int(r["End"]) for r in scores],
    "gscore": [float(r["G-score"]) for r in scores],
    "nlq": [float(r["-log10(q-value)"]) for r in scores],
}
check("scores.gistic", gistic["chrom"], gistic["end"])

# GISTIC peaks: the rows of all_lesions without the CN values copies.
LIMITS = re.compile(r"chr(\w+):(\d+)-(\d+)")


def limits(text: str):
    m = LIMITS.match(text.strip())
    return chrom(m.group(1)), int(m.group(2)), int(m.group(3))


def genes_by_band(path: Path) -> dict:
    """The genes of each wide peak, by cytoband, in the file's order."""
    with open(path, newline="") as f:
        table = list(csv.reader(f, delimiter="\t"))
    bands = table[0][1:]
    out = {b: [] for b in bands if b}
    for line in table[4:]:
        for b, g in zip(bands, line[1:]):
            if b and g.strip():
                out[b].append(g.strip())
    return out


amp_genes = genes_by_band(src / "amp_genes.conf_99.txt")
del_genes = genes_by_band(src / "del_genes.conf_99.txt")
peaks = {k: [] for k in ("type", "cytoband", "chrom", "start", "end",
                         "peakStart", "peakEnd", "q", "genes")}
for r in rows(src / "all_lesions.conf_99.txt"):
    name = r["Unique Name"]
    if "CN values" in name:
        continue
    kind = "Amp" if name.startswith("Amplification") else "Del"
    band = r["Descriptor"].strip()
    c, a, b = limits(r["Wide Peak Limits"])
    _, pa, pb = limits(r["Peak Limits"])
    peaks["type"].append(kind)
    peaks["cytoband"].append(band)
    peaks["chrom"].append(c)
    peaks["start"].append(a)
    peaks["end"].append(b)
    peaks["peakStart"].append(pa)
    peaks["peakEnd"].append(pb)
    peaks["q"].append(float(r["q values"]))
    peaks["genes"].append((amp_genes if kind == "Amp" else del_genes)[band])
print(f"peaks: {len(peaks['type'])}")

compact = {"separators": (",", ":")}
(out / "laml-cn.json").write_text(
    json.dumps({"genome": "hg19", "sample": sample, "cohort": cohort}, **compact)
)
(out / "laml-gistic.json").write_text(
    json.dumps({"genome": "hg19", "scores": gistic, "peaks": peaks}, **compact)
)
for f in ("laml-cn.json", "laml-gistic.json"):
    print(f, (out / f).stat().st_size, "bytes")
