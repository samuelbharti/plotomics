test_that("upset() builds an htmlwidget with the expected payload", {
  m <- matrix(c(TRUE, FALSE, FALSE, TRUE, TRUE, TRUE), nrow = 3, byrow = TRUE)
  w <- upset(data.frame(size = c(40, 25, 12)), sets = c("A", "B"),
             membership = m, set_sizes = c(52, 37), total = 100)

  expect_s3_class(w, "htmlwidget")
  expect_equal(w$x$data$columns$size, c(40, 25, 12))
  expect_equal(as.character(w$x$data$meta$sets), c("A", "B"))
  # Row-major: the component indexes membership as intersection * nSets + set.
  expect_equal(as.integer(w$x$data$meta$membership), c(1L, 0L, 0L, 1L, 1L, 1L))
  expect_equal(as.numeric(w$x$data$meta$setSizes), c(52, 37))
  expect_equal(w$x$data$meta$total, 100)
})

test_that("upset() validates its input", {
  m <- matrix(TRUE, nrow = 1, ncol = 1)
  expect_error(upset(list(size = 1), "A", m), "has to be a data frame")
  expect_error(upset(data.frame(a = 1), "A", m), "has to have a `size` column")
  expect_error(upset(data.frame(size = 1), character(0), m), "at least one set")
  expect_error(
    upset(data.frame(size = c(1, 2)), "A", m),
    "one row per intersection"
  )
  expect_error(
    upset(data.frame(size = 1), c("A", "B"), m),
    "one column per set"
  )
  expect_error(
    upset(data.frame(size = 1), "A", m, set_sizes = c(1, 2)),
    "one entry per set"
  )
})

test_that("upset() reads any membership value other than 0 as a member", {
  # 0.5 and 2 both mark a member; rounded, 0.5 would be 0 and draw no dot.
  m <- matrix(c(2, 0, 0.5, NA, TRUE, 1), nrow = 3, byrow = TRUE)
  w <- upset(data.frame(size = c(3, 2, 1)), sets = c("A", "B"), membership = m)
  expect_equal(as.integer(w$x$data$meta$membership), c(1L, 0L, 1L, 0L, 1L, 1L))
  expect_error(
    upset(data.frame(size = 1), "A", matrix("x")),
    "has to be a logical or numeric matrix"
  )
})

test_that("upset() stops on sizes below 0", {
  m <- matrix(c(1, 0, 1, 1), nrow = 2, byrow = TRUE)
  expect_error(
    upset(data.frame(size = c(10, -3)), c("A", "B"), m),
    "`size` has to be 0 or more; found 1 negative value"
  )
  expect_error(
    upset(data.frame(size = c(10, 3)), c("A", "B"), m, set_sizes = c(5, -1)),
    "`set_sizes` has to be 0 or more"
  )
})

test_that("upset() sends show_counts and a missing set name", {
  m <- matrix(c(1, 0, 1, 1), nrow = 2, byrow = TRUE)
  w <- upset(data.frame(size = c(10, 3)), c("A", NA), m)
  expect_true(w$x$options$showCounts)
  # A missing name goes as null, which the plot reads "NA", as Python
  # sends it.
  json <- htmlwidgets:::toJSON(w$x)
  expect_match(json, '"sets":["A",null]', fixed = TRUE)
  w <- upset(data.frame(size = c(10, 3)), c("A", "B"), m, show_counts = FALSE)
  expect_false(w$x$options$showCounts)
  expect_error(
    upset(data.frame(size = c(10, 3)), c("A", "B"), m, show_counts = NA),
    "`show_counts` .*single true or false value"
  )
})

upset_colour_args <- function() {
  list(
    data = data.frame(size = c(40, 25, 12)),
    sets = c("A", "B"),
    membership = matrix(c(1, 0, 0, 1, 1, 1), nrow = 3, byrow = TRUE)
  )
}

