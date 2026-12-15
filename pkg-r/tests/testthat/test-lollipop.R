variants_fixture <- function() {
  data.frame(
    position = c(175, 248, 273, 220, 42),
    count = c(21, 15, 13, 7, 2),
    class = c("Missense", "Missense", "Missense", "Missense", "Truncating"),
    label = c("R175H", "R248Q", "R273H", "Y220C", "E42*"),
    stringsAsFactors = FALSE
  )
}

domains_fixture <- function() {
  data.frame(
    name = c("P53 transactivation motif", "P53 DNA-binding domain"),
    start = c(6, 100), end = c(30, 288),
    stringsAsFactors = FALSE
  )
}

test_that("lollipop() builds an htmlwidget with the expected payload", {
  w <- lollipop(variants_fixture(), length = 393, gene = "TP53",
                uniprot = "P04637", domains = domains_fixture())

  expect_s3_class(w, "htmlwidget")
  expect_equal(w$x$data$columns$position, c(175, 248, 273, 220, 42))
  expect_equal(w$x$data$columns$count, c(21, 15, 13, 7, 2))
  expect_equal(w$x$data$meta$length, 393)
  expect_equal(w$x$data$meta$gene, "TP53")
  expect_equal(w$x$data$meta$uniprot, "P04637")
  # Missense (4) outranks Truncating (1).
  expect_equal(as.character(w$x$data$meta$classes), c("Missense", "Truncating"))
})

test_that("domains and PTMs serialize as arrays of objects", {
  w <- lollipop(variants_fixture(), length = 393,
                domains = domains_fixture(),
                ptms = data.frame(position = c(15, 392),
                                  type = c("phospho", "phospho")))
  expect_length(w$x$data$meta$domains, 2)
  expect_equal(w$x$data$meta$domains[[2]]$name, "P53 DNA-binding domain")
  expect_equal(w$x$data$meta$domains[[2]]$start, 100)
  expect_equal(w$x$data$meta$domains[[2]]$end, 288)
  expect_length(w$x$data$meta$ptms, 2)
  expect_equal(w$x$data$meta$ptms[[1]]$position, 15)
})

test_that("domain colours are sent only when given", {
  # Without domain_colors the browser fills the domains from its own muted
  # palette, as it does for Python.
  w <- lollipop(variants_fixture(), length = 393, domains = domains_fixture())
  expect_null(w$x$data$meta$domainColors)
  w <- lollipop(variants_fixture(), length = 393, domains = domains_fixture(),
                domain_colors = c("#111111", "#222222"))
  expect_equal(as.character(w$x$data$meta$domainColors),
               c("#111111", "#222222"))
})

test_that("a single domain still yields a list, not a bare object", {
  w <- lollipop(variants_fixture(), length = 393,
                domains = data.frame(name = "only", start = 10, end = 20))
  expect_true(is.list(w$x$data$meta$domains))
  expect_length(w$x$data$meta$domains, 1)
  expect_equal(w$x$data$meta$domains[[1]]$name, "only")
})

test_that("a list in place of a data frame says what to pass", {
  # A single list stops with this message, not with an error from seq_len().
  v <- variants_fixture()
  expect_error(
    lollipop(v, length = 393, domains = list(name = "Kinase", start = 10, end = 90)),
    "has to be a data frame"
  )
  expect_error(
    lollipop(v, length = 393, ptms = list(position = 15, type = "Phospho")),
    "has to be a data frame"
  )
})

# Domains and PTMs built by `make`, a data frame constructor, as JSON.
expect_tables_from <- function(make) {
  w <- lollipop(variants_fixture(), length = 393,
                domains = make(name = c("K", NA), start = c(1, 30),
                               end = c(3, 60)),
                ptms = make(position = 15, type = "Phospho"))
  json <- as.character(htmlwidgets:::toJSON(w$preRenderHook(w)$x))
  expect_match(
    json,
    '"domains":[{"name":"K","start":1,"end":3},{"name":null,"start":30,"end":60}]',
    fixed = TRUE
  )
  expect_match(json, '"ptms":[{"position":15,"type":"Phospho"}]', fixed = TRUE)
}

