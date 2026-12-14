test_that("clustermap() builds an htmlwidget with the expected payload", {
  mat <- matrix(1:6, nrow = 2, byrow = TRUE)
  rownames(mat) <- c("r1", "r2")
  colnames(mat) <- c("c1", "c2", "c3")
  # Ward with correlation is allowed, with a warning.
  expect_warning(
    w <- clustermap(mat,
      metric = "correlation", linkage = "ward",
      colormap = "rdbu", z_score = TRUE, legend_title = "expr"
    ),
    "Ward linkage"
  )

  expect_s3_class(w, "htmlwidget")
  # Values are flattened row-major: row 1 then row 2.
  expect_equal(w$x$data$columns$values, c(1, 2, 3, 4, 5, 6))
  expect_equal(w$x$data$meta$nrows, 2)
  expect_equal(w$x$data$meta$ncols, 3)
  expect_equal(w$x$data$meta$rowLabels, c("r1", "r2"))
  expect_equal(w$x$data$meta$colLabels, c("c1", "c2", "c3"))

  expect_equal(w$x$options$metric, "correlation")
  expect_equal(w$x$options$linkage, "ward")
  expect_equal(w$x$options$colormap, "rdbu")
  expect_true(w$x$options$zScore)
  expect_equal(w$x$options$legendTitle, "expr")
})

test_that("clustermap() carries precomputed order/linkage through meta", {
  mat <- matrix(rnorm(12), nrow = 3)
  w <- clustermap(mat, row_linkage = c(2L, 0L, 1L))
  expect_equal(w$x$data$meta$rowLinkage, c(2L, 0L, 1L))
  # colLinkage omitted when not supplied
  expect_null(w$x$data$meta$colLinkage)
})

test_that("clustermap() omits labels when the matrix has no dimnames", {
  mat <- matrix(rnorm(6), nrow = 2)
  w <- clustermap(mat)
  expect_null(w$x$data$meta$rowLabels)
  expect_null(w$x$data$meta$colLabels)
})

test_that("clustermap() validates its input", {
  expect_error(clustermap(matrix("a", 2, 2)), "numeric matrix")
})

test_that("clustermap() defaults match the JS/Python option names", {
  w <- clustermap(matrix(rnorm(6), nrow = 2))
  expect_equal(w$x$options$metric, "euclidean")
  expect_equal(w$x$options$linkage, "average")
  # No colormap is sent; the browser picks one from zScore.
  expect_false("colormap" %in% names(w$x$options))
  expect_false(w$x$options$zScore)
  expect_true(w$x$options$clusterRows)
  expect_true(w$x$options$clusterCols)
})

test_that("clustermap() rejects an invalid precomputed leaf order", {
  mat <- matrix(rnorm(12), nrow = 3) # 3 rows
  # Wrong length.
  expect_error(
    clustermap(mat, row_linkage = c(0L, 1L)),
    "leaf order must be a length-3 permutation"
  )
  # Not a 0-based permutation (out of range / duplicated).
  expect_error(
    clustermap(mat, row_linkage = c(1L, 2L, 3L)),
    "leaf order must be a length-3 permutation"
  )
})

test_that("clustermap() rejects a malformed linkage list", {
  mat <- matrix(rnorm(12), nrow = 3)
  expect_error(
    clustermap(mat, col_linkage = list(foo = 1)),
    "must supply an `order`"
  )
})

test_that("clustermap() accepts a valid dendrogram list", {
  mat <- matrix(rnorm(12), nrow = 3)
  lk <- list(
    order = c(0L, 1L, 2L),
    merges = list(
      list(left = 0, right = 1, height = 0.5),
      list(left = 2, right = 3, height = 1.0)
    )
  )
  w <- clustermap(mat, row_linkage = lk)
  expect_equal(w$x$data$meta$rowLinkage$order, c(0L, 1L, 2L))
})

test_that("clustermap() rejects an empty matrix", {
  expect_error(
    clustermap(matrix(numeric(0), nrow = 0, ncol = 0)),
    "`mat` has no rows/cells"
  )
})

test_that("clustermap() forwards a theme override", {
  mat <- matrix(rnorm(6), nrow = 2)
  w <- clustermap(mat, theme = list(background = "#444"))
  expect_equal(w$x$options$theme$background, "#444")
  expect_null(clustermap(mat)$x$options$theme)
})

