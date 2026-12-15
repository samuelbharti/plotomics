test_that("km() builds an htmlwidget with the expected payload", {
  df <- data.frame(
    time = c(0, 5, 12, 0, 7, 15),
    surv = c(1, 0.9, 0.7, 1, 0.8, 0.5),
    lower = c(1, 0.8, 0.6, 1, 0.7, 0.4),
    upper = c(1, 1, 0.8, 1, 0.9, 0.6),
    group = rep(c("treated", "control"), each = 3),
    stringsAsFactors = FALSE
  )
  w <- km(df, p_label = "log-rank p = 0.03", x_label = "days")

  expect_s3_class(w, "htmlwidget")
  expect_equal(w$x$data$columns$time, df$time)
  expect_equal(w$x$data$columns$surv, df$surv)
  expect_equal(w$x$data$columns$lower, df$lower)
  expect_equal(as.character(w$x$data$meta$groups), c("treated", "control"))
  expect_equal(w$x$data$meta$pLabel, "log-rank p = 0.03")
  expect_equal(w$x$options$xLabel, "days")
  expect_true(w$x$options$showRiskTable)
})

test_that("km() honours factor levels as the stratum order", {
  df <- data.frame(
    time = c(0, 1, 0, 1),
    surv = c(1, 0.5, 1, 0.9),
    group = factor(c("b", "b", "a", "a"), levels = c("a", "b"))
  )
  expect_equal(as.character(km(df)$x$data$meta$groups), c("a", "b"))
})

test_that("km() flattens risk counts row-major", {
  df <- data.frame(
    time = c(0, 1, 0, 1), surv = c(1, 0.5, 1, 0.9),
    group = rep(c("a", "b"), each = 2)
  )
  counts <- matrix(c(10L, 5L, 20L, 9L), nrow = 2, byrow = TRUE)
  w <- km(df, risk_times = c(0, 1), risk_counts = counts)
  # The component reads riskCounts[g * ntimes + j], so group a's row comes first.
  expect_equal(unlist(w$x$data$meta$riskCounts), c(10L, 5L, 20L, 9L))
  expect_equal(unlist(w$x$data$meta$riskTimes), c(0, 1))
})

test_that("km() validates its input", {
  expect_error(km(list(time = 1, surv = 1)), "has to be a data frame")
  expect_error(km(data.frame(a = 1, b = 2)), "has to have the columns `time` and `surv`")
  expect_error(
    km(data.frame(time = 1, surv = 1.4)),
    "has to be a probability"
  )
  df <- data.frame(time = c(0, 1), surv = c(1, 0.5), group = c("a", "a"))
  expect_error(km(df, groups = "b"), "not present in `groups`")
  expect_error(
    km(df, groups = "a", group_colors = c("#000", "#fff")),
    "one entry per stratum"
  )
  expect_error(
    km(df, risk_times = c(0, 1), risk_counts = matrix(1L, nrow = 1)),
    "one column per"
  )
})

test_that("km() reads a survfit object", {
  skip_if_not_installed("survival")
  set.seed(1)
  d <- data.frame(
    t = c(5, 8, 12, 20, 3, 9, 14, 25),
    e = c(1, 0, 1, 0, 1, 1, 0, 1),
    g = rep(c("a", "b"), each = 4)
  )
  fit <- survival::survfit(survival::Surv(t, e) ~ g, data = d)
  w <- km(fit)

  expect_s3_class(w, "htmlwidget")
  expect_equal(as.character(w$x$data$meta$groups), c("a", "b"))
  # The strata prefix ("g=a") is stripped down to the level.
  expect_false(any(grepl("=", as.character(w$x$data$meta$groups))))
  # survfit omits the origin, so the adapter prepends (time 0, surv 1) per
  # stratum; without it the step would start partway down.
  expect_equal(sum(w$x$data$columns$time == 0), 2L)
  expect_true(all(w$x$data$columns$surv[w$x$data$columns$time == 0] == 1))
  # Curves stay in ascending time within a stratum.
  for (g in c("a", "b")) {
    tt <- w$x$data$columns$time[w$x$data$columns$group == g]
    expect_false(is.unsorted(tt))
  }
  # Censoring ticks come from n.censor.
  expect_equal(length(unlist(w$x$data$meta$censorTime)), sum(d$e == 0))
  # A risk table is derived, one row per stratum.
  expect_equal(
    length(unlist(w$x$data$meta$riskCounts)),
    2L * length(unlist(w$x$data$meta$riskTimes))
  )
})