test_that("domains and PTMs may come as a Bioconductor DataFrame", {
  # S4Vectors is optional and not in Suggests, so it is fetched by name.
  # A DataFrame fails an is.data.frame() check and is taken all the same.
  skip_if_not_installed("S4Vectors")
  expect_tables_from(getExportedValue("S4Vectors", "DataFrame"))
})

test_that("domains and PTMs may come as a tibble", {
  skip_if_not_installed("tibble")
  expect_tables_from(getExportedValue("tibble", "tibble"))
})

test_that("a domain with an NA name goes as null, as Python sends None", {
  # The browser draws no name for null.
  w <- lollipop(variants_fixture(), length = 393,
                domains = data.frame(name = c(NA, "Kinase"), start = c(10, 100),
                                     end = c(90, 200)))
  json <- as.character(htmlwidgets:::toJSON(w$preRenderHook(w)$x))
  expect_match(
    json,
    '"domains":[{"name":null,"start":10,"end":90},{"name":"Kinase"',
    fixed = TRUE
  )
})

test_that("labelled stems are resolved server-side, 0-based and sorted", {
  w <- lollipop(variants_fixture(), length = 393, label_top_n = 3)
  # The three most recurrent are rows 1, 2, 3 (counts 21, 15, 13) -> 0, 1, 2.
  expect_equal(as.integer(w$x$data$meta$labelIndex), c(0L, 1L, 2L))
})

test_that("label_top_n = 0 sends an empty label index", {
  # Without a list the browser labels the 12 most recurrent itself.
  w <- lollipop(variants_fixture(), length = 393, label_top_n = 0)
  expect_length(w$x$data$meta$labelIndex, 0)
  json <- as.character(htmlwidgets:::toJSON(w$preRenderHook(w)$x))
  expect_match(json, '"labelIndex":[]', fixed = TRUE)
})

test_that("equal class counts are ordered by code point, as in Python", {
  v <- data.frame(position = 1:3, count = 1, class = c("b", "B", "a"),
                  stringsAsFactors = FALSE)
  # An English locale sorts a, b, B; Python's sorted() gives B, a, b.
  w <- with_english_collation(lollipop(v, length = 10))
  expect_equal(as.character(w$x$data$meta$classes), c("B", "a", "b"))
})

test_that("lollipop() validates its input", {
  v <- variants_fixture()
  expect_error(lollipop(list(position = 1), length = 10), "has to be a data frame")
  expect_error(lollipop(data.frame(a = 1), length = 10), "has to have the columns")
  expect_error(lollipop(v, length = 0), "positive protein length")
  expect_error(lollipop(v, length = Inf), "positive protein length")
  neg <- v
  neg$count[1] <- -1
  expect_error(lollipop(neg, length = 393), "zero or more")
  expect_error(lollipop(v, length = 100), "within 1..length")
  expect_error(
    lollipop(v, length = 393, classes = "Missense"),
    "not present in .classes."
  )
  expect_error(
    lollipop(v, length = 393, class_colors = "#000000"),
    "one entry per class"
  )
  expect_error(
    lollipop(v, length = 393, domains = data.frame(a = 1)),
    "has to have the columns"
  )
  expect_error(
    lollipop(v, length = 393, ptms = data.frame(a = 1)),
    "has to have the columns"
  )
})

test_that("lollipop() forwards the head-size, label and colour options", {
  v <- variants_fixture()
  d <- lollipop(v, length = 393)
  expect_equal(d$x$options$minHeadRadius, 3)
  expect_equal(d$x$options$maxHeadRadius, 11)
  expect_equal(d$x$options$yLabel, "samples")
  expect_equal(d$x$options$backboneColor, "#E6DCC8")
  expect_equal(d$x$options$stemColor, "#93a1b8")

  w <- lollipop(v, length = 393, min_head_radius = 1, max_head_radius = 30,
                y_label = "patients", backbone_color = "#111111",
                stem_color = "#222222")
  expect_equal(w$x$options$minHeadRadius, 1)
  expect_equal(w$x$options$maxHeadRadius, 30)
  expect_equal(w$x$options$yLabel, "patients")
  expect_equal(w$x$options$backboneColor, "#111111")
  expect_equal(w$x$options$stemColor, "#222222")
})

