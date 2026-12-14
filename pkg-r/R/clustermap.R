#' Clustered heatmap with dendrograms
#'
#' `clustermap()` draws a hierarchically clustered expression heatmap, in the
#' style of `seaborn.clustermap` and Morpheus. The matrix is drawn on a GPU or
#' canvas data layer, so large matrices stay smooth, and the dendrograms, tick
#' labels and colorbar are vector overlays. Agglomerative clustering reorders
#' the rows and columns, so structure appears as blocks along the diagonal. A
#' matrix with more rows or columns than the plot has pixels is pooled for
#' drawing: each pixel shows the mean of the cells under it, so a lone outlier
#' row still shows, fainter the more rows share its pixel.
#'
#' Clustering builds a full distance matrix, so its time and memory grow with
#' the square of the number of rows or columns, and it runs in the browser
#' while the page waits: 3000 rows of 200 values take about a second.
#' `clustermap()` therefore clusters a dimension automatically only when it has
#' at most 3000 leaves, and a warning says when a larger one keeps its
#' order. For a larger matrix, cluster it in R, for example with
#' [stats::hclust()], and pass the result as `row_linkage` or `col_linkage`.
#' The heatmap itself can draw much larger matrices.
#'
#' @param mat A numeric matrix. Row and column names, if present, become the
#'   labels. Values go to the browser in row-major order. A missing cell (`NA`,
#'   `NaN` or an infinite value) is drawn grey, and distances between rows or
#'   columns use the cells both have, scaled up as [stats::dist()] does. Where
#'   several rows or columns share a pixel, the pixel shows the mean of their
#'   finite cells, so it is grey only when all of them are missing.
#' @param metric Distance metric for clustering: `"euclidean"` or
#'   `"correlation"` (1 - Pearson correlation).
#' @param linkage Agglomeration method: `"average"`, `"complete"` or `"ward"`.
#'   `"ward"` is Ward's method as `hclust(method = "ward.D2")` and scipy
#'   compute it, and it assumes the euclidean metric (a warning says so for
#'   correlation).
#' @param colormap Color ramp: sequential `"viridis"` or `"ltc"` (an earthy
#'   teal to sand to rust ramp), or diverging `"rdbu"` or `"ltcdiv"` (its
#'   counterpart, neutral cream at the midpoint), whose range is symmetric
#'   about zero. `NULL` (the default) uses `"rdbu"` when `z_score` is `TRUE`,
#'   so values above and below the row mean get opposite colours, and
#'   `"viridis"` otherwise.
#' @param vmin,vmax Ends of the colour range, each a single finite number.
#'   Values beyond an end take its colour. `NULL` takes the end from the data
#'   (after `z_score`). For a diverging colormap, and for z-scores, an end
#'   given alone is mirrored about `center`.
#' @param center The value that takes the middle colour of a diverging
#'   colormap, and of z-scores, a single finite number. `NULL` uses 0. A
#'   sequential colormap ignores it.
#' @param z_score Standardize each row to mean 0 and sd 1 before coloring.
#' @param cluster_rows,cluster_cols Cluster and reorder the rows or the columns.
#'   Ignored for an axis that has a precomputed `row_linkage` or `col_linkage`.
#' @param show_row_dendrogram,show_col_dendrogram Draw the row or column
#'   dendrogram.
#' @param show_labels Draw the row and column tick labels. When the cells are
#'   smaller than the text, every 2nd, 3rd or 4th label is drawn, and when
#'   they are smaller still, none.
#' @param legend_title Colorbar legend title.
#' @param theme Optional named list of theme overrides (colors, fonts, ...),
#'   merged over the component defaults in the browser. `NULL` uses the default
#'   theme.
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param row_linkage,col_linkage Optional precomputed leaf order or dendrogram,
#'   which skips clustering on that axis. An `hclust` object, such as
#'   `stats::hclust(dist(mat))` for the rows, draws its dendrogram. Otherwise
#'   an integer vector giving the 0-based leaf order, or a list with `order`
#'   (0-based) and `merges` (each a list with `left`, `right` and `height`;
#'   leaves are `0..n-1`, and internal node `k` is `n + k`).
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param row_split,col_split Split the rows or the columns into groups,
#'   with a gap of `split_gap` px between two groups. A single whole number
#'   k cuts the dendrogram
#'   into k groups, as [stats::cutree()] does: the dendrogram stays whole,
#'   grey above the cut, and the branches of each group take a colour of the
#'   theme's categorical palette. A cut needs a dendrogram on that axis: the
#'   axis has to be clustered, with at most 3000 rows or columns, or have a
#'   `row_linkage` or `col_linkage` with merges. Otherwise a vector with one
#'   group label per row (or column), such as a column of
#'   `row_annotations`: the rows are clustered inside each group, and each
#'   group gets a dendrogram of its own, in its colour. The groups are
#'   clustered smallest first, while together they take about as long as
#'   3000 rows clustered at once: the time grows with the square of a
#'   group's size, so four groups of 1500 rows cost as much as one of 3000.
#'   A group past that, or of more than 3000 rows, keeps its order, with a
#'   warning.
#'   A named vector is matched to the row (or column) names of `mat`. The
#'   groups follow the levels of a factor, else the sorted values; a missing
#'   label makes the group `"NA"`, drawn last. With a `row_linkage`, the rows
#'   of each group keep its order and no dendrogram is drawn. `NULL` (the
#'   default) does not split.
#' @param split_gap The gap between two groups of a split, in px: a single
#'   number of 0 or more. The gaps take at most a quarter of the heatmap's
#'   height or width.
#' @param row_annotations,col_annotations Annotation variables of the rows
#'   or the columns, as a data frame with one row per row (or column) of
#'   `mat`, each column a variable. Row names, when the data frame has them
#'   and `mat` has names on that axis, are matched to those names;
#'   otherwise the rows are taken in order. Each variable is drawn as a
#'   strip of coloured cells: row strips right of the heatmap, named under
#'   it, and column strips above it, named on the right. Text, a factor or
#'   true and false values take the theme's categorical palette, in the
#'   order of the factor levels or of the sorted values; numbers take a
#'   light to dark purple ramp. A missing value is grey. Each variable gets
#'   an entry in the legend, under the colour bar, and the tooltip gives its
#'   value.
#' @param annotation_colors Colours of the annotation variables: a named
#'   list with an entry per variable, by the variable's name. For
#'   categories, a vector of colours named by level, every level needing
#'   one, or unnamed colours in level order. For numbers, two or more
#'   colours, from the low end of the ramp to the high end. R colour names
#'   such as `"grey50"` are converted.
#' @param legend_position Where the legend goes: the colour bar, the groups
#'   of each split and an entry per annotation. `"right"`, the default, in
#'   columns right of the heatmap, at most 45% of the width; `"top"` or
#'   `"bottom"`, in rows above or below the plot, at most 30% of the height,
#'   which gives the heatmap the full width; or `"none"`. A long list of
#'   levels ends with a "+N more" line, and when even that leaves no room,
#'   the groups go first.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @example man-roxygen/ex-bulk.R
#' @examples
#'
#' set.seed(1)
#' bulk <- generate_bulk()
#' clustermap(bulk$expr,
#'   colormap = "rdbu", z_score = TRUE,
#'   title = "Genes and samples clustered by expression",
#'   subtitle = "generated data, 200 genes in 16 samples (4 donors, 4 times)"
#' )
#'
#' # Cut the rows into four groups, and draw the module of each gene and the
#' # donor, time and library size (reads, in millions) of each sample.
#' clustermap(bulk$expr,
#'   colormap = "rdbu", z_score = TRUE, row_split = 4,
#'   row_annotations = bulk$genes,
#'   col_annotations = bulk$samples,
#'   annotation_colors = list(
#'     time = c("0h" = "#C6DBEF", "2h" = "#6BAED6", "8h" = "#2171B5",
#'              "24h" = "#08306B")
#'   ),
#'   title = "Gene clusters and the modules they come from",
#'   subtitle = "generated data, 200 genes in 16 samples (4 donors, 4 times)"
#' )
#' @export
clustermap <- function(mat,
                       metric = c("euclidean", "correlation"),
                       linkage = c("average", "complete", "ward"),
                       colormap = NULL,
                       vmin = NULL,
                       vmax = NULL,
                       center = NULL,
                       z_score = FALSE,
                       cluster_rows = TRUE,
                       cluster_cols = TRUE,
                       show_row_dendrogram = TRUE,
                       show_col_dendrogram = TRUE,
                       show_labels = TRUE,
                       legend_title = "value",
                       row_linkage = NULL,
                       col_linkage = NULL,
                       theme = NULL,
                       width = NULL,
                       height = NULL,
                       element_id = NULL,
                       row_split = NULL,
                       col_split = NULL,
                       split_gap = 4,
                       row_annotations = NULL,
                       col_annotations = NULL,
                       annotation_colors = NULL,
                       legend_position = "right",
                       title = NULL,
                       subtitle = NULL,
                       caption = NULL) {
  if (!is.matrix(mat)) {
    mat <- tryCatch(as.matrix(mat), error = function(e) {
      stop("`mat` must be a matrix (or coercible to one).", call. = FALSE)
    })
  }
  if (!is.numeric(mat)) {
    stop("`mat` must be a numeric matrix.", call. = FALSE)
  }
  metric <- match.arg(metric)
  linkage <- match.arg(linkage)
  if (linkage == "ward" && metric != "euclidean") {
    warning(
      "Ward linkage assumes euclidean distances; with `metric = \"",
      metric, "\"` its merge heights have no clear meaning.",
      call. = FALSE
    )
  }
  if (!is.null(colormap)) {
    colormap <- match.arg(colormap, c("viridis", "rdbu", "ltc", "ltcdiv"))
  }
  for (name in c("vmin", "vmax", "center")) {
    x <- get(name)
    if (!is.null(x) &&
      (!is.numeric(x) || length(x) != 1L || !is.finite(x))) {
      stop(sprintf("`%s` has to be a single finite number.", name),
        call. = FALSE
      )
    }
  }
  if (!is.null(vmin) && !is.null(vmax) && vmax <= vmin) {
    stop("`vmax` has to be greater than `vmin`.", call. = FALSE)
  }

  nr <- nrow(mat)
  nc <- ncol(mat)
  bv_require_nonempty(nr * nc, "mat")

  # Row-major flatten: t() then as.vector() walks columns of the transpose,
  # i.e. row 1 (all cols), row 2, ... which is the layout the JS core expects.
  values <- bv_require_numeric(as.vector(t(mat)), "mat")
  bv_check_finite(values, "mat")

  if (inherits(row_linkage, "hclust")) {
    row_linkage <- hclust_linkage(row_linkage, rownames(mat), "row_linkage")
  }
  if (inherits(col_linkage, "hclust")) {
    col_linkage <- hclust_linkage(col_linkage, colnames(mat), "col_linkage")
  }
  if (!is.null(row_linkage)) bv_check_linkage(row_linkage, nr, "row_linkage")
  if (!is.null(col_linkage)) bv_check_linkage(col_linkage, nc, "col_linkage")
  if (!is.numeric(split_gap) || length(split_gap) != 1L ||
    !is.finite(split_gap) || split_gap < 0) {
    stop("`split_gap` has to be a single number of 0 or more.", call. = FALSE)
  }
  row_split <- clustermap_split(
    row_split, nr, rownames(mat), "row", "row_split", cluster_rows,
    row_linkage
  )
  col_split <- clustermap_split(
    col_split, nc, colnames(mat), "column", "col_split", cluster_cols,
    col_linkage
  )
  # Clustering runs in the browser, where it holds the page; past
  # clustermap_max_leaves an axis keeps its order. A split by labels
  # clusters each group alone, within about the time of that many leaves.
  max_leaves <- clustermap_max_leaves
  for (axis in list(
    list("rows", nr, cluster_rows, row_linkage, "row_linkage", row_split),
    list("columns", nc, cluster_cols, col_linkage, "col_linkage", col_split)
  )) {
    if (!isTRUE(axis[[3]]) || !is.null(axis[[4]])) next
    if (is.list(axis[[6]])) {
      left <- clustermap_unclustered(axis[[6]]$values)
      if (left > 0) {
        warning(sprintf(paste0(
          "The split has %d %s in groups that keep their order: the ",
          "browser clusters the groups smallest first, while together they ",
          "take about as long as %d %s clustered at once, and none of ",
          "more than %d."
        ), as.integer(left), axis[[1]], max_leaves, axis[[1]], max_leaves),
        call. = FALSE)
      }
    } else if (axis[[2]] > max_leaves) {
      warning(sprintf(paste0(
        "`mat` has %d %s, more than the %d that are clustered in the ",
        "browser, so the %s keep their order. To order them, pass ",
        "`stats::hclust()` of them as `%s`."
      ), axis[[2]], axis[[1]], max_leaves, axis[[1]], axis[[5]]),
      call. = FALSE)
    }
  }
  if (!is.null(annotation_colors) &&
    (!is.list(annotation_colors) || is.data.frame(annotation_colors) ||
      length(annotation_colors) > 0L && (is.null(names(annotation_colors)) ||
        any(names(annotation_colors) == "")))) {
    stop(
      "`annotation_colors` has to be a list of colours named by annotation.",
      call. = FALSE
    )
  }
  row_annotations <- clustermap_annotations(
    row_annotations, nr, rownames(mat), "row", "row_annotations",
    annotation_colors
  )
  col_annotations <- clustermap_annotations(
    col_annotations, nc, colnames(mat), "column", "col_annotations",
    annotation_colors
  )
  unknown <- setdiff(
    names(annotation_colors),
    c(
      vapply(row_annotations, `[[`, "", "name"),
      vapply(col_annotations, `[[`, "", "name")
    )
  )
  if (length(unknown) > 0L) {
    stop(sprintf(
      "`annotation_colors` names no annotation: %s",
      paste(utils::head(unknown, 5), collapse = ", ")
    ), call. = FALSE)
  }

  meta <- list(nrows = nr, ncols = nc)
  rn <- rownames(mat)
  cn <- colnames(mat)
  if (!is.null(rn)) meta$rowLabels <- as.character(rn)
  if (!is.null(cn)) meta$colLabels <- as.character(cn)
  if (!is.null(row_linkage)) meta$rowLinkage <- row_linkage
  if (!is.null(col_linkage)) meta$colLinkage <- col_linkage

  options <- list(
    metric = metric,
    linkage = linkage,
    zScore = z_score,
    clusterRows = cluster_rows,
    clusterCols = cluster_cols,
    showRowDendrogram = show_row_dendrogram,
    showColDendrogram = show_col_dendrogram,
    showLabels = show_labels,
    legendTitle = legend_title
  )
  if (!is.null(vmin)) options$vmin <- as.numeric(vmin)
  if (!is.null(vmax)) options$vmax <- as.numeric(vmax)
  if (!is.null(center)) options$center <- as.numeric(center)
  if (!is.null(row_split)) options$rowSplit <- row_split
  if (!is.null(col_split)) options$colSplit <- col_split
  options$splitGap <- as.numeric(split_gap)
  if (length(row_annotations)) options$rowAnnotations <- row_annotations
  if (length(col_annotations)) options$colAnnotations <- col_annotations
  # A NULL colormap drops the key, and the browser then draws "rdbu" for
  # z-scores and "viridis" otherwise.
  options$colormap <- colormap
  if (!is.null(theme)) options$theme <- theme
  options$legendPosition <- bv_legend_position(legend_position)

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "clustermap", list(values = values),
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = c("rowLabels", "colLabels")
  )
}