test_that("km() reads an unstratified survfit object", {
  skip_if_not_installed("survival")
  d <- data.frame(t = c(5, 8, 12, 20), e = c(1, 0, 1, 1))
  fit <- survival::survfit(survival::Surv(t, e) ~ 1, data = d)
  w <- km(fit)
  expect_equal(as.character(w$x$data$meta$groups), "all")
  expect_true(all(w$x$data$columns$surv <= 1))
})

test_that("km() at-risk counts are the number still at risk at each grid time", {
  skip_if_not_installed("survival")
  d <- data.frame(t = c(10, 20, 30, 40), e = c(1, 1, 1, 1))
  fit <- survival::survfit(survival::Surv(t, e) ~ 1, data = d)
  w <- km(fit, risk_times = c(0, 15, 35))
  # At time 0 all four are at risk; after the first event three; after three
  # events one.
  expect_equal(unlist(w$x$data$meta$riskCounts), c(4L, 3L, 1L))
})

test_that("km() follows a custom groups order in the risk table", {
  skip_if_not_installed("survival")
  d <- data.frame(
    t = c(1, 2, 3, 4, 5, 6, 1, 2, 3, 4),
    e = 1,
    g = c(rep("a", 6), rep("b", 4))
  )
  fit <- survival::survfit(survival::Surv(t, e) ~ g, data = d)
  ab <- km(fit, risk_times = c(0, 2))
  ba <- km(fit, risk_times = c(0, 2), groups = c("b", "a"))
  # Row g is read as groups[g]: a has 6 at risk at 0, b has 4.
  expect_equal(as.integer(ab$x$data$meta$riskCounts), c(6L, 5L, 4L, 3L))
  expect_equal(as.integer(ba$x$data$meta$riskCounts), c(4L, 3L, 6L, 5L))
})

test_that("km() takes a single risk time for several strata", {
  skip_if_not_installed("survival")
  # Three subjects in a, two in b, so a swap of the strata shows.
  d <- data.frame(t = c(1, 2, 3, 4, 5), e = 1, g = c("a", "a", "a", "b", "b"))
  fit <- survival::survfit(survival::Surv(t, e) ~ g, data = d)
  w <- km(fit, risk_times = 0)
  expect_equal(as.integer(w$x$data$meta$riskCounts), c(3L, 2L))
  w <- km(fit, risk_times = 0, groups = c("b", "a"))
  expect_equal(as.integer(w$x$data$meta$riskCounts), c(2L, 3L))
})

test_that("km() sends the colour of a single curve", {
  w <- km(data.frame(time = c(0, 5), surv = c(1, 0.8)), group_colors = "#123456")
  expect_equal(as.character(w$x$data$meta$groupColors), "#123456")
  expect_error(
    km(data.frame(time = c(0, 5), surv = c(1, 0.8)), group_colors = c("#1", "#2")),
    "one entry per stratum"
  )
})

test_that("km() leaves a missing group out of the strata", {
  df <- data.frame(
    time = c(0, 2, 0, 2),
    surv = c(1, 0.9, 1, 0.5),
    group = c("a", "a", NA, NA)
  )
  w <- km(df)
  expect_equal(as.character(w$x$data$meta$groups), "a")
  expect_error(km(df, group_colors = c("#f00", "#00f")), "one entry per stratum")
  expect_silent(km(df, group_colors = "#f00"))
})

test_that("km() takes censoring ticks as a data frame, as Python's Km does", {
  df <- data.frame(
    time = c(0, 5, 0, 7), surv = c(1, 0.8, 1, 0.6),
    group = c("a", "a", "b", "b")
  )
  w <- km(df, censor = data.frame(time = c(3, 9), surv = c(0.8, 0.6),
                                  group = c("a", "b")))
  meta <- w$x$data$meta
  expect_equal(as.numeric(meta$censorTime), c(3, 9))
  expect_equal(as.numeric(meta$censorSurv), c(0.8, 0.6))
  expect_equal(as.character(meta$censorGroup), c("a", "b"))

  # Without a group column the ticks belong to the only curve.
  one <- km(df[1:2, c("time", "surv")],
            censor = data.frame(time = 3, surv = 0.8))
  expect_null(one$x$data$meta$censorGroup)
  json <- as.character(htmlwidgets:::toJSON(one$preRenderHook(one)$x))
  expect_match(json, '"censorTime":[3]', fixed = TRUE)

  expect_error(km(df, censor = data.frame(time = 3)),
               "`censor` has to be a data frame with `time` and `surv`")
})

