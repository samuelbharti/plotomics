test_that("embedding() builds an htmlwidget with the expected payload", {
  df <- data.frame(
    x = c(-2, 0, 2),
    y = c(3, 0.1, 4),
    color = c("A", "B", "A"),
    label = c("c1", "c2", "c3")
  )
  w <- embedding(df, point_size = 5, color_mode = "categorical", show_axes = TRUE)

  expect_s3_class(w, "htmlwidget")
  expect_equal(w$x$data$columns$x, c(-2, 0, 2))
  expect_equal(w$x$data$columns$color, c("A", "B", "A"))
  expect_equal(w$x$data$columns$label, c("c1", "c2", "c3"))
  expect_equal(w$x$options$pointSize, 5)
  expect_equal(w$x$options$colorMode, "categorical")
  expect_true(w$x$options$showAxes)
  expect_true(w$x$options$showLegend)
})

test_that("embedding() preserves a numeric color column for continuous mode", {
  df <- data.frame(x = 1:3, y = 1:3, color = c(0.1, 0.5, 0.9))
  w <- embedding(df)
  expect_equal(w$x$data$columns$color, c(0.1, 0.5, 0.9))
  expect_equal(w$x$options$colorMode, "auto")
})

test_that("embedding() sends factor levels as the category order", {
  df <- data.frame(
    x = 1:3, y = 1:3,
    color = factor(c("B", "A", "B"), levels = c("A", "B", "C"))
  )
  w <- embedding(df)
  # Levels, not first-appearance order, and the unused "C" survives so the
  # colours stay put when the data changes underneath.
  expect_equal(unlist(w$x$options$categories), c("A", "B", "C"))
  expect_equal(w$x$data$columns$color, c("B", "A", "B"))
})

test_that("embedding() leaves the category order unset for a character column", {
  df <- data.frame(x = 1:3, y = 1:3, color = c("B", "A", "B"),
                   stringsAsFactors = FALSE)
  expect_null(embedding(df)$x$options$categories)
})

test_that("embedding() validates its input", {
  expect_error(embedding(list(x = 1, y = 2)), "has to be a data frame")
  expect_error(embedding(data.frame(a = 1, b = 2)), "has to have the columns")
})

test_that("embedding() omits optional columns when absent", {
  w <- embedding(data.frame(x = 1:3, y = 1:3))
  expect_null(w$x$data$columns$color)
  expect_null(w$x$data$columns$label)
})

test_that("embedding() rejects a factor/character coordinate column", {
  df <- data.frame(x = factor(c("1", "2")), y = c(1, 2))
  expect_error(embedding(df), "`x` has to be numeric; got a factor")
})

test_that("embedding() still allows a categorical color column", {
  df <- data.frame(x = 1:3, y = 1:3, color = factor(c("a", "b", "a")))
  w <- embedding(df)
  expect_equal(w$x$data$columns$color, c("a", "b", "a"))
})

test_that("embedding() warns on missing or infinite coordinates", {
  df <- data.frame(x = c(1, Inf), y = c(1, 2))
  expect_warning(embedding(df), "`x` has 1 value(s) that are", fixed = TRUE)
})

test_that("embedding() rejects empty input", {
  expect_error(
    embedding(data.frame(x = numeric(0), y = numeric(0))),
    "`data` has to hold at least one row"
  )
})

test_that("embedding() forwards mouse_mode and theme options", {
  df <- data.frame(x = 1:3, y = 1:3)
  w <- embedding(df, mouse_mode = "lasso", theme = list(background = "#111"))
  expect_equal(w$x$options$mouseMode, "lasso")
  expect_equal(w$x$options$theme$background, "#111")

  # Default mouse mode is panZoom; theme omitted when NULL.
  d <- embedding(df)
  expect_equal(d$x$options$mouseMode, "panZoom")
  expect_null(d$x$options$theme)
})

test_that("embedding() carries the aspect option", {
  d <- data.frame(x = c(1, 2, 3), y = c(1, 2, 3))
  expect_equal(embedding(d)$x$options$aspect, "fill")
  expect_equal(embedding(d, aspect = "equal")$x$options$aspect, "equal")
  expect_error(embedding(d, aspect = "square"), "should be one of")
})

test_that("embedding() carries the fit padding", {
  d <- data.frame(x = c(1, 2, 3), y = c(1, 2, 3))
  expect_equal(embedding(d)$x$options$padding, 0.04)
  expect_equal(embedding(d, padding = 0.25)$x$options$padding, 0.25)
  # Zero is meaningful (fit tight to the data), so it survives, and is not
  # dropped as a falsy value.
  expect_equal(embedding(d, padding = 0)$x$options$padding, 0)
})