test_that("upset() colours by set by default and sends color_by", {
  a <- upset_colour_args()
  o <- upset(a$data, a$sets, a$membership)$x$options
  expect_equal(o$colorBy, "set")
  expect_equal(o$legendPosition, "top")
  expect_null(o$setColors)
  expect_null(o$highlight)
  for (mode in c("set", "degree", "none")) {
    w <- upset(a$data, a$sets, a$membership, color_by = mode)
    expect_equal(w$x$options$colorBy, mode)
  }
  for (bad in list("sets", NA_character_, c("set", "none"), 1, NULL)) {
    expect_error(
      upset(a$data, a$sets, a$membership, color_by = bad),
      "`color_by` has to be one of \"set\", \"degree\" or \"none\".",
      fixed = TRUE
    )
  }
})

test_that("upset() sends legend_position and checks it", {
  a <- upset_colour_args()
  for (p in c("top", "right", "bottom", "none")) {
    w <- upset(a$data, a$sets, a$membership, legend_position = p)
    expect_equal(w$x$options$legendPosition, p)
  }
  for (bad in list("left", NA_character_, c("top", "right"))) {
    expect_error(
      upset(a$data, a$sets, a$membership, legend_position = bad),
      "`legend_position` has to be one of"
    )
  }
})

test_that("upset() sends set_colors by name and checks the names", {
  a <- upset_colour_args()
  w <- upset(a$data, a$sets, a$membership,
    set_colors = c(B = "firebrick", A = "grey40")
  )
  # R colour names the browser does not know cross as hex.
  expect_equal(w$x$options$setColors, list(B = "firebrick", A = "#666666"))
  json <- htmlwidgets:::toJSON(w$x)
  expect_match(json, '"setColors":{"B":"firebrick","A":"#666666"}',
    fixed = TRUE
  )
  w <- upset(a$data, a$sets, a$membership, set_colors = list(A = "#123456"))
  expect_equal(w$x$options$setColors, list(A = "#123456"))
  expect_null(
    upset(a$data, a$sets, a$membership, set_colors = character(0))$x$options$setColors
  )
  expect_error(
    upset(a$data, a$sets, a$membership,
      set_colors = c(A = "red", C = "blue", D = "green")
    ),
    "`set_colors` names no set: C, D",
    fixed = TRUE
  )
  # A missing set name has no name to give a colour by.
  expect_error(
    upset(a$data, c("A", NA), a$membership, set_colors = c("NA" = "red")),
    "`set_colors` names no set: NA",
    fixed = TRUE
  )
  for (bad in list(
    c("red", "blue"), c(A = 1), c(A = NA_character_), list(A = c("red", "blue")),
    stats::setNames("red", "")
  )) {
    expect_error(
      upset(a$data, a$sets, a$membership, set_colors = bad),
      "`set_colors` has to be colours named by set.",
      fixed = TRUE
    )
  }
})

test_that("upset() sends highlight entries and checks them", {
  a <- upset_colour_args()
  w <- upset(a$data, a$sets, a$membership,
    highlight = list(c("B", "A"), list(sets = "A", color = "grey40"))
  )
  json <- htmlwidgets:::toJSON(w$x)
  expect_match(
    json,
    '"highlight":[{"sets":["B","A"]},{"sets":["A"],"color":"#666666"}]',
    fixed = TRUE
  )
  # A colour of NA or NULL takes the default, so it is left out.
  for (none in list(NA, NULL)) {
    w <- upset(a$data, a$sets, a$membership,
      highlight = list(list(sets = c("A", "B"), color = none))
    )
    expect_match(htmlwidgets:::toJSON(w$x), '"highlight":[{"sets":["A","B"]}]',
      fixed = TRUE
    )
  }
  expect_null(
    upset(a$data, a$sets, a$membership, highlight = list())$x$options$highlight
  )
  # A missing set name reads "NA", as the plot prints it.
  expect_silent(upset(a$data, c("A", NA), a$membership, highlight = list("NA")))
  expect_error(
    upset(a$data, a$sets, a$membership, highlight = list(c("A", "C"), "D")),
    "`highlight` names no set: C, D",
    fixed = TRUE
  )
  shape <- paste0(
    "`highlight` has to be a list whose entries are each set names, ",
    "or a list with `sets` and an optional `color`."
  )
  for (bad in list(
    c("A", "B"), list(1), list(character(0)), list(NA_character_),
    list(list(color = "red")), list(list(sets = "A", colour = "red")),
    list(list(sets = "A", color = c("red", "blue"))),
    list(list(sets = "A", color = 2)), data.frame(sets = "A")
  )) {
    expect_error(
      upset(a$data, a$sets, a$membership, highlight = bad),
      shape,
      fixed = TRUE
    )
  }
})