test_that("km() leaves out a censor mark with a missing time or surv, as Python does", {
  df <- data.frame(time = c(0, 5, 10, 20), surv = c(1, 0.9, 0.7, 0.5))
  censor <- data.frame(
    time = c(7, NA, 12, 15, Inf),
    surv = c(0.9, 0.8, NaN, 0.6, 0.5),
    group = c("a", "b", "c", "d", "e")
  )
  # Sent as null with no warning, the marks would be drawn at 0.
  warned <- testthat::capture_warnings(w <- km(df, censor = censor))
  expect_equal(
    warned,
    "Left out 3 censor mark(s) with a missing or infinite `time` or `surv`."
  )
  meta <- w$x$data$meta
  expect_equal(as.numeric(meta$censorTime), c(7, 15))
  expect_equal(as.numeric(meta$censorSurv), c(0.9, 0.6))
  expect_equal(as.character(meta$censorGroup), c("a", "d"))
  json <- as.character(htmlwidgets:::toJSON(w$preRenderHook(w)$x))
  expect_false(grepl("null", json, fixed = TRUE))

  # No mark left: no censoring ticks are sent.
  none <- suppressWarnings(
    km(df, censor = data.frame(time = NA_real_, surv = 0.5))
  )
  expect_null(none$x$data$meta$censorTime)
  expect_silent(km(df, censor = data.frame(time = 7, surv = 0.9)))
})

test_that("km() uses the given censor ticks over those of a survfit", {
  skip_if_not_installed("survival")
  d <- data.frame(t = c(5, 8, 12, 20), e = c(1, 0, 1, 0))
  fit <- survival::survfit(survival::Surv(t, e) ~ 1, data = d)
  expect_equal(as.numeric(km(fit)$x$data$meta$censorTime), c(8, 20))
  w <- km(fit, censor = data.frame(time = 15, surv = 0.5))
  expect_equal(as.numeric(w$x$data$meta$censorTime), 15)
})

test_that("km() keeps risk_times as its fourth argument", {
  df <- data.frame(time = c(0, 5, 12, 0, 7, 15),
                   surv = c(1, 0.9, 0.7, 1, 0.8, 0.5),
                   group = rep(c("treated", "control"), each = 3))
  w <- km(df, NULL, NULL, c(0, 6, 12))
  expect_equal(as.numeric(w$x$data$meta$riskTimes), c(0, 6, 12))
  # Arguments added since come last, in the order they were added, with
  # the titles at the end.
  expect_equal(
    utils::tail(names(formals(km)), 7),
    c(
      "censor", "legend_title", "legend_position", "p_label_position",
      "title", "subtitle", "caption"
    )
  )
})

test_that("km() matches censor columns by their exact names", {
  df <- data.frame(time = c(0, 5), surv = c(1, 0.9))
  # $ would take `times` for `time`; Python stops on this table.
  expect_error(
    km(df, censor = data.frame(times = 3, survival = 0.9)),
    "`censor` has to be a data frame with `time` and `surv`"
  )
})

