"""Build the type 2 diabetes GWAS extract in docs/data/gwas-t2d.json and
docs/data/gwas-t2d.bin.

Source: the GWAS Catalog study GCST90468151, type 2 diabetes in 394,626
UK Biobank participants of European ancestry (Loya et al. 2025, Nature
Genetics 57(2): 461-468, doi:10.1038/s41588-024-02044-7). The input is
its harmonised summary statistics file, GCST90468151.h.tsv.gz, on GRCh38,
which the GWAS Catalog releases under CC0 1.0.

The extract keeps every variant with p < 1e-3, and of the others the one
with the smallest p-value in each cell of a grid: 3 Mb along each
chromosome by 0.1 in -log10 p. At the default size of the plot a cell is
about one pixel wide and one pixel tall, so the extract draws the same
picture as the whole file. This is the thinning of manhattan_thin() in the
R and Python packages, with a coarser grid to keep the file small.

Writes to <out_dir>:
- gwas-t2d.bin: the positions of the kept variants as little-endian
  uint32, then their -log10 p-values times 1000, rounded, as little-endian
  uint16. The variants are in the order of the file: by chromosome, then
  by position.
- gwas-t2d.json: the study, the number of variants of each chromosome in
  the extract, and the rsID of each variant with p < 1e-5.

With --full <path>, it also writes every variant of the file to <path>:
the chromosome of each as uint8, then the positions as uint32 and the
-log10 p-values as float32, for the scale test of the plot in the browser.
That file is not committed.

Peak memory: the file is read in chunks of 1,000,000 rows of four columns
(about 150 MB with the rsID strings), and the kept arrays of all
12.8 million variants take 9 bytes each (115 MB). Under 1 GB.

Usage:
  uv run --with pandas python scripts/demo-data/make_gwas_t2d.py \
      <GCST90468151.h.tsv.gz> <out_dir> [--full <path>]
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

KEEP_P = 1e-3
BIN_BP = 3_000_000
STEP = 0.1
RSID_P = 1e-5

ap = argparse.ArgumentParser()
ap.add_argument("sumstats")
ap.add_argument("out_dir")
ap.add_argument("--full")
args = ap.parse_args()

chroms, poss, nlps, rsids, rsid_at = [], [], [], [], []
offset = 0
reader = pd.read_csv(
    args.sumstats,
    sep="\t",
    usecols=["chromosome", "base_pair_location", "p_value", "rsid"],
    dtype={"chromosome": str, "rsid": str},
    chunksize=1_000_000,
)
for chunk in reader:
    p = chunk["p_value"].to_numpy(dtype=float)
    ok = np.isfinite(p) & (p > 0)
    chunk = chunk[ok]
    p = p[ok]
    nlp = -np.log10(p)
    chroms.append(chunk["chromosome"].to_numpy())
    poss.append(chunk["base_pair_location"].to_numpy(dtype=np.uint32))
    nlps.append(nlp.astype(np.float32))
    strong = np.flatnonzero(p < RSID_P)
    rsid_at.append(strong + offset)
    rsids.extend(chunk["rsid"].to_numpy()[strong].tolist())
    offset += len(chunk)

chrom = np.concatenate(chroms)
pos = np.concatenate(poss)
nlp = np.concatenate(nlps)
rsid_at = np.concatenate(rsid_at)
del chroms, poss, nlps
names = list(dict.fromkeys(chrom.tolist()))
code = np.zeros(len(chrom), dtype=np.uint8)
for k, name in enumerate(names):
    code[chrom == name] = k
del chrom
print(f"{len(pos):,} variants on {len(names)} chromosomes")

if args.full:
    with open(args.full, "wb") as f:
        f.write(code.tobytes())
        f.write(pos.astype("<u4").tobytes())
        f.write(nlp.astype("<f4").tobytes())
    Path(args.full).with_suffix(".json").write_text(
        json.dumps({"chromosomes": names, "n": len(pos)})
    )
    print(f"wrote {args.full}")

# One variant per cell of the grid, the one with the smallest p-value, and
# every variant with p < KEEP_P.
cell = (
    code.astype(np.int64) * 1_000_000_000
    + (pos // BIN_BP).astype(np.int64) * 10_000
    + np.floor(nlp / STEP).astype(np.int64)
)
order = np.lexsort((-nlp, cell))
first = np.ones(len(order), dtype=bool)
first[1:] = cell[order][1:] != cell[order][:-1]
keep = np.zeros(len(pos), dtype=bool)
keep[order[first]] = True
keep |= nlp > -np.log10(KEEP_P)
idx = np.flatnonzero(keep)
print(f"kept {len(idx):,}")

counts = [int(np.sum(code[idx] == k)) for k in range(len(names))]
where = {int(i): k for k, i in enumerate(idx)}
rsid_pairs = [(where[int(i)], r) for i, r in zip(rsid_at, rsids) if int(i) in where]
# uint16 holds -log10 p up to 65.5.
assert float(nlp[idx].max()) < 65.5
out = Path(args.out_dir)
with open(out / "gwas-t2d.bin", "wb") as f:
    f.write(pos[idx].astype("<u4").tobytes())
    f.write(np.round(nlp[idx] * 1000).astype("<u2").tobytes())
meta = {
    "study": "GCST90468151",
    "trait": "type 2 diabetes",
    "samples": 394626,
    "genome": "hg38",
    "variants": int(len(pos)),
    "chromosomes": names,
    "counts": counts,
    "rsidAt": [a for a, _ in rsid_pairs],
    "rsid": [r for _, r in rsid_pairs],
}
(out / "gwas-t2d.json").write_text(json.dumps(meta, separators=(",", ":")))
for name in ("gwas-t2d.bin", "gwas-t2d.json"):
    print(f"{name}: {(out / name).stat().st_size:,} B")
