# Generated differential expression results, shaped like a DESeq2 test of
# four samples against four. The genes are not real. Each gene has a mean
# count (log-normal) and a dispersion, and its standard error grows as the
# mean falls. About 6 percent of the genes change; the p-values come from
# each fold change and its error, and are adjusted by Benjamini-Hochberg.
generate_de <- function(n = 12000) {
  base_mean <- 10^rnorm(n, mean = 2.4, sd = 0.8)
  dispersion <- 10^rnorm(n, mean = -1.3, sd = 0.3)
  se <- sqrt((1 / base_mean + dispersion) / 2) / log(2)
  effect <- ifelse(
    runif(n) < 0.06,
    sample(c(-1, 1), n, replace = TRUE) * rgamma(n, shape = 2, rate = 1.8),
    0
  )
  de <- data.frame(
    gene = sprintf("gene%05d", seq_len(n)),
    baseMean = base_mean,
    log2FoldChange = rnorm(n, effect, se)
  )
  de$pvalue <- 2 * pnorm(-abs(de$log2FoldChange / se))
  de$padj <- p.adjust(de$pvalue, method = "BH")
  de
}
