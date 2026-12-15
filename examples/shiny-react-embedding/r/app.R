library(shiny)

# page_react() and render_json() helpers (vendored from wch/shiny-react, MIT).
source("shinyreact.R", local = TRUE)

# Generated single-cell data, laid out like a UMAP of a cortex sample: the
# generator of the plotomics help page examples (pkg-r/man-roxygen/ex-cells.R)
# without the marker genes. The cells are not real. Each type has a share of
# the cells and a stretch of the map from (x0, y0) to (x1, y1), bent sideways
# by `bend` and blurred by `width`. With `skew` above 1 most cells sit at the
# end of the stretch and a thin trail leads back to its start: here the trail
# from OPC to Oligo is the path of maturing oligodendrocytes. In a real app
# the coordinates are the UMAP or t-SNE of the data.
generate_cells <- function(n = 8000) {
  types <- read.table(header = TRUE, text = '
    type      share   x0   y0    x1   y1 bend width skew
    "L2/3 IT"  0.17 -9.0  1.0  -5.5  5.5  1.2  0.55    1
    "L4/5 IT"  0.10 -5.0  6.0  -1.0  7.5  0.3  0.50    1
    "L6 IT"    0.06 -0.5  7.5   2.5  6.0  0.3  0.45    1
    "L5 ET"    0.02 -3.0 11.0  -3.0 11.0  0.0  0.45    1
    "L6 CT"    0.08  4.5  9.0   6.5  7.0  0.0  0.65    1
    Pvalb      0.05 -8.0 -1.5  -6.5 -3.5  0.3  0.60    1
    Sst        0.04 -5.5 -4.0  -4.5 -6.0  0.0  0.60    1
    Vip        0.04 -9.5 -6.0 -10.0 -8.5  0.0  0.55    1
    Astro      0.09  6.0  1.0   8.0 -2.0  0.8  0.80    1
    OPC        0.04  3.0 -5.5   3.0 -5.5  0.0  0.60    1
    Oligo      0.28  3.5 -6.0  10.5 -9.0 -1.0  0.65    3
    Micro      0.03 11.5  4.5  11.5  4.5  0.0  0.40    1
  ')
  k <- sample(nrow(types), n, replace = TRUE, prob = types$share)
  ty <- types[k, ]
  # Place along the stretch, bend sideways, then blur within a disc.
  t <- runif(n)^(1 / ty$skew)
  dx <- ty$x1 - ty$x0
  dy <- ty$y1 - ty$y0
  len <- pmax(sqrt(dx^2 + dy^2), 1e-9)
  side <- ty$bend * sin(pi * t)
  r <- ty$width * (1.6 * sqrt(runif(n)) + abs(rnorm(n, sd = 0.3)))
  a <- runif(n, 0, 2 * pi)
  data.frame(
    barcode = sprintf("cell%04d", seq_len(n)),
    x = ty$x0 + t * dx - side * dy / len + r * cos(a),
    y = ty$y0 + t * dy + side * dx / len + r * sin(a),
    cell_type = factor(ty$type, levels = types$type)
  )
}

# Built once, when the app starts, so every session gets the same cells.
set.seed(1)
cells <- generate_cells(8000)

# The columns the React side reads. They travel to the browser as JSON over
# the Shiny websocket, which skips the binary transport of plotomics: for
# very large embeddings, send fewer columns, downsample, or serve a binary
# file that the client fetches (see "Large data" in the README).
emb <- list(
  x = round(cells$x, 3),
  y = round(cells$y, 3),
  color = as.character(cells$cell_type), # text: categorical colours
  label = cells$barcode
)

server <- function(input, output, session) {
  # The data, to React: column-major JSON, the `columns` of plotomics.
  output$embedding_data <- render_json(emb)

  # The lasso selection, from React: input$embedding_selected holds the
  # 0-based indices of the selected points (JavaScript indexing), so add 1L
  # before using them to subset R vectors. The app sends the count back.
  output$n_selected <- render_json({
    length(input$embedding_selected)
  })

  observeEvent(input$embedding_selected, {
    idx <- input$embedding_selected
    message(sprintf("Lasso selected %d cell(s)", length(idx)))
    # For example, cells[idx + 1L, ] holds the selected cells.
  })
}

# page_react() emits <head> script/style tags for r/www/main.{js,css} and the
# <div id="root"> that srcts/main.tsx mounts into. Shiny serves r/www/ as the
# app's static root.
shinyApp(ui = page_react(title = "plotomics x shiny-react"), server = server)
