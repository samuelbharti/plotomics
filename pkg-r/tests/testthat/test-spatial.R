spots_fixture <- function() {
  data.frame(
    x = c(100, 150, 200, 250),
    y = c(120, 160, 90, 200),
    color = c("Cluster 1", "Cluster 2", "Cluster 1", "Cluster 3"),
    label = c("AAA", "CCC", "GGG", "TTT"),
    stringsAsFactors = FALSE
  )
}

test_that("spatial() builds an htmlwidget with the expected payload", {
  w <- spatial(spots_fixture(), image = "spatial/tissue.png",
               img_width = 600, img_height = 600, spot_diameter = 8)

  expect_s3_class(w, "htmlwidget")
  expect_equal(w$x$data$columns$x, c(100, 150, 200, 250))
  expect_equal(w$x$data$columns$y, c(120, 160, 90, 200))
  expect_equal(w$x$data$columns$color[1], "Cluster 1")
  expect_equal(w$x$data$meta$image, "spatial/tissue.png")
  expect_equal(w$x$data$meta$imgWidth, 600)
  expect_equal(w$x$data$meta$imgHeight, 600)
  expect_equal(w$x$data$meta$spotDiameter, 8)
})

test_that("a numeric color column stays numeric", {
  df <- spots_fixture()
  df$color <- c(0.1, 2.4, 1.0, 3.3)
  w <- spatial(df, image = "t.png", img_width = 10, img_height = 10)
  expect_true(is.numeric(w$x$data$columns$color))
  expect_equal(w$x$data$columns$color, c(0.1, 2.4, 1.0, 3.3))
})

test_that("levels and colors survive as arrays even when single", {
  d <- spots_fixture()
  d$color <- "Cluster 1"
  w <- spatial(d, image = "t.png", img_width = 10, img_height = 10,
               levels = "Cluster 1", colors = "#0E7175")
  expect_equal(as.character(w$x$data$meta$levels), "Cluster 1")
  expect_equal(as.character(w$x$data$meta$colors), "#0E7175")
  expect_length(as.character(w$x$data$meta$levels), 1)
})

test_that("options are forwarded", {
  w <- spatial(spots_fixture(), image = "t.png", img_width = 10, img_height = 10,
               color_mode = "continuous", colormap = "ltc", spot_scale = 1.5,
               spot_opacity = 0.4, image_opacity = 0.7, show_legend = FALSE)
  expect_equal(w$x$options$colorMode, "continuous")
  expect_equal(w$x$options$colormap, "ltc")
  expect_equal(w$x$options$spotScale, 1.5)
  expect_equal(w$x$options$spotOpacity, 0.4)
  expect_equal(w$x$options$imageOpacity, 0.7)
  expect_false(w$x$options$showLegend)
})

test_that("spatial() validates its input", {
  df <- spots_fixture()
  expect_error(spatial(list(x = 1), image = "t.png", img_width = 1, img_height = 1),
               "has to be a data frame")
  expect_error(spatial(data.frame(a = 1), image = "t.png", img_width = 1, img_height = 1),
               "has to have the columns")
  expect_error(spatial(df, image = "", img_width = 1, img_height = 1),
               "`image` has to be a URL")
  expect_error(spatial(df, image = "t.png", img_width = 0, img_height = 1),
               "have to be positive")
  expect_error(spatial(df, image = "t.png", img_width = 1, img_height = 1,
                       levels = c("Cluster 1", "Cluster 2", "Cluster 3"),
                       colors = "#000000"),
               "one entry per level")
  expect_error(spatial(df, image = "t.png", img_width = 1, img_height = 1,
                       colormap = "jet"))
})

test_that("spatial() sends a factor's levels and checks a short colour list", {
  d <- data.frame(x = 1:3, y = 1:3,
                  color = factor(c("b", "a", "b"), levels = c("b", "a")))
  w <- spatial(d, image = "img.png", img_width = 10, img_height = 10)
  expect_equal(as.character(w$x$data$meta$levels), c("b", "a"))
  d$color <- c("a", "b", "c")
  expect_error(
    spatial(d, image = "img.png", img_width = 10, img_height = 10,
            colors = "#ff0000"),
    "one entry per level"
  )
})

test_that("spatial() takes extra colours for a factor and stops on too few", {
  d <- data.frame(x = 1:3, y = 1:3, color = factor(c("a", "b", "a")))
  w <- spatial(d, image = "img.png", img_width = 10, img_height = 10,
               colors = c("#ff0000", "#00ff00", "#0000ff"))
  expect_s3_class(w, "htmlwidget")
  expect_error(
    spatial(d, image = "img.png", img_width = 10, img_height = 10,
            colors = "#ff0000"),
    "one entry per level"
  )
})

test_that("spatial() leaves the spot diameter to the browser unless given", {
  w <- spatial(spots_fixture(), image = "t.png", img_width = 600,
               img_height = 600)
  # The browser takes the median distance between neighbouring spots.
  expect_false("spotDiameter" %in% names(w$x$data$meta))
  w <- spatial(spots_fixture(), image = "t.png", img_width = 600,
               img_height = 600, spot_diameter = 55)
  expect_equal(w$x$data$meta$spotDiameter, 55)
  for (bad in list(0, -1, NA_real_, Inf, "8", c(4, 8))) {
    expect_error(
      spatial(spots_fixture(), image = "t.png", img_width = 600,
              img_height = 600, spot_diameter = bad),
      "`spot_diameter` has to be a positive number"
    )
  }
})

