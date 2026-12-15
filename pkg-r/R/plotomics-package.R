#' plotomics: GPU-accelerated interactive bioinformatics plots
#'
#' plotomics draws interactive plots of large biological datasets from a
#' shared JavaScript core. The plots that hold the most data draw on the GPU
#' through WebGL. Each widget follows the same pattern: an exported
#' constructor packs a data frame and options into a payload, and the bundled
#' JS component reads that payload.
#'
#' @section Data transfer:
#' A widget's data reaches the browser inside its JSON. A numeric vector of
#' 1,000 values or more goes as bytes, written as base64 text, and the
#' browser decodes them into typed arrays before the plot reads them. A text
#' column with many repeats, such as cluster names, goes as numbered levels.
#' The payload is then about a quarter of its size as JSON numbers: an
#' embedding of 500,000 points in 40 clusters is 6.0 MB, against 24.5 MB as
#' JSON, and R writes it in 0.14 s, against 1.9 s. A 1,000 x 1,000 heatmap
#' is 5.3 MB, against 19.2 MB. This works wherever the widget shows: the
#' RStudio viewer, a browser, [htmlwidgets::saveWidget()], R Markdown,
#' Quarto and Shiny.
#'
#' Numbers keep their precision. A column the Python package sends as
#' float64 goes as float64, and so does any column whose values float32
#' would change: values below about 1e-38, such as a p-value of 1e-300, and
#' whole numbers past 16,777,216, such as genomic positions. Other numbers
#' go as float32, which keeps about 7 significant digits. A missing or
#' infinite value arrives as NaN, which the plots read as they read the
#' `null` that JSON sends.
#'
#' `options(plotomics.binary = FALSE)` sends everything as JSON text.
#'
#' @keywords internal
"_PACKAGE"