test_that("km() draws one curve per newdata row of a Cox model", {
  skip_if_not_installed("survival")
  lung <- survival::lung
  model <- survival::coxph(survival::Surv(time, status) ~ age, data = lung)
  fit <- survival::survfit(model, newdata = data.frame(age = c(50, 70)))
  w <- km(fit)
  cols <- w$x$data$columns
  meta <- w$x$data$meta
  # The two columns of estimates make two curves, not one.
  expect_equal(as.character(meta$groups), c("1", "2"))
  for (j in 1:2) {
    rows <- cols$group == as.character(j)
    expect_equal(cols$time[rows], c(0, fit$time))
    expect_equal(cols$surv[rows], c(1, unname(fit$surv[, j])))
    expect_equal(cols$lower[rows], c(1, unname(fit$lower[, j])))
    expect_equal(cols$upper[rows], c(1, unname(fit$upper[, j])))
  }
  # Each curve has the at-risk counts of the data, so both rows are the same.
  n_times <- length(meta$riskTimes)
  counts <- matrix(as.integer(meta$riskCounts), nrow = 2, byrow = TRUE)
  expect_equal(ncol(counts), n_times)
  expect_equal(counts[1, ], counts[2, ])
  expect_equal(counts[1, 1], nrow(lung))
  # A censoring tick for each curve at each censored time.
  expect_length(meta$censorTime, 2L * sum(fit$n.censor > 0))

  # Row names of newdata name the curves.
  nd <- data.frame(age = c(50, 70), row.names = c("age 50", "age 70"))
  w <- km(survival::survfit(model, newdata = nd))
  expect_equal(as.character(w$x$data$meta$groups), c("age 50", "age 70"))

  # A stratified model gives a curve per stratum and newdata row.
  strat <- survival::coxph(
    survival::Surv(time, status) ~ age + survival::strata(sex), data = lung
  )
  w <- km(survival::survfit(strat, newdata = nd))
  expect_equal(
    as.character(w$x$data$meta$groups),
    c("1, age 50", "2, age 50", "1, age 70", "2, age 70")
  )
})

test_that("km() names a stratum of two variables by its levels alone", {
  skip_if_not_installed("survival")
  d <- data.frame(
    t = c(5, 8, 12, 20, 3, 9, 14, 25),
    e = c(1, 0, 1, 1, 1, 1, 0, 1),
    sex = rep(c(1, 2), each = 4),
    age = rep(c(60, 70), times = 4)
  )
  fit <- survival::survfit(survival::Surv(t, e) ~ sex + I(age > 65), data = d)
  # survfit names them "sex=1, I(age > 65)=FALSE", padded with spaces.
  expect_equal(
    as.character(km(fit)$x$data$meta$groups),
    c("1, FALSE", "1, TRUE", "2, FALSE", "2, TRUE")
  )
  # An operator with "=" in a variable name stays part of the name.
  d$x <- rep(c(1, 1, 2, 2), times = 2)
  fit <- survival::survfit(
    survival::Surv(t, e) ~ I(age >= 65) + I(x == 1), data = d
  )
  expect_equal(
    as.character(km(fit)$x$data$meta$groups),
    c("FALSE, FALSE", "FALSE, TRUE", "TRUE, FALSE", "TRUE, TRUE")
  )
})

test_that("km() cuts stratum names at the variable names of the fit", {
  skip_if_not_installed("survival")
  lung <- survival::lung
  groups <- function(fit) as.character(km(fit)$x$data$meta$groups)
  # Cut at the first "=" that is not part of an operator, this name would
  # read "1,  c(0, (0,60]".
  fit <- survival::survfit(
    survival::Surv(time, status) ~ sex + cut(age, breaks = c(0, 60, 100)),
    data = lung
  )
  expect_equal(
    groups(fit), c("1, (0,60]", "1, (60,100]", "2, (0,60]", "2, (60,100]")
  )
  fit <- survival::survfit(
    survival::Surv(time, status) ~ cut(age, breaks = c(0, 60, 100)),
    data = lung
  )
  expect_equal(groups(fit), c("(0,60]", "(60,100]"))
  # A strata() term names its levels after its own arguments:
  # "strata(sex, ph.ecog > 1)=sex=1, ph.ecog > 1=FALSE".
  fit <- survival::survfit(
    survival::Surv(time, status) ~ survival::strata(sex, ph.ecog > 1),
    data = lung
  )
  expect_equal(groups(fit), c("1, FALSE", "1, TRUE", "2, FALSE", "2, TRUE"))
  # A Cox model names its strata after the arguments of strata() alone.
  model <- survival::coxph(
    survival::Surv(time, status) ~ age + survival::strata(sex, ph.ecog > 1),
    data = lung
  )
  fit <- survival::survfit(model, newdata = data.frame(age = 50))
  expect_equal(groups(fit), c("1, FALSE", "1, TRUE", "2, FALSE", "2, TRUE"))

  # Factor levels may hold "=" and ", ".
  d <- data.frame(
    t = 1:6, e = 1,
    g = factor(c("c, d=e", "c, d=e", "a=b", "a=b", "x", "x"),
               levels = c("x", "c, d=e", "a=b")),
    h = c("p", "q", "p", "q", "p", "q")
  )
  fit <- survival::survfit(survival::Surv(t, e) ~ g, data = d)
  expect_equal(groups(fit), c("x", "c, d=e", "a=b"))
  both <- c("x, p", "x, q", "c, d=e, p", "c, d=e, q", "a=b, p", "a=b, q")
  fit <- survival::survfit(survival::Surv(t, e) ~ g + h, data = d)
  expect_equal(groups(fit), both)
  # A formula held in a variable is read too.
  fo <- survival::Surv(t, e) ~ g + h
  expect_equal(groups(survival::survfit(fo, data = d)), both)
  # Without a formula to read, the names stay as survfit gives them.
  fit <- survival::survfit(survival::Surv(t, e) ~ g, data = d)
  fit$call <- NULL
  expect_equal(groups(fit), c("g=x", "g=c, d=e", "g=a=b"))
})

