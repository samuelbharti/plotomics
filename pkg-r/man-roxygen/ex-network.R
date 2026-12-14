# A generated gene network: genes in modules, with a few hubs. The genes
# are not real. Each gene joins the network with links to 1 to 3 genes
# already in it, mostly of its own module, and more often to genes that
# have many links already, so a few genes collect most of them, as in real
# networks. No gene links to itself, and no pair of genes links twice.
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
