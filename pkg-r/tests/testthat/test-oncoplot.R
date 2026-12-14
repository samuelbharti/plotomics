alt_fixture <- function() {
  data.frame(
    gene = c("TP53", "TP53", "TP53", "PIK3CA", "PIK3CA", "GATA3"),
    sample = c("S1", "S2", "S3", "S2", "S4", "S1"),
    class = c("Missense", "Truncating", "Missense", "Missense",
              "Amplification", "Missense"),
    stringsAsFactors = FALSE
  )
}

test_that("oncoplot() builds an htmlwidget with the expected payload", {
  w <- oncoplot(alt_fixture())

  expect_s3_class(w, "htmlwidget")
  # TP53 (3 samples) outranks PIK3CA (2) outranks GATA3 (1).
  expect_equal(w$x$data$meta$genes, c("TP53", "PIK3CA", "GATA3"))
  expect_equal(w$x$data$meta$nrows, 3)
  expect_equal(w$x$data$meta$ncols, 4)
  expect_length(w$x$data$columns$codes, 12)
})

test_that("codes are row-major with 0 for unaltered", {
  w <- oncoplot(alt_fixture())
  genes <- w$x$data$meta$genes
  samples <- w$x$data$meta$samples
  classes <- w$x$data$meta$classes
  codes <- w$x$data$columns$codes
  ncols <- length(samples)

  at <- function(g, s) codes[(match(g, genes) - 1L) * ncols + match(s, samples)]
  expect_equal(classes[at("TP53", "S1")], "Missense")
  expect_equal(classes[at("TP53", "S2")], "Truncating")
  expect_equal(classes[at("PIK3CA", "S4")], "Amplification")
  # GATA3 is only altered in S1, so every other GATA3 cell is unaltered.
  expect_equal(at("GATA3", "S2"), 0L)
  expect_equal(at("GATA3", "S4"), 0L)
})

test_that("frequency and burden are derived from the grid", {
  w <- oncoplot(alt_fixture())
  # TP53 in 3 of 4 samples, PIK3CA in 2, GATA3 in 1.
  expect_equal(w$x$data$columns$freq, c(75, 50, 25))
  # Burden is altered genes per sample, in the sorted sample order.
  samples <- w$x$data$meta$samples
  burden <- w$x$data$columns$tmb
  expect_equal(burden[match("S2", samples)], 2)
  expect_equal(burden[match("S1", samples)], 2)
  expect_equal(burden[match("S3", samples)], 1)
  expect_equal(sum(burden), 6)
})

test_that("memo sort puts the top gene's carriers first", {
  ord <- oncoplot_memo_sort(alt_fixture())
  expect_equal(ord$genes, c("TP53", "PIK3CA", "GATA3"))
  # S1, S2, S3 carry TP53; S4 does not, so it sorts last.
  expect_equal(ord$samples[4], "S4")
})

test_that("explicit orders are respected rather than re-sorted", {
  w <- oncoplot(alt_fixture(),
    genes = c("GATA3", "PIK3CA", "TP53"),
    samples = c("S4", "S3", "S2", "S1")
  )
  expect_equal(w$x$data$meta$genes, c("GATA3", "PIK3CA", "TP53"))
  expect_equal(w$x$data$meta$samples, c("S4", "S3", "S2", "S1"))
})

test_that("annotations are encoded as levels plus 0-based codes", {
  w <- oncoplot(alt_fixture(),
    samples = c("S1", "S2", "S3", "S4"),
    annotations = list(
      list(name = "Subtype", values = c("LumA", "Basal", "LumA", NA))
    )
  )
  a <- w$x$data$meta$annotations[[1]]
  expect_equal(a$name, "Subtype")
  expect_equal(as.character(a$levels), c("Basal", "LumA"))
  expect_equal(as.integer(a$codes), c(1L, 0L, 1L, -1L))
})

test_that("oncoplot() validates its input", {
  expect_error(oncoplot(list(gene = 1)), "must be a data frame")
  expect_error(oncoplot(data.frame(a = 1, b = 2)), "must contain columns")
  expect_error(
    oncoplot(alt_fixture(), classes = c("Missense")),
    "not present in .classes."
  )
  expect_error(
    oncoplot(alt_fixture(), class_colors = c("#000000")),
    "one entry per class"
  )
  expect_error(
    oncoplot(alt_fixture(), burden = c(1, 2)),
    "one value per sample"
  )
  expect_error(
    oncoplot(alt_fixture(), samples = c("S1", "S2", "S3", "S4"),
      annotations = list(list(name = "Subtype", values = c("A", "B")))
    ),
    "one value per sample"
  )
  # Unnamed values with a derived sample order cannot be placed.
  expect_error(
    oncoplot(alt_fixture(),
      annotations = list(list(name = "Subtype", values = c("A", "B", "A", "B")))
    ),
    "needs sample names"
  )
})