test_that("upset() warns on a highlight with no intersection in the data", {
  d <- data.frame(size = c(40, 25))
  m <- matrix(c(1, 0, 0, 1), nrow = 2, byrow = TRUE)
  expect_warning(
    w <- upset(d, c("A", "B"), m, highlight = list("A", c("B", "A"))),
    "`highlight` names no intersection in the data: B + A",
    fixed = TRUE
  )
  expect_length(w$x$options$highlight, 2L)
  expect_silent(upset(d, c("A", "B"), m, highlight = list("B", "A")))
})

test_that("upset() takes the colour arguments before the titles", {
  expect_equal(
    utils::tail(names(formals(upset)), 7),
    c(
      "color_by", "set_colors", "highlight", "legend_position",
      "title", "subtitle", "caption"
    )
  )
})

test_that("upset_intersections() counts exclusive combinations", {
  m <- cbind(
    A = c(TRUE, TRUE, TRUE, FALSE, FALSE),
    B = c(TRUE, FALSE, FALSE, TRUE, FALSE)
  )
  r <- upset_intersections(m)
  # A-only appears twice, A+B once, B-only once; the all-FALSE row is dropped
  # because it has no column to sit in.
  expect_equal(sum(r$size), 4L)
  expect_equal(r$total, 5L)
  expect_equal(unname(r$set_sizes), c(3L, 2L))

  combos <- apply(r$membership, 1, function(x) paste(r$sets[x], collapse = "+"))
  expect_equal(unname(r$size[combos == "A"]), 2L)
  expect_equal(unname(r$size[combos == "A+B"]), 1L)
  expect_equal(unname(r$size[combos == "B"]), 1L)
})

test_that("upset_intersections() sizes never exceed the set totals", {
  set.seed(3)
  m <- matrix(runif(300) > 0.7, nrow = 60,
              dimnames = list(NULL, c("A", "B", "C", "D", "E")))
  r <- upset_intersections(m)
  for (k in seq_along(r$sets)) {
    # Every element counted for a set across exclusive intersections has to add
    # up to exactly that set's total.
    expect_equal(sum(r$size[r$membership[, k]]), unname(r$set_sizes[k]))
  }
  expect_lte(sum(r$size), r$total)
})

test_that("upset_intersections() keeps only the largest when capped", {
  m <- cbind(A = c(TRUE, TRUE, FALSE), B = c(FALSE, FALSE, TRUE))
  expect_message(r <- upset_intersections(m, max_n = 1), "Kept the 1 largest of 2")
  expect_equal(length(r$size), 1L)
  expect_equal(r$size, 2L)
  expect_error(upset_intersections(m, max_n = 0), "`max_n` has to be NULL")
  expect_error(upset_intersections(m, max_n = 1.5), "positive whole number")
  expect_error(upset_intersections(m, max_n = "3"), "positive whole number")
})

