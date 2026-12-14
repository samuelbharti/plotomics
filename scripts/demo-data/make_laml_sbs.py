"""Build the TCGA LAML mutation spectrum in docs/data/sbs.json.

Sources: the TCGA LAML somatic mutations and clinical table as shipped in
the R package maftools (tcga_laml.maf.gz and tcga_laml_annot.tsv, on
GRCh37), and the UCSC hg19 genome sequence for the base on each side of
every SNV (hg19.2bit, from
https://hgdownload.soe.ucsc.edu/goldenPath/hg19/bigZips/hg19.2bit).

Each SNV is counted on the strand where its reference base is C or T: a
change of a G or an A is read on the other strand, with its context
reverse-complemented. The 96 contexts are in the usual order: the six
substitution classes, then the base before, then the base after.

Writes sbs.json to <out_dir>: the 96 labels and their classes, and the
counts of the whole cohort and of each FAB subtype, with the number of
patients and SNVs in each.

Peak memory is under 100 MB: the 2bit file is not loaded, only read at
the three bases of each SNV.

Usage:
  uv run python scripts/demo-data/make_laml_sbs.py \
      <tcga_laml.maf.gz> <tcga_laml_annot.tsv> <hg19.2bit> <out_dir>

The two maftools files are in the folder that
  Rscript -e 'cat(system.file("extdata", package = "maftools"))'
prints.
"""

import bisect
import csv
import gzip
import json
import struct
import sys
from collections import Counter
from pathlib import Path
from typing import BinaryIO

if len(sys.argv) != 5:
    sys.exit(
        "usage: make_laml_sbs.py <tcga_laml.maf.gz> <tcga_laml_annot.tsv> "
        "<hg19.2bit> <out_dir>"
    )
maf_path, annot_path, ref_path, out = (Path(a) for a in sys.argv[1:])
out.mkdir(parents=True, exist_ok=True)


class TwoBit:
    """Reads single bases of an open .2bit file (version 0) by seeking."""

    def __init__(self, f: BinaryIO):
        self.f = f
        sig, version, count, _ = struct.unpack("<IIII", self.f.read(16))
        if sig != 0x1A412743 or version != 0:
            sys.exit("the reference is not a version 0 .2bit file")
        self.offset = {}
        for _ in range(count):
            n = self.f.read(1)[0]
            name = self.f.read(n).decode()
            (self.offset[name],) = struct.unpack("<I", self.f.read(4))
        self.records = {}

    def _record(self, chrom: str):
        if chrom not in self.records:
            f = self.f
            f.seek(self.offset[chrom])
            size, nblocks = struct.unpack("<II", f.read(8))
            starts = list(struct.unpack(f"<{nblocks}I", f.read(4 * nblocks)))
            sizes = list(struct.unpack(f"<{nblocks}I", f.read(4 * nblocks)))
            (masks,) = struct.unpack("<I", f.read(4))
            # Skip the lower-case mask blocks and the reserved word.
            f.seek(8 * masks + 4, 1)
            self.records[chrom] = (size, starts, sizes, f.tell())
        return self.records[chrom]

    def base(self, chrom: str, pos: int) -> str:
        """The base at 0-based `pos`, upper case, N inside an N block."""
        size, starts, sizes, dna = self._record(chrom)
        if not 0 <= pos < size:
            return "N"
        k = bisect.bisect_right(starts, pos) - 1
        if k >= 0 and pos < starts[k] + sizes[k]:
            return "N"
        self.f.seek(dna + pos // 4)
        byte = self.f.read(1)[0]
        return "TCAG"[(byte >> (6 - 2 * (pos % 4))) & 3]


COMPLEMENT = str.maketrans("ACGT", "TGCA")
CLASSES = ["C>A", "C>G", "C>T", "T>A", "T>C", "T>G"]
BASES = "ACGT"
labels = [f"{a}[{c}]{b}" for c in CLASSES for a in BASES for b in BASES]
classes = [c for c in CLASSES for _ in range(16)]
index = {lab: i for i, lab in enumerate(labels)}

with open(annot_path, newline="") as f:
    fab = {
        r["Tumor_Sample_Barcode"]: r["FAB_classification"]
        for r in csv.DictReader(f, delimiter="\t")
    }

with gzip.open(maf_path, "rt") as f:
    rows = list(csv.DictReader((x for x in f if not x.startswith("#")), delimiter="\t"))


def contexts(ref: TwoBit):
    """Each SNV as (sample, context index), and the number left out."""
    snvs = []
    mismatch = 0
    for r in rows:
        if r["Variant_Type"] != "SNP":
            continue
        chrom = {"23": "X", "24": "Y"}.get(r["Chromosome"], r["Chromosome"])
        pos = int(r["Start_Position"]) - 1
        before, base, after = (
            ref.base(f"chr{chrom}", p) for p in (pos - 1, pos, pos + 1)
        )
        alt = r["Tumor_Seq_Allele2"]
        if alt == r["Reference_Allele"]:
            alt = r["Tumor_Seq_Allele1"]
        if base != r["Reference_Allele"] or "N" in (before, after) or alt not in BASES:
            mismatch += 1
            continue
        if base in "GA":
            before, base, after = (
                x.translate(COMPLEMENT) for x in (after, base, before)
            )
            alt = alt.translate(COMPLEMENT)
        snvs.append(
            (r["Tumor_Sample_Barcode"], index[f"{before}[{base}>{alt}]{after}"])
        )
    return snvs, mismatch


with open(ref_path, "rb") as fh:
    snvs, mismatch = contexts(TwoBit(fh))


def tally(keep):
    picked = [(s, k) for s, k in snvs if keep(s)]
    counts = Counter(k for _, k in picked)
    return {
        "patients": len({s for s, _ in picked}),
        "snvs": len(picked),
        "counts": [counts.get(k, 0) for k in range(96)],
    }


sets = [{"name": "All patients", **tally(lambda s: True)}]
# Patients without a FAB subtype ("NA" in the table) count in the cohort only.
for level in sorted({fab.get(s, "") for s, _ in snvs} - {"", "NA"}):
    sets.append({"name": level, **tally(lambda s, level=level: fab.get(s) == level)})

data = {
    "label": labels,
    "group": classes,
    "genome": "hg19",
    "sets": sets,
}
(out / "sbs.json").write_text(json.dumps(data, separators=(",", ":")))
print("SNVs:", len(snvs), "left out (reference differs or no context):", mismatch)
for s in sets:
    print(f"  {s['name']}: {s['patients']} patients, {s['snvs']} SNVs")
print("sbs.json", round((out / "sbs.json").stat().st_size / 1e3, 1), "KB")