test_that("oncoplot() forwards the bar colour, label and cell-gap options", {
  d <- oncoplot(alt_fixture())
  expect_equal(d$x$options$burdenColor, "#0E7175")
  expect_equal(d$x$options$frequencyColor, "#ED773C")
  expect_equal(d$x$options$xLabel, "samples")
  expect_equal(d$x$options$burdenLabel, "alterations")
  expect_equal(d$x$options$cellGapX, 0.12)
  expect_equal(d$x$options$cellGapY, 0.16)

  w <- oncoplot(alt_fixture(), burden_color = "#111111",
                frequency_color = "#222222", x_label = "patients",
                burden_label = "mutations", cell_gap_x = 0, cell_gap_y = 0)
  expect_equal(w$x$options$burdenColor, "#111111")
  expect_equal(w$x$options$frequencyColor, "#222222")
  expect_equal(w$x$options$xLabel, "patients")
  expect_equal(w$x$options$burdenLabel, "mutations")
  # A zero gap draws a solid block, so it has to survive the payload.
  expect_equal(w$x$options$cellGapX, 0)
  expect_equal(w$x$options$cellGapY, 0)
})


test_that("named annotation values follow their samples", {
  expected <- c(S1 = "LumA", S2 = "Basal", S3 = "LumA", S4 = "Her2")
  w <- oncoplot(alt_fixture(),
    annotations = list(list(name = "Subtype", values = expected))
  )
  samples <- as.character(w$x$data$meta$samples)
  # Memo sort does not keep S1..S4 order, so position alone would be wrong.
  expect_false(identical(samples, names(expected)))
  a <- w$x$data$meta$annotations[[1]]
  shown <- as.character(a$levels)[as.integer(a$codes) + 1L]
  expect_equal(shown, unname(expected[samples]))
})

test_that("genes rank by samples altered, and two classes make a Multi-hit", {
  alt <- data.frame(
    gene = c("TTN", "TTN", "TTN", "TP53", "TP53"),
    sample = c("S1", "S1", "S1", "S1", "S2"),
    class = c("Missense", "Missense", "Missense", "Missense", "Truncating")
  )
  w <- oncoplot(alt)
  # TP53 is altered in 2 samples, TTN in 1 (three rows in one sample).
  expect_equal(as.character(w$x$data$meta$genes), c("TP53", "TTN"))

  two <- data.frame(
    gene = c("TP53", "TP53"), sample = c("S1", "S1"),
    class = c("Truncating", "Missense")
  )
  w2 <- oncoplot(two, class_colors = c("#111111", "#222222"))
  classes <- as.character(w2$x$data$meta$classes)
  expect_equal(classes[length(classes)], "Multi-hit")
  expect_equal(as.integer(w2$x$data$columns$codes), length(classes))
  expect_equal(length(w2$x$data$meta$classColors), length(classes))
})

test_that("an annotation with two values for one sample fails", {
  expect_error(
    oncoplot(alt_fixture(), annotations = list(list(
      name = "Subtype",
      values = c(S1 = "a", S2 = "b", S1 = "c", S3 = "d", S4 = "e")
    ))),
    "more than one value for sample"
  )
})

test_that("ties are broken in code point order, as in Python", {
  # Every class appears twice, and four genes are altered in one sample each.
  # Python's Oncoplot gives the same order for this table.
  alt <- data.frame(
    gene = c("TP53", "tp53", "KRAS", "KRAS", "_X", "EGFR"),
    sample = c("b", "B", "a", "_s", "a", "c"),
    class = c("missense", "Missense", "missense", "Missense", "_amp", "_amp"),
    stringsAsFactors = FALSE
  )
  sex <- c(b = "f", B = "F", a = "_x", "_s" = "f", c = NA)
  w <- with_english_collation(
    oncoplot(alt, annotations = list(list(name = "sex", values = sex)))
  )
  meta <- w$x$data$meta
  expect_equal(meta$classes, c("Missense", "_amp", "missense"))
  expect_equal(meta$genes, c("KRAS", "EGFR", "TP53", "_X", "tp53"))
  expect_equal(meta$samples, c("a", "_s", "c", "b", "B"))
  expect_equal(as.character(meta$annotations[[1]]$levels), c("F", "_x", "f"))
  expect_equal(as.integer(meta$annotations[[1]]$codes), c(1L, 2L, -1L, 2L, 0L))
  expect_equal(
    with_english_collation(oncoplot_memo_sort(alt))$samples,
    meta$samples
  )
})

