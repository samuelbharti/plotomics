# fishplot(): the clones of a tumour over time points, as nested shapes.

# AML1 of clonevol: the cell fraction of each clone in percent, in the
# primary tumour and the relapse.
aml1_fractions <- function() {
  rbind(
    "1" = c(primary = 100, relapse = 100),
    "2" = c(51.917, 0),
    "3" = c(37.319, 96.725),
    "4" = c(7.357, 95.758),
    "5" = c(0, 93.004)
  )
}

fish_json <- function(w) {
  x <- w$preRenderHook(w)$x
  as.character(jsonlite::toJSON(x, auto_unbox = TRUE, null = "null", na = "null"))
}

test_that("fishplot() sends the clones, their parents and the fractions", {
  w <- fishplot(aml1_fractions(), parents = c(NA, "1", "1", "3", "4"))
  expect_s3_class(w, "fishplot")
  cols <- w$x$data$columns
  expect_identical(cols$clone, c("1", "2", "3", "4", "5"))
  expect_identical(cols$parent, c("", "1", "1", "3", "4"))
  # Clone by clone, one value per time point.
  expect_identical(
    cols$fraction,
    c(100, 100, 51.917, 0, 37.319, 96.725, 7.357, 95.758, 0, 93.004)
  )
  expect_null(cols$color)
  expect_identical(w$x$data$meta$times, c("primary", "relapse"))
  expect_null(w$x$data$meta$timeValues)
  o <- w$x$options
  expect_true(o$showTree)
  expect_identical(o$shape, "spline")
  expect_identical(o$padLeft, 0.25)
  expect_identical(o$legendPosition, "right")
  expect_identical(o$legendTitle, "clone")
  expect_identical(o$treeTitle, "clone tree")
  expect_null(o$timeLabel)
  expect_identical(w$sizingPolicy$defaultHeight, 480)
})

test_that("numeric parents are rows, 0 for the founding clone", {
  a <- fishplot(aml1_fractions(), parents = c(NA, "1", "1", "3", "4"))
  b <- fishplot(aml1_fractions(), parents = c(0, 1, 1, 3, 4))
  expect_identical(b$x$data$columns$parent, a$x$data$columns$parent)
  f <- aml1_fractions()
  rownames(f) <- c("A", "B", "C", "D", "E")
  w <- fishplot(f, parents = c(0, 1, 1, 3, 4))
  expect_identical(w$x$data$columns$parent, c("", "A", "A", "C", "D"))
  # A factor and an empty string work too.
  w <- fishplot(f, parents = factor(c("", "A", "A", "C", "D")))
  expect_identical(w$x$data$columns$parent, c("", "A", "A", "C", "D"))
})

test_that("a numeric parent of NA is the founding clone, as 0 is", {
  f <- aml1_fractions()
  rownames(f) <- c("A", "B", "C", "D", "E")
  for (parents in list(c(NA, 1, 1, 3, 4), c(NA_integer_, 1L, 1L, 3L, 4L),
                       c(NaN, 1, 1, 3, 4))) {
    w <- fishplot(f, parents = parents)
    expect_identical(w$x$data$columns$parent, c("", "A", "A", "C", "D"))
  }
  expect_error(fishplot(f, parents = c(NA, 0, 1, 3, 4)),
               "one founding clone, with a parent of NA, \"\" or 0; it names 2")
  expect_error(fishplot(f, parents = c(NA, 1, 1, 3, Inf)),
               "or 0 or NA for the founding clone; got Inf")
})

test_that("annotations go by row or by clone id", {
  f <- aml1_fractions()
  p <- c(NA, "1", "1", "3", "4")
  # The genes of the driver mutations of clones 1 and 5 in clonevol's
  # data(aml1).
  want <- c("SMC3, PTPRT", NA, NA, NA, "MYO18B, ETV6")
  w <- fishplot(f, parents = p, annotations = c(
    "SMC3, PTPRT", NA, "", " ", "MYO18B, ETV6"
  ))
  expect_identical(w$x$data$columns$annotation, want)
  expect_match(
    fish_json(w),
    '"annotation":["SMC3, PTPRT",null,null,null,"MYO18B, ETV6"]',
    fixed = TRUE
  )
  w <- fishplot(f, parents = p, annotations = c(
    "5" = "MYO18B, ETV6", "1" = "SMC3, PTPRT"
  ))
  expect_identical(w$x$data$columns$annotation, want)
  # As tapply() gives them, from a gene and a cluster column.
  genes <- tapply(
    c("SMC3", "PTPRT", "MYO18B", "ETV6"), c("1", "1", "5", "5"),
    paste, collapse = ", "
  )
  w <- fishplot(f, parents = p, annotations = genes)
  expect_identical(w$x$data$columns$annotation, want)
  # A factor, and none.
  w <- fishplot(f, parents = p, annotations = factor(want))
  expect_identical(w$x$data$columns$annotation, want)
  expect_null(fishplot(f, parents = p)$x$data$columns$annotation)
  # One clone.
  one <- fishplot(rbind("1" = c(a = 100)), parents = NA,
                  annotations = "SMC3, PTPRT")
  expect_match(fish_json(one), '"annotation":["SMC3, PTPRT"]', fixed = TRUE)
})

