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
  expect_error(upset(list(size = 1), "A", m), "must be a data frame")
  expect_error(upset(data.frame(a = 1), "A", m), "must contain a `size` column")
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
  # Before the fix 0.5 became 0 and 2 stayed 2, which drew no dot.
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
  # A missing name crosses as null, which the plot reads "NA", as Python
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
