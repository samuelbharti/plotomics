# Generated spatial transcriptomics spots on a section of cortex, laid out
# as on a Visium slide: spots 55 um wide, on a hexagonal grid with 100 um
# from one spot centre to the next, kept where they fall on the tissue. The
# section is not real. Its top edge is the surface of the brain, and the
# layers run along it: L1 to L6, then the white matter (WM). The
# coordinates are pixels of a 600 x 600 image, at 0.1 px per um. MBP, a
# gene of the white matter, rises from L6 into the WM. The image is a drawn
# stand-in for the histology: the outline of the tissue, as an SVG data
# URI, so the example needs no file.
generate_spots <- function() {
  top <- function(x) 95 + 35 * sin(x / 95 + 0.5) + 12 * sin(x / 31)
  bottom <- function(x) 535 - 25 * sin(x / 70)
  # The grid: every other row shifted by half a spot.
  row <- rep(0:68, each = 60)
  x <- 10 * (rep(0:59, times = 69) + (row %% 2) / 2) + 5
  y <- 8.66 * row + 5
  keep <- x > 40 & x < 560 & y > top(x) & y < bottom(x)
  x <- x[keep]
  y <- y[keep]
  # Depth under the surface in px, a little ragged, gives the layer.
  depth <- y - top(x) + rnorm(length(x), sd = 5)
  layer <- cut(depth, c(-Inf, 30, 120, 155, 220, 290, Inf),
               labels = c("L1", "L2/3", "L4", "L5", "L6", "WM"))
  n_umi <- round(rlnorm(length(x), log(6000), 0.4))
  rate <- 1 + 44 / (1 + exp(-(depth - 290) / 15))
  counts <- rnbinom(length(x), mu = rate * n_umi / 1e4, size = 3)
  spots <- data.frame(
    barcode = sprintf("spot%04d", seq_along(x)),
    x = x,
    y = y,
    layer = layer,
    n_umi = n_umi,
    MBP = round(log1p(counts / n_umi * 1e4), 3)
  )
  edge <- seq(40, 560, by = 5)
  path <- paste0(
    "M", paste(edge, round(top(edge)), collapse = " L"),
    " L", paste(rev(edge), round(bottom(rev(edge))), collapse = " L"), " Z"
  )
  svg <- paste0(
    "<svg xmlns='http://www.w3.org/2000/svg' width='600' height='600'>",
    "<rect width='600' height='600' fill='#F4ECF0'/>",
    "<path d='", path, "' fill='#D9A9C4'/></svg>"
  )
  image <- paste0("data:image/svg+xml,", URLencode(svg, reserved = TRUE))
  list(spots = spots, image = image)
}
