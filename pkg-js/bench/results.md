# Drawing speed

Measured on 2026-12-15 with `pnpm bench` in pkg-js: AMD Ryzen 7 7700X 8-Core Processor, 16 threads, 63 GB RAM, Windows 11 Education 10.0.26200; WebGL on ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Ti (0x00002803) Direct3D11 vs_5_0 ps_5_0, D3D11); HeadlessChrome 159.0.8154.6, headless, 1280 x 1024 px at a device pixel ratio of 1. CPU use of the machine over 5 s before the run: 8.4%.

Times in ms, rounded up, each the median of 5 runs after one warm-up.

First draw runs from the call that creates the plot to the end of the first frame that shows its marks. A frame time is the work of one frame of a scripted wheel zoom (90 frames), drag (a press and 90 moves) or pointer move (60 frames), with the wait for the GPU: the median, and the 95th percentile in brackets. The frame clock of the browser runs at 60 Hz, 16.7 ms a frame.

| Plot | Size | First draw | Zoom frame | Pan frame | Hover frame |
| --- | --- | ---: | ---: | ---: | ---: |
| volcano | 200,000 genes | 131 | 3.0 (p95 3.8) | 2.9 (p95 4.0) | 1.6 (p95 2.8) |
| embedding | 500,000 cells | 208 | 2.4 (p95 3.4) | 2.5 (p95 3.4) | 1.6 (p95 2.6) |
| embedding | 1,000,000 cells | 747 | 2.4 (p95 3.2) | 2.4 (p95 3.1) | 1.7 (p95 2.8) |
| heatmap | 1,000 x 1,000 cells | 49 | 4.8 (p95 5.8) | 3.7 (p95 5.6) | 2.9 (p95 5.2) |
| Hi-C map | 1,024 x 1,024 bins | 66 | 4.1 (p95 6.9) | 3.9 (p95 6.5) | 3.1 (p95 5.5) |
| network | 5,276 nodes, 42,406 edges | 2670 | 7.6 (p95 12) | 8.7 (p95 13) | 3.3 (p95 6.6) |
| network, positions given | 5,276 nodes, 42,406 edges | 136 | 4.9 (p95 8.1) | 7.2 (p95 11) | 3.4 (p95 6.3) |
| Manhattan plot | 1,000,000 variants, 7 labelled | 145 | 9.4 (p95 15) | 11 (p95 14) | 2.6 (p95 4.5) |
| oncoplot (canvas) | 1,200 patients x 60 genes | 15 |  |  | 1.7 (p95 2.9) |
| clustermap (canvas) | 49 genes x 2,638 cells, clustered | 68 |  |  | 1.9 (p95 3.1) |

network, 5,276 nodes, 42,406 edges: layout, 150 iterations, 2640 ms.

## The whole GWAS, once

Not part of `pnpm bench`: it needs the summary statistics file of the GWAS Catalog, which is not in the repository. `node bench/full-gwas.mjs <path to GCST90468151.h.tsv.gz>` reads it and times the plot the same way.

Measured on 2026-12-15, WebGL on ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Ti (0x00002803) Direct3D11 vs_5_0 ps_5_0, D3D11), the median of 5 runs after one warm-up. CPU use of the machine over 5 s before the run: 11.5%.

| Plot | Size | First draw | Zoom frame | Pan frame | Hover frame |
| --- | --- | ---: | ---: | ---: | ---: |
| Manhattan plot | 12,781,522 variants, 6 labelled | 1107 | 14 (p95 49) | 35 (p95 37) | 2.3 (p95 3.7) |
