# plotomics · classic R Shiny gallery
#
# Demonstrates the plotomics htmlwidgets in a plain Shiny app. Each tab wires a
# component's `<name>Output()` / `render<Name>()` bindings to reactive controls
# on the server. This is the *classic* htmlwidgets path, next to the
# React-frontend example in ../shiny-react-embedding.
#
# Run (from the repo root, after building the JS once):
#   pnpm dist                    # or: build plotomics + node scripts/sync-assets.mjs
#   Rscript -e "shiny::runApp('examples/r-shiny', port = 8001)"

library(shiny)

# Prefer an installed plotomics; otherwise load the source package in this repo.
if (requireNamespace("plotomics", quietly = TRUE)) {
  library(plotomics)
} else {
  pkgload::load_all(file.path("..", "..", "pkg-r"), quiet = TRUE)
}

# ---- generated datasets (built once; the controls only tweak options) ----
#
# The data come from the generators of the examples on the help pages, in
# pkg-r/man-roxygen. They are shaped like real omics data, but no gene, cell
# or sample in them is real.
for (.f in list.files(file.path("..", "..", "pkg-r", "man-roxygen"),
                      pattern = "[.]R$", full.names = TRUE)) {
  source(.f)
}

set.seed(1)

# Volcano: a DESeq2-like test of 20,000 genes, 4 samples against 4.
.de <- generate_de(20000)
volcano_df <- data.frame(
  x = .de$log2FoldChange,
  y = -log10(.de$padj),
  label = .de$gene
)

# Embedding: 8,000 cells in 12 types, with the cell type for categorical
# colour and MBP, a gene of the oligodendrocytes, for continuous colour.
.cells <- generate_cells(8000)
embedding_df <- data.frame(
  x = .cells$x,
  y = .cells$y,
  cluster = .cells$cell_type,
  value = .cells$MBP,
  label = .cells$barcode
)

# Heatmap: 200 genes in modules, in 16 samples from 4 donors at 4 times.
heatmap_mat <- generate_bulk()$expr

# Network: 1,500 genes in 6 modules, with hubs.
.net <- generate_network(1500)
net_nodes <- .net$nodes
net_edges <- .net$edges

# Treemap: the cells of the embedding, by class and then by type.
.counts <- table(.cells$cell_type)
.class <- .cells$class[match(names(.counts), .cells$cell_type)]
tree_df <- data.frame(
  id = c("root", unique(.class), names(.counts)),
  parent = c("", rep("root", length(unique(.class))), .class),
  value = c(rep(0, 1 + length(unique(.class))), as.integer(.counts)),
  label = c("All cells", unique(.class), names(.counts))
)

# ---- UI ----
side <- function(...) sidebarPanel(width = 3, ...)
main <- function(out) mainPanel(width = 9, out)

ui <- navbarPage(
  "plotomics · R Shiny gallery",
  tabPanel(
    "Volcano",
    sidebarLayout(
      side(
        sliderInput("v_fc", "|log2FC| threshold", 0, 4, 1, 0.1),
        sliderInput("v_p", "Adjusted p-value threshold", 0.001, 0.1, 0.05, 0.001),
        sliderInput("v_top", "Label top N", 0, 30, 8, 1)
      ),
      main(volcanoOutput("volcano", height = "640px"))
    )
  ),
  tabPanel(
    "Embedding",
    sidebarLayout(
      side(
        radioButtons("e_by", "Color by",
          c("Cell type (categorical)" = "cluster",
            "MBP expression (continuous)" = "value")),
        radioButtons("e_mode", "Drag mode",
          c("Pan / zoom" = "panZoom", "Lasso select" = "lasso")),
        sliderInput("e_ps", "Point size", 1, 8, 3, 0.5),
        checkboxInput("e_leg", "Show legend", TRUE),
        hr(),
        strong("Lasso selection (server-side)"),
        textOutput("emb_sel")
      ),
      main(embeddingOutput("embedding", height = "600px"))
    )
  ),
  tabPanel(
    "Heatmap",
    sidebarLayout(
      side(
        selectInput("h_cm", "Colormap", c("viridis", "rdbu", "ltc", "ltcdiv")),
        checkboxInput("h_z", "Row z-score", FALSE)
      ),
      main(bioheatmapOutput("heatmap", height = "640px"))
    )
  ),
  tabPanel(
    "Network",
    sidebarLayout(
      side(
        sliderInput("n_it", "Layout iterations", 0, 400, 200, 20),
        sliderInput("n_lbl", "Label threshold", 0, 20, 4, 1)
      ),
      main(networkOutput("network", height = "640px"))
    )
  ),
  tabPanel(
    "Treemap",
    sidebarLayout(
      side(
        selectInput("t_tile", "Tiling", c("squarify", "binary")),
        selectInput("t_by", "Color by", c("parent", "value"))
      ),
      main(treemapOutput("treemap", height = "640px"))
    )
  )
)

# ---- server: each render regenerates its widget when a control changes ----
server <- function(input, output, session) {
  output$volcano <- renderVolcano(
    volcano(volcano_df,
      fc_threshold = input$v_fc, p_threshold = input$v_p,
      label_top_n = input$v_top, y_label = "-log10 adjusted p-value")
  )

  output$embedding <- renderEmbedding({
    df <- embedding_df
    df$color <- if (input$e_by == "value") embedding_df$value else embedding_df$cluster
    embedding(df,
      point_size = input$e_ps, show_legend = input$e_leg,
      mouse_mode = input$e_mode)
  })

  # Lasso selection travels back from the widget as input$<outputId>_selected.
  output$emb_sel <- renderText({
    idx <- input$embedding_selected
    if (is.null(idx) || length(idx) == 0) {
      "none yet - switch Drag mode to Lasso and drag across points"
    } else {
      sprintf("%d point(s) selected", length(idx))
    }
  })

  output$heatmap <- renderBioheatmap(
    bioheatmap(heatmap_mat, colormap = input$h_cm, z_score = input$h_z)
  )

  output$network <- renderNetwork(
    network(net_nodes, net_edges,
      iterations = input$n_it, label_threshold = input$n_lbl)
  )

  output$treemap <- renderTreemap(
    treemap(tree_df, tile = input$t_tile, color_by = input$t_by)
  )
}

shinyApp(ui, server)