test_that("embedding() carries the point scale mode", {
  d <- data.frame(x = c(1, 2, 3), y = c(1, 2, 3))
  expect_equal(embedding(d)$x$options$pointScaleMode, "asinh")
  expect_equal(embedding(d, point_scale_mode = "constant")$x$options$pointScaleMode,
               "constant")
  expect_error(embedding(d, point_scale_mode = "log"), "should be one of")
})

test_that("embedding() takes every ramp the browser draws", {
  df <- data.frame(x = 1:3, y = 1:3, color = c(0.1, 0.5, 0.9))
  for (cm in c("viridis", "rdbu", "ltc", "ltcdiv")) {
    expect_equal(embedding(df, colormap = cm)$x$options$colormap, cm)
  }
  expect_error(embedding(df, colormap = "magma"))
})

test_that("embedding() reads columns by their exact names", {
  d <- data.frame(x = 1:3, y = 1:3, color_group = c("a", "b", "a"),
                  label_text = c("p", "q", "r"))
  expect_no_warning(w <- embedding(d))
  expect_false("color" %in% names(w$x$data$columns))
  expect_false("label" %in% names(w$x$data$columns))
  d <- data.frame(x_umap = 1:3, y = 1:3)
  expect_error(embedding(d), "x")
})

test_that("embedding() stops on text coloured on a ramp", {
  d <- data.frame(x = 1:3, y = 1:3, color = c("a", "b", "a"))
  expect_error(embedding(d, color_mode = "continuous"),
               "`color` has to be numeric for `color_mode = \"continuous\"`")
  # Numbers read as categories keep a missing value as its own key.
  d$color <- c(1, NA, 2)
  expect_no_warning(embedding(d, color_mode = "categorical"))
})

test_that("embedding() forwards the colour limits and the drawing order", {
  d <- data.frame(x = 1:3, y = 1:3, color = c(-1, 0, 2))
  w <- embedding(d, colormap = "rdbu", vmin = -3, vcenter = 0.5)
  expect_equal(w$x$options$vmin, -3)
  expect_equal(w$x$options$vcenter, 0.5)
  expect_false("vmax" %in% names(w$x$options))
  expect_true(w$x$options$highOnTop)
  w <- embedding(d, high_on_top = FALSE)
  expect_false(w$x$options$highOnTop)
  for (bad in list("1", NA_real_, Inf, c(1, 2), factor("1"))) {
    expect_error(embedding(d, vmax = bad),
                 "`vmax` has to be a single finite number, or NULL")
  }
})

test_that("legend_position goes to the browser, and a bad one is an error", {
  d <- data.frame(x = 1:3, y = 1:3, color = c("a", "b", "a"))
  expect_equal(embedding(d)$x$options$legendPosition, "right")
  for (p in c("top", "bottom", "data", "none")) {
    expect_equal(embedding(d, legend_position = p)$x$options$legendPosition, p)
  }
  for (bad in list("left", c("top", "data"), NA_character_, 1, NULL)) {
    expect_error(embedding(d, legend_position = bad),
      paste0('`legend_position` has to be one of "right", "top", "bottom", ',
             '"data" or "none".'),
      fixed = TRUE
    )
  }
  # It comes before the titles, which stay last.
  expect_equal(
    utils::tail(names(formals(embedding)), 4),
    c("legend_position", "title", "subtitle", "caption")
  )
})

test_that("embedding() sizes the points by their number unless told", {
  df <- data.frame(x = 1:3, y = 1:3)
  # NULL leaves the size out, so the browser sizes the points by their
  # number: 6 px up to 5,000 points, down to 3 px at 500,000.
  expect_null(embedding(df)$x$options$pointSize)
  expect_false("pointSize" %in% names(embedding(df)$x$options))
  expect_equal(embedding(df, point_size = 3)$x$options$pointSize, 3)
  expect_equal(embedding(df, point_size = 2.5)$x$options$pointSize, 2.5)
  # point_size keeps its place, second after data.
  expect_equal(names(formals(embedding))[1:3],
               c("data", "point_size", "point_scale_mode"))
  expect_equal(embedding(df, 4)$x$options$pointSize, 4)
  for (bad in list(0, -1, NA, NaN, Inf, "3", c(3, 4), TRUE, factor(3))) {
    expect_error(
      embedding(df, point_size = bad),
      paste0(
        "`point_size` has to be a single positive number, or NULL to size ",
        "the points by their number."
      ),
      fixed = TRUE
    )
  }
})
