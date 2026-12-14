# Generated single-cell data, laid out like a UMAP of a cortex sample. The
# cells are not real. Each type has a share of the cells and a stretch of the
# map from (x0, y0) to (x1, y1), bent sideways by `bend` and blurred by
# `width`. With `skew` above 1 most cells sit at the end of the stretch and
# a thin trail leads back to its start: here the trail from OPC to Oligo is
# the path of maturing oligodendrocytes. `umi` is the median UMI count of the
# type, and `depth` its depth in the cortex (0 at the surface, 1 in the white
# matter; NA for glia found at any depth).
generate_cells <- function(n = 3000) {
  types <- read.table(header = TRUE, text = '
    type      class      share   x0   y0    x1   y1 bend width skew   umi depth
    "L2/3 IT" excitatory  0.17 -9.0  1.0  -5.5  5.5  1.2  0.55    1  9000  0.22
    "L4/5 IT" excitatory  0.10 -5.0  6.0  -1.0  7.5  0.3  0.50    1 10000  0.45
    "L6 IT"   excitatory  0.06 -0.5  7.5   2.5  6.0  0.3  0.45    1  9500  0.75
    "L5 ET"   excitatory  0.02 -3.0 11.0  -3.0 11.0  0.0  0.45    1 14000  0.58
    "L6 CT"   excitatory  0.08  4.5  9.0   6.5  7.0  0.0  0.65    1  8500  0.82
    Pvalb     inhibitory  0.05 -8.0 -1.5  -6.5 -3.5  0.3  0.60    1  8000  0.55
    Sst       inhibitory  0.04 -5.5 -4.0  -4.5 -6.0  0.0  0.60    1  7500  0.60
    Vip       inhibitory  0.04 -9.5 -6.0 -10.0 -8.5  0.0  0.55    1  7000  0.30
    Astro     glia        0.09  6.0  1.0   8.0 -2.0  0.8  0.80    1  4500    NA
    OPC       glia        0.04  3.0 -5.5   3.0 -5.5  0.0  0.60    1  4000    NA
    Oligo     glia        0.28  3.5 -6.0  10.5 -9.0 -1.0  0.65    3  3500  0.93
    Micro     glia        0.03 11.5  4.5  11.5  4.5  0.0  0.40    1  3000    NA
  ')
  k <- sample(nrow(types), n, replace = TRUE, prob = types$share)
  ty <- types[k, ]
  anywhere <- is.na(ty$depth)
  ty$depth[anywhere] <- runif(sum(anywhere))
  # Place along the stretch, bend sideways, then blur within a disc.
  t <- runif(n)^(1 / ty$skew)
  dx <- ty$x1 - ty$x0
  dy <- ty$y1 - ty$y0
  len <- pmax(sqrt(dx^2 + dy^2), 1e-9)
  side <- ty$bend * sin(pi * t)
  r <- ty$width * (1.6 * sqrt(runif(n)) + abs(rnorm(n, sd = 0.3)))
  a <- runif(n, 0, 2 * pi)
  cells <- data.frame(
    barcode = sprintf("cell%04d", seq_len(n)),
    x = ty$x0 + t * dx - side * dy / len + r * cos(a),
    y = ty$y0 + t * dy + side * dx / len + r * sin(a),
    cell_type = factor(ty$type, levels = types$type),
    class = ty$class,
    n_umi = round(rlnorm(n, log(ty$umi), 0.35)),
    depth = pmin(pmax(rnorm(n, ty$depth, 0.05), 0), 1)
  )
  # Marker genes, in UMIs per 10,000 in the types that express them and a
  # trace in the rest. Negative binomial counts give the zeros of single-cell
  # data. MBP rises along the trail from OPC to mature Oligo.
  markers <- list(
    SLC17A7 = c("L2/3 IT" = 6, "L4/5 IT" = 8, "L6 IT" = 5, "L5 ET" = 12,
                "L6 CT" = 7),
    GAD1 = c(Pvalb = 12, Sst = 9, Vip = 5),
    AQP4 = c(Astro = 10),
    PDGFRA = c(OPC = 6, Oligo = 0.3),
    MBP = c(Oligo = 30, OPC = 1),
    CX3CR1 = c(Micro = 8)
  )
  for (gene in names(markers)) {
    rate <- markers[[gene]][as.character(cells$cell_type)]
    rate[is.na(rate)] <- 0.05
    if (gene == "MBP") rate <- rate * ifelse(cells$cell_type == "Oligo", t, 1)
    counts <- rnbinom(n, mu = rate * cells$n_umi / 1e4, size = 1.5)
    cells[[gene]] <- round(log1p(counts / cells$n_umi * 1e4), 3)
  }
  cells
}
