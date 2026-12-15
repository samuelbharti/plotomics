# manhattan(), manhattan_thin() and rainfall(): points along the genome.

genome_json <- function(w) {
  x <- w$preRenderHook(w)$x
  as.character(jsonlite::toJSON(x, auto_unbox = TRUE, null = "null", na = "null"))
}

# The strongest variants of six chromosomes in a GWAS of type 2 diabetes
# (GWAS Catalog GCST90468151, hg38).
t2d <- data.frame(
  chromosome = c(2, 6, 9, 10, 10, 12),
  base_pair_location = c(
    43304165, 20680447, 22133285, 92675916, 112995025, 4275678
  ),
  p_value = c(9.65e-09, 3.14e-08, 1.37e-09, 2.3e-08, 2.55e-41, 4.55e-19),
  rsid = c(
    "rs10179816", "rs9348441", "rs10965250", "rs35906730", "rs35198068",
    "rs76895963"
  )
)

# Fifteen variants in 3 kb around rs35198068, from the same GWAS.
near_lead <- data.frame(
  chrom = 10,
  pos = c(
    112994041, 112994312, 112994329, 112995025, 112995089, 112995098,
    112995403, 112995930, 112996110, 112996282, 112996320, 112996365,
    112996568, 112996678, 112996700
  ),
  p = c(
    1.33e-08, 3.37e-41, 1.69e-35, 2.55e-41, 0.932, 0.126, 0.707, 0.435,
    0.2, 8.87e-36, 0.00254, 0.572, 0.255, 0.91, 0.000988
  ),
  rsid = c(
    "rs34347733", "rs34872471", "rs7901695", "rs35198068", "rs565855914",
    "rs113562445", "rs142171284", "rs111970335", "rs189483932",
    "rs4506565", "rs139031044", "rs553239365", "rs557003284",
    "rs190785161", "rs117987174"
  )
)

test_that("manhattan() finds the columns of a GWAS Catalog file and sends -log10 p", {
  w <- manhattan(t2d)
  expect_s3_class(w, "genome")
  cols <- w$x$data$columns
  expect_identical(cols$chrom, c("2", "6", "9", "10", "10", "12"))
  expect_identical(cols$start, as.integer(t2d$base_pair_location))
  expect_equal(cols$value, -log10(t2d$p_value))
  expect_identical(cols$label, t2d$rsid)
  o <- w$x$options
  expect_identical(o$kind, "points")
  expect_identical(o$colorBy, "chromosome")
  expect_identical(o$chromColors, c("#2B5B8C", "#88AEDC"))
  expect_identical(o$pointSize, 3)
  expect_identical(o$assembly, "hg38")
  expect_identical(o$yLabel, "-log10 p")
  expect_identical(o$legendPosition, "none")
  expect_equal(o$refLines[[1]]$y, -log10(5e-8))
  expect_identical(o$refLines[[1]]$label, "p = 5e-8")
  expect_identical(o$refLines[[2]]$label, "p = 1e-5")
  expect_identical(w$sizingPolicy$defaultHeight, 420)
})

test_that("manhattan() labels the lead variant of each locus", {
  m <- manhattan(t2d)$x$data$meta
  # By p-value; every one of the six is under 5e-8 and its own locus.
  expect_identical(m$labelText, c(
    "rs35198068", "rs76895963", "rs10965250", "rs10179816", "rs35906730",
    "rs9348441"
  ))
  expect_identical(m$labelChrom, c("10", "12", "9", "2", "10", "6"))
  expect_equal(m$labelValue[[1]], -log10(2.55e-41))
  # Within 500 kb only the lead: the five variants under 5e-8 near
  # rs35198068 give one label.
  m <- manhattan(near_lead)$x$data$meta
  expect_identical(m$labelText, "rs35198068")
  expect_length(manhattan(t2d, label_p = NULL)$x$data$meta, 0L)
  m <- manhattan(t2d, label_p = 1e-10)$x$data$meta
  expect_identical(m$labelText, c("rs35198068", "rs76895963"))
  m <- manhattan(t2d, label_window = 3e7)$x$data$meta
  expect_false("rs35906730" %in% m$labelText)
})

