# Real data for the articles of the plotomics website.
#
# Every article loads its data through these functions, so a renamed file
# changes one line here. The files sit in docs/data/ at the root of the
# repository, and docs/data/README.md gives their sources, terms and
# rebuild scripts. Set the environment variable PLOTOMICS_DOCS_DATA to read
# the same files from another folder.
#
# - airway: Himes et al. 2014, via Bioconductor, tested with DESeq2.
# - TCGA LAML: the protein domains, as shipped in maftools.
# - AML1: clonevol data(aml1), GPL-3, Ding et al. 2012.
# - PBMC 3k: 10x Genomics, CC BY 4.0, as processed in the scanpy tutorial.
# - STRING: version 12.5, CC BY 4.0, Szklarczyk et al. 2025.
# - Type 2 diabetes GWAS: GWAS Catalog GCST90468151 (Loya et al. 2025), CC0
#   1.0, thinned for a Manhattan plot.

docs_data <- function(file) {
  dir <- Sys.getenv("PLOTOMICS_DOCS_DATA")
  if (!nzchar(dir)) {
    # Walk up from the folder of the article to the root of the repository.
    dir <- normalizePath(getwd(), winslash = "/")
    while (!file.exists(file.path(dir, "docs", "data", "README.md"))) {
      parent <- dirname(dir)
      if (parent == dir) stop("docs/data not found; set PLOTOMICS_DOCS_DATA")
      dir <- parent
    }
    dir <- file.path(dir, "docs", "data")
  }
  file.path(dir, file)
}

read_docs_json <- function(name) {
  jsonlite::fromJSON(docs_data(name), simplifyVector = TRUE)
}

# DESeq2 results of the airway study, dexamethasone against untreated: one
# row per gene that DESeq2 gave an adjusted p-value, with the columns of a
# DESeq2 results table.
airway_results <- function() {
  v <- read_docs_json("airway.json")$volcano
  data.frame(
    gene = v$gene,
    baseMean = v$baseMean,
    log2FoldChange = v$lfc,
    padj = 10^-v$nlp,
    chrom = v$chrom
  )
}

# The variance-stabilised expression of the 40 airway genes with the
# smallest adjusted p-value, z-scored by gene, as a genes x samples matrix,
# with the sample table in the attribute "samples".
airway_top_genes <- function() {
  h <- read_docs_json("airway.json")$heat
  expr <- matrix(
    h$values,
    nrow = length(h$genes),
    byrow = TRUE,
    dimnames = list(h$genes, h$samples)
  )
  attr(expr, "samples") <- data.frame(
    sample = h$samples,
    cell = h$cell,
    dex = h$dex
  )
  expr
}

# Length and Pfam domains of the longest RefSeq protein of a gene, from the
# domain table of maftools. Kept for DNMT3A, FLT3, NPM1, IDH2, TP53 and
# RUNX1.
laml_protein <- function(gene) {
  lollipops <- read_docs_json("laml.json")$lollipops
  k <- match(gene, lollipops$gene)
  if (is.na(k)) stop("no protein domains kept for ", gene)
  # jsonlite reads the domains of all genes as one data frame of lists.
  domains <- as.data.frame(lapply(lollipops$domains, `[[`, k))
  list(length = lollipops$length[k], domains = domains)
}

# AML1, a relapsed acute myeloid leukaemia (Ding et al. 2012), as clonevol
# ships it in data(aml1). A list of `clones`, the five clones with their
# parent (NA for the founding clone) and the colour clonevol gave them;
# `fractions`, the cell fraction of each clone in the primary tumour and
# at relapse in percent, as a clones x samples matrix from clonevol's
# generateFishplotInputs(); and `variants`, the 378 variants with their
# cluster, gene ("-" for none), driver flag and VAF in each sample in
# percent.
aml1_clones <- function() {
  a <- read_docs_json("aml1-clones.json")
  # jsonlite reads the fractions as a matrix, one row per clone.
  fractions <- a$clones$fraction
  dimnames(fractions) <- list(a$clones$id, a$sampleNames)
  list(
    clones = data.frame(
      clone = a$clones$id,
      parent = a$clones$parent,
      color = a$clones$color
    ),
    fractions = fractions,
    variants = data.frame(
      cluster = a$variants$cluster,
      gene = a$variants$gene,
      driver = a$variants$driver,
      vaf_primary = a$variants$vafP,
      vaf_relapse = a$variants$vafR
    )
  )
}

# The 2,638 cells of PBMC 3k, one row per cell: the barcode, the UMAP
# coordinates, the louvain cell type of the scanpy tutorial, the lineage,
# the UMI count and the log-normalised expression of seven marker genes.
pbmc_cells <- function() {
  p <- read_docs_json("pbmc.json")
  umap <- matrix(p$umap, ncol = 2, byrow = TRUE)
  cells <- data.frame(
    barcode = p$barcodes,
    umap_1 = umap[, 1],
    umap_2 = umap[, 2],
    cell_type = factor(p$types[p$type + 1], levels = p$types),
    lineage = factor(p$lineages[p$lineage + 1], levels = p$lineages),
    n_counts = p$nCounts
  )
  for (gene in names(p$markerValues)) cells[[gene]] <- p$markerValues[[gene]]
  cells
}

# The log-normalised expression of 49 marker genes in every cell of
# PBMC 3k, as a cells x genes matrix with the barcodes as row names.
pbmc_panel <- function() {
  p <- read_docs_json("pbmc.json")
  file <- docs_data("pbmc-panel.f32")
  values <- readBin(file, "numeric", n = file.size(file) / 4, size = 4,
                    endian = "little")
  matrix(values, ncol = length(p$panel), byrow = TRUE,
         dimnames = list(p$barcodes, p$panel))
}

# The STRING network (version 12.5, human, functional network, combined
# score of 0.7 or more) of the airway genes at adjusted p < 0.01 with an
# absolute log2 fold change of 1 or more, as the STRING API returned it.
# A list of `genes`, the genes STRING mapped with their STRING ids, and
# `edges`, each pair of genes once with the combined score from 0 to 1.
string_network <- function() {
  s <- read_docs_json("string.json")
  list(
    genes = data.frame(gene = s$genes, string_id = s$stringId),
    edges = data.frame(
      source = s$genes[s$edges$a + 1],
      target = s$genes[s$edges$b + 1],
      score = s$edges$score
    )
  )
}

# The type 2 diabetes GWAS of GCST90468151, thinned, on hg38: one row per
# kept variant, by chromosome and position, with the columns chromosome,
# base_pair_location, p_value and rsid (kept for the variants with
# p < 1e-5, NA for the others). The extract holds every variant with
# p < 1e-3 and one variant per 3 Mb by 0.1 of -log10 p of the others; its
# p-values come from -log10 p rounded to 0.001.
gwas_t2d <- function() {
  meta <- read_docs_json("gwas-t2d.json")
  n <- sum(meta$counts)
  con <- file(docs_data("gwas-t2d.bin"), "rb")
  on.exit(close(con))
  pos <- readBin(con, "integer", n = n, size = 4, endian = "little")
  nlp <- readBin(con, "integer", n = n, size = 2, signed = FALSE,
                 endian = "little") / 1000
  rsid <- rep(NA_character_, n)
  rsid[meta$rsidAt + 1L] <- meta$rsid
  data.frame(
    chromosome = rep(meta$chromosomes, meta$counts),
    base_pair_location = pos,
    p_value = 10^-nlp,
    rsid = rsid
  )
}
