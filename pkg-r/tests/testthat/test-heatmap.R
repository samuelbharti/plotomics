test_that("bioheatmap() builds an htmlwidget with a row-major payload", {
  m <- matrix(c(1, 2, 3, 4, 5, 6), nrow = 2, ncol = 3, byrow = TRUE)
  rownames(m) <- c("g1", "g2")
  colnames(m) <- c("s1", "s2", "s3")
  w <- bioheatmap(m, colormap = "rdbu", z_score = TRUE, show_colorbar = FALSE)

  expect_s3_class(w, "htmlwidget")
  # Row-major flatten: row 1 then row 2.
  expect_equal(w$x$data$columns$values, c(1, 2, 3, 4, 5, 6))
  expect_equal(w$x$data$meta$nrows, 2)
  expect_equal(w$x$data$meta$ncols, 3)
  expect_equal(w$x$data$meta$rowLabels, c("g1", "g2"))
  expect_equal(w$x$data$meta$colLabels, c("s1", "s2", "s3"))
  expect_equal(w$x$options$colormap, "rdbu")
  expect_true(w$x$options$zScore)
  expect_false(w$x$options$showColorbar)
})

test_that("bioheatmap() flattens column-major R matrices in row-major order", {
  # Default matrix() fill is column-major; the widget has to emit row-major.
  m <- matrix(1:6, nrow = 2, ncol = 3) # columns: (1,2) (3,4) (5,6)
  w <- bioheatmap(m)
  # Row 1 is (1, 3, 5), row 2 is (2, 4, 6).
  expect_equal(w$x$data$columns$values, c(1, 3, 5, 2, 4, 6))
})

test_that("bioheatmap() passes vmin/vmax clamps through", {
  m <- matrix(rnorm(12), nrow = 3, ncol = 4)
  w <- bioheatmap(m, vmin = -2, vmax = 2)
  expect_equal(w$x$options$vmin, -2)
  expect_equal(w$x$options$vmax, 2)

  # Auto-scaling omits the clamps (NULL drops from the list).
  w2 <- bioheatmap(m)
  expect_null(w2$x$options$vmin)
  expect_null(w2$x$options$vmax)
})

test_that("bioheatmap() validates its input", {
  expect_error(bioheatmap(list(1, 2, 3)), "has to be a numeric matrix")
  expect_error(bioheatmap(matrix("a", 1, 1)), "has to be a numeric matrix")
  expect_error(bioheatmap(matrix(1, 1, 1), colormap = "plasma"))
})

test_that("heatmap_plotomics() is an alias for bioheatmap()", {
  expect_identical(heatmap_plotomics, bioheatmap)
})

test_that("bioheatmap() omits labels when the matrix is unnamed", {
  w <- bioheatmap(matrix(1:4, nrow = 2))
  expect_null(w$x$data$meta$rowLabels)
  expect_null(w$x$data$meta$colLabels)
})

test_that("bioheatmap() rejects an empty matrix", {
  expect_error(
    bioheatmap(matrix(numeric(0), nrow = 0, ncol = 0)),
    "`mat` has to hold at least one row and one column"
  )
})

test_that("bioheatmap() warns on missing or infinite cells", {
  m <- matrix(c(1, NaN, 2, 3), nrow = 2)
  expect_warning(bioheatmap(m), "`mat` has 1 value(s) that are", fixed = TRUE)
})

test_that("bioheatmap() forwards a theme override", {
  m <- matrix(1:4, nrow = 2)
  w <- bioheatmap(m, theme = list(fontFamily = "serif"))
  expect_equal(w$x$options$theme$fontFamily, "serif")
  expect_null(bioheatmap(m)$x$options$theme)
})

test_that("bioheatmap() leaves the colormap to the browser unless one is given", {
  m <- matrix(rnorm(6), nrow = 2)
  # With no colormap the key is left out, and the browser draws z-scores
  # with "rdbu" and other values with "viridis".
  expect_null(formals(bioheatmap)$colormap)
  expect_false("colormap" %in% names(bioheatmap(m, z_score = TRUE)$x$options))
  expect_false("colormap" %in% names(bioheatmap(m)$x$options))
  # A colormap that is given wins over the z-score default.
  w <- bioheatmap(m, colormap = "viridis", z_score = TRUE)
  expect_equal(w$x$options$colormap, "viridis")
})

test_that("bioheatmap() accepts every colormap the browser draws", {
  m <- matrix(1:4, nrow = 2)
  for (cm in c("viridis", "rdbu", "ltc", "ltcdiv")) {
    expect_equal(bioheatmap(m, colormap = cm)$x$options$colormap, cm)
  }
  expect_error(bioheatmap(m, colormap = "plasma"), "should be one of")
})

test_that("bioheatmap() carries the colour bar title", {
  m <- matrix(1:4, nrow = 2)
  w <- bioheatmap(m, legend_title = "log2 expression")
  expect_equal(w$x$options$legendTitle, "log2 expression")
  # NULL drops the key, and the browser shows "value" or "z-score".
  expect_null(bioheatmap(m)$x$options$legendTitle)
})

test_that("bioheatmap() reads a data frame of numeric columns as a matrix", {
  df <- data.frame(s1 = c(1L, 4L), s2 = c(2, 5), s3 = c(3, 6),
    row.names = c("g1", "g2"))
  w <- bioheatmap(df)
  expect_equal(w$x$data$columns$values, c(1, 2, 3, 4, 5, 6))
  expect_equal(w$x$data$meta$rowLabels, c("g1", "g2"))
  expect_equal(w$x$data$meta$colLabels, c("s1", "s2", "s3"))
  # Default row names 1, 2, ... are no labels.
  plain <- bioheatmap(data.frame(a = c(1, 2), b = c(3, 4)))
  expect_null(plain$x$data$meta$rowLabels)
  expect_equal(plain$x$data$meta$colLabels, c("a", "b"))
})

test_that("bioheatmap() names the columns of a data frame that are not numeric", {
  df <- data.frame(gene = c("A", "B"), s1 = c(1, 2), flag = c(TRUE, FALSE))
  expect_error(
    bioheatmap(df),
    "`mat` has to hold numbers only; these columns are not numeric: gene, flag.",
    fixed = TRUE
  )
})

test_that("bioheatmap() sends legend_position and checks it", {
  expect_equal(bioheatmap(matrix(1:4, 2))$x$options$legendPosition, "right")
  for (p in c("top", "bottom", "none")) {
    expect_equal(bioheatmap(matrix(1:4, 2), legend_position = p)$x$options$legendPosition, p)
  }
  for (bad in list("left", NA_character_, c("top", "bottom"), 1)) {
    expect_error(
      bioheatmap(matrix(1:4, 2), legend_position = bad),
      "`legend_position` has to be one of"
    )
  }
  # Last before the titles.
  args <- names(formals(bioheatmap))
  expect_equal(args[match("title", args) - 1L], "legend_position")
})
