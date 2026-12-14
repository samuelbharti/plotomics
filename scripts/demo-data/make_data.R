# Build the airway, TCGA LAML and COSMIC demo data in docs/data/.
#
# Sources, all read from installed R packages:
# - airway (Bioconductor): Himes et al. 2014, RNA-seq of airway smooth
#   muscle cells with and without dexamethasone. Tested here with DESeq2,
#   design ~ cell + dex.
# - maftools: the TCGA LAML somatic mutations and clinical table, the
#   protein domains, and the COSMIC v3.4 SBS reference signatures.
#
# Writes three files to <out_dir>:
#   airway.json  one row per tested gene (symbol, log2 fold change,
#                -log10 adjusted p, mean count, chromosome), and the
#                z-scores of the 40 top genes in each sample
#   laml.json    the 60 most mutated genes by patient, lollipops of six
#                genes and overall survival by FAB subtype
#   sbs.json     six SBS signatures over the 96 contexts
#
# Needs: DESeq2, airway, SummarizedExperiment, maftools, survival, jsonlite.
# Peak memory is under 1 GB.
#
# Usage: Rscript scripts/demo-data/make_data.R <out_dir>
suppressPackageStartupMessages({
  library(DESeq2)
  library(airway)
  library(SummarizedExperiment)
  library(survival)
  library(jsonlite)
})
args <- commandArgs(trailingOnly = TRUE)
if (length(args) != 1) {
  stop("usage: Rscript make_data.R <out_dir>")
}
out <- args[1]
dir.create(out, showWarnings = FALSE, recursive = TRUE)

# airway ---------------------------------------------------------------
data("airway", package = "airway")
se <- airway
se$dex <- relevel(se$dex, ref = "untrt")
dds <- DESeqDataSet(se, design = ~ cell + dex)
dds <- dds[rowSums(counts(dds) >= 10) >= 3, ]
dds <- DESeq(dds, quiet = TRUE)
res <- results(dds, contrast = c("dex", "trt", "untrt"))
rd <- rowData(dds)
sym <- as.character(rd$gene_name)
no_sym <- is.na(sym) | sym == ""
sym[no_sym] <- rownames(dds)[no_sym]
sym <- make.unique(sym)
sn <- S4Vectors::runValue(seqnames(rowRanges(dds)))
chrom <- vapply(
  seq_along(sn),
  function(i) {
    v <- as.character(sn[[i]])
    if (length(v)) v[1] else NA_character_
  },
  ""
)
keep <- !is.na(res$padj)
padj <- pmax(res$padj[keep], 1e-300)
tab <- data.frame(
  gene = sym[keep],
  lfc = round(res$log2FoldChange[keep], 4),
  nlp = round(-log10(padj), 4),
  baseMean = round(res$baseMean[keep], 2),
  chrom = chrom[keep],
  stringsAsFactors = FALSE
)
cat(
  "airway genes with padj:",
  nrow(tab),
  " padj < 0.05:",
  sum(padj < 0.05),
  "\n"
)
ord <- order(res$padj[keep])
top <- tab$gene[ord][1:40]
vsd <- assay(vst(dds, blind = FALSE))
rownames(vsd) <- sym
z <- vsd[top, , drop = FALSE]
z <- t(scale(t(z)))
samples <- paste(as.character(se$cell), as.character(se$dex))
airway_out <- list(
  volcano = tab,
  heat = list(
    genes = top,
    samples = samples,
    values = round(as.vector(t(z)), 4),
    dex = as.character(se$dex),
    cell = as.character(se$cell)
  )
)
write_json(
  airway_out,
  file.path(out, "airway.json"),
  dataframe = "columns",
  auto_unbox = TRUE,
  digits = NA
)

