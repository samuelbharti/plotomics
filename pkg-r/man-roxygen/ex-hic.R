# Generated Hi-C contacts of a region in 10 kb bins. The region is not real.
# Contacts fall as a power of the distance between two bins, are higher
# inside topologically associating domains (TADs, here 80 to 400 kb long),
# and peak where the two borders of a TAD meet in a loop. The counts are
# Poisson draws, so the far corners of the map are sparse and noisy.
generate_hic <- function(n = 200) {
  # The borders of the TADs, as bins from 0.
  borders <- cumsum(sample(8:40, n, replace = TRUE))
  borders <- c(0, borders[borders < n])
  tad <- findInterval(seq_len(n) - 1, borders)
  i <- row(diag(n))
  j <- col(diag(n))
  mu <- 2000 * (abs(i - j) + 1)^-1.1 * ifelse(tad[i] == tad[j], 2.5, 1)
  # A loop between the two borders of each whole TAD.
  for (k in seq_len(length(borders) - 1)) {
    a <- borders[k] + 1
    b <- borders[k + 1]
    mu <- mu * (1 + 4 * exp(-((i - a)^2 + (j - b)^2) / 2))
  }
  contacts <- matrix(rpois(n * n, mu), n)
  contacts[lower.tri(contacts)] <- t(contacts)[lower.tri(contacts)]
  list(contacts = contacts, borders = borders)
}
