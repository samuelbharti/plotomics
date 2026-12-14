# stack_plots(): plots lined up on a shared axis, as one widget.

stack_json <- function(w) {
  x <- w$preRenderHook(w)$x
  as.character(jsonlite::toJSON(x, auto_unbox = TRUE, null = "null", na = "null"))
}

m <- matrix(1:12, 3, 4, dimnames = list(paste0("g", 1:3), paste0("s", 1:4)))

test_that("stack_plots() sends each plot as its own widget sends it", {
  hm <- bioheatmap(m)
  tr <- track(colSums(m))
  s <- stack_plots(tr, hm, sizes = c(1, 3), gap = 4)
  expect_s3_class(s, "stack")
  plots <- s$x$data$meta$plots
  expect_length(plots, 2L)
  expect_identical(plots[[1]]$name, "track")
  expect_identical(plots[[2]]$name, "heatmap")
  expect_identical(plots[[1]]$data, tr$preRenderHook(tr)$x$data)
  expect_identical(plots[[2]]$options, hm$preRenderHook(hm)$x$options)
  o <- s$x$options
  expect_identical(o$direction, "vertical")
  expect_identical(o$sizes, c(1, 3))
  expect_identical(o$gap, 4)
  expect_identical(o$legendPosition, "right")
  # A one-value column of a plot stays an array in the stack too.
  json <- stack_json(stack_plots(track(1, labels = "a"), hm))
  expect_match(json, '"label":["a"]', fixed = TRUE)
})

test_that("stack_plots() loads the script of each plot it holds", {
  s <- stack_plots(track(1:4), stack_plots(bioheatmap(m), track(1:3,
    orientation = "vertical"
  ), direction = "horizontal"))
  deps <- vapply(s$dependencies, function(d) d$name, "")
  expect_true(all(c("plotomics-track", "plotomics-stack", "plotomics-heatmap")
  %in% deps))
  html <- htmltools::renderTags(s)
  scripts <- vapply(html$dependencies, function(d) d$name, "")
  expect_true("plotomics-heatmap" %in% scripts)
  # The stack in the stack keeps its own plots.
  inner <- s$x$data$meta$plots[[2]]
  expect_identical(inner$name, "stack")
  expect_identical(inner$options$direction, "horizontal")
  expect_length(inner$data$meta$plots, 2L)
})

test_that("a plot of 1,000 values or more keeps its data in a stack", {
  big <- matrix(seq_len(1200) / 7, 40, 30,
    dimnames = list(paste0("g", 1:40), paste0("s", 1:30))
  )
  hm <- bioheatmap(big)
  # On its own, the heatmap sends its values as binary.
  expect_type(hm$preRenderHook(hm)$x$buffer, "character")
  s <- stack_plots(track(colSums(big)), hm)
  x <- s$preRenderHook(s)$x
  child <- x$data$meta$plots[[2]]
  # In the stack it sends them as JSON, every column at full length.
  expect_null(child$buffer)
  expect_identical(names(child$data$columns), names(hm$x$data$columns))
  expect_identical(
    lengths(child$data$columns), lengths(hm$x$data$columns)
  )
  # The option is back as it was.
  expect_null(getOption("plotomics.binary"))
})

test_that("a saved plot copies the bundles it draws with and no others", {
  copied <- function(w) {
    deps <- htmltools::renderTags(w)$dependencies
    ours <- Filter(function(d) startsWith(d$name, "plotomics-"), deps)
    dir <- tempfile("deps")
    on.exit(unlink(dir, recursive = TRUE))
    dir.create(dir)
    for (d in ours) htmltools::copyDependencyToDir(d, dir)
    sort(basename(list.files(dir, recursive = TRUE)))
  }
  expect_identical(copied(bioheatmap(m)), "heatmap.js")
  expect_identical(
    copied(stack_plots(track(1:4), bioheatmap(m))),
    c("heatmap.js", "stack.js", "track.js")
  )
})

test_that("stack_plots() takes its height and sizes from the plots", {
  s <- stack_plots(track(1:4), bioheatmap(m))
  # 240 for the track, 480 for the heatmap, and the gap.
  expect_identical(s$sizingPolicy$defaultHeight, 728)
  expect_identical(s$x$options$sizes, c(240, 480))
  s <- stack_plots(track(1:4, height = 100), bioheatmap(m, height = "300px"))
  expect_identical(s$sizingPolicy$defaultHeight, 408)
  s <- stack_plots(bioheatmap(m), track(1:3), direction = "horizontal")
  expect_identical(s$sizingPolicy$defaultHeight, 480)
  expect_null(s$x$options$sizes)
  # A list of plots works as the plots themselves.
  s <- stack_plots(list(track(1:4), bioheatmap(m)), title = "Counts")
  expect_length(s$x$data$meta$plots, 2L)
  expect_identical(s$x$options$title, "Counts")
})

test_that("stack_plots() stops on input it cannot stack", {
  expect_error(stack_plots(), "has to be given one or more plots")
  expect_error(
    stack_plots(track(1:3), volcano(data.frame(x = 1, y = 2))),
    "plot 2 is a <volcano>"
  )
  expect_error(stack_plots(track(1:3), 5), "plot 2 is a <numeric>")
  expect_error(
    stack_plots(track(1:3), track(1:3), sizes = 1),
    "`sizes` has to be 2 positive numbers"
  )
  expect_error(
    stack_plots(track(1:3), sizes = -1),
    "`sizes` has to be 1 positive numbers"
  )
  expect_error(stack_plots(track(1:3), gap = -1), "`gap` has to be a single number")
  expect_error(stack_plots(track(1:3), direction = "diagonal"), "should be one of")
})

test_that("stackOutput() and renderStack() make a Shiny output", {
  skip_if_not_installed("shiny")
  out <- stackOutput("s")
  expect_match(as.character(out), "stack", fixed = TRUE)
  expect_true(is.function(renderStack(stack_plots(track(1:3)))))
})