# TCGA LAML --------------------------------------------------------------
f <- system.file("extdata", package = "maftools")
maf <- read.delim(
  gzfile(file.path(f, "tcga_laml.maf.gz")),
  comment.char = "#",
  stringsAsFactors = FALSE
)
ann <- read.delim(file.path(f, "tcga_laml_annot.tsv"), stringsAsFactors = FALSE)
classes <- c(
  "Missense_Mutation",
  "Nonsense_Mutation",
  "Frame_Shift_Del",
  "Frame_Shift_Ins",
  "Splice_Site",
  "In_Frame_Del",
  "In_Frame_Ins",
  "Multi_Hit"
)
maf <- maf[maf$Variant_Classification %in% classes[1:7], ]
samples <- sort(unique(ann$Tumor_Sample_Barcode))
cat("LAML samples:", length(samples), " mutations kept:", nrow(maf), "\n")
by_gene <- split(maf$Tumor_Sample_Barcode, maf$Hugo_Symbol)
freq <- sort(
  vapply(by_gene, function(s) length(unique(s)), 0L),
  decreasing = TRUE
)
genes <- names(freq)[1:60]
code <- matrix(
  0L,
  length(genes),
  length(samples),
  dimnames = list(genes, samples)
)
for (g in genes) {
  m <- maf[maf$Hugo_Symbol == g, ]
  for (s in unique(m$Tumor_Sample_Barcode)) {
    v <- unique(m$Variant_Classification[m$Tumor_Sample_Barcode == s])
    k <- if (length(v) > 1) "Multi_Hit" else v
    code[g, s] <- match(k, classes)
  }
}
# Samples ordered by the mutation pattern of the genes, top gene first, as
# an oncoplot sorts them.
bin <- code > 0
o <- do.call(order, lapply(seq_len(nrow(bin)), function(r) -bin[r, ]))
code <- code[, o]
samples <- samples[o]
tmb <- as.integer(table(factor(maf$Tumor_Sample_Barcode, levels = samples)))
fab <- ann$FAB_classification[match(samples, ann$Tumor_Sample_Barcode)]
fab_levels <- sort(unique(fab))

# Lollipops of six often mutated genes, on their longest RefSeq protein.
d_all <- as.data.frame(readRDS(file.path(f, "protein_domains.RDs")))
pc_col <- if ("Protein_Change" %in% names(maf)) {
  "Protein_Change"
} else {
  "HGVSp_Short"
}
lollipop_of <- function(g) {
  dm <- maf[maf$Hugo_Symbol == g, ]
  pc <- dm[[pc_col]]
  pos <- suppressWarnings(as.integer(sub("^p\\.[A-Z*]+([0-9]+).*$", "\\1", pc)))
  okp <- !is.na(pos)
  d <- d_all[d_all$HGNC == g, ]
  if (!nrow(d) || !any(okp)) {
    return(NULL)
  }
  ref <- d$refseq.ID[which.max(d$aa.length)]
  d <- d[d$refseq.ID == ref, ]
  lol <- aggregate(
    list(count = rep(1L, sum(okp))),
    by = list(
      position = pos[okp],
      label = sub("^p\\.", "", pc[okp]),
      class = dm$Variant_Classification[okp]
    ),
    FUN = sum
  )
  lol <- lol[order(lol$position), ]
  cat(g, ref, "variants:", sum(okp), "distinct:", nrow(lol), "\n")
  list(
    gene = g,
    refseq = ref,
    length = d$aa.length[1],
    domains = data.frame(name = d$Label, start = d$Start, end = d$End),
    position = lol$position,
    count = lol$count,
    class = lol$class,
    label = lol$label
  )
}
lollipops <- Filter(
  Negate(is.null),
  lapply(c("DNMT3A", "FLT3", "NPM1", "IDH2", "TP53", "RUNX1"), lollipop_of)
)