test_that("manhattan() reads PLINK and REGENIE names and -log10 p", {
  plink <- data.frame(
    CHR = t2d$chromosome, SNP = t2d$rsid, BP = t2d$base_pair_location,
    P = t2d$p_value
  )
  w <- manhattan(plink)
  expect_equal(w$x$data$columns$value, -log10(t2d$p_value))
  expect_identical(w$x$data$columns$label, t2d$rsid)
  regenie <- data.frame(
    CHROM = t2d$chromosome, GENPOS = t2d$base_pair_location,
    ID = t2d$rsid, LOG10P = -log10(t2d$p_value)
  )
  w <- manhattan(regenie)
  expect_equal(w$x$data$columns$value, -log10(t2d$p_value))
  w <- manhattan(plink, p = "P", p_scale = "-log10")
  expect_equal(w$x$data$columns$value, t2d$p_value)
  no_label <- plink[c("CHR", "BP", "P")]
  w <- manhattan(no_label)
  expect_null(w$x$data$columns$label)
  expect_length(w$x$data$meta, 0L)
})

test_that("manhattan() leaves out bad p-values and draws p = 0 at the top", {
  d <- data.frame(
    chr = c("1", "2", "3", "4"), bp = c(1e6, 2e6, 3e6, 4e6),
    p = c(NA, 2, 0, 1e-10)
  )
  expect_warning(
    expect_warning(w <- manhattan(d), "2 p-value\\(s\\) of `p` missing or outside 0 to 1"),
    "1 p-value\\(s\\) of 0 are drawn at the highest -log10 p of the others, 10"
  )
  expect_identical(w$x$data$columns$chrom, c("3", "4"))
  expect_equal(w$x$data$columns$value, c(10, 10))
  expect_error(
    suppressWarnings(manhattan(data.frame(chr = 1, bp = 1, p = NA))),
    "no variant with a position and a p-value"
  )
})

test_that("manhattan() stops on bad input", {
  expect_error(manhattan(list(1)), "`data` has to be a data frame")
  expect_error(manhattan(t2d[0, ]), "`data` has to hold at least one row")
  expect_error(
    manhattan(data.frame(chrom = 1, pos = 1, beta = 0.1)),
    "no column of p-values; name it with `p`"
  )
  expect_error(manhattan(t2d, p = "nope"), "`p` has to name a column of `data`")
  expect_error(manhattan(t2d, label = "nope"), "`label` has to name a column")
  expect_error(manhattan(t2d, significance = 2), "single p-values between 0 and 1")
  expect_error(manhattan(t2d, label_p = 0), "`label_p` has to be a single p-value")
  expect_error(manhattan(t2d, label_window = -1), "`label_window` has to be")
  expect_error(manhattan(t2d, chrom_colors = "red"), "two colours")
  expect_error(manhattan(t2d, point_size = 0), "`point_size` has to be")
  expect_error(manhattan(t2d, p_scale = "log"), "should be one of")
})

test_that("manhattan() takes the options every genome plot takes", {
  w <- manhattan(t2d,
    significance = NULL, suggestive = 1e-6, chrom_colors = c("grey20", "red"),
    point_size = 5, chromosomes = 1:22, region = "chr10", y_domain = c(0, 50),
    title = "Type 2 diabetes GWAS", subtitle = "GCST90468151"
  )
  o <- w$x$options
  expect_length(o$refLines, 1L)
  expect_identical(o$refLines[[1]]$label, "p = 1e-6")
  expect_identical(o$chromColors, c("#333333", "red"))
  expect_identical(o$pointSize, 5)
  expect_identical(o$chromosomes, as.character(1:22))
  expect_identical(o$region, "chr10")
  expect_identical(o$yDomain, c(0, 50))
  expect_identical(o$title, "Type 2 diabetes GWAS")
  json <- genome_json(manhattan(t2d[1, ]))
  # One row stays arrays, and so do the colours and the lines.
  expect_match(json, '"chrom":\\["2"\\]')
  expect_match(json, '"chromColors":\\["#2B5B8C","#88AEDC"\\]')
  expect_match(json, '"labelText":\\["rs10179816"\\]')
})

test_that("manhattan() sends large columns as binary", {
  n <- 5000L
  d <- data.frame(
    chrom = rep(c("1", "2"), length.out = n),
    pos = seq_len(n) * 1000L + 1e8,
    p = seq(1e-9, 1, length.out = n)
  )
  x <- manhattan(d)$preRenderHook(manhattan(d))$x
  types <- vapply(x$schema$columns, `[[`, "", "dtype")
  names(types) <- vapply(x$schema$columns, `[[`, "", "name")
  expect_identical(types[["start"]], "int32")
  expect_identical(types[["value"]], "float32")
  expect_identical(x$schema$text[[1]]$name, "chrom")
})

