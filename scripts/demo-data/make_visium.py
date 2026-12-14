"""Build the Visium demo data in docs/data/.

Source: visium_hne_adata, the 10x Genomics Visium H&E section of an adult
mouse brain (V1_Adult_Mouse_Brain, CC BY 4.0) as processed for the squidpy
tutorials, with its region clusters. squidpy downloads it with
squidpy.datasets.visium_hne_adata(), from
https://exampledata.scverse.org/squidpy/visium_hne_adata.h5ad.

Writes two files to <out_dir>:
  visium.json     the spots in the pixels of the image, their region and
                  the expression of two genes (Hpca, Mbp)
  visium-hne.jpg  the high-resolution H&E image cropped to the tissue and
                  scaled down, with its grey background corrected to white

Peak memory is under 1 GB: the expression matrix is sparse, and the
high-resolution image is 2,000 x 1,921 x 3 float32.

Usage:
  uv run --with anndata --with pillow python scripts/demo-data/make_visium.py \
      <visium_hne_adata.h5ad> <out_dir>
"""

import json
import sys
from pathlib import Path

import anndata as ad
import numpy as np
from PIL import Image

if len(sys.argv) != 3:
    sys.exit("usage: make_visium.py <visium_hne_adata.h5ad> <out_dir>")
src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
a = ad.read_h5ad(src)

GENES = ["Hpca", "Mbp"]
HEIGHT = 800  # px of the image written
MARGIN = 12  # px of the high-resolution image kept around the spots

lib = a.uns["spatial"]["V1_Adult_Mouse_Brain"]
img = np.asarray(lib["images"]["hires"], dtype=np.float32)
scale = float(lib["scalefactors"]["tissue_hires_scalef"])
xy = np.asarray(a.obsm["spatial"], dtype=np.float64) * scale

# The slide background is grey in this image. Dividing by the colour of
# the slide around the tissue (the median of a strip along the top edge)
# makes it white and brightens the stain by the same factor.
background = np.median(img[:20].reshape(-1, 3), axis=0)
img = np.clip(img / background, 0, 1)

x0, y0 = np.floor(xy.min(axis=0) - MARGIN).astype(int)
x1, y1 = np.ceil(xy.max(axis=0) + MARGIN).astype(int)
x0, y0 = max(x0, 0), max(y0, 0)
x1, y1 = min(x1, img.shape[1]), min(y1, img.shape[0])
crop = img[y0:y1, x0:x1]
k = HEIGHT / crop.shape[0]
width = round(crop.shape[1] * k)
Image.fromarray((crop * 255).round().astype(np.uint8)).resize(
    (width, HEIGHT), Image.Resampling.LANCZOS
).save(out / "visium-hne.jpg", quality=80, optimize=True)

regions = a.obs["cluster"].astype(str).to_numpy()
levels = sorted(set(regions))
names = [r.replace("_", " ") for r in levels]
X = a[:, GENES].X
X = X.toarray() if hasattr(X, "toarray") else np.asarray(X)
data = {
    "x": [round(float(v), 1) for v in (xy[:, 0] - x0) * k],
    "y": [round(float(v), 1) for v in (xy[:, 1] - y0) * k],
    "regions": names,
    "region": [levels.index(r) for r in regions],
    "genes": {g: [round(float(v), 2) for v in X[:, j]] for j, g in enumerate(GENES)},
    "spotDiameter": round(
        float(lib["scalefactors"]["spot_diameter_fullres"]) * scale * k, 2
    ),
    "image": {"width": width, "height": HEIGHT},
}
(out / "visium.json").write_text(json.dumps(data, separators=(",", ":")))
print("spots:", a.n_obs, "regions:", len(levels), "image:", width, "x", HEIGHT)
for f in ["visium.json", "visium-hne.jpg"]:
    print(f, round((out / f).stat().st_size / 1e3), "KB")