test_that("km() keeps stratum names when the formula found is not the fit's", {
  skip_if_not_installed("survival")
  lung <- survival::lung
  groups <- function(fit) as.character(km(fit)$x$data$meta$groups)
  as_fitted <- c("sex=1, ph.ecog=0", "sex=1, ph.ecog=1", "sex=1, ph.ecog=2")
  # The formula held in `fo` changes after the fit, so it does not name the
  # strata: the names survfit gives are kept, not cut to "1, ph.ecog=0".
  fo <- survival::Surv(time, status) ~ sex + ph.ecog
  fit <- survival::survfit(fo, data = lung)
  fo <- survival::Surv(time, status) ~ sex
  expect_equal(utils::head(groups(fit), 3), as_fitted)
  # A helper's own `fo`, with another `fo` where km() is called.
  fit_in_helper <- function() {
    fo <- survival::Surv(time, status) ~ sex + ph.ecog
    survival::survfit(fo, data = lung)
  }
  expect_equal(utils::head(groups(fit_in_helper()), 3), as_fitted)
})

test_that("km() names a cluster() term as survfit does", {
  skip_if_not_installed("survival")
  lung <- survival::lung
  fit <- survival::survfit(
    survival::Surv(time, status) ~ sex + survival::cluster(inst), data = lung
  )
  groups <- as.character(km(fit)$x$data$meta$groups)
  if (startsWith(names(fit$strata)[[1L]], "sex=1, cluster(inst)=")) {
    # survival 3.8 names the term, and its name is cut like the others,
    # not left as "1, cluster(inst)=1".
    expect_equal(utils::head(groups, 2), c("1, 1", "1, 2"))
  } else {
    expect_equal(utils::head(groups, 2), c("1", "2"))
  }
  # Names without the cluster() term, as older versions of survival write
  # them, are cut without it.
  vars <- list(
    names = c("sex", "cluster(inst)"), inner = list(NULL, NULL),
    cluster = c(FALSE, TRUE)
  )
  expect_equal(bv_strata_labels(c("sex=1", "sex=2"), vars), c("1", "2"))
})

test_that("km() keeps a stratum name that can be cut in two ways", {
  skip_if_not_installed("survival")
  d <- data.frame(
    t = 1:6, e = 1,
    tricky = c("x, sex=1", "x, sex=1", "y", "y", "z", "z"),
    sex = c(1, 2, 1, 2, 1, 2)
  )
  fit <- survival::survfit(survival::Surv(t, e) ~ tricky + sex, data = d)
  # "tricky=x, sex=1, sex=1" is the level "x" and "1, sex=1", or "x, sex=1"
  # and "1". The name is kept whole, not cut to "x, 1, sex=1".
  expect_equal(
    as.character(km(fit)$x$data$meta$groups),
    c("tricky=x, sex=1, sex=1", "tricky=x, sex=1, sex=2", "tricky=y, sex=1",
      "tricky=y, sex=2", "tricky=z, sex=1", "tricky=z, sex=2")
  )
})

test_that("km() stops on a multi-state fit with an error", {
  skip_if_not_installed("survival")
  lung <- survival::lung
  fit <- survival::survfit(
    survival::Surv(time, factor(status)) ~ 1, data = lung
  )
  expect_error(km(fit), "multi-state fits are not supported", fixed = TRUE)
})