test_that("manhattan_thin() keeps the strong variants and one per cell", {
  k <- manhattan_thin(near_lead, step = 0.5)
  expect_identical(rownames(k), as.character(c(1, 2, 3, 4, 6, 8, 10, 11, 15)))
  expect_identical(names(k), names(near_lead))
  # With the default grid, 0.1 in -log10 p: 0.932 and 0.91 share a cell.
  k <- manhattan_thin(near_lead)
  expect_false("rs565855914" %in% k$rsid)
  expect_true("rs190785161" %in% k$rsid)
  expect_identical(nrow(k), 14L)
  # Every variant under keep_p is kept, whatever the grid.
  k <- manhattan_thin(near_lead, keep_p = 1e-30, step = 100, bin_size = 1e9)
  expect_identical(k$rsid, c(
    "rs34872471", "rs7901695", "rs35198068", "rs4506565", "rs34347733"
  )[c(5, 1, 2, 3, 4)])
  # chr10 and 10 are one chromosome.
  d <- near_lead
  d$chrom <- rep(c("10", "chr10"), length.out = nrow(d))
  expect_identical(nrow(manhattan_thin(d, step = 0.5)), 9L)
  expect_warning(
    k <- manhattan_thin(rbind(near_lead, transform(near_lead[1, ], p = NA))),
    "1 p-value\\(s\\) of `p` missing or outside 0 to 1"
  )
  expect_identical(nrow(k), 14L)
  r <- data.frame(CHROM = 10, GENPOS = near_lead$pos, LOG10P = -log10(near_lead$p))
  expect_identical(nrow(manhattan_thin(r, step = 0.5)), 9L)
  expect_error(manhattan_thin(near_lead, keep_p = 0), "`keep_p` has to be")
  expect_error(manhattan_thin(near_lead, bin_size = 0), "`bin_size` has to be")
  expect_error(manhattan_thin(near_lead, step = -1), "`step` has to be")
  expect_error(manhattan_thin(1), "`data` has to be a data frame")
})

# SNVs of the breast cancer TCGA-A8-A08B, from brca.maf.gz in maftools
# (hg19): five on chromosome 17 and four on chromosome 8.
brca <- data.frame(
  Hugo_Symbol = rep(c("KRT23", "TBC1D31"), c(5, 4)),
  Chromosome = c("17", "17", "17", "17", "17", "8", "8", "8", "8"),
  Start_Position = c(
    39094891, 39094915, 39095031, 39095172, 39095267, 124090377,
    124090506, 124091009, 124091018
  ),
  Reference_Allele = c("C", "C", "C", "C", "C", "G", "G", "G", "G"),
  Tumor_Seq_Allele2 = c("T", "T", "G", "T", "T", "A", "C", "A", "A"),
  Tumor_Sample_Barcode = "TCGA-A8-A08B"
)

test_that("rainfall() draws the distance to the previous SNV by class", {
  w <- rainfall(brca, assembly = "hg19")
  expect_s3_class(w, "genome")
  cols <- w$x$data$columns
  # By chromosome, then position; the first of each has no distance.
  expect_identical(cols$chrom, c("17", "17", "17", "17", "8", "8", "8"))
  expect_identical(cols$start, c(
    39094915, 39095031, 39095172, 39095267, 124090506, 124091009, 124091018
  ))
  expect_identical(cols$value, c(24, 116, 141, 95, 129, 503, 9))
  # G>C reads C>G and G>A reads C>T on the pyrimidine strand.
  expect_identical(cols$group, c("C>T", "C>G", "C>T", "C>T", "C>G", "C>T", "C>T"))
  expect_identical(cols$label, c(
    "KRT23 C>T", "KRT23 C>G", "KRT23 C>T", "KRT23 C>T", "TBC1D31 G>C",
    "TBC1D31 G>A", "TBC1D31 G>A"
  ))
  expect_identical(w$x$data$meta$groups, c("C>A", "C>G", "C>T", "T>A", "T>C", "T>G"))
  expect_null(w$x$data$meta$groupColors)
  o <- w$x$options
  expect_identical(o$kind, "points")
  expect_identical(o$yScale, "log")
  expect_identical(o$colorBy, "group")
  expect_identical(o$pointSize, 4)
  expect_identical(o$yLabel, "intermutation distance (bp)")
  expect_identical(o$legendTitle, "substitution")
})