test_that("annotations stop on names that are not clones and on a wrong length", {
  f <- aml1_fractions()
  p <- c(NA, "1", "1", "3", "4")
  expect_error(fishplot(f, parents = p, annotations = c("9" = "ETV6")),
               "`annotations` names 9, not among `clones`")
  expect_error(
    fishplot(f, parents = p, annotations = c("1" = "SMC3", "1" = "PTPRT")),
    "`annotations` names clone\\(s\\) 1 more than once"
  )
  expect_error(fishplot(f, parents = p, annotations = c("SMC3", "ETV6")),
               "`annotations` has 2 entries; it has to have one per clone \\(5\\)")
  expect_error(fishplot(f, parents = p, annotations = list("SMC3")),
               "`annotations` has to be a vector of text")
})

test_that("fishplot() takes ids, labels, times, colours and options", {
  f <- unname(aml1_fractions())
  w <- fishplot(f,
    parents = c(0, 1, 1, 3, 4),
    clones = c("founder", "a", "b", "c", "d"),
    times = c("diagnosis", "relapse"),
    time_values = c(0, 12),
    colors = c("grey80", "#a6cee3", "#b2df8a", "#cab2d6", "#ff99ff"),
    show_tree = FALSE, shape = "polygon", pad_left = 0,
    legend_position = "bottom", legend_title = "", tree_title = "tree",
    time_label = "months", title = "AML1"
  )
  cols <- w$x$data$columns
  expect_identical(cols$clone, c("founder", "a", "b", "c", "d"))
  expect_identical(cols$parent, c("", "founder", "founder", "b", "c"))
  # An R colour name CSS lacks goes as hex.
  expect_identical(cols$color[[1]], "#CCCCCC")
  expect_identical(w$x$data$meta$times, c("diagnosis", "relapse"))
  expect_identical(w$x$data$meta$timeValues, c(0, 12))
  o <- w$x$options
  expect_false(o$showTree)
  expect_identical(o$shape, "polygon")
  expect_identical(o$padLeft, 0)
  expect_identical(o$legendPosition, "bottom")
  expect_identical(o$legendTitle, "")
  expect_identical(o$treeTitle, "tree")
  expect_identical(o$timeLabel, "months")
  expect_identical(o$title, "AML1")
  # Without names the clones and the time points are numbered.
  w <- fishplot(f, parents = c(0, 1, 1, 3, 4))
  expect_identical(w$x$data$columns$clone, as.character(1:5))
  expect_identical(w$x$data$meta$times, c("1", "2"))
})

test_that("a data frame and a single time point work", {
  df <- data.frame(diagnosis = c(100, 60, 30), row.names = c("x", "y", "z"))
  w <- fishplot(df, parents = c(NA, "x", "y"))
  expect_identical(w$x$data$columns$clone, c("x", "y", "z"))
  expect_identical(w$x$data$meta$times, "diagnosis")
  # One time point still goes as an array.
  json <- fish_json(w)
  expect_match(json, '"times":["diagnosis"]', fixed = TRUE)
  expect_match(json, '"fraction":[100,60,30]', fixed = TRUE)
})

test_that("large fractions go as float64, so the tooltip reads the values given", {
  set.seed(1)
  n <- 60
  nt <- 40
  m <- matrix(0, n, nt)
  m[1, ] <- 100
  m[2:n, ] <- round(runif((n - 1) * nt, 0, 1.6), 3)
  w <- fishplot(m, parents = c(0, rep(1, n - 1)))
  x <- w$preRenderHook(w)$x
  spec <- Filter(function(s) s$name == "fraction", x$schema$columns)
  expect_length(spec, 1)
  expect_identical(spec[[1]]$dtype, "float64")
})