#' The most rows or columns the browser clusters on one axis
#'
#' `MAX_CLUSTER_N` in `clustermap-cluster.ts`.
#' @noRd
clustermap_max_leaves <- 3000L

#' A split of one axis as the browser reads it
#'
#' A single whole number is a number of groups to cut the dendrogram into;
#' any other vector gives a group label per row or column. Labels go to the
#' browser with the group order.
#'
#' @param split The `row_split` or `col_split` argument.
#' @param n The number of rows (or columns) of `mat`.
#' @param names The row (or column) names of `mat`, or `NULL`.
#' @param axis `"row"` or `"column"`, for the error.
#' @param arg The argument name, for the error.
#' @param cluster Whether the axis is clustered.
#' @param linkage The precomputed linkage of the axis, or `NULL`.
#' @return `NULL`, a whole number, or a list with `values` and `levels`.
#' @noRd
clustermap_split <- function(split, n, names, axis, arg, cluster, linkage) {
  if (is.null(split)) return(NULL)
  if (is.numeric(split) && length(split) == 1L && !is.factor(split)) {
    if (!is.finite(split) || split != round(split) || split < 1) {
      stop(sprintf(
        "`%s` has to be a whole number of groups, 1 or more, or one label per %s.",
        arg, axis
      ), call. = FALSE)
    }
    if (split > n) {
      stop(sprintf(
        "`%s` asks for %d groups, but `mat` has %d %ss.",
        arg, as.integer(split), n, axis
      ), call. = FALSE)
    }
    tree <- if (is.null(linkage)) {
      isTRUE(cluster) && n <= clustermap_max_leaves
    } else {
      is.list(linkage) && length(linkage$merges) > 0L
    }
    if (split > 1 && !tree) {
      stop(sprintf(paste0(
        "`%s` as a number cuts the %s dendrogram, and there is none: ",
        "cluster the %ss (at most %d), or pass a linkage with merges."
      ), arg, axis, axis, clustermap_max_leaves), call. = FALSE)
    }
    return(as.integer(split))
  }
  if (!is.atomic(split) || is.null(split) || !is.null(dim(split))) {
    stop(sprintf(
      "`%s` has to be a number of groups or a vector of one label per %s.",
      arg, axis
    ), call. = FALSE)
  }
  if (!is.null(names(split)) && !is.null(names)) {
    missing <- setdiff(names, names(split))
    if (length(missing) > 0L) {
      stop(sprintf(
        "`%s` has no label for %s(s): %s", arg, axis,
        paste(utils::head(missing, 5), collapse = ", ")
      ), call. = FALSE)
    }
    split <- split[match(names, names(split))]
  }
  if (length(split) != n) {
    stop(sprintf(
      "`%s` has %d labels; `mat` has %d %ss.", arg, length(split), n, axis
    ), call. = FALSE)
  }
  levs <- if (is.factor(split)) {
    levels(split)
  } else if (is.numeric(split)) {
    as.character(sort(unique(split[!is.na(split)])))
  } else {
    bv_sort_text(as.character(split[!is.na(split)]))
  }
  # I() keeps one label, or one level, from unboxing to a JSON scalar.
  list(values = I(as.character(unname(split))), levels = I(levs))
}

