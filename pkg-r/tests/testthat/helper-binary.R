# Plots for the tests of the binary payload, one per plot with numeric data,
# with missing values where the plot takes them. Values are multiples of
# 1/64, which float32 holds exactly, so a plot drawn from the binary payload
# can be compared with the one drawn from JSON number for number.
#
# The browser test pkg-js/test/browser/r-binary.test.ts reads the payloads
# from pkg-js/test/browser/fixtures/r-binary-payloads.json, and
# test-binary.R checks that file is what these plots send. To write it again,
# from the repository root:
#   Rscript -e "devtools::load_all('pkg-r'); source('pkg-r/tests/testthat/helper-binary.R'); write_binary_fixture()"
#   npx biome format --write pkg-js/test/browser/fixtures/r-binary-payloads.json
binary_plots <- function() {
  q <- function(v) round(v * 64) / 64
  set.seed(7)
  n <- 40
  cells <- data.frame(
    x = q(rnorm(n)), y = q(rnorm(n)),
    color = sample(c("T cell", "B cell", "NK"), n, replace = TRUE),
    label = paste0("cell", seq_len(n))
  )
  cells$x[3] <- NA
  cells$color[5] <- NA
  scores <- cells
  scores$color <- q(rnorm(n))
  scores$color[7] <- NA

  genes <- data.frame(
    x = q(rnorm(n)), y = q(abs(rnorm(n)) * 3), label = paste0("GENE", seq_len(n))
  )
  genes$y[2] <- Inf
  genes$y[4] <- NA
  genes$x[6] <- NA

  m <- matrix(q(rnorm(8 * 6)), 8, 6,
              dimnames = list(paste0("g", 1:8), paste0("s", 1:6)))
  m[3, 2] <- NA
  cm <- matrix(q(rnorm(10 * 6)), 10, 6,
               dimnames = list(paste0("g", 1:10), paste0("s", 1:6)))
  samples <- data.frame(
    depth = q(runif(6) * 30), batch = rep(c("A", "B"), 3),
    row.names = colnames(cm)
  )
  d <- abs(outer(1:12, 1:12, `-`))
  contacts <- q(64 / (d + 1))

  dots <- expand.grid(gene = c("CD3D", "MS4A1", "NKG7", "LYZ"),
                      cluster = c("T", "B", "NK"), stringsAsFactors = FALSE)
  dots$pct <- q(runif(12) * 100)
  dots$value <- q(rnorm(12))
  dots$value[4] <- NA

  steps <- data.frame(
    time = c(0, 5, 12, 20, 0, 7, 15, 25),
    surv = q(c(1, 0.9, 0.7, 0.5, 1, 0.8, 0.5, 0.25)),
    group = rep(c("treated", "control"), each = 4)
  )
  steps$lower <- q(steps$surv - 0.1)
  steps$upper <- q(pmin(steps$surv + 0.1, 1))
  steps$n_risk <- c(20, 18, 12, 8, 20, 15, 9, NA)

  variants <- data.frame(
    position = c(30, 75, 120, 175, 248, 273, 300, 350),
    count = c(2, 5, 3, 21, 15, 13, 1, 4),
    class = rep(c("Missense", "Truncating"), 4)
  )

  nodes <- data.frame(id = paste0("N", 1:12), group = rep(c("A", "B", "C"), 4),
                      x = q(rnorm(12)), y = q(rnorm(12)), size = q(runif(12) * 8 + 2))
  edges <- data.frame(source = paste0("N", c(1:12, 1:8)),
                      target = paste0("N", c(2:12, 1, 5:12)),
                      weight = q(runif(20) * 3))

  alterations <- data.frame(
    gene = c("TP53", "TP53", "TP53", "PIK3CA", "PIK3CA", "GATA3", "KRAS"),
    sample = c("S1", "S2", "S4", "S2", "S3", "S1", "S4"),
    class = c("Missense", "Truncating", "Missense", "Missense", "Amplification",
              "Missense", "Missense")
  )

  bars <- data.frame(
    value = q(runif(12) * 10),
    group = rep(c("C>A", "C>G", "C>T"), each = 4),
    label = paste0("A", rep(c("C", "G", "T", "A"), 3), "A")
  )

  spots <- data.frame(x = q(runif(30) * 300), y = q(runif(30) * 300),
                      color = q(rnorm(30)))
  spots$color[9] <- NA

  tree <- data.frame(
    id = c("root", "P1", "P2", "g1", "g2", "g3", "g4"),
    parent = c(NA, "root", "root", "P1", "P1", "P2", "P2"),
    value = c(0, 0, 0, 3, 5, 2, 7)
  )

  membership <- matrix(c(TRUE, FALSE, FALSE, FALSE, TRUE, FALSE, TRUE, TRUE,
                         FALSE, FALSE, TRUE, TRUE), nrow = 4, byrow = TRUE)

  fractions <- rbind(c(100, 100, 100), c(50, 25, 0), c(30, 60.5, 90),
                     c(12.5, 20.25, 45.125))

  grid <- q(seq(-2, 4, length.out = 24))
  density <- q(rbind(dnorm(grid, 1), dnorm(grid, 0), dnorm(grid, 2)) * 4)
  violins <- data.frame(feature = c("CD3D", "CD3D", "LYZ"),
                        group = c("T", "B", "T"))

  suppressWarnings(list(
    embedding = embedding(cells),
    embedding_continuous = embedding(scores, color_mode = "continuous"),
    volcano = volcano(genes, label_top_n = 5),
    heatmap = bioheatmap(m),
    clustermap = clustermap(cm, col_annotations = samples),
    hic = hic(contacts, bin_size = 10000, chrom = "chr1"),
    hic_sparse = hic(data.frame(i = c(0L, 1L, 2L, 5L), j = c(0L, 3L, 2L, 7L),
                                v = c(1.5, 2, 3.25, 0.5)), n = 8),
    dotplot = dotplot(dots),
    fishplot = fishplot(fractions, parents = c(NA, "1", "1", "3")),
    km = km(steps),
    lollipop = lollipop(variants, length = 393, gene = "TP53"),
    network = network(nodes, edges),
    oncoplot = oncoplot(alterations),
    profile = bioprofile(bars),
    spatial = spatial(spots),
    treemap = treemap(tree),
    upset = upset(data.frame(size = c(40, 25, 12, 7)), sets = c("A", "B", "C"),
                  membership = membership, set_sizes = c(60, 50, 30)),
    violin = violin(violins, grid = grid, density = density,
                    median = c(1, 0, NA))
  ))
}