test_that("fishplot() stops on clones that do not nest", {
  f <- aml1_fractions()
  f["4", "relapse"] <- 97
  expect_error(
    fishplot(f, parents = c(0, 1, 1, 3, 4)),
    "at time point relapse the children of clone 3 \\(4\\) add up to 97%, more than its 96.725%"
  )
  f <- aml1_fractions()
  f["2", "primary"] <- 70
  expect_error(
    fishplot(f, parents = c(0, 1, 1, 3, 4)),
    "at time point primary the children of clone 1 \\(2, 3\\) add up to 107.319%"
  )
})

test_that("fishplot() stops on a tree it cannot draw", {
  f <- aml1_fractions()
  expect_error(fishplot(f, parents = c(0, 0, 1, 3, 4)),
               "has to name one founding clone, with a parent of NA, \"\" or 0; it names 2")
  expect_error(fishplot(f, parents = c(1, 1, 1, 3, 4)),
               "it names 0")
  expect_error(fishplot(f, parents = c(NA, "1", "1", "3", "9")),
               "the parent\\(s\\) 9 are not among `clones`")
  expect_error(fishplot(f, parents = c(0, 1, 1, 3, 6)),
               "a number in `parents` is the row of the parent, from 1 to 5")
  expect_error(fishplot(f, parents = c(0, 1, 1, 3, 1.5)), "got 1.5")
  expect_error(fishplot(f, parents = c(0, 1, 1, 5, 4)),
               "clone\\(s\\) 4, 5 do not descend from the founding clone")
  expect_error(fishplot(f, parents = c(0, 1, 3, 3, 4)),
               "clone 3 is its own parent")
  expect_error(fishplot(f, parents = c(0, 1, 1, 3)),
               "`parents` has 4 entries; it has to have one per clone \\(5\\)")
})

test_that("fishplot() stops on input it cannot read", {
  f <- aml1_fractions()
  p <- c(0, 1, 1, 3, 4)
  expect_error(fishplot("a", parents = 0), "`fractions` has to be a numeric matrix")
  expect_error(fishplot(data.frame(a = "x"), parents = 0),
               "`fractions` has to be numeric")
  expect_error(fishplot(matrix(numeric(), 0, 2), parents = integer()),
               "at least one clone and one time point")
  g <- f
  g[2, 1] <- NA
  expect_error(fishplot(g, parents = p), "1 value\\(s\\) are missing or outside")
  g <- f
  g[1, 1] <- 101
  expect_error(fishplot(g, parents = p), "from 0 to 100")
  expect_error(fishplot(f, parents = p, clones = c("a", "a", "b", "c", "d")),
               "repeated: a")
  expect_error(fishplot(f, parents = p, clones = letters[1:4]),
               "`clones` has 4 entries")
  expect_error(fishplot(f, parents = p, clones = c("a", NA, "b", "c", "d")),
               "missing or empty id")
  expect_error(fishplot(f, parents = p, times = "one"),
               "`times` has 1 entries")
  expect_error(fishplot(f, parents = p, time_values = c(3, 1)),
               "`time_values` has to hold 2 finite numbers")
  expect_error(fishplot(f, parents = p, time_values = 1),
               "`time_values` has to hold 2 finite numbers")
  expect_error(fishplot(f, parents = p, colors = "red"),
               "`colors` has 1 entries")
  expect_error(fishplot(f, parents = p, pad_left = -1),
               "`pad_left` has to be a single number of 0 or more")
  expect_error(fishplot(f, parents = p, show_tree = NA),
               "`show_tree` .* single true or false value")
  expect_error(fishplot(f, parents = p, legend_title = NA),
               "`legend_title` has to be a single string")
  expect_error(fishplot(f, parents = p, time_label = 1),
               "`time_label` has to be a single string")
  expect_error(fishplot(f, parents = p, shape = "curve"), "should be one of")
})

test_that("fishplotOutput() and renderFishplot() make a Shiny output", {
  skip_if_not_installed("shiny")
  out <- fishplotOutput("f")
  expect_match(as.character(out), "fishplot", fixed = TRUE)
  expect_match(as.character(out), "480px", fixed = TRUE)
  expect_true(is.function(renderFishplot(
    fishplot(aml1_fractions(), parents = c(0, 1, 1, 3, 4))
  )))
})
