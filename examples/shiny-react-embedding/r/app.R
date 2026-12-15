library(shiny)

# page_react() and render_json() helpers (vendored from wch/shiny-react, MIT).
source("shinyreact.R", local = TRUE)

# A generated 2-D embedding: `k` clusters of points on a ring, each point
# with a categorical cluster label. In a real app this is the UMAP, t-SNE or
# PCA of the data. It travels to the browser as JSON over the Shiny
# websocket, which skips the binary transport of plotomics: for very large
# embeddings, send fewer columns, downsample, or serve a binary file that
# the client fetches (see "Large data" in the README).
make_embedding <- function(n = 4000, k = 6) {
  cl <- sample(k, n, replace = TRUE)
  cx <- cos(2 * pi * cl / k) * 6
  cy <- sin(2 * pi * cl / k) * 6
  list(
    x = cx + rnorm(n, sd = 1.2),
    y = cy + rnorm(n, sd = 1.2),
    color = paste("cluster", cl),          # character: categorical colours
    label = paste0("cell ", seq_len(n))
  )
}

server <- function(input, output, session) {
  emb <- make_embedding(n = 10000, k = 7)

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
    message(sprintf("Lasso selected %d point(s)", length(idx)))
    # e.g. selected_df <- as.data.frame(emb)[idx + 1L, ]
  })
}

# page_react() emits <head> script/style tags for r/www/main.{js,css} and the
# <div id="root"> that srcts/main.tsx mounts into. Shiny serves r/www/ as the
# app's static root.
shinyApp(ui = page_react(title = "plotomics x shiny-react"), server = server)