#' Rows (or columns) of a split by labels that keep their order
#'
#' The browser clusters the groups of 2 to `max` members smallest first,
#' while the sum of their sizes squared stays within 1.25 times `max`
#' squared (`clusteredGroups()` in `clustermap-groups.ts`), so the groups
#' hold the page about as long as one axis of `max` leaves at most. The
#' other groups keep their order.
#'
#' @param values The label of each row (or column); `NA` is a group too.
#' @param max The most leaves the browser clusters on an axis.
#' @return How many rows (or columns) are in groups of two or more that
#'   keep their order.
#' @noRd
clustermap_unclustered <- function(values, max = clustermap_max_leaves) {
  sizes <- as.vector(table(values, useNA = "ifany"))
  sizes <- sizes[sizes >= 2L]
  fits <- sort(sizes[sizes <= max])
  # A prefix of the sorted sizes fits, as cumsum only grows.
  n_fit <- sum(cumsum(as.numeric(fits)^2) <= 1.25 * as.numeric(max)^2)
  sum(sizes) - sum(fits[seq_len(n_fit)])
}

#' Annotation variables of one axis as the browser reads them
#'
#' @param ann The `row_annotations` or `col_annotations` argument.
#' @param n The number of rows (or columns) of `mat`.
#' @param names The row (or column) names of `mat`, or `NULL`.
#' @param axis `"row"` or `"column"`, for the error.
#' @param arg The argument name, for the error.
#' @param colors The `annotation_colors` argument.
#' @return A list with an entry per variable: `name`, `values`, and
#'   `levels` for categories and `colors` when given.
#' @noRd
clustermap_annotations <- function(ann, n, names, axis, arg, colors) {
  if (is.null(ann)) return(list())
  if (!is.data.frame(ann)) {
    stop(sprintf(
      "`%s` has to be a data frame with one row per %s of `mat`.", arg, axis
    ), call. = FALSE)
  }
  if (.row_names_info(ann) > 0L && !is.null(names)) {
    missing <- setdiff(names, rownames(ann))
    if (length(missing) > 0L) {
      stop(sprintf(
        "`%s` has no row for %s(s): %s", arg, axis,
        paste(utils::head(missing, 5), collapse = ", ")
      ), call. = FALSE)
    }
    ann <- ann[match(names, rownames(ann)), , drop = FALSE]
  } else if (nrow(ann) != n) {
    stop(sprintf(
      "`%s` has %d rows; `mat` has %d %ss.", arg, nrow(ann), n, axis
    ), call. = FALSE)
  }
  lapply(names(ann), function(nm) {
    v <- ann[[nm]]
    given <- colors[[nm]]
    if (is.numeric(v) && !is.factor(v)) {
      v <- as.numeric(v)
      v[!is.finite(v)] <- NA
      out <- list(name = nm, values = I(v))
      if (!is.null(given)) {
        if (length(given) < 2L) {
          stop(sprintf(paste0(
            "`annotation_colors` for '%s' has to give two or more colours, ",
            "from low to high, as '%s' holds numbers."
          ), nm, nm), call. = FALSE)
        }
        out$colors <- I(bv_colour(as.character(unlist(given))))
      }
      return(out)
    }
    if (!is.factor(v) && !is.character(v) && !is.logical(v)) {
      stop(sprintf(
        "`%s` column '%s' has to hold numbers, text, a factor or true and false values.",
        arg, nm
      ), call. = FALSE)
    }
    levs <- if (is.factor(v)) {
      levels(v)
    } else {
      bv_sort_text(as.character(v[!is.na(v)]))
    }
    out <- list(
      name = nm,
      values = I(as.character(v)),
      levels = I(levs)
    )
    if (!is.null(given)) {
      out$colors <- I(bv_colour(bv_level_colors(
        given, levs, sprintf("`annotation_colors` for '%s'", nm)
      )))
    }
    out
  })
}