# COSMIC v3.4 SBS reference signatures as shipped in maftools, in percent.
sbs <- readRDS(file.path(f, "SBS_v34_signatures.RDs"))
sig <- sbs$db[, c("SBS1", "SBS2", "SBS4", "SBS5", "SBS7a", "SBS13")]
ctx <- rownames(sbs$db)
sbs_out <- list(
  label = ctx,
  group = sub("^.\\[(...)\\].$", "\\1", ctx),
  signatures = lapply(as.list(sig), function(v) round(v * 100, 4)),
  aetiology = setNames(as.list(sbs$aetiology[colnames(sig), 1]), colnames(sig))
)
write_json(sbs_out, file.path(out, "sbs.json"), auto_unbox = TRUE, digits = NA)

# Overall survival by FAB subtype, in months.
ann$time <- ann$days_to_last_followup / 30.44
ann$status <- ann$Overall_Survival_Status
ann <- ann[
  is.finite(ann$time) &
    ann$status %in% c(0, 1) &
    !is.na(ann$FAB_classification) &
    nzchar(ann$FAB_classification),
]
cat("survival rows:", nrow(ann), "\n")
fit <- survfit(Surv(time, status) ~ FAB_classification, data = ann)
lvls <- sub("^FAB_classification=", "", names(fit$strata))
km <- list(time = c(), surv = c(), lower = c(), upper = c(), group = c())
cens <- list(time = c(), surv = c(), group = c())
s_all <- summary(fit)
risk_times <- seq(0, 60, by = 12)
risk <- summary(fit, times = risk_times, extend = TRUE)
for (g in lvls) {
  i <- which(sub("^FAB_classification=", "", as.character(s_all$strata)) == g)
  km$time <- c(km$time, 0, s_all$time[i])
  km$surv <- c(km$surv, 1, s_all$surv[i])
  km$lower <- c(
    km$lower,
    1,
    ifelse(is.na(s_all$lower[i]), s_all$surv[i], s_all$lower[i])
  )
  km$upper <- c(
    km$upper,
    1,
    ifelse(is.na(s_all$upper[i]), s_all$surv[i], s_all$upper[i])
  )
  km$group <- c(km$group, rep(g, length(i) + 1))
}
# Censoring marks: the time of each censored patient and the curve there.
for (g in lvls) {
  sub_ann <- ann[ann$FAB_classification == g & ann$status == 0, ]
  if (!nrow(sub_ann)) {
    next
  }
  fg <- survfit(
    Surv(time, status) ~ 1,
    data = ann[ann$FAB_classification == g, ]
  )
  sv <- summary(fg, times = sub_ann$time, extend = TRUE)$surv
  cens$time <- c(cens$time, sub_ann$time)
  cens$surv <- c(cens$surv, sv)
  cens$group <- c(cens$group, rep(g, nrow(sub_ann)))
}
rc <- unlist(lapply(lvls, function(g) {
  i <- sub("^FAB_classification=", "", as.character(risk$strata)) == g
  risk$n.risk[i]
}))
p <- survdiff(Surv(time, status) ~ FAB_classification, data = ann)
pval <- 1 - pchisq(p$chisq, length(p$n) - 1)
laml_out <- list(
  onco = list(
    genes = genes,
    samples = samples,
    classes = classes,
    codes = as.vector(t(code)),
    tmb = tmb,
    fab = match(fab, fab_levels) - 1L,
    fabLevels = fab_levels
  ),
  lollipops = lollipops,
  km = list(
    time = round(km$time, 3),
    surv = round(km$surv, 5),
    lower = round(km$lower, 5),
    upper = round(km$upper, 5),
    group = km$group,
    groups = lvls,
    riskTimes = risk_times,
    riskCounts = rc,
    censorTime = round(cens$time, 3),
    censorSurv = round(cens$surv, 5),
    censorGroup = cens$group,
    patients = nrow(ann),
    pLabel = sprintf("log-rank p = %.3g", pval)
  )
)
write_json(
  laml_out,
  file.path(out, "laml.json"),
  dataframe = "columns",
  auto_unbox = TRUE,
  digits = NA
)
cat("done\n")
