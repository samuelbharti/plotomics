# R sends a large numeric vector as bytes, and text with many repeats as
# numbered levels; see bv_binary_payload(). decode_binary_payload(), in
# helper-binary.R, reads them back as the browser does.

encode <- function(v, ...) bv_binary_vector(v, min_length = 1, ...)

test_that("numbers go as float32, and as float64 where float32 would change them", {
  expect_equal(encode(c(0.5, -1.25, 3e10 + 0.5))$dtype, "float32")
  expect_equal(encode(c(1, 2, 16777216))$dtype, "float32")
  # A p-value below the range float32 holds at full precision.
  expect_equal(encode(c(0.5, 1e-300))$dtype, "float64")
  expect_equal(encode(c(0.5, 1e-39))$dtype, "float64")
  # Past the largest float32.
  expect_equal(encode(c(1, 1e39))$dtype, "float64")
  # A whole number past 2^24, such as a genomic position.
  expect_equal(encode(c(1, 16777217))$dtype, "float64")
  expect_equal(encode(c(1, 248956422))$dtype, "float64")
  # A number past 2^24 that is not whole keeps 7 digits in float32.
  expect_equal(encode(c(1, 16777217.5))$dtype, "float32")
  # Columns Python sends as float64 go so whatever their values.
  expect_equal(encode(c(0.5, 1), wide = TRUE)$dtype, "float64")
  expect_equal(encode(numeric(4) + NA)$dtype, "float32")
})

test_that("whole numbers go as the smallest integer type that holds them", {
  expect_equal(encode(c(0L, 255L))$dtype, "uint8")
  expect_equal(encode(c(-1L, 255L))$dtype, "int16")
  expect_equal(encode(c(0L, 32767L))$dtype, "int16")
  expect_equal(encode(c(0L, 32768L))$dtype, "int32")
  expect_equal(encode(c(-2147483647L, 2147483647L))$dtype, "int32")
  # An integer vector with NA goes as numbers, with NaN for NA.
  expect_equal(encode(c(1L, NA, 3L))$dtype, "float32")
  expect_equal(encode(c(1L, NA, 20000000L))$dtype, "float64")
})

test_that("the bytes are little-endian and read back to the values", {
  enc <- encode(c(1.5, -2, 0.1))
  expect_equal(enc$length, 3L)
  expect_equal(enc$bytes[1:4], as.raw(c(0x00, 0x00, 0xc0, 0x3f)))
  back <- readBin(enc$bytes, "double", n = 3, size = 4, endian = "little")
  expect_equal(back, c(1.5, -2, 0.1), tolerance = 2^-24)
  enc <- encode(c(1L, -300L))
  expect_equal(enc$bytes, as.raw(c(0x01, 0x00, 0xd4, 0xfe)))
})

test_that("a missing or infinite value goes as NaN, as JSON sends null", {
  for (v in list(c(1, NA, NaN, Inf, -Inf), c(1L, NA))) {
    for (wide in c(FALSE, TRUE)) {
      enc <- encode(v, wide = wide)
      size <- if (enc$dtype == "float32") 4 else 8
      back <- readBin(enc$bytes, "double", n = length(v), size = size,
                      endian = "little")
      expect_equal(back[1], 1)
      expect_true(all(is.nan(back[-1])))
    }
  }
  json <- as.character(htmlwidgets:::toJSON2(list(v = c(NA, NaN, Inf, -Inf))))
  expect_equal(json, '{"v":[null,null,null,null]}')
})

test_that("text with many repeats goes as numbered levels, NA as 0", {
  enc <- encode(c("b", "a", NA, "b", "a", "b"))
  expect_equal(enc$dtype, "uint8")
  expect_equal(enc$levels, c("b", "a"))
  expect_equal(as.integer(enc$bytes), c(1L, 2L, 0L, 1L, 2L, 1L))
  # A factor keeps its levels, in their order.
  enc <- encode(factor(c("x", "y", "x", NA, "x", "x"), levels = c("y", "x")))
  expect_equal(enc$levels, c("y", "x"))
  expect_equal(as.integer(enc$bytes), c(2L, 1L, 2L, 0L, 2L, 2L))
  # Mostly distinct text, such as gene names, stays JSON.
  expect_null(encode(c("a", "b", "c", "a")))
  expect_null(encode(paste0("gene", 1:10)))
  expect_null(encode(factor(paste0("gene", 1:10))))
  # More levels than uint8 holds.
  v <- rep(sprintf("c%03d", 1:300), 2)
  enc <- encode(v)
  expect_equal(enc$dtype, "uint16")
  expect_equal(readBin(enc$bytes, "integer", n = 600, size = 2, signed = FALSE),
               match(v, enc$levels))
})

test_that("short vectors, matrices, flags and classed vectors stay JSON", {
  expect_null(bv_binary_vector(rnorm(999)))
  expect_false(is.null(bv_binary_vector(rnorm(1000))))
  expect_equal(bv_binary_min, 1000L)
  expect_null(encode(numeric(0)))
  expect_null(encode(matrix(1:4, 2)))
  expect_null(encode(c(TRUE, FALSE)))
  expect_null(encode(Sys.Date() + 0:3))
  expect_false(is.null(encode(I(c(1, 2)))))
})

