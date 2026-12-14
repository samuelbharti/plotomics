#' Oncoplot (OncoPrint)
#'
#' `oncoplot()` draws the alteration landscape of a cohort as a gene x sample
#' grid of categorical alteration classes. A per-sample burden barplot sits
#' above the grid, a per-gene frequency barplot to its right, and optional
#' clinical annotation strips below it. The grid is drawn on a canvas, so
#' cohort-scale matrices (hundreds of genes by thousands of samples) stay
#' interactive. Labels and the legend are a vector overlay.
#'
#' The component draws rows and columns in the order it is given, and uses the
#' burden and frequency values as supplied. The caller decides how to order an
#' oncoplot (memo sort, burden sort, sort by a clinical variable). An order
#' worked out again in the browser could let two renderings of the same data
#' disagree. [oncoplot_memo_sort()] gives the conventional order.
#'
#' @param alterations A data frame of altered pairs with columns `gene`,
#'   `sample` and `class`. Unaltered pairs are not in it, and the full grid is
#'   rebuilt from `genes` and `samples`. A row with a missing gene or sample is
#'   left out before anything is counted, so it adds no sample column, gene row
#'   or class.
#' @param genes Character vector of genes, top row first. Defaults to the genes
#'   present in `alterations`, the gene altered in the most samples first.
#'   With `samples` given, only those samples count.
#' @param samples Character vector of samples, left column first. Defaults to
#'   the memo-sorted order of the samples present in `alterations`. The
#'   frequency bars divide by the number of samples shown, so pass `samples`
#'   to count unaltered samples of the cohort too.
#' @param classes Character vector of alteration classes, which fixes both the
#'   legend order and the colour assignment. Defaults to the classes present,
#'   most frequent first, with equal counts by name in code point order, as in
#'   Python. A missing class (`NA`) stops with an error, unless `classes` holds
#'   `NA` too: then it is a class of its own, sent as null. A gene and sample
#'   with two or more different classes is drawn as `"Multi-hit"`, in dark grey,
#'   which is added to the classes when it occurs.
#' @param class_colors Character vector of hex colours, one per entry of
#'   `classes`. Colours named by class go to the class of that name, whatever
#'   their order, and every class needs one but `"Multi-hit"`, which keeps
#'   its dark grey unless named. Unnamed colours go to the classes in order.
#'   `NULL` gives each common class a fixed colour, so a class keeps
#'   its colour from plot to plot. The common classes are those of MAF files
#'   (`Missense_Mutation`, `Nonsense_Mutation`, `Frame_Shift_Del`,
#'   `Frame_Shift_Ins`, `Splice_Site`, `In_Frame_Del`, `In_Frame_Ins`,
#'   `Nonstop_Mutation`, `Translation_Start_Site`), the copy-number classes
#'   (`Amplification`, `Gain`, `Deep_Deletion`, `Shallow_Deletion`), `Fusion`
#'   and `Multi-hit`, with their usual other names, such as `Truncating` or
#'   `Amp`. A name matches in any case, and spaces, underscores and hyphens
#'   count as the same. Other classes take colours that no common class uses.
#' @param burden Numeric vector, one value per sample, for the top barplot.
#'   Defaults to the number of altered genes per sample.
#' @param annotations Optional list of clinical strips. Each element is a list
#'   with `name` (character scalar), `values` and an optional `colors`.
#'   `values` is a vector named by sample id, matched to the columns by name.
#'   An unnamed vector is read in the order of `samples`, so it needs
#'   `samples` to be given. The levels of a strip, in legend order, are the
#'   levels of a factor, unused ones included, the distinct numbers in
#'   increasing order for numeric values, so 10 comes after 2, and otherwise
#'   the distinct values in code point order, as in Python. Named `colors` go to the level
#'   of the same name, whatever their order, and every level needs one.
#'   Unnamed `colors` go to the levels in that order.
#' @param show_burden,show_frequency,show_annotations,show_legend Toggle the
#'   surrounding panels.
#' @param empty_color Fill for a gene x sample cell with no alteration.
#' @param burden_color,frequency_color Hex fills for the per-sample burden bars
#'   above the grid and the per-gene frequency bars to its right.
#' @param x_label,burden_label Axis titles for the sample axis and the burden
#'   barplot.
#' @param cell_gap_x,cell_gap_y Gap between cells as a fraction of cell size.
#'   Set both to `0` for a solid block once a cohort is wide enough that the
#'   gaps take more pixels than the cells.
#' @param max_cell_width,max_cell_height Largest width and height of a cell,
#'   in px. Without a cap, a few samples or genes would stretch each cell into
#'   a large block. The grid then ends short of the widget, and the frequency
#'   bars, the strips, the sample count and the legend follow it. `NULL` or
#'   `Inf` turns a cap off.
#' @param show_sample_labels Write each sample's name under its column,
#'   below the annotation strips. The names are drawn only when the cells are
#'   wide enough: every name when a cell is as wide as the text is tall and
#'   2 px, every second, third or fourth name when the cells are a little
#'   narrower, and none past that. Off by default.
#' @param legend_position Where the legend of the classes and the annotation
#'   strips goes: `"bottom"`, the default, in rows under the plot; `"top"`, in
#'   rows above the burden bars; `"right"`, in a column right of the frequency
#'   bars; or `"none"`. Hovering a class in the legend fades the cells of the
#'   other classes. A click on a class, in the legend or on a cell, keeps it
#'   picked out until a second click on it or a click on empty space.
#' @param theme Optional named list of theme overrides, merged over the
#'   component defaults in the browser.
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   Its `categorical` entry is an ordered palette: the colours go to the
#'   alteration classes in order, in place of the fixed colours of the common
#'   classes, and names on the colours are not matched to them.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' alt <- data.frame(
#'   gene = c("TP53", "TP53", "PIK3CA", "PIK3CA", "GATA3"),
#'   sample = c("S1", "S2", "S2", "S3", "S1"),
#'   class = c("Missense", "Truncating", "Missense", "Amplification", "Missense")
#' )
#' oncoplot(alt)
#' @export
oncoplot <- function(alterations,
                     genes = NULL,
                     samples = NULL,
                     classes = NULL,
                     class_colors = NULL,
                     burden = NULL,
                     annotations = NULL,
                     show_burden = TRUE,
                     show_frequency = TRUE,
                     show_annotations = TRUE,
                     show_legend = TRUE,
                     empty_color = "#EFE9DC",
                     burden_color = "#0E7175",
                     frequency_color = "#ED773C",
                     x_label = "samples",
                     burden_label = "alterations",
                     cell_gap_x = 0.12,
                     cell_gap_y = 0.16,
                     theme = NULL,
                     width = NULL,
                     height = NULL,
                     element_id = NULL,
                     max_cell_width = 48,
                     max_cell_height = 32,
                     show_sample_labels = FALSE,
                     legend_position = "bottom",
                     title = NULL,
                     subtitle = NULL,
                     caption = NULL) {
  if (!is.data.frame(alterations)) {
    stop("`alterations` must be a data frame.", call. = FALSE)
  }
  bv_check_cell_cap(max_cell_width, "max_cell_width")
  bv_check_cell_cap(max_cell_height, "max_cell_height")
  show_sample_labels <- bv_require_flag(show_sample_labels, "show_sample_labels")
  legend_positions <- c("top", "bottom", "right", "none")
  if (!is.character(legend_position) || length(legend_position) != 1L ||
    !(legend_position %in% legend_positions)) {
    stop(
      "`legend_position` has to be one of \"top\", \"bottom\", \"right\" ",
      "or \"none\".",
      call. = FALSE
    )
  }
  need <- c("gene", "sample", "class")
  if (!all(need %in% names(alterations))) {
    stop("`alterations` must contain columns `gene`, `sample` and `class`.",
      call. = FALSE
    )
  }
  bv_require_nonempty(nrow(alterations), "alterations")

  alt_gene <- as.character(alterations$gene)
  alt_sample <- as.character(alterations$sample)
  alt_class <- as.character(alterations$class)
  # A row with no gene or no sample names no cell. It is left out before
  # anything is counted, so it adds no column, row, class or Multi-hit.
  named <- !is.na(alt_gene) & !is.na(alt_sample)
  alt_gene <- alt_gene[named]
  alt_sample <- alt_sample[named]
  alt_class <- alt_class[named]
  bv_require_nonempty(length(alt_gene), "alterations")

  if (is.null(classes)) {
    classes <- bv_by_frequency(alt_class)
  }
  classes <- as.character(classes)
  unknown <- setdiff(unique(alt_class), classes)
  if (length(unknown) > 0L) {
    stop(sprintf(
      "class(es) not present in `classes`: %s",
      paste(unknown, collapse = ", ")
    ), call. = FALSE)
  }
  named_colors <- !is.null(class_colors) && !is.null(names(class_colors))
  if (!is.null(class_colors) && !named_colors &&
    length(class_colors) != length(classes)) {
    stop("`class_colors` must have one entry per class.", call. = FALSE)
  }

  # A gene and sample with two or more different classes is one cell, drawn
  # as "Multi-hit"; otherwise the last row would win without a word.
  pair <- paste(alt_gene, alt_sample, sep = "\r")
  n_class <- tapply(alt_class, pair, function(x) length(unique(x)))
  multi <- names(n_class)[n_class > 1L]
  if (length(multi) > 0L) {
    if (!MULTI_HIT %in% classes) {
      classes <- c(classes, MULTI_HIT)
      if (!is.null(class_colors) && !named_colors) {
        class_colors <- c(class_colors, MULTI_HIT_COLOR)
      }
    }
    alt_class[pair %in% multi] <- MULTI_HIT
  }

  samples_given <- !is.null(samples)
  ord <- oncoplot_memo_sort(
    data.frame(gene = alt_gene, sample = alt_sample, stringsAsFactors = FALSE),
    genes = genes, samples = samples
  )
  genes <- ord$genes
  # Given samples keep their order here, as in Python's Oncoplot.
  samples <- if (samples_given) as.character(samples) else ord$samples
  nrows <- length(genes)
  ncols <- length(samples)
  bv_require_nonempty(nrows * ncols, "alterations")

  # Row-major integer codes: 0 is unaltered, k is classes[k].
  codes <- integer(nrows * ncols)
  gi <- match(alt_gene, genes)
  si <- match(alt_sample, samples)
  ci <- match(alt_class, classes)
  keep <- !is.na(gi) & !is.na(si) & !is.na(ci)
  codes[(gi[keep] - 1L) * ncols + si[keep]] <- ci[keep]

  mat <- matrix(codes, nrow = nrows, ncol = ncols, byrow = TRUE)
  freq <- round(100 * rowSums(mat > 0L) / ncols, 1)
  if (is.null(burden)) {
    burden <- colSums(mat > 0L)
  } else {
    burden <- bv_require_numeric(burden, "burden")
    if (length(burden) != ncols) {
      stop("`burden` must have one value per sample.", call. = FALSE)
    }
    bv_check_finite(burden, "burden")
  }

  columns <- list(
    codes = codes,
    tmb = as.numeric(burden),
    freq = as.numeric(freq)
  )

  meta <- list(
    nrows = nrows,
    ncols = ncols,
    genes = genes,
    samples = samples,
    classes = classes
  )
  if (named_colors) {
    # Named colours go to the class of that name, as in Python. Multi-hit,
    # which the plot adds, keeps its grey unless a colour names it.
    if (MULTI_HIT %in% classes && !MULTI_HIT %in% names(class_colors)) {
      class_colors <- c(
        as.list(class_colors), stats::setNames(list(MULTI_HIT_COLOR), MULTI_HIT)
      )
    }
    class_colors <- bv_level_colors(
      class_colors, classes, "`class_colors`", "class(es)"
    )
  }
  if (!is.null(class_colors)) {
    meta$classColors <- bv_colour(as.character(class_colors))
  }
  if (!is.null(annotations)) {
    meta$annotations <- lapply(annotations, function(a) {
      if (is.null(a$name) || is.null(a$values)) {
        stop("each annotation needs `name` and `values`.", call. = FALSE)
      }
      values <- a$values
      if (!is.null(names(values))) {
        # Named by sample: match to the columns, whatever order they are in.
        dup <- unique(names(values)[duplicated(names(values))])
        if (length(dup) > 0L) {
          stop(sprintf(
            "annotation '%s' has more than one value for sample(s): %s",
            a$name, paste(utils::head(dup, 5), collapse = ", ")
          ), call. = FALSE)
        }
        missing <- setdiff(samples, names(values))
        if (length(missing) > 0L) {
          stop(sprintf(
            "annotation '%s' has no value for sample(s): %s", a$name,
            paste(utils::head(missing, 5), collapse = ", ")
          ), call. = FALSE)
        }
        values <- values[samples]
      } else if (!samples_given) {
        stop(sprintf(paste0(
          "annotation '%s' needs sample names: give `values` names, or pass ",
          "`samples` so unnamed values can be read in that order."
        ), a$name), call. = FALSE)
      }
      if (length(values) != ncols) {
        stop(sprintf(
          "annotation '%s' must have one value per sample.", a$name
        ), call. = FALSE)
      }
      # A factor states the level order, as a pandas Categorical does in
      # Python. Other values take code point order, as Python sorts them.
      levs <- if (is.factor(values)) {
        levels(values)
      } else if (is.numeric(values)) {
        # Numbers sort as numbers, so 10 comes after 2, as in Python.
        as.character(sort(unique(unname(values))))
      } else {
        bv_sort_text(as.character(values))
      }
      f <- factor(as.character(unname(values)), levels = levs)
      out <- list(
        name = as.character(a$name)[1],
        # I() keeps a single level, or a single sample, from unboxing to a
        # JSON scalar.
        levels = I(levels(f)),
        codes = I(ifelse(is.na(f), -1L, as.integer(f) - 1L))
      )
      if (!is.null(a$colors)) {
        cols <- bv_level_colors(
          a$colors, levels(f), sprintf("annotation '%s'", out$name)
        )
        out$colors <- I(bv_colour(cols))
      }
      out
    })
  }

  options <- list(
    showBurden = show_burden,
    showFrequency = show_frequency,
    showAnnotations = show_annotations,
    showLegend = show_legend,
    emptyColor = bv_colour(empty_color),
    burdenColor = bv_colour(burden_color),
    frequencyColor = bv_colour(frequency_color),
    xLabel = x_label,
    burdenLabel = burden_label,
    cellGapX = cell_gap_x,
    cellGapY = cell_gap_y,
    # Plain numbers: a named vector would reach the browser as an object.
    # NULL, and Inf, reach it as null: no cap.
    maxCellWidth = bv_cell_cap(max_cell_width),
    maxCellHeight = bv_cell_cap(max_cell_height),
    showSampleLabels = show_sample_labels,
    legendPosition = legend_position
  )
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "oncoplot", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id,
    array_meta = c("genes", "samples", "classes", "classColors")
  )
}

