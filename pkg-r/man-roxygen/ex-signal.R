# Generated ChIP-seq coverage: the reads in each bin at the positions `pos`,
# with a peak at each position in `peaks` over a low background. The data
# are not real. Peak heights are log-normal, so a few peaks stand out, the
# background drifts slowly along the region, and the counts are Poisson
# draws around both.
generate_signal <- function(pos, peaks, width = 300) {
  drift <- stats::filter(rnorm(length(pos)), rep(1 / 400, 400), circular = TRUE)
  mu <- 2 * exp(8 * as.numeric(drift))
  height <- rlnorm(length(peaks), log(30), 0.7)
  for (k in seq_along(peaks)) {
    mu <- mu + height[k] * exp(-((pos - peaks[k]) / width)^2 / 2)
  }
  rpois(length(pos), mu)
}