test_that("spatial() reads columns by their exact names", {
  d <- data.frame(x = 1:3, y = 1:3, color_group = c("a", "b", "a"),
                  label_text = c("p", "q", "r"))
  expect_no_warning(w <- spatial(d, image = "t.png"))
  expect_false("color" %in% names(w$x$data$columns))
  expect_false("label" %in% names(w$x$data$columns))
})

test_that("spatial() draws the spots without an image or its size", {
  w <- spatial(spots_fixture())
  meta <- w$x$data$meta
  expect_false(any(c("image", "imgWidth", "imgHeight") %in% names(meta)))
  expect_equal(meta$scaleFactor, 1)
  # An image without its size: the browser takes its natural size.
  w <- spatial(spots_fixture(), image = "https://example.org/t.png")
  expect_equal(w$x$data$meta$image, "https://example.org/t.png")
  expect_false("imgWidth" %in% names(w$x$data$meta))
  expect_error(spatial(spots_fixture(), img_width = 10),
               "have to be given together")
  expect_error(spatial(spots_fixture(), image = c("a.png", "b.png")),
               "`image` has to be a URL")
})

test_that("spatial() sends the scale factor and checks it", {
  w <- spatial(spots_fixture(), image = "t.png", scale_factor = 0.25)
  expect_equal(w$x$data$meta$scaleFactor, 0.25)
  for (bad in list(0, -1, NA_real_, Inf, "1", c(1, 2))) {
    expect_error(spatial(spots_fixture(), scale_factor = bad),
                 "`scale_factor` has to be a single positive number")
  }
})

test_that("spatial() sends a local image file as a data URL", {
  png <- as.raw(c(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01))
  path <- tempfile(fileext = ".png")
  on.exit(unlink(path), add = TRUE)
  writeBin(png, path)
  w <- spatial(spots_fixture(), image = path)
  expect_equal(w$x$data$meta$image,
               "data:image/png;base64,iVBORw0KGgoAAQ==")

  jpeg <- tempfile(fileext = ".jpg")
  on.exit(unlink(jpeg), add = TRUE)
  writeBin(as.raw(c(0xff, 0xd8, 0xff, 0xe0)), jpeg)
  w <- spatial(spots_fixture(), image = jpeg)
  expect_match(w$x$data$meta$image, "^data:image/jpeg;base64,")

  text <- tempfile(fileext = ".txt")
  on.exit(unlink(text), add = TRUE)
  writeLines("not an image", text)
  expect_error(spatial(spots_fixture(), image = text),
               "has to be a PNG, JPEG, GIF, WebP, BMP or SVG file")

  # A path to no file goes as it is, for a Shiny app's www/ folder.
  w <- spatial(spots_fixture(), image = "tissue.png")
  expect_equal(w$x$data$meta$image, "tissue.png")
})

test_that("the base64 text of an image matches the standard encoding", {
  expect_equal(bv_base64(charToRaw("Man")), "TWFu")
  expect_equal(bv_base64(charToRaw("Ma")), "TWE=")
  expect_equal(bv_base64(charToRaw("M")), "TQ==")
  expect_equal(bv_base64(raw(0)), "")
  skip_if_not_installed("jsonlite")
  bytes <- as.raw(c(0:255, 255:0, 7L))
  # jsonlite breaks its text into lines; a data URL holds one.
  expect_equal(bv_base64(bytes), gsub("\\s", "", jsonlite::base64_enc(bytes)))
})

test_that("spatial() warns when levels leave out values of color", {
  expect_warning(
    w <- spatial(spots_fixture(), levels = c("Cluster 1", "cluster 2")),
    "`levels` leaves out 2 value\\(s\\) of `color`: Cluster 2, Cluster 3"
  )
  expect_equal(as.character(w$x$data$meta$levels), c("Cluster 1", "cluster 2"))
  d <- spots_fixture()
  d$color <- c(0.1, 2.4, 1.0, 3.3)
  expect_no_warning(spatial(d, levels = "a"))
})

test_that("spatial() forwards the colour limits and the drawing order", {
  d <- spots_fixture()
  d$color <- c(-1, 0.5, 2, 3)
  w <- spatial(d, colormap = "rdbu", vmin = -2, vmax = 4, vcenter = 1,
               high_on_top = FALSE)
  expect_equal(w$x$options$vmin, -2)
  expect_equal(w$x$options$vmax, 4)
  expect_equal(w$x$options$vcenter, 1)
  expect_false(w$x$options$highOnTop)
  w <- spatial(d)
  expect_true(w$x$options$highOnTop)
  expect_false(any(c("vmin", "vmax", "vcenter") %in% names(w$x$options)))
  expect_error(spatial(d, vmin = "1"), "`vmin` has to be a single finite number")
  expect_error(spatial(d, high_on_top = NA), "high_on_top")
})

test_that("legend_position goes to the browser, and a bad one is an error", {
  d <- spots_fixture()
  expect_equal(spatial(d)$x$options$legendPosition, "right")
  for (p in c("top", "bottom", "data", "none")) {
    expect_equal(spatial(d, legend_position = p)$x$options$legendPosition, p)
  }
  for (bad in list("left", c("top", "data"), NA_character_, 1, NULL)) {
    expect_error(spatial(d, legend_position = bad),
      paste0('`legend_position` has to be one of "right", "top", "bottom", ',
             '"data" or "none".'),
      fixed = TRUE
    )
  }
  expect_equal(
    utils::tail(names(formals(spatial)), 4),
    c("legend_position", "title", "subtitle", "caption")
  )
})