test_that("upset_intersections() keeps the 40 largest by default", {
  # 6 sets give 63 combinations; every element is in exactly one of them.
  combos <- as.matrix(expand.grid(rep(list(c(FALSE, TRUE)), 6)))[-1, ]
  colnames(combos) <- LETTERS[1:6]
  m <- combos[rep(seq_len(nrow(combos)), seq_len(nrow(combos))), ]
  expect_message(r <- upset_intersections(m), "Kept the 40 largest of 63")
  expect_equal(length(r$size), 40L)
  expect_equal(r$size[1], 63L)
  expect_silent(r <- upset_intersections(m, max_n = NULL))
  expect_equal(length(r$size), 63L)
  expect_silent(upset_intersections(m[1:10, ]))
})

test_that("upset_intersections() keys each element by its sets, at 30 sets", {
  # The keys are pasted a column at a time; each intersection takes the row
  # of its first element. Checked against a key pasted row by row.
  set.seed(7)
  m <- matrix(runif(3000 * 30) < 0.15, 3000, 30,
              dimnames = list(NULL, sprintf("S%02d", 1:30)))
  m[sample(length(m), 200)] <- NA
  r <- upset_intersections(m, max_n = NULL)
  m[is.na(m)] <- FALSE
  keys <- apply(m, 1L, function(x) paste0(as.integer(x), collapse = ""))
  keys <- keys[keys != strrep("0", 30)]
  ref <- sort(table(keys), decreasing = TRUE)
  expect_equal(r$size, as.integer(ref))
  got <- apply(r$membership, 1L, function(x) paste0(as.integer(x), collapse = ""))
  expect_equal(got, names(ref))
  expect_equal(colnames(r$membership), sprintf("S%02d", 1:30))
  expect_null(rownames(r$membership))
  expect_equal(unname(r$set_sizes), unname(colSums(m)))
})

test_that("upset_intersections() keeps the largest sets with max_sets", {
  # Sizes: A 3, B 1, C 3, D 2. The two largest are A and C, in column order;
  # B and D are left out, and the intersections are counted over A and C
  # alone.
  m <- cbind(
    A = c(TRUE, TRUE, TRUE, FALSE, FALSE, FALSE),
    B = c(TRUE, FALSE, FALSE, FALSE, FALSE, FALSE),
    C = c(FALSE, TRUE, TRUE, TRUE, FALSE, FALSE),
    D = c(FALSE, FALSE, FALSE, TRUE, TRUE, FALSE)
  )
  expect_message(
    r <- upset_intersections(m, max_sets = 2),
    "Kept the 2 largest of 4 sets"
  )
  expect_equal(r$sets, c("A", "C"))
  expect_equal(unname(r$set_sizes), c(3, 3))
  # {A, C}: elements 2 and 3; {A}: element 1 (also in B); {C}: element 4
  # (also in D). Element 5, in D alone, has no kept set.
  expect_equal(r$size, c(2L, 1L, 1L))
  expect_equal(
    unname(r$membership * 1L),
    rbind(c(1L, 1L), c(0L, 1L), c(1L, 0L))
  )
  expect_equal(r$total, 6L)
  # A tie keeps the earlier column.
  expect_message(r1 <- upset_intersections(m, max_sets = 1), "1 largest of 4")
  expect_equal(r1$sets, "A")
  expect_silent(r4 <- upset_intersections(m, max_sets = 4))
  expect_equal(r4$sets, c("A", "B", "C", "D"))
  expect_error(upset_intersections(m, max_sets = 0), "`max_sets` has to be NULL")
  expect_error(upset_intersections(m, max_sets = 1.5), "positive whole number")
  expect_error(upset_intersections(m, max_sets = "3"), "positive whole number")
})

test_that("upset_intersections() handles empty and unnamed input", {
  expect_error(upset_intersections(matrix(TRUE, 1, 1)), "column names")
  m <- matrix(FALSE, nrow = 3, ncol = 2, dimnames = list(NULL, c("A", "B")))
  r <- upset_intersections(m)
  expect_equal(length(r$size), 0L)
  expect_equal(r$total, 3L)
})