#' Conventional oncoplot row and column ordering
#'
#' Genes are ordered by descending alteration frequency. Samples are then
#' ordered so that the carriers of the most frequently altered gene come first,
#' with ties broken by the next gene down. This is the "memo sort" that
#' cBioPortal popularised, and it shows mutual exclusivity between drivers as a
#' staircase.
#'
#' The function is exported on its own so that a caller can compute the order
#' once and reuse it for both an interactive [oncoplot()] and a static
#' rendering. Two implementations then cannot break ties differently. Remaining
#' ties go by name in code point order, whatever the locale, which is the order
#' Python's `memo_sort()` uses.
#'
#' @param alterations A data frame with columns `gene`, `sample` and `class`.
#' @param genes Optional character vector to use instead of the derived gene
#'   order. The derived order counts only the samples in `samples` when it is
#'   given.
#' @param samples Optional character vector of the samples to order, such as
#'   every sample of a cohort. They are memo-sorted as the samples present
#'   in `alterations` are, so a sample with no alteration in `genes` comes
#'   last, by name, as Python's `memo_sort()` orders them. Without it, the
#'   samples are those present in `alterations`.
#' @return A list with `genes` and `samples` character vectors.
#' @examples
#' alt <- data.frame(
#'   gene   = c("TP53", "TP53", "KRAS", "KRAS", "EGFR"),
#'   sample = c("S1",   "S2",   "S2",   "S3",   "S1"),
#'   class  = "missense"
#' )
#' oncoplot_memo_sort(alt)
#' @export
oncoplot_memo_sort <- function(alterations, genes = NULL, samples = NULL) {
  g <- as.character(alterations$gene)
  s <- as.character(alterations$sample)
  # A row with no gene or no sample counts for neither, as in oncoplot().
  named <- !is.na(g) & !is.na(s)
  g <- g[named]
  s <- s[named]

  if (is.null(genes)) {
    # Rank genes by the number of samples they are altered in, not by rows:
    # three mutations in one sample count once. Only the samples shown
    # count; a gene altered only in samples left out comes last, by name.
    pairs <- unique(data.frame(g = g, s = s, stringsAsFactors = FALSE))
    shown <- if (is.null(samples)) {
      pairs
    } else {
      pairs[pairs$s %in% as.character(samples), , drop = FALSE]
    }
    genes <- bv_by_frequency(shown$g)
    genes <- c(genes, bv_sort_text(setdiff(pairs$g, genes)))
  } else {
    genes <- as.character(genes)
  }
  # Given samples are sorted too, so that the samples of the cohort with no
  # alteration in `genes` come last. Sorting by name first makes it the tie
  # order of the stable sort below.
  samples <- if (is.null(samples)) {
    bv_sort_text(s)
  } else {
    sort(as.character(samples), method = "radix")
  }
  ids <- unique(samples)
  hit <- matrix(FALSE, nrow = length(genes), ncol = length(ids))
  gi <- match(g, genes)
  si <- match(s, ids)
  ok <- !is.na(gi) & !is.na(si)
  hit[cbind(gi[ok], si[ok])] <- TRUE
  # order() with one key per gene row, top gene first, so the top row
  # dominates and later rows only break ties.
  col <- match(samples, ids)
  keys <- lapply(seq_len(nrow(hit)), function(i) -as.integer(hit[i, col]))
  if (length(keys) > 0L) {
    samples <- samples[do.call(order, c(keys, list(method = "radix")))]
  }
  list(genes = genes, samples = samples)
}