test_that("a row with no gene or sample makes no Multi-hit", {
  nm <- data.frame(gene = c("A", NA, NA), sample = c("s1", "s2", "s2"),
                   class = c("m", "m", "n"), stringsAsFactors = FALSE)
  w <- oncoplot(nm)
  # Left out before anything is counted, so its class is not a class either.
  expect_equal(w$x$data$meta$classes, "m")
  expect_equal(w$x$data$meta$genes, "A")
  expect_equal(w$x$data$meta$samples, "s1")
})

test_that("a row with a missing gene or sample adds no column or row", {
  alt <- data.frame(
    gene = c("TP53", NA, "KRAS", "TP53"),
    sample = c("S1", "S2", NA, "S3"),
    class = c("Missense", "Missense", "Nonsense", "Missense")
  )
  w <- oncoplot(alt)
  meta <- w$x$data$meta
  # Before the fix S2 was a column and KRAS an empty row, and TP53, altered
  # in both real samples, read 66.7%.
  expect_equal(meta$genes, "TP53")
  expect_equal(meta$samples, c("S1", "S3"))
  expect_equal(meta$classes, "Missense")
  expect_equal(w$x$data$columns$freq, 100)
  expect_equal(oncoplot_memo_sort(alt), list(genes = "TP53", samples = c("S1", "S3")))
  # The same table in Python: test_oncoplot.py gives these orders too.
  na <- data.frame(
    gene = c("A", NA, "B", "C", "C", "A"),
    sample = c("s1", "s2", "s2", NA, "s3", "s4"),
    class = c("m", "n", "m", "m", "n", "m")
  )
  w <- oncoplot(na)
  expect_equal(w$x$data$meta$genes, c("A", "B", "C"))
  expect_equal(w$x$data$meta$samples, c("s1", "s4", "s2", "s3"))
  expect_equal(w$x$data$columns$codes, c(1, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2))
  # Every row missing a gene or sample leaves nothing to draw.
  expect_error(
    oncoplot(data.frame(gene = NA, sample = "S1", class = "m")),
    "`alterations` has no rows/cells"
  )
})

test_that("annotation colours follow the factor levels and the colour names", {
  alt <- data.frame(
    gene = c("TP53", "TP53", "KRAS"), sample = c("S1", "S2", "S3"),
    class = "Missense"
  )
  risk <- factor(c("Low", "High", "Medium"), levels = c("Low", "Medium", "High"))
  names(risk) <- c("S1", "S2", "S3")
  cols <- c(High = "#FF0000", Low = "#00AA00", Medium = "#FFA500")
  strip <- function(values, colors = NULL) {
    w <- oncoplot(alt, samples = c("S1", "S2", "S3"), annotations = list(
      list(name = "Risk", values = values, colors = colors)
    ))
    w$x$data$meta$annotations[[1]]
  }
  # Before the fix the levels were High, Low, Medium and the colours were
  # taken in the order given, so High drew green.
  a <- strip(risk, cols)
  expect_equal(as.character(a$levels), c("Low", "Medium", "High"))
  expect_equal(as.integer(a$codes), c(0L, 2L, 1L))
  expect_equal(as.character(a$colors), c("#00AA00", "#FFA500", "#FF0000"))
  # Text values take code point order; named colours still find their level.
  a <- strip(c(S1 = "Low", S2 = "High", S3 = "Medium"), cols)
  expect_equal(as.character(a$levels), c("High", "Low", "Medium"))
  expect_equal(as.character(a$colors), c("#FF0000", "#00AA00", "#FFA500"))
  # A list of named colours works as a named vector does.
  a <- strip(risk, as.list(cols))
  expect_equal(as.character(a$colors), c("#00AA00", "#FFA500", "#FF0000"))
  # An unused level keeps its place in the legend.
  a <- strip(factor(risk, levels = c("Low", "Medium", "High", "Unknown")))
  expect_equal(as.character(a$levels), c("Low", "Medium", "High", "Unknown"))
  # Unnamed colours go to the levels in order.
  a <- strip(risk, c("#111111", "#222222", "#333333"))
  expect_equal(as.character(a$colors), c("#111111", "#222222", "#333333"))
  expect_error(
    strip(risk, c(Low = "#00AA00")),
    "annotation 'Risk' has no colour for level(s): Medium, High",
    fixed = TRUE
  )
})