test_that("rainfall() picks one sample and skips other variants", {
  two <- rbind(brca, transform(brca, Tumor_Sample_Barcode = "S2"))
  expect_error(rainfall(two), 'holds 2 samples; pick one with `sample`, such as "TCGA-A8-A08B"')
  expect_identical(
    rainfall(two, sample = "S2")$x$data$columns$value,
    c(24, 116, 141, 95, 129, 503, 9)
  )
  expect_error(rainfall(two, sample = "S3"), 'no sample "S3"')
  # An insertion, added for the test.
  indel <- rbind(brca, data.frame(
    Hugo_Symbol = "KRT23", Chromosome = "17", Start_Position = 39094900,
    Reference_Allele = "-", Tumor_Seq_Allele2 = "A",
    Tumor_Sample_Barcode = "TCGA-A8-A08B"
  ))
  expect_identical(rainfall(indel)$x$data$columns$value, c(24, 116, 141, 95, 129, 503, 9))
  # Two intergenic SNVs of chromosome 1 of the same tumour: no gene name.
  igr <- data.frame(
    Hugo_Symbol = "Unknown", Chromosome = "1",
    Start_Position = c(11383606, 11603178), Reference_Allele = c("G", "C"),
    Tumor_Seq_Allele2 = c("C", "T")
  )
  w <- rainfall(igr, assembly = "hg19")
  expect_identical(w$x$data$columns$value, 219572)
  expect_identical(w$x$data$columns$label, "C>T")
  # A VCF-like table made up for the test.
  vcf <- data.frame(
    CHROM = c("chr1", "chr1", "chr1"), POS = c(100, 150, 150),
    REF = c("A", "C", "C"), ALT = c("G", "T", "A")
  )
  w <- rainfall(vcf)
  # Two SNVs at one position: the distance of 0 has no place on a log axis.
  expect_identical(w$x$data$columns$value, 50)
  expect_identical(w$x$data$columns$label, "C>T")
  expect_error(rainfall(vcf, sample = "x"), "`sample` needs a sample column")
})

test_that("rainfall() stops on bad input and takes class colours", {
  cols <- c("#1f77b4", "#ff7f0e", "#2ca02c", "#d62728", "#9467bd", "#8c564b")
  w <- rainfall(brca, class_colors = cols, y_domain = c(1, 1e6))
  expect_identical(w$x$data$meta$groupColors, cols)
  expect_identical(w$x$options$yDomain, c(1, 1e6))
  expect_error(rainfall(brca, class_colors = "red"), "six colours")
  expect_error(rainfall(brca, y_domain = c(0, 10)), "two distances above 0")
  expect_error(rainfall(list()), "`variants` has to be a data frame")
  expect_error(rainfall(brca[c("Chromosome", "Start_Position")]), "no column of reference bases")
  expect_error(
    rainfall(transform(brca, Tumor_Seq_Allele2 = "-")),
    "no single base substitution"
  )
  expect_error(rainfall(brca[1, ]), "no two substitutions on one chromosome")
  json <- genome_json(rainfall(brca[1:2, ]))
  expect_match(json, '"value":\\[24\\]')
  expect_match(json, '"groups":\\["C>A","C>G","C>T","T>A","T>C","T>G"\\]')
})

test_that("rainfall() names the change of bases with spaces around them", {
  spaced <- transform(brca,
    Reference_Allele = paste0(" ", tolower(Reference_Allele)),
    Tumor_Seq_Allele2 = paste0(Tumor_Seq_Allele2, " ")
  )
  expect_identical(
    rainfall(spaced, assembly = "hg19")$x$data$columns$label,
    rainfall(brca, assembly = "hg19")$x$data$columns$label
  )
  expect_identical(
    rainfall(spaced, assembly = "hg19")$x$data$columns$label[[5]],
    "TBC1D31 G>C"
  )
})