test_that("lollipop() sends the label layout and the count scale", {
  v <- variants_fixture()
  d <- lollipop(v, length = 393)
  expect_equal(d$x$options$labelLayout, "above")
  expect_equal(d$x$options$yScale, "linear")

  w <- lollipop(v, length = 393, label_layout = "beside", y_scale = "log")
  expect_equal(w$x$options$labelLayout, "beside")
  expect_equal(w$x$options$yScale, "log")
  expect_equal(lollipop(v, length = 393, y_scale = "sqrt")$x$options$yScale,
               "sqrt")
})

test_that("an unknown label layout or count scale says what to pass", {
  v <- variants_fixture()
  expect_error(
    lollipop(v, length = 393, label_layout = "left"),
    "`label_layout` has to be one of \"above\", \"beside\".",
    fixed = TRUE
  )
  expect_error(
    lollipop(v, length = 393, y_scale = "log2"),
    "`y_scale` has to be one of \"linear\", \"sqrt\", \"log\".",
    fixed = TRUE
  )
  expect_error(
    lollipop(v, length = 393, y_scale = c("linear", "log")),
    "`y_scale` has to be one of",
    fixed = TRUE
  )
  expect_error(
    lollipop(v, length = 393, label_layout = NA_character_),
    "`label_layout` has to be one of",
    fixed = TRUE
  )
})

test_that("a variant with a missing position is labelled last", {
  v <- data.frame(
    position = c(NA, 50, 120), count = c(9, 4, 3),
    label = c("p.?", "A50B", "C120D")
  )
  w <- suppressWarnings(lollipop(v, length = 200, label_top_n = 2))
  # The variant with no position is not drawn, so its 9 takes no label.
  expect_equal(as.integer(w$x$data$meta$labelIndex), c(1L, 2L))
})

test_that("class colours given by name go to the class of that name", {
  v <- data.frame(position = c(5, 9), count = c(2, 3), class = c("a", "b"))
  w <- lollipop(v, length = 20, class_colors = c(b = "#000000", a = "#00ff00"))
  # Classes are most frequent first, then by name: a, b.
  expect_equal(as.character(w$x$data$meta$classes), c("a", "b"))
  expect_equal(as.character(w$x$data$meta$classColors), c("#00ff00", "#000000"))
  expect_error(
    lollipop(v, length = 20, class_colors = c(a = "#00ff00", c = "#000000")),
    "`class_colors` has no colour for class(es): b",
    fixed = TRUE
  )
  # Unnamed colours keep their order.
  w <- lollipop(v, length = 20, class_colors = c("#111111", "#222222"))
  expect_equal(as.character(w$x$data$meta$classColors), c("#111111", "#222222"))
})

test_that("legend_position goes to the browser, and a bad one is an error", {
  v <- data.frame(position = c(5, 9), count = c(2, 3))
  expect_equal(lollipop(v, length = 20)$x$options$legendPosition, "bottom")
  for (p in c("top", "right", "none")) {
    w <- lollipop(v, length = 20, legend_position = p)
    expect_equal(w$x$options$legendPosition, p)
  }
  for (bad in list("left", c("top", "right"), NA_character_, 1, NULL)) {
    expect_error(lollipop(v, length = 20, legend_position = bad),
      '`legend_position` has to be one of "top", "bottom", "right" or "none".',
      fixed = TRUE
    )
  }
  # It comes after the arguments of the plot, before the titles.
  expect_equal(
    utils::tail(names(formals(lollipop)), 5),
    c("y_scale", "legend_position", "title", "subtitle", "caption")
  )
})

test_that("lollipop() sends the classes of the data and leaves the colours out", {
  v <- data.frame(
    position = c(882, 300, 500, 635, 700),
    count = c(18, 1, 1, 3, 1),
    class = c(
      "Missense_Mutation", "Frame_Shift_Del", "Frame_Shift_Del",
      "Missense_Mutation", "Missense_Mutation"
    )
  )
  w <- lollipop(v, length = 912)
  # The browser colours them as the oncoplot does: fixed colours for the
  # common classes of a MAF file.
  expect_equal(
    as.character(w$x$data$meta$classes),
    c("Missense_Mutation", "Frame_Shift_Del")
  )
  expect_null(w$x$data$meta$classColors)
  expect_equal(w$x$data$columns$class, v$class)
})