#' The payload of a plot as JSON alone, and with every vector it can send as
#' binary sent so, whatever its length.
binary_payloads <- function(w) {
  old <- options(plotomics.binary = FALSE)
  json <- w$preRenderHook(w)$x
  options(old)
  list(
    widget = class(w)[1],
    json = json,
    binary = bv_binary_payload(json, class(w)[1], min_length = 1)
  )
}

#' The JSON text of the fixture.
binary_fixture_text <- function() {
  plots <- binary_plots()
  parts <- vapply(names(plots), function(k) {
    p <- binary_payloads(plots[[k]])
    sprintf(
      '"%s":{"widget":"%s","json":%s,"binary":%s}', k, p$widget,
      htmlwidgets:::toJSON2(p$json), htmlwidgets:::toJSON2(p$binary)
    )
  }, character(1))
  paste0("{", paste(parts, collapse = ","), "}")
}

write_binary_fixture <- function(
    path = file.path("pkg-js", "test", "browser", "fixtures",
                     "r-binary-payloads.json")) {
  writeLines(jsonlite::prettify(binary_fixture_text(), indent = 2), path,
             useBytes = TRUE)
}

#' Read the payload back as R vectors: the decoder of the browser, in R.
decode_binary_payload <- function(x) {
  data <- x$data
  if (is.null(x$buffer)) {
    return(data)
  }
  bytes <- jsonlite::base64_dec(x$buffer)
  read <- function(spec) {
    size <- c(float32 = 4L, float64 = 8L, int32 = 4L, int16 = 2L,
              uint16 = 2L, uint8 = 1L)[[spec$dtype]]
    what <- if (startsWith(spec$dtype, "float")) "double" else "integer"
    at <- spec$byteOffset + seq_len(spec$length * size)
    stopifnot(spec$byteOffset %% 8 == 0, max(at) <= length(bytes))
    readBin(bytes[at], what, n = spec$length, size = size,
            signed = !startsWith(spec$dtype, "uint") || size == 4L,
            endian = "little")
  }
  for (spec in x$schema$columns) data$columns[[spec$name]] <- read(spec)
  for (spec in x$schema$meta) data$meta[[spec$name]] <- read(spec)
  for (spec in x$schema$text) {
    data$columns[[spec$name]] <- c(NA, as.character(spec$levels))[read(spec) + 1L]
  }
  data
}
