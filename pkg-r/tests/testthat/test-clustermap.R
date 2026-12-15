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
    "leaf order has to be a length-3 permutation"
  )
  # Not a 0-based permutation (out of range / duplicated).
  expect_error(
    clustermap(mat, row_linkage = c(1L, 2L, 3L)),
    "leaf order has to be a length-3 permutation"
  )
})

test_that("clustermap() rejects a malformed linkage list", {
  mat <- matrix(rnorm(12), nrow = 3)
  expect_error(
    clustermap(mat, col_linkage = list(foo = 1)),
    "has to have an `order` entry"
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
    "`mat` has to hold at least one row and one column"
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
  m <- matrix(seq_len(3001 * 2), ncol = 2)
  expect_warning(
    clustermap(m),
    "`mat` has 3001 rows, more than the 3000 that are clustered",
    fixed = TRUE
  )
  expect_no_warning(clustermap(m, cluster_rows = FALSE))
  expect_no_warning(clustermap(m, row_linkage = 3000:0))
  expect_warning(
    clustermap(t(m)),
    "`mat` has 3001 columns",
    fixed = TRUE
  )
  # Clustering takes time and memory as the square of the leaves, so the
  # browser clusters 3000 of them.
  expect_no_warning(clustermap(matrix(seq_len(3000 * 2), ncol = 2)))
  expect_no_warning(clustermap(matrix(seq_len(2000 * 2), ncol = 2), row_split = 3))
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

cm_json <- function(w) {
  as.character(htmlwidgets:::toJSON(w$preRenderHook(w)$x$options))
}

cm_mat <- function() {
  set.seed(1)
  matrix(rnorm(40), 8, 5,
    dimnames = list(paste0("g", 1:8), paste0("s", 1:5))
  )
}

test_that("clustermap() sends a split by a number of groups", {
  m <- cm_mat()
  w <- clustermap(m, row_split = 3, split_gap = 6)
  expect_identical(w$x$options$rowSplit, 3L)
  expect_identical(w$x$options$splitGap, 6)
  expect_null(w$x$options$colSplit)
  expect_identical(clustermap(m)$x$options$splitGap, 4)
  # A precomputed dendrogram can be cut too.
  h <- stats::hclust(stats::dist(t(m)))
  expect_identical(clustermap(m, col_split = 2, col_linkage = h)$x$options$colSplit, 2L)
})

test_that("clustermap() sends a split by labels with the group order", {
  m <- cm_mat()
  f <- factor(c("lo", "hi", "lo", "hi", "lo"), levels = c("lo", "hi"))
  w <- clustermap(m, col_split = f)
  expect_identical(as.vector(w$x$options$colSplit$levels), c("lo", "hi"))
  expect_identical(as.vector(w$x$options$colSplit$values), as.character(f))
  # Numbers sort as numbers; a missing label stays missing.
  w <- clustermap(m, row_split = c(2, 10, 2, 10, 1, 1, 2, NA))
  expect_identical(as.vector(w$x$options$rowSplit$levels), c("1", "2", "10"))
  expect_true(grepl('"values":["2","10","2","10","1","1","2",null]',
    cm_json(w),
    fixed = TRUE
  ))
  # A named vector is matched to the row names.
  lab <- stats::setNames(rep(c("a", "b"), 4), rev(rownames(m)))
  w <- clustermap(m, row_split = lab)
  expect_identical(
    as.vector(w$x$options$rowSplit$values),
    unname(lab[rownames(m)])
  )
  # One label stays an array.
  one <- clustermap(matrix(1:3, 1), row_split = "x", cluster_cols = FALSE)
  expect_true(grepl('"rowSplit":{"values":["x"],"levels":["x"]}',
    cm_json(one),
    fixed = TRUE
  ))
})

test_that("clustermap() checks the split arguments", {
  m <- cm_mat()
  expect_error(
    clustermap(m, row_split = 9),
    "`row_split` asks for 9 groups, but `mat` has 8 rows.",
    fixed = TRUE
  )
  expect_error(
    clustermap(m, col_split = 6),
    "`col_split` asks for 6 groups, but `mat` has 5 columns.",
    fixed = TRUE
  )
  for (bad in list(0, 1.5, -2, NA_real_, Inf)) {
    expect_error(
      clustermap(m, row_split = bad),
      "`row_split` has to be a whole number of groups, 1 or more",
      fixed = TRUE
    )
  }
  expect_error(
    clustermap(m, row_split = 2, cluster_rows = FALSE),
    "`row_split` as a number cuts the row dendrogram, and there is none",
    fixed = TRUE
  )
  expect_error(
    clustermap(m, row_split = 2, row_linkage = 0:7),
    "`row_split` as a number cuts the row dendrogram",
    fixed = TRUE
  )
  expect_error(
    clustermap(m, row_split = c("a", "b", "a")),
    "`row_split` has 3 labels; `mat` has 8 rows.",
    fixed = TRUE
  )
  expect_error(
    clustermap(m, col_split = list("a")),
    "`col_split` has to be a number of groups or a vector of one label per column.",
    fixed = TRUE
  )
  expect_error(
    clustermap(m, row_split = c(x = "a", y = "b")),
    "`row_split` has no label for row(s): g1, g2, g3, g4, g5",
    fixed = TRUE
  )
  for (bad in list(-1, NA, "4", c(1, 2), Inf)) {
    expect_error(
      clustermap(m, split_gap = bad),
      "`split_gap` has to be a single number of 0 or more.",
      fixed = TRUE
    )
  }
  # One group is no split.
  expect_identical(clustermap(m, row_split = 1, cluster_rows = FALSE)$x$options$rowSplit, 1L)
})

test_that("clustermap() warns about a group too large to cluster, not the matrix", {
  m <- matrix(seq_len(3200 * 2), ncol = 2)
  expect_no_warning(clustermap(m, row_split = rep(c("a", "b"), each = 1600)))
  expect_warning(
    clustermap(m, row_split = rep(c("a", "b"), c(3100, 100))),
    "The split has 3100 rows in groups that keep their order",
    fixed = TRUE
  )
})

test_that("clustermap() warns when the groups of a split together cost too much to cluster", {
  # Two groups of 3000 rows would hold the page twice as long as 3000 rows:
  # the browser clusters one of them.
  m <- matrix(seq_len(6000 * 2), ncol = 2)
  expect_warning(
    clustermap(m, row_split = rep(c("a", "b"), each = 3000)),
    "The split has 3000 rows in groups that keep their order",
    fixed = TRUE
  )
  # A group of 3000 rows still clusters beside small ones, and many small
  # groups cost little.
  expect_no_warning(clustermap(
    m,
    row_split = c(rep("a", 3000), rep(sprintf("g%02d", 1:20), 150))
  ))
  expect_no_warning(clustermap(m, row_split = rep(sprintf("g%02d", 1:20), 300)))
  expect_equal(
    clustermap_unclustered(rep(c("a", "b", "c"), c(3000, 2400, 1))),
    3000
  )
  expect_equal(clustermap_unclustered(rep(c("a", "b", "c"), c(2400, 2100, 1))), 0)
  # The sizes squared count: two groups of 2500 are past 1.25 times 3000
  # squared.
  expect_equal(clustermap_unclustered(rep(c("a", "b"), each = 2500)), 2500)
  expect_equal(clustermap_unclustered(c(rep("a", 3), NA, NA)), 0)
})

test_that("clustermap() sends annotation variables of the rows and columns", {
  m <- cm_mat()
  samples <- data.frame(
    batch = factor(c("B", "A", "B", "A", "B"), levels = c("B", "A")),
    depth = c(3, NA, 1, 2, Inf),
    treated = c(TRUE, FALSE, TRUE, NA, FALSE),
    row.names = colnames(m)
  )
  genes <- data.frame(kind = c("x", "y", "x", "y", "z", "z", NA, "x"))
  w <- clustermap(m, col_annotations = samples, row_annotations = genes)
  col <- w$x$options$colAnnotations
  expect_identical(vapply(col, `[[`, "", "name"), c("batch", "depth", "treated"))
  expect_identical(as.vector(col[[1]]$levels), c("B", "A"))
  expect_identical(as.vector(col[[1]]$values), c("B", "A", "B", "A", "B"))
  # Numbers go as numbers, with no levels; a value that is not finite is
  # missing.
  expect_identical(as.vector(col[[2]]$values), c(3, NA, 1, 2, NA))
  expect_null(col[[2]]$levels)
  expect_identical(as.vector(col[[3]]$levels), c("FALSE", "TRUE"))
  row <- w$x$options$rowAnnotations
  expect_identical(as.vector(row[[1]]$levels), c("x", "y", "z"))
  json <- cm_json(w)
  expect_true(grepl('"name":"depth","values":[3,null,1,2,null]', json, fixed = TRUE))
  expect_true(grepl('"values":["x","y","x","y","z","z",null,"x"]', json, fixed = TRUE))
  expect_null(clustermap(m)$x$options$rowAnnotations)
})

test_that("clustermap() matches annotation rows by name, else takes them in order", {
  m <- cm_mat()
  shuffled <- data.frame(
    batch = c("e", "d", "c", "b", "a"),
    row.names = rev(colnames(m))
  )
  w <- clustermap(m, col_annotations = shuffled)
  expect_identical(
    as.vector(w$x$options$colAnnotations[[1]]$values),
    c("a", "b", "c", "d", "e")
  )
  # Without names on that axis of `mat`, the rows go in order.
  unnamed <- unname(m)
  w <- clustermap(unnamed, col_annotations = shuffled)
  expect_identical(
    as.vector(w$x$options$colAnnotations[[1]]$values),
    c("e", "d", "c", "b", "a")
  )
  expect_error(
    clustermap(m, col_annotations = data.frame(a = 1:5, row.names = paste0("x", 1:5))),
    "`col_annotations` has no row for column(s): s1, s2, s3, s4, s5",
    fixed = TRUE
  )
  expect_error(
    clustermap(m, row_annotations = data.frame(a = 1:3)),
    "`row_annotations` has 3 rows; `mat` has 8 rows.",
    fixed = TRUE
  )
  expect_error(
    clustermap(m, row_annotations = list(a = 1:8)),
    "`row_annotations` has to be a data frame with one row per row of `mat`.",
    fixed = TRUE
  )
  dates <- data.frame(when = as.Date("2026-01-01") + 0:4)
  expect_error(
    clustermap(m, col_annotations = dates),
    "`col_annotations` column 'when' has to hold numbers, text, a factor or true and false values.",
    fixed = TRUE
  )
})

test_that("clustermap() takes annotation colours by name", {
  m <- cm_mat()
  samples <- data.frame(
    batch = c("b", "a", "b", "a", "b"),
    depth = 1:5,
    row.names = colnames(m)
  )
  w <- clustermap(m,
    col_annotations = samples,
    annotation_colors = list(
      batch = c(b = "grey50", a = "#123456"),
      depth = c("white", "black")
    )
  )
  ann <- w$x$options$colAnnotations
  # In level order (a, b), with R colour names as hex.
  expect_identical(as.vector(ann[[1]]$colors), c("#123456", "#7F7F7F"))
  expect_identical(as.vector(ann[[2]]$colors), c("white", "black"))
  expect_error(
    clustermap(m, col_annotations = samples, annotation_colors = list(kind = "red")),
    "`annotation_colors` names no annotation: kind",
    fixed = TRUE
  )
  expect_error(
    clustermap(m,
      col_annotations = samples,
      annotation_colors = list(batch = c(a = "red"))
    ),
    "`annotation_colors` for 'batch' has no colour for level(s): b",
    fixed = TRUE
  )
  expect_error(
    clustermap(m,
      col_annotations = samples,
      annotation_colors = list(depth = "red")
    ),
    "`annotation_colors` for 'depth' has to give two or more colours",
    fixed = TRUE
  )
  expect_error(
    clustermap(m, col_annotations = samples, annotation_colors = c(batch = "red")),
    "`annotation_colors` has to be a list of colours named by annotation.",
    fixed = TRUE
  )
})

test_that("clustermap() sends legend_position and checks it", {
  expect_equal(clustermap(matrix(c(1, 5, 2, 8, 3, 9), 3))$x$options$legendPosition, "right")
  for (p in c("top", "bottom", "none")) {
    expect_equal(clustermap(matrix(c(1, 5, 2, 8, 3, 9), 3), legend_position = p)$x$options$legendPosition, p)
  }
  for (bad in list("left", NA_character_, c("top", "bottom"), 1)) {
    expect_error(
      clustermap(matrix(c(1, 5, 2, 8, 3, 9), 3), legend_position = bad),
      "`legend_position` has to be one of"
    )
  }
  # Last before the titles.
  args <- names(formals(clustermap))
  expect_equal(args[match("title", args) - 1L], "legend_position")
})
