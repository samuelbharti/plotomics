# Generated bulk RNA-seq data: the log2 expression of 200 genes in 16
# samples, from 4 donors sampled before a treatment and 2, 8 and 24 hours
# after it. The genes and samples are not real. The genes fall in modules
# that move together: an early response that peaks at 2 hours, a late
# response that builds up to 24 hours, cell cycle genes that fall, genes on
# the sex chromosomes that split the donors, and stable genes. Each gene
# also differs a little by donor, and its noise grows as its expression
# falls.
generate_bulk <- function() {
  times <- c("0h", "2h", "8h", "24h")
  samples <- data.frame(
    donor = rep(paste0("D", 1:4), times = 4),
    time = factor(rep(times, each = 4), levels = times),
    reads = round(rlnorm(16, log(30), 0.25), 1)
  )
  rownames(samples) <- paste(samples$donor, samples$time)
  h <- as.integer(samples$time)
  # The log2 change of each module in each sample.
  activity <- rbind(
    "early response" = c(0, 3, 1.2, 0.3)[h],
    "late response" = c(0, 0.3, 1.8, 2.8)[h],
    "cell cycle" = c(0, 0, -0.7, -2)[h],
    "sex-linked" = ifelse(samples$donor %in% c("D1", "D3"), 2, -2),
    "stable" = rep(0, 16)
  )
  module <- rep(rownames(activity), c(40, 50, 50, 12, 48))
  n <- length(module)
  base <- rnorm(n, mean = 7, sd = 1.8)
  # Genes on the X go up where genes on the Y go down.
  loading <- runif(n, 0.6, 1.4) *
    ifelse(module == "sex-linked", sample(c(-1, 1), n, replace = TRUE), 1)
  donor <- matrix(rnorm(n * 4, sd = 0.25), n)[, rep(1:4, times = 4)]
  noise <- matrix(rnorm(n * 16), n) * (0.15 + 1.5 / pmax(base, 1))
  expr <- base + loading * activity[module, ] + donor + noise
  dimnames(expr) <- list(sprintf("gene%03d", seq_len(n)), rownames(samples))
  genes <- data.frame(
    module = factor(module, levels = rownames(activity)),
    row.names = rownames(expr)
  )
  list(expr = round(expr, 3), samples = samples, genes = genes)
}