test_that("oncoplot() caps the cell size, and NULL or Inf turn a cap off", {
  json <- function(w) {
    as.character(jsonlite::toJSON(w$preRenderHook(w)$x,
      auto_unbox = TRUE,
      null = "null", na = "null"
    ))
  }
  d <- oncoplot(alt_fixture())
  expect_equal(d$x$options$maxCellWidth, 48)
  expect_equal(d$x$options$maxCellHeight, 32)

  w <- oncoplot(alt_fixture(), max_cell_width = 20, max_cell_height = 12)
  expect_equal(w$x$options$maxCellWidth, 20)
  expect_equal(w$x$options$maxCellHeight, 12)

  # The browser reads null as no cap. The option has to stay in the
  # payload, or the browser falls back to its default cap.
  for (off in list(NULL, Inf)) {
    w <- oncoplot(alt_fixture(), max_cell_width = off, max_cell_height = off)
    expect_true(all(c("maxCellWidth", "maxCellHeight") %in%
      names(w$x$options)))
    expect_match(json(w), '"maxCellWidth":null', fixed = TRUE)
    expect_match(json(w), '"maxCellHeight":null', fixed = TRUE)
  }
  # A named value is sent as a plain number.
  w <- oncoplot(alt_fixture(), max_cell_width = c(a = 20))
  expect_match(json(w), '"maxCellWidth":20', fixed = TRUE)
})

test_that("oncoplot() checks the cell size caps", {
  for (bad in list(0, -1, NA_real_, NA, TRUE, "1", c(1, 2), numeric(0))) {
    expect_error(oncoplot(alt_fixture(), max_cell_width = bad),
      "`max_cell_width` has to be a single positive number.",
      fixed = TRUE
    )
    expect_error(oncoplot(alt_fixture(), max_cell_height = bad),
      "`max_cell_height` has to be a single positive number.",
      fixed = TRUE
    )
  }
})

test_that("oncoplot() keeps the argument order of earlier releases", {
  # Calls that pass arguments by position keep working: the arguments
  # added since come after the old ones.
  old <- c(
    "alterations", "genes", "samples", "classes", "class_colors", "burden",
    "annotations", "show_burden", "show_frequency", "show_annotations",
    "show_legend", "empty_color", "burden_color", "frequency_color",
    "x_label", "burden_label", "cell_gap_x", "cell_gap_y", "theme", "width",
    "height", "element_id"
  )
  expect_equal(head(names(formals(oncoplot)), length(old)), old)
})

test_that("named class colours go to the class of that name", {
  cols <- c(Truncating = "#222222", Amplification = "#333333",
            Missense = "#111111")
  w <- oncoplot(alt_fixture(), class_colors = cols)
  classes <- as.character(w$x$data$meta$classes)
  got <- toupper(as.character(w$x$data$meta$classColors))
  expect_equal(got, unname(cols[classes]))
  # A list works as a named vector does.
  w <- oncoplot(alt_fixture(), class_colors = as.list(cols))
  expect_equal(toupper(as.character(w$x$data$meta$classColors)),
               unname(cols[classes]))
  expect_error(
    oncoplot(alt_fixture(), class_colors = cols[c("Missense", "Truncating")]),
    "`class_colors` has no colour for class(es): Amplification",
    fixed = TRUE
  )
  # Multi-hit, which the plot adds, keeps its grey unless a colour names it.
  two <- data.frame(
    gene = c("TP53", "TP53"), sample = c("S1", "S1"),
    class = c("Truncating", "Missense")
  )
  w <- oncoplot(two, class_colors = c(Missense = "#111111",
                                      Truncating = "#222222"))
  classes <- as.character(w$x$data$meta$classes)
  got <- toupper(as.character(w$x$data$meta$classColors))
  expect_equal(got[classes == "Multi-hit"], "#3A3A3A")
  expect_equal(got[classes == "Missense"], "#111111")
  w <- oncoplot(two, class_colors = c(Missense = "#111111",
                                      Truncating = "#222222",
                                      "Multi-hit" = "#444444"))
  classes <- as.character(w$x$data$meta$classes)
  got <- toupper(as.character(w$x$data$meta$classColors))
  expect_equal(got[classes == "Multi-hit"], "#444444")
})

