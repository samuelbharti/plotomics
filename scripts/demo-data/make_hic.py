"""Build the Micro-C demo data in docs/data/.

Source: test.mcool of the cooltools test data: Micro-C of human foreskin
fibroblasts (HFF) from Krietenstein et al. 2020, chromosomes 2 and 17 on
hg38. cooltools downloads it with cooltools.download_data("HFF_MicroC"),
from https://osf.io/3h9js/download.

Writes two files to <out_dir>, for chr17:65,280,000-70,400,000 in 512
bins of 10 kb:
  hic.json        the region, the bin size and the balancing weight of
                  each bin
  hic-counts.u16  the raw contact counts of the upper triangle, row by row
                  (bin i with bins i to 511), little-endian uint16

The balanced contact of bins i and j is count * weight[i] * weight[j], as
cooler computes it. Peak memory is under 500 MB.

Usage:
  uv run --with cooler python scripts/demo-data/make_hic.py \
      <test.mcool> <out_dir>
"""

import json
import sys
from pathlib import Path

import cooler
import numpy as np

if len(sys.argv) != 3:
    sys.exit("usage: make_hic.py <test.mcool> <out_dir>")
src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)

CHROM, START, END, BIN = "chr17", 65_280_000, 70_400_000, 10_000
region = f"{CHROM}:{START}-{END}"
c = cooler.Cooler(f"{src}::/resolutions/{BIN}")
raw = c.matrix(balance=False).fetch(region)
weight = c.bins().fetch(region)["weight"].to_numpy()
n = raw.shape[0]
assert n == (END - START) // BIN, n
assert raw.max() < 2**16, raw.max()
upper = raw[np.triu_indices(n)]
(out / "hic-counts.u16").write_bytes(upper.astype("<u2").tobytes())
data = {
    "chrom": CHROM,
    "start": START,
    "binSize": BIN,
    "n": n,
    "weight": [None if np.isnan(w) else float(f"{w:.6g}") for w in weight],
}
(out / "hic.json").write_text(json.dumps(data, separators=(",", ":")))
print(
    "bins:",
    n,
    "max count:",
    int(raw.max()),
    "masked bins:",
    int(np.isnan(weight).sum()),
)
for f in ["hic.json", "hic-counts.u16"]:
    print(f, round((out / f).stat().st_size / 1e3), "KB")