test_that("km() warns about an infinite time and a missing bound, as Python does", {
  df <- data.frame(
    time = c(0, 5, Inf, 12), surv = c(1, 0.9, 0.8, 0.7),
    lower = c(1, NA, 0.7, 0.6), upper = c(1, 1, NaN, Inf)
  )
  # `time` warns in the words Python uses, and a missing bound warns too.
  warned <- testthat::capture_warnings(km(df))
  expect_equal(warned, c(
    "`time` has 1 infinite value(s); those rows are not drawn.",
    paste0(
      "`lower` has 1 value(s) that are missing (NA or NaN) or infinite; ",
      "the confidence band has a gap there."
    ),
    paste0(
      "`upper` has 2 value(s) that are missing (NA or NaN) or infinite; ",
      "the confidence band has a gap there."
    )
  ))
  # survfit leaves a bound NA where it has no interval; that draws a gap
  # without a warning.
  skip_if_not_installed("survival")
  fit <- survival::survfit(
    survival::Surv(t, e) ~ 1, data = data.frame(t = c(1, 2, 3), e = 1)
  )
  expect_true(anyNA(fit$lower))
  expect_silent(km(fit))
})

test_that("km() leaves out a row with a missing time or surv, as Python does", {
  df <- data.frame(
    time = c(0, 5, 9, 12, 0, 7, 15),
    surv = c(1, 0.9, NaN, 0.7, 1, 0.8, 0.5),
    lower = c(1, 0.8, 0.7, 0.6, 1, 0.7, 0.4),
    group = c("t", "t", "t", "t", "c", "c", "c")
  )
  df$time[6] <- NA
  # The rows are left out with a warning, with no "missing value where
  # TRUE/FALSE needed" error.
  warned <- testthat::capture_warnings(w <- km(df))
  expect_equal(warned, "Left out 2 row(s) with a missing `time` or `surv`.")
  cols <- w$x$data$columns
  expect_equal(cols$time, c(0, 5, 12, 0, 15))
  expect_equal(cols$surv, c(1, 0.9, 0.7, 1, 0.5))
  expect_equal(cols$lower, c(1, 0.8, 0.6, 1, 0.4))
  expect_equal(cols$group, c("t", "t", "t", "c", "c"))
  expect_equal(as.character(w$x$data$meta$groups), c("t", "c"))

  # NA in surv is left out the same way.
  warned <- testthat::capture_warnings(
    km(data.frame(time = c(0, 5, 9), surv = c(1, NA, 0.5)))
  )
  expect_equal(warned, "Left out 1 row(s) with a missing `time` or `surv`.")
  # Nothing left to draw is an error.
  expect_error(
    suppressWarnings(km(data.frame(time = c(0, NA), surv = c(NaN, 1)))),
    "`data` has to hold at least one row"
  )
})

test_that("km() matches named group colours by name", {
  df <- data.frame(
    time = c(0, 2, 0, 2), surv = c(1, 0.9, 1, 0.5),
    group = c("a", "a", "b", "b")
  )
  w <- km(df, group_colors = c(b = "#0000FF", a = "#FF0000"))
  expect_equal(as.character(w$x$data$meta$groups), c("a", "b"))
  expect_equal(toupper(as.character(w$x$data$meta$groupColors)),
               c("#FF0000", "#0000FF"))
  w <- km(df, group_colors = list(b = "#0000FF", a = "#FF0000"))
  expect_equal(toupper(as.character(w$x$data$meta$groupColors)),
               c("#FF0000", "#0000FF"))
  expect_error(
    km(df, group_colors = c(a = "#FF0000", c = "#00FF00")),
    "`group_colors` has no colour for stratum/strata: b",
    fixed = TRUE
  )
})

test_that("km() leaves out the levels of a factor with no rows", {
  df <- data.frame(
    time = c(0, 2, 0, 2), surv = c(1, 0.9, 1, 0.5),
    group = factor(c("a", "a", "c", "c"), levels = c("a", "b", "c"))
  )
  w <- km(df)
  expect_equal(as.character(w$x$data$meta$groups), c("a", "c"))
  # Colours and counts given for every level keep those of the levels drawn.
  w <- km(df,
    group_colors = c("#111111", "#222222", "#333333"),
    risk_times = c(0, 2),
    risk_counts = matrix(c(9, 8, 7, 6, 5, 4), nrow = 3, byrow = TRUE)
  )
  expect_equal(toupper(as.character(w$x$data$meta$groupColors)),
               c("#111111", "#333333"))
  expect_equal(as.integer(w$x$data$meta$riskCounts), c(9L, 8L, 5L, 4L))
  # So do counts whose rows name the levels.
  m <- matrix(c(9, 8, 7, 6, 5, 4), nrow = 3, byrow = TRUE,
              dimnames = list(c("c", "b", "a"), NULL))
  w <- km(df, risk_times = c(0, 2), risk_counts = m)
  expect_equal(as.integer(w$x$data$meta$riskCounts), c(5L, 4L, 9L, 8L))
  # Colours for the strata drawn work too.
  w <- km(df, group_colors = c("#111111", "#333333"))
  expect_equal(toupper(as.character(w$x$data$meta$groupColors)),
               c("#111111", "#333333"))
  # Given groups are kept as they are.
  w <- km(df, groups = c("a", "b", "c"))
  expect_equal(as.character(w$x$data$meta$groups), c("a", "b", "c"))
})