test_that("show_sample_labels is off by default and checked", {
  expect_false(oncoplot(alt_fixture())$x$options$showSampleLabels)
  w <- oncoplot(alt_fixture(), show_sample_labels = TRUE)
  expect_true(w$x$options$showSampleLabels)
  expect_error(oncoplot(alt_fixture(), show_sample_labels = "yes"),
               "show_sample_labels")
  expect_error(oncoplot(alt_fixture(), show_sample_labels = NA),
               "show_sample_labels")
})

test_that("the gene order counts only the samples shown", {
  alt <- data.frame(
    gene = c("A", "A", "B"), sample = c("S1", "S2", "S3"),
    class = "Missense"
  )
  # A is altered in two samples, but neither is shown; B is in S3.
  ord <- oncoplot_memo_sort(alt, samples = c("S3", "S4"))
  expect_equal(ord$genes, c("B", "A"))
  w <- oncoplot(alt, samples = c("S3", "S4"))
  expect_equal(as.character(w$x$data$meta$genes), c("B", "A"))
  # With every sample shown, A leads again.
  expect_equal(oncoplot_memo_sort(alt)$genes, c("A", "B"))
})

test_that("memo sort orders given samples as Python's memo_sort() does", {
  # The same table and orders as test_memo_sort_orders_given_samples in
  # pkg-py/tests/test_oncoplot.py.
  alt <- data.frame(
    gene = c("TP53", "TP53", "KRAS", "KRAS", "EGFR", "TP53"),
    sample = c("P3", "P1", "P1", "P4", "P2", "Px"),
    class = "Missense"
  )
  cohort <- c("P6", "P4", "p0", "P1", "P2", "P3", "P5", "P10")
  # Px is not in the cohort, so TP53 counts two samples and ties with KRAS.
  # Samples with no alteration come last, by name in code point order.
  ord <- oncoplot_memo_sort(alt, samples = cohort)
  expect_identical(ord$genes, c("KRAS", "TP53", "EGFR"))
  expect_identical(
    ord$samples,
    c("P1", "P4", "P3", "P2", "P10", "P5", "P6", "p0")
  )
  ord <- oncoplot_memo_sort(alt, genes = c("EGFR", "TP53", "KRAS"),
                            samples = cohort)
  expect_identical(ord$genes, c("EGFR", "TP53", "KRAS"))
  expect_identical(
    ord$samples,
    c("P2", "P1", "P3", "P4", "P10", "P5", "P6", "p0")
  )
  # oncoplot() draws given samples in the order given.
  w <- oncoplot(alt, samples = cohort)
  expect_identical(as.character(w$x$data$meta$samples), cohort)
  w <- oncoplot(alt, samples = ord$samples)
  expect_identical(as.character(w$x$data$meta$samples), ord$samples)
})

test_that("numeric annotation levels sort as numbers", {
  w <- oncoplot(alt_fixture(),
    samples = c("S1", "S2", "S3", "S4"),
    annotations = list(list(name = "Stage", values = c(2, 10, 1, NA)))
  )
  a <- w$x$data$meta$annotations[[1]]
  expect_equal(as.character(a$levels), c("1", "2", "10"))
  expect_equal(as.integer(a$codes), c(1L, 2L, 0L, -1L))
})

test_that("legend_position goes to the browser, and a bad one is an error", {
  expect_equal(oncoplot(alt_fixture())$x$options$legendPosition, "bottom")
  for (p in c("top", "right", "none")) {
    w <- oncoplot(alt_fixture(), legend_position = p)
    expect_equal(w$x$options$legendPosition, p)
  }
  for (bad in list("left", c("top", "right"), NA_character_, 1, NULL)) {
    expect_error(oncoplot(alt_fixture(), legend_position = bad),
      '`legend_position` has to be one of "top", "bottom", "right" or "none".',
      fixed = TRUE
    )
  }
  # It comes after the arguments of the plot, before the titles.
  expect_equal(
    utils::tail(names(formals(oncoplot)), 5),
    c("show_sample_labels", "legend_position", "title", "subtitle", "caption")
  )
})
