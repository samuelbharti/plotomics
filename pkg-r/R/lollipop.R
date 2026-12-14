#' Protein domain lollipop
#'
#' `lollipop()` draws the variants along a protein over its domain architecture.
#' A backbone spans the sequence with domain rectangles on it, each mutation
#' stem has a head whose area is proportional to recurrence, and an optional
#' post-translational modification track runs below. The figure is there to show
#' how hotspots inside a functional domain differ from truncating variants
#' scattered across one. Variants at one residue stack on one stem, most
#' recurrent at the bottom, so the top of a stem is the residue's total.
#'
#' Stems and domains are drawn on a canvas, so a protein with thousands of
#' variants stays responsive. Labels, axis and legend are a vector overlay.
#'
#' A head large enough to hold its count shows it, in a colour that reads on
#' the head. The heads and stems of rare variants are smaller and lighter, so
#' a dense run of one-off variants reads as a quiet band along the baseline.
#' No two heads overlap: a head that would lie over another moves sideways
#' off its stem, at the height of its count, joined to the stem by a thin
#' line, and every head stays clear of the domains. The variant labels sit
#' above the plot by default (see `label_layout`).
#'
#' @param variants A data frame with columns `position` (amino-acid position,
#'   1-based) and `count` (recurrence, zero or more). A variant with a
#'   missing position or count is not drawn, and is labelled last. Optional
#'   `class` (variant class) and `label` (e.g. `"R175H"`) columns set the
#'   colour and the text labels.
#' @param length Protein length in residues.
#' @param gene,uniprot Identifiers shown on the axis title.
#' @param domains Optional data frame of domain rectangles with columns `name`,
#'   `start` and `end`.
#' @param ptms Optional data frame of modification sites with columns
#'   `position` and `type`. The legend ends with a key that names the types,
#'   and the tooltip over a site names its type and residue.
#' @param classes Character vector fixing the legend order and colour
#'   assignment. Defaults to the classes present, most frequent first, with
#'   equal counts by name in code point order, as in Python.
#' @param class_colors,domain_colors Character vectors of hex colours. Colours
#'   named by class go to the class of that name, whatever their order, and
#'   every class needs one; unnamed colours go to the classes in order. `NULL`
#'   gives the classes the colours [oncoplot()] gives them, so a class has one
#'   colour in both plots: a fixed colour for each common class of a MAF file,
#'   such as `Missense_Mutation` or `Frame_Shift_Del`, and for other classes
#'   colours that no common class uses. A `categorical` palette set in `theme`
#'   goes to the classes in order instead. The domains never take a class
#'   colour: `NULL` gives them light, muted colours of their own, `#73BDBF`,
#'   `#ABA87C`, `#A3E4D3`, `#BC9986`, `#BBDDE4`, `#F4C9AA`, `#8EA5A1` and
#'   `#C3D9AD`, repeated past the eighth domain, less any close to a class
#'   colour of the plot, so a domain never reads as a head. Each domain name
#'   is dark or light, whichever reads on its fill. A name too long for its
#'   domain goes whole in a row under the domains, or in a second row, and
#'   is cut with an ellipsis only when neither has room.
#' @param label_top_n Label the `n` most recurrent variants. The stems to label
#'   are chosen here and sent to the browser, so a redraw, an export and any
#'   static counterpart all label the same ones. `0` labels none.
#' @param show_ptms,show_domains,show_legend Toggle the surrounding tracks.
#' @param min_head_radius,max_head_radius Range of the stem head radius, in
#'   pixels. The head area, not the radius, is proportional to recurrence, so
#'   the two values bound the mapping and do not set a size. Raise
#'   `max_head_radius` when one hotspot dwarfs the rest and you want the
#'   difference to read at a glance. A head with a quarter of the top count
#'   or more is drawn at least large enough to hold its count in the font of
#'   the page, up to twice `max_head_radius`. Where the heads crowd, the
#'   others are drawn smaller, down to half of these radii; a head with no
#'   room even so is left out, and its stem is drawn in its class colour.
#' @param y_label Axis title for the recurrence axis. It also names the count
#'   in the tooltip: "12 samples" with the default, and "frequency: 0.3" for
#'   `y_label = "frequency"`.
#' @param backbone_color,stem_color Hex colours for the protein backbone
#'   rectangle and the mutation stems.
#' @param theme Optional named list of theme overrides. Its `categorical`
#'   palette colours the variant classes only, and never the domains (see
#'   `domain_colors`).
#'   Its `padding` entry is the space in px between the edge of the widget and
#'   the plot: one number for every side, or numbers named `top`, `right`,
#'   `bottom` and `left` in a list or vector. A side left out keeps the default
#'   of 10.
#'   A colour given as a CSS custom property, such as
#'   `background = "var(--bg)"`, takes the value the page gives it when the plot
#'   draws. When the page later changes the property, the parts drawn on a
#'   canvas keep the old colour until the plot draws again. To update them,
#'   resize the widget or render it again.
#' @param width,height Widget dimensions (any valid CSS size).
#' @param element_id Optional explicit DOM id.
#' @param label_layout Where the variant labels go. `"above"`, the default,
#'   sets them above the plot, rotated, each joined to its stem by a thin
#'   leader line that fans out sideways where hotspots crowd, so no two labels
#'   touch. A label too long for the room is cut with an ellipsis, and when
#'   the labels do not all fit across the plot, the least recurrent are left
#'   out. `"beside"` puts each label next to its head, which suits small
#'   widgets. When no label fits above the plot, or more than half of them
#'   would be cut, the labels go beside their heads, where a label shows
#'   whole or not at all.
#' @param y_scale Scale of the count axis: `"linear"` (the default), `"sqrt"`
#'   or `"log"` (log10). A square-root or log axis spreads out the low counts
#'   when a few hotspots dwarf the rest. The log axis starts at 1, so a
#'   variant seen once sits on the baseline; counts below 1, such as
#'   frequencies, start it at the power of ten under the smallest count.
#' @param legend_position Where the legend of the classes goes: `"bottom"`,
#'   the default, in rows under the residue axis; `"top"`, in rows above the
#'   plot; `"right"`, in a column right of the stems; or `"none"`. The key of
#'   the modification sites comes last. Hovering a class in the legend fades
#'   the heads, stems and labels of the other classes. A click on a class, in
#'   the legend or on a head, keeps it picked out until a second click on it
#'   or a click on empty space.
#' @param title,subtitle,caption Optional text around the plot, each a
#'   single string. The title goes at the top left in semibold, and the
#'   subtitle under it in a muted colour, on up to two lines. The caption goes
#'   at the bottom left in a smaller muted font, such as for the source of the
#'   data. The plot takes the height they leave, and the PNG and SVG exports
#'   keep them. `NULL` or `NA`, the default, draws none.
#' @return An `htmlwidget` object.
#' @examples
#' v <- data.frame(
#'   position = c(175, 248, 273),
#'   count = c(21, 15, 13),
#'   class = c("Missense", "Missense", "Missense"),
#'   label = c("R175H", "R248Q", "R273H")
#' )
#' d <- data.frame(name = "P53 DNA-binding", start = 100, end = 288)
#' lollipop(v, length = 393, gene = "TP53", uniprot = "P04637", domains = d)
#' @export
lollipop <- function(variants,
                     length,
                     gene = NULL,
                     uniprot = NULL,
                     domains = NULL,
                     ptms = NULL,
                     classes = NULL,
                     class_colors = NULL,
                     domain_colors = NULL,
                     label_top_n = 12,
                     show_ptms = TRUE,
                     show_domains = TRUE,
                     show_legend = TRUE,
                     min_head_radius = 3,
                     max_head_radius = 11,
                     y_label = "samples",
                     backbone_color = "#E6DCC8",
                     stem_color = "#93a1b8",
                     theme = NULL,
                     width = NULL,
                     height = NULL,
                     element_id = NULL,
                     label_layout = "above",
                     y_scale = "linear",
                     legend_position = "bottom",
                     title = NULL,
                     subtitle = NULL,
                     caption = NULL) {
  if (!is.data.frame(variants)) {
    stop("`variants` must be a data frame.", call. = FALSE)
  }
  if (!all(c("position", "count") %in% names(variants))) {
    stop("`variants` must contain columns `position` and `count`.",
      call. = FALSE
    )
  }
  bv_require_nonempty(nrow(variants), "variants")
  if (!is.numeric(length) || base::length(length) != 1L ||
      !is.finite(length) || length < 1) {
    stop("`length` must be a single positive protein length.", call. = FALSE)
  }
  bv_lollipop_choice(label_layout, "label_layout", c("above", "beside"))
  bv_lollipop_choice(y_scale, "y_scale", c("linear", "sqrt", "log"))
  legend_positions <- c("top", "bottom", "right", "none")
  if (!is.character(legend_position) || base::length(legend_position) != 1L ||
    !(legend_position %in% legend_positions)) {
    stop(
      "`legend_position` has to be one of \"top\", \"bottom\", \"right\" ",
      "or \"none\".",
      call. = FALSE
    )
  }

  position <- bv_require_numeric(variants$position, "position")
  count <- bv_require_numeric(variants$count, "count")
  bv_check_finite(position, "position")
  bv_check_finite(count, "count")
  if (any(count < 0, na.rm = TRUE)) {
    stop("`count` must be zero or more.", call. = FALSE)
  }
  if (any(position < 1 | position > length, na.rm = TRUE)) {
    stop("`position` must fall within 1..length.", call. = FALSE)
  }

  cls <- if (!is.null(variants$class)) as.character(variants$class) else NULL
  lab <- if (!is.null(variants$label)) as.character(variants$label) else NULL

  if (is.null(classes) && !is.null(cls)) {
    classes <- bv_by_frequency(cls)
  }
  if (!is.null(classes)) {
    classes <- as.character(classes)
    unknown <- setdiff(unique(cls), classes)
    if (base::length(unknown) > 0L) {
      stop(sprintf(
        "class(es) not present in `classes`: %s",
        paste(unknown, collapse = ", ")
      ), call. = FALSE)
    }
    if (!is.null(class_colors) && !is.null(names(class_colors))) {
      # Named colours go to the class of that name, as in Python.
      class_colors <- bv_level_colors(
        class_colors, classes, "`class_colors`", "class(es)"
      )
    } else if (!is.null(class_colors) &&
          base::length(class_colors) != base::length(classes)) {
      stop("`class_colors` must have one entry per class.", call. = FALSE)
    }
  }

  columns <- list(position = position, count = count)
  if (!is.null(cls)) columns$class <- cls
  if (!is.null(lab)) columns$label <- lab

  meta <- list(length = as.numeric(length))
  if (!is.null(gene)) meta$gene <- as.character(gene)[1]
  if (!is.null(uniprot)) meta$uniprot <- as.character(uniprot)[1]
  if (!is.null(classes)) meta$classes <- I(classes)
  if (!is.null(class_colors)) {
    meta$classColors <- I(bv_colour(as.character(class_colors)))
  }

  if (!is.null(domains)) {
    # Any table with rows: a data frame, a tibble or a Bioconductor
    # DataFrame. A plain list has names but no rows, and would stop later in
    # seq_len().
    if (is.null(nrow(domains))) {
      stop("`domains` must be a data frame with columns `name`, `start` ",
           "and `end`, one row per domain.", call. = FALSE)
    }
    if (!all(c("name", "start", "end") %in% names(domains))) {
      stop("`domains` must contain columns `name`, `start` and `end`.",
        call. = FALSE
      )
    }
    # A one-row domain table still has to serialize as a JSON array, hence
    # the list of lists, not a data frame.
    meta$domains <- lapply(seq_len(nrow(domains)), function(i) {
      list(name = as.character(domains$name[i]),
           start = as.numeric(domains$start[i]),
           end = as.numeric(domains$end[i]))
    })
    if (!is.null(domain_colors)) {
      meta$domainColors <- I(bv_colour(as.character(domain_colors)))
    }
  }
  if (!is.null(ptms)) {
    if (is.null(nrow(ptms))) {
      stop("`ptms` must be a data frame with columns `position` and `type`, ",
           "one row per site.", call. = FALSE)
    }
    if (!all(c("position", "type") %in% names(ptms))) {
      stop("`ptms` must contain columns `position` and `type`.", call. = FALSE)
    }
    meta$ptms <- lapply(seq_len(nrow(ptms)), function(i) {
      list(position = as.numeric(ptms$position[i]),
           type = as.character(ptms$type[i]))
    })
  }

  # Resolve the labelled stems once, here, so the renderer does not pick on
  # its own. 0-based for the JS side. With label_top_n = 0 the list is sent
  # empty: the browser labels the top 12 when it gets no list at all.
  if (!is.null(lab)) {
    n_top <- max(0, min(label_top_n, base::length(count)))
    # A variant with no position is not drawn, so it ranks last, as one
    # with no count does.
    rank <- ifelse(is.finite(position), count, NA_real_)
    top <- order(-rank)[seq_len(n_top)]
    meta$labelIndex <- I(as.integer(sort(top) - 1L))
  }

  options <- list(
    showPtms = show_ptms,
    showDomains = show_domains,
    showLegend = show_legend,
    minHeadRadius = min_head_radius,
    maxHeadRadius = max_head_radius,
    yLabel = y_label,
    backboneColor = bv_colour(backbone_color),
    stemColor = bv_colour(stem_color),
    labelLayout = label_layout,
    yScale = y_scale,
    legendPosition = legend_position
  )
  if (!is.null(theme)) options$theme <- theme

  options <- bv_titles(options, title, subtitle, caption)
  plotomics_widget(
    "lollipop", columns,
    meta = meta,
    options = options,
    width = width, height = height, element_id = element_id
  )
}

