# Linked plots: link_plots() and the link_group and link_key arguments of
# the plots that link.

rendered_json <- function(w) {
  x <- w$preRenderHook(w)$x
  as.character(jsonlite::toJSON(x, auto_unbox = TRUE, null = "null", na = "null"))
}

cells <- data.frame(
  x = c(0, 1, 5), y = c(0, 1, 0),
  label = c("c1", "c2", "c3"),
  barcode = c("AAA", "CCC", NA)
)

test_that("link_plots() puts every plot in one group", {
  m <- matrix(1:6, 3, dimnames = list(c("c1", "c2", "c3"), c("s1", "s2")))
  linked <- link_plots(
    embedding(cells), spatial(cells), volcano(cells), bioheatmap(m)
  )
  expect_s3_class(linked, "shiny.tag.list")
  expect_length(linked, 4L)
  groups <- vapply(linked, function(w) w$x$options$linkGroup, "")
  expect_length(unique(groups), 1L)
  expect_true(nzchar(groups[[1]]))
  for (w in linked) {
    expect_identical(unclass(w$x$options$linkChannels), c("select", "hover"))
  }
  # Each call makes a group of its own.
  other <- link_plots(embedding(cells), embedding(cells))
  expect_false(identical(other[[1]]$x$options$linkGroup, groups[[1]]))
})

test_that("the linked plots print together in the viewer and in documents", {
  linked <- link_plots(embedding(cells), spatial(cells), group = "cells")
  expect_true(isTRUE(attr(linked, "browsable_html")))
  html <- as.character(htmltools::renderTags(linked)$html)
  expect_match(html, "embedding", fixed = TRUE)
  expect_match(html, "spatial", fixed = TRUE)
})

test_that("linked plots open the viewer only when asked or interactive", {
  opened <- 0L
  old <- options(
    viewer = function(url, ...) opened <<- opened + 1L,
    browser = function(url, ...) opened <<- opened + 1L
  )
  on.exit(options(old), add = TRUE)
  linked <- link_plots(embedding(cells), spatial(cells), group = "cells")
  expect_s3_class(linked, "shiny.tag.list")
  expect_invisible(print(linked))
  expect_identical(opened, 0L)
  print(linked, view = TRUE)
  expect_identical(opened, 1L)
})

test_that("one plot comes back as the plot, for a Shiny render function", {
  w <- link_plots(embedding(cells), group = "cells", channels = "view")
  expect_s3_class(w, "embedding")
  expect_identical(w$x$options$linkGroup, "cells")
  json <- rendered_json(w)
  expect_match(json, '"linkChannels":["view"]', fixed = TRUE)
})

test_that("link_plots() keeps the plot names", {
  linked <- link_plots(umap = embedding(cells), tissue = spatial(cells))
  expect_s3_class(linked$tissue, "spatial")
})

test_that("link_group and link_key reach the browser", {
  w <- embedding(cells, link_group = "cells", link_key = "barcode")
  expect_identical(w$x$options$linkGroup, "cells")
  expect_identical(w$x$options$linkKey, "key")
  json <- rendered_json(w)
  expect_match(json, '"key":["AAA","CCC",null]', fixed = TRUE)

  w <- spatial(cells, link_key = "label")
  expect_identical(w$x$data$columns$key, c("c1", "c2", "c3"))
  w <- volcano(cells, link_group = "genes")
  expect_identical(w$x$options$linkGroup, "genes")
  expect_null(w$x$data$columns$key)
  expect_null(w$x$options$linkKey)

  m <- matrix(1:4, 2)
  w <- bioheatmap(m, link_group = "genes", link_key = "column")
  expect_identical(w$x$options$linkKey, "column")
  expect_identical(w$x$options$linkGroup, "genes")
  w <- bioheatmap(m)
  expect_null(w$x$options$linkKey)
  expect_null(w$x$options$linkGroup)
})

test_that("a plot without link arguments sends no link options", {
  w <- embedding(cells)
  expect_false(any(c("linkGroup", "linkKey") %in% names(w$x$options)))
  expect_null(w$x$data$columns$key)
})

test_that("by gives each plot its keys", {
  m <- matrix(1:4, 2)
  linked <- link_plots(
    embedding(cells), bioheatmap(m), spatial(cells),
    by = list(c("a", "b", "c"), "column", NULL)
  )
  expect_identical(linked[[1]]$x$data$columns$key, c("a", "b", "c"))
  expect_identical(linked[[1]]$x$options$linkKey, "key")
  expect_identical(linked[[2]]$x$options$linkKey, "column")
  expect_null(linked[[3]]$x$data$columns$key)
})

test_that("bad link arguments stop with an error", {
  expect_error(
    link_plots(embedding(cells), km(data.frame(time = 1:2, surv = c(1, 0.5)))),
    "argument 2 is a <km>", fixed = TRUE
  )
  expect_error(link_plots(), "one or more plots", fixed = TRUE)
  expect_error(
    link_plots(embedding(cells), channels = "zoom"),
    "`channels` has to name one or more of", fixed = TRUE
  )
  expect_error(
    link_plots(embedding(cells), channels = character()),
    "`channels` has to name one or more of", fixed = TRUE
  )
  expect_error(
    link_plots(embedding(cells), group = ""),
    "`group` has to be a single string that is not empty, or NULL.",
    fixed = TRUE
  )
  expect_error(
    link_plots(embedding(cells), spatial(cells), by = list("a")),
    "`by` has to be a list with one entry per plot: 2 plots, 1 entries.",
    fixed = TRUE
  )
  expect_error(
    link_plots(embedding(cells), by = list(c("a", "b"))),
    "`by[[1]]` has to give one key per row of the plot's data: 3 rows, 2 keys.",
    fixed = TRUE
  )
  expect_error(
    link_plots(bioheatmap(matrix(1:4, 2)), by = list("rows")),
    "`by[[1]]` has to be \"row\" or \"column\", or NULL.",
    fixed = TRUE
  )
  expect_error(
    embedding(cells, link_group = 1),
    "`link_group` has to be a single string that is not empty, or NULL.",
    fixed = TRUE
  )
  expect_error(
    spatial(cells, link_key = "cell"),
    "`link_key` names the column `cell`, which `data` does not have.",
    fixed = TRUE
  )
  expect_error(
    volcano(cells, link_key = c("label", "barcode")),
    "`link_key` has to be the name of a column of `data`, or NULL.",
    fixed = TRUE
  )
  expect_error(
    bioheatmap(matrix(1:4, 2), link_key = "rows"),
    "`link_key` has to be \"row\" or \"column\", or NULL.",
    fixed = TRUE
  )
})

test_that("link_plots() takes a network, keyed by its node ids or by `by`", {
  genes <- data.frame(x = c(2, -1.5), y = c(8, 3), label = c("JUN", "FOS"))
  nodes <- data.frame(id = c("n1", "n2"))
  edges <- data.frame(source = "n1", target = "n2")
  linked <- link_plots(volcano(genes), network(nodes, edges))
  expect_identical(
    linked[[2]]$x$options$linkGroup, linked[[1]]$x$options$linkGroup
  )
  expect_null(linked[[2]]$x$options$linkKey)
  linked <- link_plots(
    volcano(genes), network(nodes, edges),
    by = list(NULL, c("JUN", "FOS"))
  )
  expect_identical(linked[[2]]$x$data$columns$key, c("JUN", "FOS"))
  expect_identical(linked[[2]]$x$options$linkKey, "key")
  expect_error(
    link_plots(network(nodes, edges), by = list("JUN")),
    "one key per row of the plot's data: 2 rows, 1 keys", fixed = TRUE
  )
})
