# plotomics in a classic R Shiny app: a gallery with one tab per plot.
#
# Each tab connects the `<name>Output()` and `render<Name>()` bindings of a
# plot to reactive controls on the server. The example with a React front
# end is in ../shiny-react-embedding.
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

# ---- generated data (built once; the controls change only options) ----
#
# The data come from the generators of the examples on the help pages, in
# pkg-r/man-roxygen, and from generate_network() below. They are shaped like
# real omics data, but no gene, cell or sample in them is real.
for (.f in list.files(file.path("..", "..", "pkg-r", "man-roxygen"),
                      pattern = "^ex-.*[.]R$", full.names = TRUE)) {
  source(.f)
}

# A generated gene network: genes in modules, with a few hubs. Each gene
# joins the network with links to 1 to 3 genes already in it, mostly of its
# own module, and more often to genes that have many links already, so a few
# genes collect most of them, as in real networks. No gene links to itself,
# and no pair of genes links twice.
generate_network <- function(n = 150) {
  modules <- c("interferon", "cell cycle", "ribosome", "extracellular matrix",
               "oxidative phosphorylation", "unfolded protein")
  module <- sample(modules, n, replace = TRUE,
                   prob = c(0.25, 0.2, 0.2, 0.15, 0.12, 0.08))
  degree <- integer(n)
  from <- to <- integer(0)
  for (i in 2:n) {
    pool <- seq_len(i - 1)
    own <- pool[module[pool] == module[i]]
    if (length(own) > 0 && runif(1) < 0.9) pool <- own
    k <- min(length(pool), sample(1:3, 1, prob = c(0.5, 0.3, 0.2)))
    pick <- pool[sample.int(length(pool), k, prob = degree[pool] + 1)]
    from <- c(from, rep(i, k))
    to <- c(to, pick)
    degree[i] <- degree[i] + k
    degree[pick] <- degree[pick] + 1L
  }
  ids <- sprintf("gene%03d", seq_len(n))
  list(
    nodes = data.frame(
      id = ids,
      group = factor(module, levels = modules),
      size = round(2 + 1.2 * sqrt(degree), 1)
    ),
    edges = data.frame(source = ids[from], target = ids[to])
  )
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
        radioButtons("e_by", "Colour by",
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
        selectInput("t_by", "Colour by", c("parent", "value"))
      ),
      main(treemapOutput("treemap", height = "640px"))
    )
  )
)

# ---- server: each render builds its widget again when a control changes ----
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