test_that("clustermap() warns on ward linkage with a correlation metric", {
  m <- matrix(1:6, 3, 2)
  expect_warning(
    clustermap(m, linkage = "ward", metric = "correlation"),
    "Ward linkage assumes euclidean"
  )
})

test_that("clustermap() leaves the colormap to the browser unless one is given", {
  m <- matrix(rnorm(6), nrow = 2)
  # With no colormap the key is left out, and the browser draws z-scores
  # with "rdbu" and other values with "viridis".
  expect_null(formals(clustermap)$colormap)
  expect_false("colormap" %in% names(clustermap(m, z_score = TRUE)$x$options))
  # A colormap that is given wins over the z-score default.
  w <- clustermap(m, colormap = "viridis", z_score = TRUE)
  expect_equal(w$x$options$colormap, "viridis")
})

test_that("clustermap() accepts every colormap the browser draws", {
  m <- matrix(rnorm(6), nrow = 2)
  for (cm in c("viridis", "rdbu", "ltc", "ltcdiv")) {
    expect_equal(clustermap(m, colormap = cm)$x$options$colormap, cm)
  }
  expect_error(clustermap(m, colormap = "plasma"), "should be one of")
})

test_that("clustermap() reads an hclust result as a leaf order and a dendrogram", {
  m <- matrix(c(1, 2, 10, 11, 30, 0, 1, 0, 1, 0), ncol = 2)
  rownames(m) <- paste0("g", 1:5)
  h <- stats::hclust(stats::dist(m))
  w <- clustermap(m, row_linkage = h)
  link <- w$x$data$meta$rowLinkage
  expect_identical(link$order, as.integer(h$order - 1L))
  expect_length(link$merges, 4L)
  # hclust writes leaf k as -k and merge step k as k; the browser counts
  # leaves 0..4 and names merge k (from 0) node 5 + k.
  node <- function(e) if (e < 0) -e - 1L else 5L + e - 1L
  for (k in 1:4) {
    expect_identical(link$merges[[k]]$left, as.integer(node(h$merge[k, 1])))
    expect_identical(link$merges[[k]]$right, as.integer(node(h$merge[k, 2])))
    expect_identical(link$merges[[k]]$height, h$height[k])
  }
  hc <- stats::hclust(stats::dist(t(m)))
  expect_identical(
    clustermap(m, col_linkage = hc)$x$data$meta$colLinkage$order,
    as.integer(hc$order - 1L)
  )
  # An hclust of the columns, given for the rows.
  expect_error(
    clustermap(m, row_linkage = hc),
    "a length-5 permutation"
  )
  other <- h
  other$labels <- paste0("x", 1:5)
  expect_error(
    clustermap(m, row_linkage = other),
    "its labels differ from the names of `mat`",
    fixed = TRUE
  )
})

test_that("clustermap() warns when an axis is too large to cluster", {
  m <- matrix(seq_len(1001 * 2), ncol = 2)
  expect_warning(
    clustermap(m),
    "`mat` has 1001 rows, more than the 1000 that are clustered",
    fixed = TRUE
  )
  expect_no_warning(clustermap(m, cluster_rows = FALSE))
  expect_no_warning(clustermap(m, row_linkage = 1000:0))
  expect_warning(
    clustermap(t(m)),
    "`mat` has 1001 columns",
    fixed = TRUE
  )
  expect_no_warning(clustermap(matrix(seq_len(1000 * 2), ncol = 2)))
})

test_that("clustermap() sends vmin, vmax and center when given", {
  m <- matrix(rnorm(12), 3, 4)
  w <- clustermap(m, vmin = -2L, vmax = 3, center = 0.5)
  expect_identical(w$x$options$vmin, -2)
  expect_identical(w$x$options$vmax, 3)
  expect_identical(w$x$options$center, 0.5)
  auto <- clustermap(m)
  expect_null(auto$x$options$vmin)
  expect_null(auto$x$options$vmax)
  expect_null(auto$x$options$center)
  for (name in c("vmin", "vmax", "center")) {
    for (bad in list(NA, NaN, Inf, "1", c(1, 2))) {
      args <- list(m)
      args[[name]] <- bad
      expect_error(
        do.call(clustermap, args),
        sprintf("`%s` has to be a single finite number.", name),
        fixed = TRUE
      )
    }
  }
  expect_error(
    clustermap(m, vmin = 2, vmax = 2),
    "`vmax` has to be greater than `vmin`.",
    fixed = TRUE
  )
})
