make_df <- function() {
  df <- expand.grid(gene = c("CD3D", "MS4A1"), cluster = c("T", "B"),
                    stringsAsFactors = FALSE)
  df$pct <- c(88, 4, 6, 91)
  df$value <- c(2.4, 0.1, 0.2, 2.7)
  df
}

test_that("dotplot() builds an htmlwidget with the expected payload", {
  w <- dotplot(make_df(), colormap = "ltc", max_radius = 12)

  expect_s3_class(w, "htmlwidget")
  expect_equal(w$x$data$columns$gene, c("CD3D", "MS4A1", "CD3D", "MS4A1"))
  expect_equal(w$x$data$columns$cluster, c("T", "T", "B", "B"))
  expect_equal(w$x$data$columns$pct, c(88, 4, 6, 91))
  expect_equal(w$x$options$colormap, "ltc")
  expect_equal(w$x$options$maxRadius, 12)
  expect_equal(w$x$data$meta$sizeLabel, "% expressing")
})

test_that("dotplot() takes row and column order from factor levels", {
  df <- make_df()
  df$gene <- factor(df$gene, levels = c("MS4A1", "CD3D"))
  df$cluster <- factor(df$cluster, levels = c("B", "T"))
  w <- dotplot(df)
  expect_equal(as.character(w$x$data$meta$genes), c("MS4A1", "CD3D"))
  expect_equal(as.character(w$x$data$meta$clusters), c("B", "T"))
})

test_that("dotplot() leaves the order unset for character columns", {
  w <- dotplot(make_df())
  expect_null(w$x$data$meta$genes)
  expect_null(w$x$data$meta$clusters)
})

test_that("dotplot() carries an explicit value domain", {
  w <- dotplot(make_df(), value_domain = c(0, 5))
  expect_equal(as.numeric(w$x$options$valueDomain), c(0, 5))
})

test_that("dotplot() validates its input", {
  expect_error(dotplot(list(gene = "a")), "has to be a data frame")
  expect_error(dotplot(data.frame(gene = "a")), "missing column")

  bad <- make_df()
  bad$pct[1] <- 140
  expect_error(dotplot(bad), "percentage in \\[0, 100\\]")

  # Non-finite values warn, not error, matching the rest of the package:
  # a NaN in one cell should not cost you the whole figure.
  bad2 <- make_df()
  bad2$value[1] <- NA_real_
  expect_warning(dotplot(bad2), "missing (NA or NaN) or infinite", fixed = TRUE)

  expect_error(dotplot(make_df(), genes = "CD3D"), "not present in `genes`")
  expect_error(dotplot(make_df(), clusters = "T"), "not present in `clusters`")
  expect_error(dotplot(make_df(), value_domain = 1), "has to have two values")
})

test_that("dotplot() warns, but draws, when pct is NA", {
  d <- data.frame(gene = c("A", "B"), cluster = "x", pct = c(NA, 50),
                  value = c(1, 2))
  expect_warning(
    w <- dotplot(d), "missing (NA or NaN) or infinite", fixed = TRUE
  )
  expect_s3_class(w, "htmlwidget")
})

test_that("dotplot() rejects a value_domain with a missing end", {
  d <- data.frame(gene = c("A", "B"), cluster = "x", pct = c(10, 20),
                  value = c(1, NaN))
  expect_error(
    suppressWarnings(dotplot(d, value_domain = range(d$value))),
    "two finite numbers"
  )
})

test_that("dotplot() names a gene or cluster given twice in the order", {
  # A repeated name would leave a row empty and send its dots to the other
  # row.
  expect_error(
    dotplot(make_df(), genes = c("CD3D", "MS4A1", "CD3D")),
    "`genes` has to name each gene once; repeated: CD3D.",
    fixed = TRUE
  )
  expect_error(
    dotplot(make_df(), clusters = c("T", "B", "B", "T")),
    "`clusters` has to name each cluster once; repeated: T, B.",
    fixed = TRUE
  )
})

test_that("dotplot() checks max_radius and size_max", {
  for (r in list(0, -2, NA, NaN, Inf, "9", c(5, 9), NULL)) {
    expect_error(
      dotplot(make_df(), max_radius = r),
      "`max_radius` has to be a single positive number.",
      fixed = TRUE
    )
  }
  for (s in list(0, -1, 101, NA, Inf, "50", c(20, 40), NULL)) {
    expect_error(
      dotplot(make_df(), size_max = s),
      "`size_max` has to be a single number above 0 and at most 100.",
      fixed = TRUE
    )
  }
  w <- dotplot(make_df(), max_radius = 12L, size_max = 40)
  expect_identical(w$x$options$maxRadius, 12)
  expect_identical(w$x$options$sizeMax, 40)
  expect_identical(dotplot(make_df())$x$options$sizeMax, 100)
})

test_that("dotplot() warns when every percentage looks like a fraction", {
  frac <- make_df()
  frac$pct <- frac$pct / 100
  expect_warning(dotplot(frac), "Every `pct` is 1 or less", fixed = TRUE)
  # Percentages of 1 or less are fine once size_max says so.
  expect_no_warning(dotplot(frac, size_max = 1))
  expect_no_warning(dotplot(make_df()))
  none <- make_df()
  none$pct <- 0
  expect_no_warning(dotplot(none))
})

test_that("dotplot() sends legend_position and checks it", {
  expect_equal(dotplot(make_df())$x$options$legendPosition, "right")
  for (p in c("top", "bottom", "none")) {
    expect_equal(dotplot(make_df(), legend_position = p)$x$options$legendPosition, p)
  }
  for (bad in list("left", NA_character_, c("top", "bottom"), 1)) {
    expect_error(
      dotplot(make_df(), legend_position = bad),
      "`legend_position` has to be one of"
    )
  }
  # Last before the titles.
  args <- names(formals(dotplot))
  expect_equal(args[match("title", args) - 1L], "legend_position")
})