#' Shiny bindings for oncoplot
#'
#' Output and render functions that put an [oncoplot()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates an [oncoplot()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `oncoplotOutput()` returns a Shiny output UI element;
#'   `renderOncoplot()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(oncoplotOutput("onco"))
#'   server <- function(input, output) {
#'     output$onco <- renderOncoplot({
#'       oncoplot(data.frame(
#'         gene = c("TP53", "KRAS"), sample = c("S1", "S2"),
#'         class = "missense"
#'       ))
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name oncoplot-shiny
#' @export
oncoplotOutput <- function(output_id, width = "100%", height = "560px") {
  htmlwidgets::shinyWidgetOutput(output_id, "oncoplot", width, height,
    package = "plotomics"
  )
}

#' @rdname oncoplot-shiny
#' @export
renderOncoplot <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, oncoplotOutput, env, quoted = TRUE)
}

# The class for a gene and sample altered in two or more different ways.
MULTI_HIT <- "Multi-hit"
MULTI_HIT_COLOR <- "#3A3A3A"

#' Stop unless a cell size cap is `NULL` or one positive number
#'
#' `Inf` counts as a positive number: it turns the cap off, as `NULL` does.
#'
#' @param x The cap.
#' @param name The argument name, for the error.
#' @noRd
bv_check_cell_cap <- function(x, name) {
  if (!is.null(x) &&
    (!is.numeric(x) || length(x) != 1L || is.na(x) || x <= 0)) {
    stop(sprintf("`%s` has to be a single positive number.", name),
      call. = FALSE
    )
  }
}

#' A cell size cap as the browser reads it: a plain number, or NULL
#'
#' @param x A cap that passed `bv_check_cell_cap()`.
#' @noRd
bv_cell_cap <- function(x) {
  if (is.null(x)) NULL else as.numeric(x)
}
