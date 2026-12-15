# track(): bars, a line or an area of values along an axis of positions.

track_json <- function(w) {
  x <- w$preRenderHook(w)$x
  as.character(jsonlite::toJSON(x, auto_unbox = TRUE, null = "null", na = "null"))
}

test_that("track() sends the values in order, with the names as labels", {
  w <- track(c(a = 1, b = NA, c = 3))
  expect_s3_class(w, "track")
  expect_identical(w$x$data$columns$y, c(1, NA, 3))
  expect_identical(w$x$data$columns$label, c("a", "b", "c"))
  expect_null(w$x$data$columns$x)
  expect_identical(w$x$options$type, "bar")
  expect_identical(w$x$options$orientation, "horizontal")
  expect_identical(w$sizingPolicy$defaultHeight, 240)
  json <- track_json(w)
  expect_match(json, '"y":[1,null,3]', fixed = TRUE)
})

test_that("track() sends positions, groups in level order and its options", {
  w <- track(
    c(5, 2), x = c(200, 100), type = "area",
    group = factor(c("b", "a"), levels = c("b", "a")),
    orientation = "vertical", color = "grey20",
    x_domain = c(0, 300), y_domain = c(0, 10),
    x_label = "position", y_label = "depth",
    position_axis = FALSE, zoom = FALSE,
    legend_position = "bottom", legend_title = "strand"
  )
  o <- w$x$options
  expect_identical(w$x$data$columns$x, c(200, 100))
  expect_identical(w$x$data$columns$group, c("b", "a"))
  expect_identical(w$x$data$meta$groups, c("b", "a"))
  expect_identical(o$type, "area")
  expect_identical(o$orientation, "vertical")
  expect_identical(o$color, "#333333")
  expect_identical(o$xDomain, c(0, 300))
  expect_identical(o$yDomain, c(0, 10))
  expect_identical(o$xLabel, "position")
  expect_identical(o$yLabel, "depth")
  expect_false(o$positionAxis)
  expect_false(o$zoom)
  expect_identical(o$legendPosition, "bottom")
  expect_identical(o$legendTitle, "strand")
  # One group still goes as an array.
  json <- track_json(track(1, group = "only"))
  expect_match(json, '"group":["only"]', fixed = TRUE)
})

test_that("track() leaves out the options it is not given", {
  o <- track(1:3)$x$options
  expect_null(o$color)
  expect_null(o$xDomain)
  expect_null(o$positionAxis)
  expect_null(o$legendTitle)
  o <- track(1:3, title = "Library size")$x$options
  expect_identical(o$title, "Library size")
})

test_that("track() stops on input it cannot draw", {
  expect_error(track(c("a", "b")), "`values` has to be numeric")
  expect_error(track(numeric()), "`values` has to hold at least one value")
  expect_error(track(1:3, x = 1:2), "`x` has 2 entries; it has to have one per value")
  expect_error(track(1:2, x = c(1, NA)), "`x` has to hold finite numbers")
  expect_error(track(1:3, labels = "a"), "`labels` has 1 entries")
  expect_error(track(1:3, group = c("a", "b")), "`group` has 2 entries")
  expect_error(track(1:3, x_domain = c(2, 1)), "`x_domain` has to be two finite numbers")
  expect_error(track(1:3, y_domain = 1), "`y_domain` has to be two finite numbers")
  expect_error(track(1:3, color = c("red", "blue")), "`color` has to be a single string")
  expect_error(track(1:3, x_label = 1), "`x_label` has to be a single string")
  expect_error(track(1:3, zoom = NA), "`zoom` has to be a single true or false value")
  expect_error(track(1:3, position_axis = "yes"), "`position_axis` has to be")
  expect_error(track(1:3, type = "dots"), "should be one of")
})

test_that("trackOutput() and renderTrack() make a Shiny output", {
  skip_if_not_installed("shiny")
  out <- trackOutput("t")
  expect_match(as.character(out), "track", fixed = TRUE)
  expect_match(as.character(out), "240px", fixed = TRUE)
  expect_true(is.function(renderTrack(track(1:3))))
})