# The 22 SNVs of TCGA-A8-A08B on chromosome 8 at 124.1 Mb, from
# brca.maf.gz in maftools (hg19): one kataegis focus, as maftools finds it.
kat8 <- data.frame(
  Chromosome = "8",
  Start_Position = c(
    124090377, 124090506, 124091009, 124091018, 124091656, 124091805,
    124091827, 124091831, 124092011, 124092129, 124092228, 124093190,
    124094558, 124094929, 124095002, 124095118, 124095583, 124096160,
    124096205, 124096282, 124096356, 124096810
  ),
  Reference_Allele = "G",
  Tumor_Seq_Allele2 = c("A", "C", rep("A", 20)),
  Tumor_Sample_Barcode = "TCGA-A8-A08B"
)

test_that("kataegis() finds runs of six or more SNVs with a mean distance of 1 kb or less", {
  k <- kataegis(kat8)
  expect_identical(names(k), c("chrom", "start", "end", "size", "snvs", "mean_distance"))
  expect_identical(k$chrom, "8")
  expect_identical(k$start, 124090377)
  expect_identical(k$end, 124096810)
  expect_identical(k$size, 6433)
  expect_identical(k$snvs, 22L)
  expect_equal(k$mean_distance, 6433 / 21)
  # Made up for the test: six SNVs 500 bp from the next, then one 5 kb on.
  six <- data.frame(
    CHROM = "3", POS = 1e6 + c(0, 500, 1000, 1500, 2000, 2500, 7500),
    REF = "C", ALT = "T"
  )
  k <- kataegis(six)
  expect_identical(k$snvs, 6L)
  expect_identical(k$end, 1002500)
  # Five are too few, and a mean of 1,001 bp is too far.
  expect_identical(nrow(kataegis(six[1:5, ])), 0L)
  far <- transform(six, POS = 1e6 + (0:6) * 1001)
  expect_identical(nrow(kataegis(far)), 0L)
  expect_identical(nrow(kataegis(far, max_distance = 1001)), 1L)
  expect_identical(kataegis(six, min_snvs = 7)$snvs, integer(0))
  # A focus of exactly six right after another on the same chromosome.
  two <- rbind(
    transform(six[1:6, ], POS = POS),
    transform(six[1:6, ], POS = POS + 1e6)
  )
  k <- kataegis(two)
  expect_identical(k$start, c(1e6, 2e6))
  expect_identical(k$snvs, c(6L, 6L))
  # Foci in the order of the chromosomes, 1 to 22, then X.
  many <- rbind(
    transform(six[1:6, ], CHROM = "X"), transform(six[1:6, ], CHROM = "17"),
    transform(six[1:6, ], CHROM = "chr8")
  )
  expect_identical(kataegis(many)$chrom, c("chr8", "17", "X"))
  expect_error(kataegis(six, min_snvs = 1), "`min_snvs` has to be a whole number")
  expect_error(kataegis(six, min_snvs = 6.5), "`min_snvs` has to be a whole number")
  expect_error(kataegis(six, max_distance = 0), "`max_distance` has to be")
  expect_error(kataegis(list()), "`variants` has to be a data frame")
})

test_that("rainfall() marks each kataegis focus with its chromosome and size", {
  w <- rainfall(rbind(brca, transform(kat8, Hugo_Symbol = "TBC1D31")),
    assembly = "hg19"
  )
  m <- w$x$data$meta
  expect_identical(m$regionChrom, "8")
  expect_identical(m$regionStart, 124090377)
  expect_identical(m$regionEnd, 124096810)
  expect_identical(m$regionText, "chr8, 6.4 kb")
  # One focus still goes as arrays.
  expect_match(genome_json(w), '"regionText":\\["chr8, 6.4 kb"\\]')
  # The focus with the most SNVs comes first, for its label.
  six <- data.frame(
    Chromosome = "3", Start_Position = 1e6 + c(0, 50, 100, 150, 200, 250),
    Reference_Allele = "C", Tumor_Seq_Allele2 = "T",
    Tumor_Sample_Barcode = "TCGA-A8-A08B"
  )
  m <- rainfall(rbind(six, kat8), assembly = "hg19")$x$data$meta
  expect_identical(m$regionText, c("chr8, 6.4 kb", "chr3, 250 bp"))
  expect_null(rainfall(kat8, kataegis = FALSE)$x$data$meta$regionChrom)
  expect_null(rainfall(brca)$x$data$meta$regionChrom)
  expect_error(rainfall(kat8, kataegis = NA), "`kataegis` has to be TRUE or FALSE")
})
