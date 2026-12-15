# Every plot takes a title, a subtitle and a caption, as its last arguments,
# and sends each one given as the option of the same name.

title_plots <- function() {
  m <- matrix(c(1, 2, 3, 4, 5, 7), 2, 3)
  d <- violin_density(list(`CD3D|T` = c(1, 2, 3), `CD3D|B` = c(0, 1, 2)))
  dots <- expand.grid(
    gene = c("CD3D", "MS4A1"), cluster = c("T", "B"),
    stringsAsFactors = FALSE
  )
  dots$pct <- c(88, 4, 6, 91)
  dots$value <- c(2.4, 0.1, 0.2, 2.7)
  list(
    clustermap = function(...) clustermap(m, ...),
    copy_number = function(...) {
      copy_number(
        data.frame(chrom = 5, start = 89908905, end = 157726274, value = -0.94),
        ...
      )
    },
    copy_number_heatmap = function(...) {
      copy_number_heatmap(
        data.frame(
          sample = "TCGA-AB-2878", chrom = 5, start = 89908905,
          end = 157726274, value = -0.94
        ),
        ...
      )
    },
    dotplot = function(...) dotplot(dots, ...),
    embedding = function(...) {
      embedding(data.frame(x = c(1, 2), y = c(2, 1)), ...)
    },
    fishplot = function(...) {
      fishplot(matrix(c(100, 100, 40, 90), 2, byrow = TRUE),
        parents = c(0, 1), ...
      )
    },
    gistic = function(...) {
      gistic(
        data.frame(
          Type = "Amp", Chromosome = 11, Start = 118345896, End = 118349414,
          `-log10(q-value)` = 7.94, `G-score` = 0.189, check.names = FALSE
        ),
        ...
      )
    },
    bioheatmap = function(...) bioheatmap(m, ...),
    hic = function(...) hic(matrix(c(4, 1, 1, 4), 2), ...),
    igv = function(...) igv(...),
    karyotype = function(...) {
      karyotype(data.frame(chrom = 21, pos = 36252869), ...)
    },
    km = function(...) km(data.frame(time = c(0, 5), surv = c(1, 0.5)), ...),
    lollipop = function(...) {
      lollipop(data.frame(position = 10, count = 2), length = 100, ...)
    },
    manhattan = function(...) {
      manhattan(
        data.frame(
          chrom = 10, pos = 112995025, p = 2.55e-41, rsid = "rs35198068"
        ),
        ...
      )
    },
    network = function(...) {
      network(
        data.frame(id = c("a", "b")), data.frame(source = "a", target = "b"),
        ...
      )
    },
    oncoplot = function(...) {
      oncoplot(data.frame(gene = "TP53", sample = "S1", class = "Missense"), ...)
    },
    bioprofile = function(...) bioprofile(data.frame(value = c(1, 2)), ...),
    rainfall = function(...) {
      rainfall(
        data.frame(
          Chromosome = 1, Start_Position = c(11383606, 11603178),
          Reference_Allele = c("G", "C"), Tumor_Seq_Allele2 = c("C", "T")
        ),
        ...
      )
    },
    spatial = function(...) {
      spatial(data.frame(x = c(1, 2), y = c(2, 1)), ...)
    },
    treemap = function(...) {
      treemap(data.frame(id = c("a", "b"), parent = NA, value = c(1, 2)), ...)
    },
    upset = function(...) {
      upset(
        data.frame(size = c(4, 2)), sets = c("A", "B"),
        membership = matrix(c(TRUE, FALSE, TRUE, TRUE), 2, byrow = TRUE), ...
      )
    },
    violin = function(...) {
      violin(d$data, grid = d$grid, density = d$density, ...)
    },
    volcano = function(...) volcano(data.frame(x = c(-1, 1), y = c(2, 3)), ...)
  )
}

test_that("every plot function ends with title, subtitle and caption", {
  plots <- title_plots()
  expect_length(plots, 23L)
  for (name in names(plots)) {
    args <- names(formals(get(name)))
    last <- if (name == "bioprofile") {
      c("subtitle", "caption")
    } else {
      c("title", "subtitle", "caption")
    }
    expect_equal(utils::tail(args, length(last)), last, info = name)
    expect_true("title" %in% args, info = name)
    for (a in c("title", "subtitle", "caption")) {
      expect_null(formals(get(name))[[a]], info = paste(name, a))
    }
  }
})

test_that("every plot sends the texts given, and nothing for none", {
  for (name in names(title_plots())) {
    make <- title_plots()[[name]]
    w <- make(
      title = "Overall survival", subtitle = "Two arms",
      caption = "Source: a trial"
    )
    o <- w$x$options
    expect_equal(o$subtitle, "Two arms", info = name)
    expect_equal(o$caption, "Source: a trial", info = name)
    # The profile plot sends its title with the data, as it always has.
    title <- if (name == "bioprofile") w$x$data$meta$title else o$title
    expect_equal(title, "Overall survival", info = name)
    plain <- make()$x$options
    expect_false(any(c("title", "subtitle", "caption") %in% names(plain)),
      info = name
    )
    na <- make(title = NA, subtitle = NA_character_, caption = NULL)$x
    expect_false(any(c("title", "subtitle", "caption") %in% names(na$options)),
      info = name
    )
    expect_null(na$data$meta$title, info = name)
  }
})

test_that("a title that is not a single string is an error", {
  df <- data.frame(time = c(0, 5), surv = c(1, 0.5))
  expect_error(km(df, title = c("a", "b")),
    "`title` has to be a single string, or NULL.",
    fixed = TRUE
  )
  expect_error(km(df, subtitle = 1),
    "`subtitle` has to be a single string, or NULL.",
    fixed = TRUE
  )
  expect_error(volcano(data.frame(x = 1, y = 1), caption = list("a")),
    "`caption` has to be a single string, or NULL.",
    fixed = TRUE
  )
  expect_error(bioprofile(data.frame(value = 1), title = 5),
    "`title` has to be a single string, or NULL.",
    fixed = TRUE
  )
  expect_error(bioprofile(data.frame(value = 1), title = character()),
    "`title` has to be a single string, or NULL.",
    fixed = TRUE
  )
  # A factor of one value gives its text.
  w <- km(df, title = factor("Arm A"))
  expect_identical(w$x$options$title, "Arm A")
})

test_that("the texts reach the browser as JSON strings", {
  w <- km(data.frame(time = c(0, 5), surv = c(1, 0.5)),
    title = "Overall survival", caption = "Source"
  )
  json <- as.character(htmlwidgets:::toJSON(w$preRenderHook(w)$x$options))
  expect_match(json, '"title":"Overall survival"', fixed = TRUE)
  expect_match(json, '"caption":"Source"', fixed = TRUE)
})