#' A leaf order and dendrogram from an `hclust` object
#'
#' `hclust` counts leaves from 1 and writes a leaf as a negative number and an
#' earlier merge as a positive one. The browser counts leaves from 0 and
#' numbers merge `k` (from 0) as node `n + k`.
#'
#' @param h An `hclust` object.
#' @param names Row or column names of the matrix on that axis, or `NULL`.
#' @param name Argument name, for the error.
#' @noRd
hclust_linkage <- function(h, names, name) {
  n <- length(h$order)
  if (!is.null(names) && !is.null(h$labels) &&
    !identical(as.character(h$labels), as.character(names))) {
    stop(sprintf(paste0(
      "`%s` has to cluster the matrix on that axis, in its order: its ",
      "labels differ from the names of `mat`."
    ), name), call. = FALSE)
  }
  node <- function(e) if (e < 0) -e - 1 else n + e - 1
  merges <- lapply(seq_len(nrow(h$merge)), function(k) {
    list(
      left = as.integer(node(h$merge[k, 1])),
      right = as.integer(node(h$merge[k, 2])),
      height = as.numeric(h$height[k])
    )
  })
  list(order = as.integer(h$order - 1L), merges = merges)
}

#' Shiny bindings for clustermap
#'
#' Output and render functions that put a [clustermap()] widget in a Shiny app
#' or an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [clustermap()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `clustermapOutput()` returns a Shiny output UI element;
#'   `renderClustermap()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(clustermapOutput("cm"))
#'   server <- function(input, output) {
#'     output$cm <- renderClustermap({
#'       clustermap(matrix(rnorm(200), 20, 10))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name clustermap-shiny
#' @export
clustermapOutput <- function(output_id, width = "100%", height = "560px") {
  htmlwidgets::shinyWidgetOutput(output_id, "clustermap", width, height,
    package = "plotomics"
  )
}

#' @rdname clustermap-shiny
#' @export
renderClustermap <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, clustermapOutput, env, quoted = TRUE)
}