test_that("a large plot sends its numbers in one buffer", {
  set.seed(1)
  n <- 5000
  df <- data.frame(x = rnorm(n), y = rnorm(n),
                   color = sample(paste("cluster", 1:40), n, replace = TRUE),
                   label = paste0("cell", seq_len(n)))
  w <- embedding(df)
  x <- w$preRenderHook(w)$x
  expect_type(x$buffer, "character")
  expect_false(grepl("\n", x$buffer, fixed = TRUE))
  expect_equal(vapply(x$schema$columns, `[[`, "", "name"), c("x", "y"))
  expect_equal(vapply(x$schema$text, `[[`, "", "name"), "color")
  expect_named(x$data$columns, "label")
  # Each vector starts at a multiple of 8 bytes, so the browser reads it in
  # place.
  offsets <- vapply(c(x$schema$columns, x$schema$text), `[[`, 0, "byteOffset")
  expect_true(all(offsets %% 8 == 0))
  back <- decode_binary_payload(x)
  expect_equal(back$columns$x, df$x, tolerance = 2^-24)
  expect_equal(back$columns$y, df$y, tolerance = 2^-24)
  expect_identical(back$columns$color, df$color)
  # The payload a user inspects keeps its vectors.
  expect_equal(w$x$data$columns$x, df$x)
  # It serialises, and options(plotomics.binary = FALSE) sends JSON alone.
  json <- as.character(htmlwidgets:::toJSON(htmlwidgets:::createPayload(w)))
  expect_match(json, '"buffer":"', fixed = TRUE)
  old <- options(plotomics.binary = FALSE)
  x <- w$preRenderHook(w)$x
  options(old)
  expect_null(x$buffer)
  expect_length(x$data$columns$x, n)
})

test_that("the meta entries a plot reads as typed arrays go as binary", {
  set.seed(2)
  d <- violin_density(stats::setNames(
    lapply(1:40, function(i) rnorm(50, i)), paste0("G", 1:40, "|A")
  ), n = 64)
  w <- violin(d$data, grid = d$grid, density = d$density, median = d$median)
  x <- w$preRenderHook(w)$x
  expect_equal(vapply(x$schema$meta, `[[`, "", "name"), "density")
  expect_equal(x$schema$meta[[1]]$dtype, "float32")
  back <- decode_binary_payload(x)
  expect_equal(back$meta$density, as.numeric(t(d$density)), tolerance = 2^-24)

  # Other meta and option entries stay JSON whatever their length: the
  # browser reads them as plain arrays.
  m <- matrix(rnorm(1200 * 3), 1200, 3,
              dimnames = list(paste0("g", 1:1200), c("a", "b", "c")))
  ann <- data.frame(score = rnorm(1200), row.names = rownames(m))
  w <- suppressWarnings(clustermap(m, row_annotations = ann,
                                   row_linkage = stats::hclust(stats::dist(m))))
  x <- w$preRenderHook(w)$x
  expect_equal(vapply(x$schema$columns, `[[`, "", "name"), "values")
  expect_length(x$schema$meta, 0)
  expect_length(x$data$meta$rowLinkage$order, 1200)
  expect_length(x$options$rowAnnotations[[1]]$values, 1200)
})

test_that("every plot reads back the data it sends as JSON", {
  plots <- binary_plots()
  for (k in names(plots)) {
    p <- binary_payloads(plots[[k]])
    back <- decode_binary_payload(p$binary)
    json <- p$json$data
    expect_setequal(as.character(names(back$columns)), names(json$columns))
    expect_setequal(as.character(names(back$meta)),
                    as.character(names(json$meta)))
    for (part in c("columns", "meta")) {
      for (nm in names(json[[part]])) {
        want <- unclass(json[[part]][[nm]])
        got <- unclass(back[[part]][[nm]])
        label <- paste(k, part, nm)
        if (is.numeric(want) && is.null(dim(want))) {
          # JSON sends a missing or infinite value as null.
          sent <- is.finite(want)
          expect_equal(!is.na(got), sent, label = label)
          expect_equal(got[sent], as.numeric(want[sent]),
                       tolerance = 2^-24, label = label)
        } else {
          expect_equal(got, want, label = label)
        }
      }
    }
  }
})

test_that("the payloads of the browser test are what the plots send", {
  # pkg-js/test/browser/r-binary.test.ts draws these payloads. The file is
  # only in the source tree.
  path <- testthat::test_path(
    "..", "..", "..", "pkg-js", "test", "browser", "fixtures",
    "r-binary-payloads.json"
  )
  skip_if_not(file.exists(path))
  expect_equal(
    jsonlite::fromJSON(binary_fixture_text(), simplifyVector = FALSE),
    jsonlite::fromJSON(path, simplifyVector = FALSE)
  )
})