test_that("km() sends a missing risk count as NA", {
  df <- data.frame(time = c(0, 1, 2), surv = c(1, 0.8, 0.5))
  w <- km(df, risk_times = c(0, 1, 2), risk_counts = matrix(c(5, NA, Inf), nrow = 1))
  expect_equal(as.integer(w$x$data$meta$riskCounts), c(5L, NA, NA))
  expect_error(
    km(df, risk_times = c(0, 1), risk_counts = matrix(c("5", "4"), nrow = 1)),
    "`risk_counts` has to be a numeric matrix.",
    fixed = TRUE
  )
})

test_that("km() sends the number at risk for the tooltip", {
  df <- data.frame(time = c(0, 1, 2), surv = c(1, 0.8, 0.5),
                   n_risk = c(10, 10, 6))
  w <- km(df)
  expect_equal(as.numeric(w$x$data$columns$risk), c(10, 10, 6))
  expect_null(km(df[, 1:2])$x$data$columns$risk)
  expect_error(km(transform(df, n_risk = "x")), "n_risk")
  skip_if_not_installed("survival")
  d <- data.frame(t = c(2, 4, 6, 8), e = c(1, 0, 1, 1))
  fit <- survival::survfit(survival::Surv(t, e) ~ 1, data = d)
  w <- km(fit)
  # The start row at time 0 takes the count of the first row.
  expect_equal(as.numeric(w$x$data$columns$time), c(0, 2, 4, 6, 8))
  expect_equal(as.numeric(w$x$data$columns$risk), c(4, 4, 3, 2, 1))
})

test_that("km() takes a legend title and checks it", {
  expect_null(km(data.frame(time = c(0, 1), surv = c(1, 0.5)))$x$options$legendTitle)
  w <- km(data.frame(time = c(0, 1), surv = c(1, 0.5)), legend_title = "Arm")
  expect_equal(w$x$options$legendTitle, "Arm")
  for (bad in list(c("a", "b"), 1, NA_character_)) {
    expect_error(
      km(data.frame(time = c(0, 1), surv = c(1, 0.5)), legend_title = bad),
      "`legend_title` has to be one string, or NULL for no title.",
      fixed = TRUE
    )
  }
})

test_that("legend_position goes to the browser, and a bad one is an error", {
  df <- data.frame(time = c(0, 5), surv = c(1, 0.5))
  expect_equal(km(df)$x$options$legendPosition, "top")
  for (p in c("bottom", "right", "none")) {
    expect_equal(km(df, legend_position = p)$x$options$legendPosition, p)
  }
  for (bad in list("left", c("top", "right"), NA_character_, 1, NULL)) {
    expect_error(km(df, legend_position = bad),
      '`legend_position` has to be one of "top", "bottom", "right" or "none".',
      fixed = TRUE
    )
  }
})

test_that("p_label_position goes to the browser, and a bad one is an error", {
  df <- data.frame(time = c(0, 5), surv = c(1, 0.5))
  expect_equal(km(df)$x$options$pLabelPosition, "auto")
  for (p in c("top-left", "top-right", "bottom-left", "bottom-right")) {
    w <- km(df, p_label = "log-rank p = 0.02", p_label_position = p)
    expect_equal(w$x$options$pLabelPosition, p)
  }
  for (bad in list("top", "upper right", c("auto", "top-left"), NA_character_,
                   1, NULL)) {
    expect_error(
      km(df, p_label_position = bad),
      paste0(
        '`p_label_position` has to be one of "auto", "top-left", ',
        '"top-right", "bottom-left" or "bottom-right".'
      ),
      fixed = TRUE
    )
  }
})