# Stop unless `x` is one of `choices`, with a message that lists them.
bv_lollipop_choice <- function(x, name, choices) {
  if (!is.character(x) || base::length(x) != 1L || is.na(x) ||
      !x %in% choices) {
    stop(sprintf(
      "`%s` has to be one of %s.", name,
      paste0("\"", choices, "\"", collapse = ", ")
    ), call. = FALSE)
  }
  invisible(x)
}

#' Shiny bindings for lollipop
#'
#' Output and render functions that put a [lollipop()] widget in a Shiny app or
#' an interactive R Markdown or Quarto document.
#'
#' @param output_id Output variable to read from.
#' @param width,height Element size, passed to
#'   [htmlwidgets::shinyWidgetOutput()].
#' @param expr An expression that generates a [lollipop()] widget.
#' @param env The environment in which to evaluate `expr`.
#' @param quoted Whether `expr` is already quoted. Defaults to `FALSE`.
#' @return `lollipopOutput()` returns a Shiny output UI element;
#'   `renderLollipop()` returns a Shiny render function.
#' @examples
#' if (interactive() && requireNamespace("shiny", quietly = TRUE)) {
#'   ui <- shiny::fluidPage(lollipopOutput("lp"))
#'   server <- function(input, output) {
#'     output$lp <- renderLollipop({
#'       variants <- data.frame(
#'         position = c(100, 250, 400),
#'         count = c(12, 5, 3),
#'         label = c("A", "B", "C")
#'       )
#'       lollipop(variants, length = 500)
#'     })
#'   }
#'   shiny::shinyApp(ui, server)
#' }
#' @name lollipop-shiny
#' @export
lollipopOutput <- function(output_id, width = "100%", height = "440px") {
  htmlwidgets::shinyWidgetOutput(output_id, "lollipop", width, height,
    package = "plotomics"
  )
}

#' @rdname lollipop-shiny
#' @export
renderLollipop <- function(expr, env = parent.frame(), quoted = FALSE) {
  if (!quoted) {
    expr <- substitute(expr)
  }
  htmlwidgets::shinyRenderWidget(expr, lollipopOutput, env, quoted = TRUE)
}
