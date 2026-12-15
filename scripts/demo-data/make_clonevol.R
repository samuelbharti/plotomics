# Build the clonal evolution demo data in docs/data/.
#
# Source: the AML1 case that the R package clonevol ships as data(aml1)
# (https://github.com/hdng/clonevol, GPL-3; Dang et al. 2017, Annals of
# Oncology 28(12): 3076-3082). It is a relapsed acute myeloid leukaemia
# with two samples, the primary tumour (P) and the relapse (R), from Ding
# et al. 2012, Nature 481(7382): 506-510, doi:10.1038/nature10738.
# aml1 holds the variants with their cluster and their variant allele
# frequency (VAF) in each sample, and the clonal model that clonevol's
# infer.clonal.models() found for them. clonevol's generateFishplotInputs()
# turns that model into the cell fraction of each clone in each sample, with
# the parent of each clone.
#
# Writes aml1-clones.json to <out_dir>:
#   samples, sampleNames      the two samples
#   clones.id, .parent        the clones, and the parent of each (null for
#                             the founding clone)
#   clones.color              the colours clonevol gave the clones
#   clones.fraction           the cell fraction of each clone in each
#                             sample, in percent, clone by clone
#   variants.cluster, .gene, .driver, .vafP, .vafR
#                             the 378 variants, their cluster, gene ("-"
#                             for none), driver flag and VAF in percent
#
# Peak memory: under 300 MB (R with clonevol, its dependencies and jsonlite
# loaded).
#
# Usage:
#   Rscript scripts/demo-data/make_clonevol.R docs/data
# Needs clonevol, from remotes::install_github("hdng/clonevol"), and
# jsonlite.

args <- commandArgs(trailingOnly = TRUE)
if (length(args) != 1) stop("usage: make_clonevol.R <out_dir>")
out <- args[[1]]

suppressPackageStartupMessages(library(clonevol))
data(aml1, package = "clonevol", envir = environment())

f <- generateFishplotInputs(aml1)
model <- f$all[[1]]
model <- model[order(as.integer(model$clone)), ]
ids <- as.character(f$clonevol.clone.names[as.character(model$clone)])
parent_of <- function(p) {
  if (p == 0) return(NA_character_)
  as.character(f$clonevol.clone.names[as.character(p)])
}
parents <- vapply(model$parent, parent_of, character(1))
fraction <- unname(as.matrix(model[, f$samples]))

v <- aml1$variants
v <- v[order(v$cluster), ]

result <- list(
  source = "clonevol data(aml1)",
  samples = f$samples,
  sampleNames = c("primary", "relapse"),
  clones = list(
    id = ids,
    parent = parents,
    color = unname(model$color),
    fraction = lapply(seq_len(nrow(fraction)), function(i) {
      round(fraction[i, ], 3)
    })
  ),
  variants = list(
    cluster = as.character(v$cluster),
    gene = v$gene,
    driver = v$is.driver,
    vafP = v$P.vaf,
    vafR = v$R.vaf
  )
)

path <- file.path(out, "aml1-clones.json")
writeBin(
  charToRaw(enc2utf8(as.character(
    jsonlite::toJSON(result, auto_unbox = TRUE, na = "null", digits = NA)
  ))),
  path
)
cat("wrote", path, ":", file.size(path), "bytes\n")
