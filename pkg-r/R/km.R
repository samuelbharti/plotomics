#' Kaplan-Meier survival curves with a number-at-risk table
#'
#' `km()` draws a right-continuous step curve per stratum, with censoring ticks,
#' an optional pointwise confidence band and the number-at-risk table
#' underneath. The table is on by default, because without it a survival curve
#' hides how much of its tail rests on a handful of patients, and readers
#' over-read that tail.
#'
#' The widget draws the estimates it is given and computes none itself. From a
#' `survfit` object it reads the estimates off the fit, and a data frame is used
#' as given. Either way the numbers on screen are the ones your model produced,
#' so a figure rendered here and the same figure rendered by `plot()` cannot
#' disagree about where a curve steps.
#'
#' @param data Either a `survival::survfit` object, or a data frame with numeric
#'   `time` and `surv` columns and optional `lower`, `upper`, `group` and
#'   `n_risk` columns. `n_risk` is the number at risk just before each row's
#'   time; the tooltip shows it, and a `survfit` gives it. A stratum whose
#'   first row comes after time 0 starts at 100% at time 0, as a Kaplan-Meier
#'   curve does. Within a stratum, the rows need to be in ascending time order. A
#'   row with a missing `time` or `surv` (`NA` or `NaN`) is left out with a
#'   warning, so the step before it runs on to the next row. An infinite `time`
#'   is not drawn, and a missing or infinite `lower` or `upper` leaves a gap in
#'   the band. Both give a warning, as in Python, except for the bounds of a
#'   `survfit`, which are `NA` where the fit has no interval. When the variable
#'   names can be read from the formula of the fit, a `survfit` stratum is named
#'   by its levels alone: `"sex=1, ph.ecog=0"` becomes `"1, 0"`. Otherwise the
#'   name survfit gives is kept. A `survfit` of a Cox model with several
#'   `newdata` rows draws one curve per row, named by the row names of `newdata`
#'   (`"1"`, `"2"`, ... unless set).
#' @param groups Character vector fixing the stratum order and colour
#'   assignment. Defaults to the levels of a factor `group` column that have
#'   rows, or else to order of appearance.
#' @param group_colors One hex colour per stratum. `NULL` uses the component's
#'   categorical palette. Named colours go to the stratum of that name, in any
#'   order, and each stratum needs one. Unnamed colours go to the strata in
#'   order; for a factor `group` column they may also be one per level, and
#'   then the colours of levels with no rows are not used.
#' @param risk_times Numeric vector of times for the at-risk table, also used as
#'   the x-axis ticks. `NULL` picks an even grid across the follow-up.
#' @param risk_counts Integer matrix, strata x `risk_times`. It is computed
#'   automatically from a `survfit` object. With a data frame, the table needs
#'   both `risk_counts` and `risk_times`. A missing count (`NA`) reads "NA" in
#'   the table.
#' @param p_label Optional annotation drawn inside the panel, e.g.
#'   `"log-rank p = 0.02"`. The widget does not compute it: pass what your test
#'   returned. `p_label_position` sets the corner it goes in.
#' @param show_ci,show_censors,show_risk_table,show_legend Toggle the confidence
#'   band, censoring ticks, at-risk table and legend.
#' @param y_from_zero Start the y axis at zero. This is on by default and is
#'   never decided from the data, because zooming the y axis exaggerates the
#'   separation between curves.
#' @param line_width Curve stroke width in pixels.
#' @param x_label,y_label Axis titles.
#' @param theme Optional named list of theme overrides.
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   Its `categorical` entry is an ordered palette: the colours go to the strata
#'   in order, and names on the colours are not matched to them. It can also
#'   name a built-in palette: `"tol-bright"`, the default, `"tol-muted"`,
#'   `"okabe-ito"`, `"tableau-10"`, `"palette-20"`, `"palette-28"` or
#'   `"palette-100"`. The default gives up to six strata the six hues of Paul
#'   Tol's bright scheme, and more strata the 20-, 28- or 100-colour palette.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param censor Optional data frame of censoring ticks, with numeric `time` and
#'   `surv` columns and an optional `group` column naming each tick's stratum,
#'   as Python's `Km(censor=)` takes. The column names need to match exactly.
#'   With a `survfit` object, the ticks are read off the fit unless `censor` is
#'   given. A tick with a missing or infinite `time` or `surv` has no place on
#'   the plot and is left out with a warning, as in Python. `censor` comes
#'   after the arguments of earlier releases, so those keep their positions.
#' @param legend_title Optional title for the stratum legend, such as the
#'   name of the variable the strata come from, in bold. In a legend in a row
#'   it comes first, with a colon; in a legend at the right it sits above the
#'   entries. `NULL`, the default, draws none.
#' @param legend_position Where the stratum legend goes: `"top"`, the
#'   default, in a row above the curves; `"bottom"`, in a row under the plot;
#'   `"right"`, in a column right of the curves; or `"none"`. Hovering a legend
#'   entry or a curve fades the other strata. A click keeps one stratum
#'   picked out until a second click on it or a click on empty space.
#' @param p_label_position The corner of the panel `p_label` goes in. `"auto"`,
#'   the default, takes the corner that the curves, their bands and their
#'   censoring ticks cross least: the top right when the curves fall to 0%,
#'   and the bottom left when they stay high or no corner is clearer.
#'   `"top-left"`, `"top-right"`, `"bottom-left"` or `"bottom-right"` puts it
#'   in that corner.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' df <- data.frame(
#'   time = c(0, 5, 12, 0, 7, 15),
#'   surv = c(1, 0.9, 0.7, 1, 0.8, 0.5),
#'   group = rep(c("treated", "control"), each = 3)
#' )
#' km(df)
#' @export
km <- function(data,
               groups = NULL,
               group_colors = NULL,
               risk_times = NULL,
               risk_counts = NULL,
               p_label = NULL,
               show_ci = TRUE,
               show_censors = TRUE,
               show_risk_table = TRUE,
               show_legend = TRUE,
               y_from_zero = TRUE,
               line_width = 2,
               x_label = "time",
               y_label = "overall survival",
               theme = NULL,
               width = NULL,
               height = NULL,
               element_id = NULL,
               censor = NULL,
               legend_title = NULL,
               legend_position = "top",
               p_label_position = "auto",
               title = NULL,
               subtitle = NULL,
               caption = NULL) {
  if (!is.null(legend_title) && (!is.character(legend_title) ||
    length(legend_title) != 1L || is.na(legend_title))) {
    stop("`legend_title` has to be one string, or NULL for no title.",
         call. = FALSE)
  }
  legend_positions <- c("top", "bottom", "right", "none")
  if (!is.character(legend_position) || length(legend_position) != 1L ||
    !(legend_position %in% legend_positions)) {
    stop(
      "`legend_position` has to be one of \"top\", \"bottom\", \"right\" ",
      "or \"none\".",
      call. = FALSE
    )
  }
  p_label_positions <- c(
    "auto", "top-left", "top-right", "bottom-left", "bottom-right"
  )
  if (!is.character(p_label_position) || length(p_label_position) != 1L ||
    !(p_label_position %in% p_label_positions)) {
    stop(
      "`p_label_position` has to be one of \"auto\", \"top-left\", ",
      "\"top-right\", \"bottom-left\" or \"bottom-right\".",
      call. = FALSE
    )
  }
  from_fit <- inherits(data, "survfit")
  if (from_fit) {
    tidied <- bv_tidy_survfit(data, risk_times, env = parent.frame())
    if (is.null(censor)) censor <- tidied$censor
    if (is.null(risk_times)) risk_times <- tidied$risk_times
    if (is.null(risk_counts)) risk_counts <- tidied$risk_counts
    data <- tidied$curves
  }
  if (!is.data.frame(data)) {
    stop("`data` must be a data frame or a survfit object.", call. = FALSE)
  }
  if (is.null(data$time) || is.null(data$surv)) {
    stop("`data` must contain `time` and `surv` columns.", call. = FALSE)
  }
  bv_require_nonempty(nrow(data), "data")

  time <- bv_require_numeric(data$time, "time")
  surv <- bv_require_numeric(data$surv, "surv")
  # A row with no time or no estimate has no place on the curve. Drawn, it
  # would join its neighbours with a slope; left out, the step before it runs
  # on to the next row. Python leaves it out with the same warning.
  gone <- is.na(time) | is.na(surv)
  if (any(gone)) {
    warning(sprintf(
      "Left out %d row(s) with a missing `time` or `surv`.", sum(gone)
    ), call. = FALSE)
    data <- as.data.frame(data)[!gone, , drop = FALSE]
    time <- time[!gone]
    surv <- surv[!gone]
    bv_require_nonempty(nrow(data), "data")
  }
  # An infinite time has no place on the axis, and the browser leaves the
  # row out. An infinite surv fails the check below. Python words both the
  # same way.
  n_inf <- sum(is.infinite(time))
  if (n_inf > 0L) {
    warning(sprintf(
      "`time` has %d infinite value(s); those rows are not drawn.", n_inf
    ), call. = FALSE)
  }
  if (any(surv < 0 | surv > 1)) {
    stop("`surv` must be a probability in [0, 1].", call. = FALSE)
  }
  columns <- list(time = time, surv = surv)
  # A missing or infinite bound leaves a gap in the band, with the warning
  # Python gives. survfit leaves a bound NA where it has no interval, as
  # where the estimate reaches 0, so a fit draws its gaps without one.
  band <- function(v, name) {
    v <- bv_require_numeric(v, name)
    n_gap <- sum(!is.finite(v))
    if (n_gap > 0L && !from_fit) {
      warning(sprintf(paste0(
        "`%s` has %d value(s) that are missing (NA or NaN) or infinite; ",
        "the confidence band has a gap there."
      ), name, n_gap), call. = FALSE)
    }
    v
  }
  if (!is.null(data$lower)) columns$lower <- band(data$lower, "lower")
  if (!is.null(data$upper)) columns$upper <- band(data$upper, "upper")
  # The number at risk, for the tooltip; a missing one is left out of it.
  if (!is.null(data[["n_risk"]])) {
    columns$risk <- bv_require_numeric(data[["n_risk"]], "n_risk")
  }

  grp <- if (!is.null(data$group)) as.character(data$group) else NULL
  if (!is.null(grp)) columns$group <- grp

  meta <- list()
  # A factor group column is the caller stating the stratum order; honour it.
  # A missing group (NA) is no stratum: its rows draw no curve.
  present <- unique(grp[!is.na(grp)])
  # Every level of a factor group column, when the strata come from it.
  all_levels <- NULL
  if (is.null(groups) && !is.null(data$group)) {
    if (is.factor(data$group)) {
      # A level with no rows draws no curve, so it has no place in the
      # legend or the risk table. Python leaves out an unused category too.
      all_levels <- levels(data$group)
      groups <- all_levels[all_levels %in% present]
    } else {
      groups <- present
    }
  }
  # Which levels have rows, when colours or counts come one per level.
  used <- if (!is.null(all_levels) && length(all_levels) != length(groups)) {
    all_levels %in% present
  }
  if (!is.null(groups)) {
    groups <- as.character(groups)
    unknown <- setdiff(present, groups)
    if (length(unknown) > 0L) {
      stop(sprintf(
        "stratum/strata not present in `groups`: %s",
        paste(unknown, collapse = ", ")
      ), call. = FALSE)
    }
    meta$groups <- I(groups)
  }
  # A single curve has one stratum, so its colour is sent too.
  if (!is.null(group_colors)) {
    n_strata <- if (is.null(groups)) 1L else length(groups)
    if (!is.null(names(group_colors)) && !is.null(groups)) {
      # Named colours go to the stratum of that name, as in Python.
      group_colors <- bv_level_colors(
        group_colors, groups, "`group_colors`", "stratum/strata"
      )
    } else {
      group_colors <- as.character(unlist(group_colors, use.names = FALSE))
      if (!is.null(used) && length(group_colors) == length(used)) {
        group_colors <- group_colors[used]
      }
    }
    if (length(group_colors) != n_strata) {
      stop("`group_colors` must have one entry per stratum.", call. = FALSE)
    }
    meta$groupColors <- I(bv_colour(as.character(group_colors)))
  }

  if (!is.null(censor)) {
    # [[ ]] matches names exactly; $ would take a column `times` for
    # `time`, where Python stops.
    if (!is.data.frame(censor) || is.null(censor[["time"]]) ||
        is.null(censor[["surv"]])) {
      stop("`censor` must be a data frame with `time` and `surv` columns.",
           call. = FALSE)
    }
    if (nrow(censor) > 0L) {
      ct <- bv_require_numeric(censor[["time"]], "censor$time")
      cs <- bv_require_numeric(censor[["surv"]], "censor$surv")
      # A tick without a group belongs to the only curve, as in Python.
      cg <- if (!is.null(censor[["group"]])) as.character(censor[["group"]])
      # A tick with no time or no survival has no place on the plot; sent,
      # it was drawn at 0. Python leaves it out with the same warning.
      gone <- !is.finite(ct) | !is.finite(cs)
      if (any(gone)) {
        warning(sprintf(paste0(
          "Left out %d censor mark(s) with a missing or infinite ",
          "`time` or `surv`."
        ), sum(gone)), call. = FALSE)
        ct <- ct[!gone]
        cs <- cs[!gone]
        if (!is.null(cg)) cg <- cg[!gone]
      }
      if (length(ct) > 0L) {
        meta$censorTime <- I(ct)
        meta$censorSurv <- I(cs)
        if (!is.null(cg)) meta$censorGroup <- I(cg)
      }
    }
  }

  if (!is.null(risk_times)) {
    meta$riskTimes <- I(as.numeric(risk_times))
    if (!is.null(risk_counts)) {
      m <- as.matrix(risk_counts)
      if (!is.numeric(m) && !(is.logical(m) && all(is.na(m)))) {
        stop("`risk_counts` has to be a numeric matrix.", call. = FALSE)
      }
      # Counts for every level of a factor: those of the levels drawn, by
      # row name when the rows name the levels.
      if (!is.null(used) && nrow(m) == length(used)) {
        if (is.null(rownames(m))) {
          m <- m[used, , drop = FALSE]
        } else if (setequal(rownames(m), all_levels)) {
          m <- m[groups, , drop = FALSE]
        }
      }
      if (ncol(m) != length(risk_times)) {
        stop("`risk_counts` must have one column per `risk_times` entry.",
             call. = FALSE)
      }
      if (!is.null(groups) && nrow(m) != length(groups)) {
        stop("`risk_counts` must have one row per stratum.", call. = FALSE)
      }
      # Counts read off a survfit carry their stratum as the row name, in the
      # fit's order. The browser reads row g as groups[g], so follow `groups`.
      if (!is.null(groups) && !is.null(rownames(m)) &&
          setequal(rownames(m), groups)) {
        m <- m[groups, , drop = FALSE]
      }
      # Row-major: the component indexes it as group * ntimes + j. A
      # missing count crosses as null, which the table prints "NA".
      v <- as.numeric(t(m))
      v[!is.finite(v)] <- NA
      meta$riskCounts <- I(as.integer(v))
    }
  }
  if (!is.null(p_label)) meta$pLabel <- as.character(p_label)[1]

  options <- list(
    showCI = show_ci,
    showCensors = show_censors,
    showRiskTable = show_risk_table,
    showLegend = show_legend,
    yFromZero = y_from_zero,
    lineWidth = line_width,
    xLabel = x_label,
    yLabel = y_label
  )
  if (!is.null(legend_title)) options$legendTitle <- legend_title
  options$legendPosition <- legend_position
  options$pLabelPosition <- p_label_position
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "km", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

#' Read curves, censoring times and at-risk counts off a survfit object
#'
#' Reads the list elements `survival::survfit` populates, so it needs the
#' object but not the package attached.
#'
#' @param fit A `survfit` object.
#' @param risk_times Optional time grid; `NULL` picks an even grid.
#' @param env Where a formula or model named in the call of the fit is
#'   looked up, to read the stratum variable names.
#' @return A list with `curves`, `censor`, `risk_times` and `risk_counts`.
#' @noRd
bv_tidy_survfit <- function(fit, risk_times = NULL, env = parent.frame()) {
  if (is.null(fit$surv)) {
    stop(paste0(
      "`data` is a survfit object without survival estimates (`surv`); ",
      "multi-state fits are not supported."
    ), call. = FALSE)
  }
  n <- length(fit$time)
  # A fit with no `strata` is a single unstratified curve.
  stratum <- if (is.null(fit$strata)) {
    rep("all", n)
  } else {
    labels <- bv_strata_labels(names(fit$strata), bv_strata_vars(fit, env))
    rep(labels, times = as.integer(fit$strata))
  }
  # A Cox model predicted for several `newdata` rows holds one column of
  # estimates per row, all at the same times. Each column is a curve of its
  # own, named by its row of `newdata`.
  surv <- as.matrix(fit$surv)
  k <- ncol(surv)
  curve <- colnames(surv)
  if (is.null(curve)) curve <- as.character(seq_len(k))
  group <- if (k == 1L) {
    stratum
  } else if (is.null(fit$strata)) {
    rep(curve, each = n)
  } else {
    paste(rep(stratum, times = k), rep(curve, each = n), sep = ", ")
  }
  levs <- unique(group)
  # Every curve's values one after the other: a matrix column by column, and
  # a vector all curves share (the times, the counts) once for each curve.
  per_curve <- function(v) {
    if (is.null(v)) return(NULL)
    v <- as.matrix(v)
    if (ncol(v) == k) as.numeric(v) else rep(as.numeric(v[, 1L]), times = k)
  }
  time <- rep(as.numeric(fit$time), times = k)
  surv <- as.numeric(surv)
  n_risk <- per_curve(fit$n.risk)
  n_censor <- per_curve(fit$n.censor)

  curves <- data.frame(
    time = time,
    surv = surv,
    group = factor(group, levels = levs),
    stringsAsFactors = FALSE
  )
  if (!is.null(fit$lower)) curves$lower <- per_curve(fit$lower)
  if (!is.null(fit$upper)) curves$upper <- per_curve(fit$upper)
  # The number at risk just before each time, for the tooltip. The start
  # row added below takes that of the first row, as the risk table does.
  if (!is.null(n_risk)) curves$n_risk <- n_risk

  # Every curve starts at 1 before the first event; survfit does not store that
  # row, and without it the step begins partway down.
  starts <- do.call(rbind, lapply(levs, function(g) {
    row <- curves[curves$group == g, , drop = FALSE][1, , drop = FALSE]
    row$time <- 0
    row$surv <- 1
    if (!is.null(row$lower)) row$lower <- 1
    if (!is.null(row$upper)) row$upper <- 1
    row
  }))
  curves <- rbind(starts, curves)
  curves <- curves[order(curves$group, curves$time), , drop = FALSE]

  censor <- if (!is.null(n_censor)) {
    keep <- n_censor > 0
    data.frame(
      time = time[keep],
      surv = surv[keep],
      group = group[keep],
      stringsAsFactors = FALSE
    )
  } else {
    NULL
  }

  if (is.null(risk_times)) {
    tmax <- if (n > 0) max(fit$time) else 1
    risk_times <- pretty(c(0, tmax), n = 5)
    risk_times <- risk_times[risk_times <= tmax]
  }

  # n.risk is the count just before each event time, so the number still at
  # risk at grid time t is the one attached to the first step at or after t.
  counts <- vapply(levs, function(g) {
    idx <- which(group == g)
    tt <- time[idx]
    nr <- n_risk[idx]
    vapply(risk_times, function(t) {
      j <- which(tt >= t)
      if (length(j) == 0L) 0L else as.integer(nr[j[1]])
    }, integer(1))
  }, integer(length(risk_times)))
  # One row per stratum and one column per time, also for a single time,
  # where vapply returns a plain vector.
  risk_counts <- matrix(counts, nrow = length(levs), ncol = length(risk_times),
                        byrow = TRUE, dimnames = list(levs, NULL))

  list(curves = curves, censor = censor,
       risk_times = risk_times, risk_counts = risk_counts)
}

#' Stratum names without their variable names
#'
#' survfit names a stratum after each variable and its level, as
#' `"sex=1, I(age > 65)=FALSE"`, joined by ", " and padded with spaces to a
#' common width. Each name is cut at the exact prefixes `"sex="` and
#' `", I(age > 65)="` built from the variable names, so a variable name or a
#' level may hold "=" or ", ", as `cut(age, breaks = c(0, 60, 100))` and its
#' level `"(0,60]"` do. The level of a `strata()` term is cut the same way
#' by the arguments of that term. A `cluster()` term is one of the
#' variables when the names have it, as survival 3.8 writes them, and is
#' left out when they do not. Every name is kept as it is when the names
#' cannot be read from the fit, when a stratum name does not have them,
#' when a name can be cut in more than one way, or when the names have a
#' variable the formula does not, as when the formula held in a variable
#' was changed after the fit.
#'
#' @param x Stratum names, `names(fit$strata)`.
#' @param vars The variable names from `bv_strata_vars()`, or `NULL`.
#' @return The levels of each name, joined by ", ".
#' @noRd
bv_strata_labels <- function(x, vars) {
  whole <- sub("\\s+$", "", x)
  if (is.null(vars) || length(vars$names) == 0L) {
    return(whole)
  }
  tries <- list(rep(TRUE, length(vars$names)))
  if (any(vars$cluster)) tries <- c(tries, list(!vars$cluster))
  for (use in tries) {
    if (!any(use)) next
    inner <- vars$inner[use]
    # The level of a strata() term holds its own "name=" parts; its
    # arguments account for them below.
    parts <- bv_split_all(x, vars$names[use], check = lengths(inner) == 0L)
    if (is.null(parts)) next
    for (j in seq_along(inner)) {
      if (length(inner[[j]]) == 0L) next
      # A strata() term of factors or text names its levels without the
      # arguments; then no level starts with them and it is kept.
      cut <- bv_split_all(vapply(parts, `[[`, character(1), j), inner[[j]])
      if (is.null(cut)) next
      for (i in seq_along(parts)) {
        parts[[i]][[j]] <- paste(cut[[i]], collapse = ", ")
      }
    }
    return(vapply(parts, paste, character(1), collapse = ", "))
  }
  whole
}

#' The levels of every stratum name, when the variables account for them
#'
#' A variable the names have and `vars` lack sits inside a level of every
#' name as the same `", name="`, as `"1, ph.ecog=0"` does when `vars` is
#' only `"sex"`. Then the names are not cut.
#'
#' @param x Stratum names.
#' @param vars The variable names in order.
#' @param check Whether to look for such a variable in each level.
#' @return A list with the levels of each name, or `NULL`.
#' @noRd
bv_split_all <- function(x, vars, check = rep(TRUE, length(vars))) {
  parts <- lapply(x, bv_split_strata, vars = vars)
  if (any(vapply(parts, is.null, logical(1)))) {
    return(NULL)
  }
  for (j in which(check)) {
    bits <- lapply(parts, function(p) bv_named_bits(p[[j]]))
    shared <- Reduce(intersect, bits)
    if (length(shared) > 0L) {
      return(NULL)
    }
  }
  parts
}

#' Every piece of a level that starts with ", " and ends with "="
#' @noRd
bv_named_bits <- function(s) {
  starts <- gregexpr(", ", s, fixed = TRUE)[[1L]]
  ends <- gregexpr("=", s, fixed = TRUE)[[1L]]
  if (starts[[1L]] < 0L || ends[[1L]] < 0L) {
    return(character())
  }
  out <- character()
  for (a in starts) {
    for (b in ends[ends > a + 1L]) out <- c(out, substring(s, a, b))
  }
  unique(out)
}

#' The levels in one stratum name, given its variable names
#'
#' @param x One stratum name, such as `"sex=1, ph.ecog > 1=FALSE"`.
#' @param vars The variable names in order, such as `c("sex", "ph.ecog > 1")`.
#' @return One level per variable, or `NULL` when `x` does not have the
#'   variable names in that order, or has them in more than one way, as
#'   `"tricky=x, sex=1, sex=1"` does for `c("tricky", "sex")`.
#' @noRd
bv_split_strata <- function(x, vars) {
  first <- paste0(vars[[1L]], "=")
  if (!startsWith(x, first)) {
    return(NULL)
  }
  ways <- bv_split_rest(substring(x, nchar(first) + 1L), vars[-1L])
  if (length(ways) != 1L) {
    return(NULL)
  }
  # strata() pads each part after the first with spaces to a common width.
  sub("\\s+$", "", ways[[1L]])
}

#' The ways to cut the rest of a stratum name into levels
#'
#' @param rest The name after its first `"variable="`.
#' @param vars The variables after the first.
#' @return A list of the ways found, each one level per variable; it stops
#'   at two, which is enough to tell that the cut is not unique.
#' @noRd
bv_split_rest <- function(rest, vars) {
  if (length(vars) == 0L) {
    return(list(rest))
  }
  sep <- paste0(", ", vars[[1L]], "=")
  at <- gregexpr(sep, rest, fixed = TRUE)[[1L]]
  if (at[[1L]] < 0L) {
    return(list())
  }
  ways <- list()
  for (a in at) {
    tails <- bv_split_rest(substring(rest, a + nchar(sep)), vars[-1L])
    for (tl in tails) {
      ways <- c(ways, list(c(substring(rest, 1L, a - 1L), tl)))
    }
    if (length(ways) > 1L) break
  }
  ways
}

#' The stratum variable names of a survfit, as survfit writes them
#'
#' A survfit from a formula names its strata by the term labels of the
#' formula, without backticks. survival 3.8 names a `cluster()` term too,
#' and older versions leave it out, so those terms are marked. A survfit
#' from a Cox model names them by the arguments of the `strata()` terms of the
#' model. The formula, or the model, is read from the call of the fit; a
#' name in that call is looked up in `env`. Nothing is evaluated but that
#' lookup.
#'
#' @param fit A `survfit` object.
#' @param env Where a name in the call of the fit is looked up.
#' @return A list with `names`, the variable names in order, `inner`, the
#'   arguments of each `strata()` term (`NULL` for other terms), and
#'   `cluster`, whether each is a `cluster()` term; `NULL` when the names
#'   cannot be read.
#' @noRd
bv_strata_vars <- function(fit, env) {
  found <- tryCatch(
    bv_fit_formula(fit$call$formula, env),
    error = function(e) NULL
  )
  if (is.null(found)) {
    return(NULL)
  }
  # survfit and coxph read `survival::strata()` as `strata()`, and so on.
  labels <- tryCatch(
    attr(stats::terms(stats::as.formula(
      bv_drop_survival_prefix(found$formula)
    )), "term.labels"),
    error = function(e) NULL
  )
  if (length(labels) == 0L) {
    return(NULL)
  }
  tick <- startsWith(labels, "`") & endsWith(labels, "`")
  labels[tick] <- substring(labels[tick], 2L, nchar(labels[tick]) - 1L)
  inner <- lapply(labels, bv_strata_args)
  if (found$cox) {
    args <- unlist(inner)
    if (length(args) == 0L) {
      return(NULL)
    }
    n <- length(args)
    return(list(names = args, inner = vector("list", n),
                cluster = rep(FALSE, n)))
  }
  list(names = labels, inner = inner,
       cluster = startsWith(labels, "cluster("))
}

#' The formula behind a survfit call
#'
#' @param f The `formula` argument of the call: a formula, a call to `~` or
#'   to `coxph()`, or a name of a formula or a Cox model.
#' @param env Where a name is looked up.
#' @param cox Whether the formula is that of a Cox model.
#' @return A list with `formula` and `cox`, or `NULL`.
#' @noRd
bv_fit_formula <- function(f, env, cox = FALSE) {
  if (is.symbol(f)) f <- get0(as.character(f), envir = env)
  if (inherits(f, "coxph")) {
    return(list(formula = stats::formula(f), cox = TRUE))
  }
  if (inherits(f, "formula")) {
    return(list(formula = f, cox = cox))
  }
  if (!is.call(f)) {
    return(NULL)
  }
  head <- paste(deparse(f[[1L]]), collapse = "")
  if (head == "~") {
    return(list(formula = stats::as.formula(f), cox = cox))
  }
  if (head %in% c("coxph", "survival::coxph")) {
    g <- if (!is.null(f$formula)) f$formula else if (length(f) > 1L) f[[2L]]
    return(bv_fit_formula(g, env, cox = TRUE))
  }
  NULL
}

#' A formula with `survival::strata()` written `strata()`
#'
#' As survival does before it builds the model frame, for the functions it
#' gives a meaning in a formula.
#'
#' @param expr A formula or a part of one.
#' @return `expr` without the `survival::` prefix on those calls.
#' @noRd
bv_drop_survival_prefix <- function(expr) {
  special <- c("strata", "cluster", "pspline", "tt", "frailty", "ridge",
               "frailty.gaussian", "frailty.gamma", "frailty.t")
  if (is.call(expr)) {
    head <- paste(deparse(expr[[1L]]), collapse = "")
    if (head %in% paste0("survival::", special)) {
      expr[[1L]] <- as.name(sub("^survival::", "", head))
    }
    for (i in seq_along(expr)[-1L]) {
      if (!is.null(expr[[i]])) expr[[i]] <- bv_drop_survival_prefix(expr[[i]])
    }
  }
  expr
}

#' The arguments of a strata() term, as strata() names them
#'
#' @param label A term label, such as `"strata(sex, ph.ecog > 1)"`.
#' @return The argument names, such as `c("sex", "ph.ecog > 1")`, or `NULL`
#'   when the term is not a call to `strata()`.
#' @noRd
bv_strata_args <- function(label) {
  cl <- tryCatch(str2lang(label), error = function(e) NULL)
  if (!is.call(cl)) {
    return(NULL)
  }
  head <- paste(deparse(cl[[1L]]), collapse = "")
  if (!head %in% c("strata", "survival::strata")) {
    return(NULL)
  }
  words <- as.character(cl[-1L])
  nms <- names(cl)[-1L]
  if (is.null(nms)) nms <- rep("", length(words))
  keep <- !nms %in% c("na.group", "shortlabel", "sep")
  ifelse(nms[keep] == "", words[keep], nms[keep])
}

#' Shiny bindings for km
#'
#' Output and render functions that put a [km()] widget in a Shiny app or an
#' interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [km()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `kmOutput()` returns a Shiny output UI element; `renderKm()` returns
#'   a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(kmOutput("surv"))
#'   server <- function(input, output) {
#'     output$surv <- renderKm({
#'       km(data.frame(
#'         time = c(0, 5, 12, 0, 7, 15),
#'         surv = c(1, 0.9, 0.7, 1, 0.8, 0.5),
#'         group = rep(c("treated", "control"), each = 3)
#'       ))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name km-shiny
#' @export
kmOutput <- function(output_id, width = "100%", height = "520px") {
  htmlwidgets::shinyWidgetOutput(output_id, "km", width, height,
    package = "plotomics"
  )
}

#' @rdname km-shiny
#' @export
renderKm <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, kmOutput, env, quoted = TRUE)
}
