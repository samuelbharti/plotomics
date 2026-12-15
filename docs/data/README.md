# Demo data

These files hold the data of the demos on the landing page, of the gallery pictures in `docs/gallery/`, and of the dev page in `pkg-js/dev/`. Each is a small extract of a public data set. They are not part of the R, Python or npm packages.

The docs deploy copies them to `data/` next to the landing page, `scripts/landing-thumbnails.mjs` serves them at `data/` while it draws the gallery, and the dev server serves them at `/data/` (see `pkg-js/vite.config.ts`). `pkg-js/dev/real-data.ts` reads them and builds each plot.

## Files

| File | Size | Contents | Source |
| --- | --- | --- | --- |
| `pbmc.json` | 424,588 B | 2,638 cells: barcodes, UMAP, cell type, lineage, counts, seven marker genes, the neighbour graph, a 49-gene marker panel summed by cell type, violin densities, genes detected by cell type, and the correlation of the panel genes | PBMC 3k |
| `pbmc-panel.f32` | 517,048 B | the 49-gene panel for every cell, cells by genes, little-endian float32 | PBMC 3k |
| `airway.json` | 583,297 B | the DESeq2 result of every tested gene, and the z-scores of the 40 top genes in each sample | airway |
| `laml.json` | 37,013 B | the 60 most mutated genes by patient, the variants of six genes along their proteins, and overall survival by FAB subtype | TCGA LAML |
| `laml-cn.json` | 264,641 B | the CBS segments of TCGA-AB-3009, and those of the 191 patients of the cohort, with the number of probes or markers and the segment mean of each | TCGA LAML, hg19 |
| `laml-gistic.json` | 288,001 B | the 5,972 regions of a GISTIC 2.0 run with their G-score and -log10 q-value, and its 16 peaks with their cytoband, wide peak limits, q-value and genes | TCGA LAML, hg19 |
| `laml-variants.json` | 90,579 B | the 2,207 somatic variants of the 193 patients of the cohort: the chromosome, position, gene, class, patient and protein change of each | TCGA LAML, hg19 |
| `brca-snv.json` | 41,686 B | the 1,913 SNVs of one breast cancer, TCGA-A8-A08B: the chromosome, position, reference base and alternative base of each, and its seven kataegis foci | TCGA BRCA, hg19 |
| `gwas-t2d.bin` | 264,282 B | the positions of 44,047 variants of a GWAS of type 2 diabetes, little-endian uint32, then their -log10 p times 1,000, rounded, little-endian uint16, by chromosome and position | GWAS Catalog GCST90468151, hg38 |
| `gwas-t2d.json` | 14,950 B | the study, the number of variants in the file and of each chromosome in the extract, and the rsID of each variant with p < 1e-5 | GWAS Catalog GCST90468151, hg38 |
| `sbs.json` | 3,858 B | the SNVs in each of the 96 trinucleotide contexts, for the whole cohort and for each FAB subtype, with the number of patients and SNVs in each | TCGA LAML, hg19 |
| `aml1-clones.json` | 10,009 B | the five clones of AML1, the parent and colour of each, and its cell fraction in the primary tumour and at relapse in percent; and the 378 variants, with their cluster, gene, driver flag and variant allele frequency in each sample in percent | AML1 |
| `visium.json` | 64,260 B | 2,688 spots in the pixels of the image, their brain region, and the expression of Hpca and Mbp | Visium mouse brain |
| `visium-hne.jpg` | 135,582 B | the H&E image, cropped to the spots and scaled to 800 px tall | Visium mouse brain |
| `hic.json` | 5,177 B | the region, chr17:65,280,000-70,400,000 in 512 bins of 10 kb, and the balancing weight of each bin | HFF Micro-C |
| `hic-counts.u16` | 262,656 B | the raw contact counts of the upper triangle, row by row, little-endian uint16 | HFF Micro-C |
| `string.json` | 33,819 B | the 876 airway genes at adjusted p < 0.01 with an absolute log2 fold change of 1 or more: the 788 that STRING maps, their STRING ids, and the 661 links between them at a combined score of 0.7 or more | STRING, airway |
| `string-scale.json` | 247,988 B | the 3,731 airway genes at adjusted p < 0.05 that map to STRING, their log2 fold change, and the 14,182 links between them at a combined score of 700 or more, on the 0 to 1000 scale of the bulk files | STRING, airway |

The files add up to 3,289,434 bytes. The balanced contact of bins i and j is `count * weight[i] * weight[j]`, as cooler computes it. In both STRING files the links name the genes by their index in `genes`, from 0, and each pair of genes appears once.

## Sources and terms

PBMC 3k is the 10x Genomics data set of 3k peripheral blood mononuclear cells from a healthy donor, under CC BY 4.0, as processed in the scanpy PBMC 3k tutorial. scanpy downloads the processed file with `scanpy.datasets.pbmc3k_processed()`.

airway is the Bioconductor data package `airway` (LGPL): RNA-seq of four airway smooth muscle cell lines, with and without dexamethasone, from Himes et al. 2014, PLoS ONE 9(6): e99625. `make_data.R` tests it with DESeq2, with the design `~ cell + dex`.

TCGA LAML is the somatic mutation and clinical data of the TCGA acute myeloid leukaemia study (Cancer Genome Atlas Research Network, N Engl J Med 2013; 368: 2059-2074), as shipped in the R package maftools (MIT). The protein domains of the lollipops come from maftools too. The mutation spectrum in `sbs.json` counts the 2,002 SNVs of the same mutation table, which is on GRCh37. The copy number segments and the GISTIC 2.0 run in `laml-cn.json` and `laml-gistic.json` are the copy number files maftools ships for the cohort, on hg19: `TCGA.AB.3009.hg19.seg.txt`, `LAML_CBS_segments.tsv.gz`, `scores.gistic`, `all_lesions.conf_99.txt`, `amp_genes.conf_99.txt` and `del_genes.conf_99.txt`. `make_laml_cn.py` names chromosome 23 X and keeps every position and value as the files give them. `laml-variants.json` holds every row of `tcga_laml.maf.gz`; `make_laml_variants.py` keeps the chromosome as the file gives it, 23 for X. The bands of the karyotype in `pkg-js/src/core/cytobands.ts` are the cytoband tables `hg19_cytobands.tsv.gz` and `hg38_cytobands.tsv.gz` that maftools ships, written by `scripts/make_cytobands.py`.

TCGA BRCA is the breast cancer study of TCGA. `brca-snv.json` holds the SNVs of `brca.maf.gz`, as shipped in the R package maftools (MIT), all from the tumour TCGA-A8-A08B, on hg19, which the positions of its genes match. `make_brca_snv.py` keeps every row of variant type SNP and changes nothing. It adds the kataegis foci of the SNVs as `kataegis()` of the Python package finds them, from `pkg-py/src/plotomics/_kataegis.py`.

The type 2 diabetes GWAS is study GCST90468151 of the GWAS Catalog: type 2 diabetes in 394,626 UK Biobank participants of European ancestry, analysed with Quickdraws, from Loya et al. 2025, Nature Genetics 57(2): 461-468, doi:10.1038/s41588-024-02044-7. `make_gwas_t2d.py` reads its harmonised summary statistics, `GCST90468151.h.tsv.gz` (GWAS-SSF, GRCh38, 12,781,522 variants on chromosomes 1 to 22), from <https://ftp.ebi.ac.uk/pub/databases/gwas/summary_statistics/GCST90468001-GCST90469000/GCST90468151/harmonised/GCST90468151.h.tsv.gz>. The GWAS Catalog lists the summary statistics of this study under CC0 1.0 (<https://creativecommons.org/publicdomain/zero/1.0/>). The extract keeps every variant with p < 1e-3, and of the others the one with the smallest p-value in each cell of 3 Mb by 0.1 of -log10 p, as `manhattan_thin()` does with a coarser grid.

AML1 is a relapsed acute myeloid leukaemia from Ding et al. 2012, Nature 481(7382): 506-510, doi:10.1038/nature10738, sampled at diagnosis and at relapse, as shipped in the R package clonevol (GPL-3) as `data(aml1)`: Dang HX, White BS, Foltz SM et al., ClonEvol: clonal ordering and visualization in cancer sequencing, Annals of Oncology 28(12): 3076-3082, 2017, doi:10.1093/annonc/mdx517. clonevol is at <https://github.com/hdng/clonevol>, version 0.99.11. `aml1-clones.json` is modified from `data(aml1)`: `make_clonevol.R` runs clonevol's `generateFishplotInputs()` on the clonal models that `data(aml1)` holds and keeps the first model, and keeps five columns of the variant table (`cluster`, `gene`, `is.driver`, `P.vaf` and `R.vaf`).

hg19 is the UCSC hg19 (GRCh37) genome sequence, `hg19.2bit` from <https://hgdownload.soe.ucsc.edu/goldenPath/hg19/bigZips/>, whose README says that all the files there are freely available for public use. `make_laml_sbs.py` reads the base before and after each SNV from it; the reference base matches the mutation table at all 2,002 SNVs. Each SNV is counted on the strand where its reference base is C or T, so the change of a G or an A is read on the other strand. Nothing of the genome is committed.

The Visium mouse brain is the 10x Genomics Visium H&E section of an adult mouse brain (V1_Adult_Mouse_Brain), under CC BY 4.0, as processed for the squidpy tutorials, with its region clusters. squidpy downloads it with `squidpy.datasets.visium_hne_adata()`, from <https://exampledata.scverse.org/squidpy/visium_hne_adata.h5ad>. The slide around the tissue is grey in that image, so `make_visium.py` divides the image by the colour of a strip along its top edge: the slide turns white and the stain gets brighter by the same factor.

HFF Micro-C is the Micro-C map of human foreskin fibroblasts from Krietenstein et al. 2020, Molecular Cell 78(3): 554-565.e7, in the cooltools test data (`test.mcool`, chromosomes 2 and 17 on hg38). cooltools downloads it with `cooltools.download_data("HFF_MicroC")`, from <https://osf.io/3h9js/download>. The OSF project of the test data states no licence. The 4D Nucleome (4DN) Data Portal lists the HFF Micro-C of this paper among its data sets, and the 4DN Data Release and Use Policy lets users download and analyse public 4DN data and publish their results. The policy asks for citation of the 4DN white paper (doi:10.1038/nature23884) and of the 4DN Data Portal paper (doi:10.1038/s41467-022-29697-4), next to Krietenstein et al. 2020.

STRING is a database of known and predicted protein-protein interactions, version 12.5, human (NCBI taxon 9606): Szklarczyk D, Nastou K, Koutrouli M, Kirsch R, Mehryary F, Hachilif R, Hu D, Peluso ME, Huang Q, Fang T, Doncheva NT, Pyysalo S, Bork P, Jensen LJ, von Mering C. The STRING database in 2025: protein networks with directionality of regulation. Nucleic Acids Res. 2025;53(D1):D730-D737. PMID 39558183. STRING states at <https://string-db.org/cgi/access> that all its data and download files are freely available under the Creative Commons Attribution 4.0 (CC BY 4.0) license, on the condition that users cite STRING and indicate if they modified the material. Both files are modified from STRING. `string.json` holds the answers of the `get_string_ids` and `network` methods of the STRING API at the version address <https://version-12-5.string-db.org>, for the functional network at a combined score of 0.7 or more, with the gene symbols of the airway table in place of the STRING names, one protein for each gene and each pair of genes once. `string-scale.json` comes from the bulk files `9606.protein.links.v12.5.txt.gz`, `9606.protein.info.v12.5.txt.gz` and `9606.protein.aliases.v12.5.txt.gz` of <https://string-db.org/cgi/download>: a gene maps to the protein of the same preferred name, else to the one protein with the gene as an HGNC or UniProt gene name alias, and the file keeps the links of a combined score of 700 or more between mapped genes, with the gene symbols of the airway table.

The genome viewer demo commits no data. igv.js loads the hg38 genome and its RefSeq genes from the genome list at igv.org, and the CTCF ChIP-seq fold change of HFF cells from ENCODE (file ENCFF761RHS, experiment ENCSR000DWQ) from the public ENCODE bucket. ENCODE asks users to cite its data as set out at <https://www.encodeproject.org/help/citing-encode/>.

## Rebuild

The scripts are in `scripts/demo-data/`. The Python scripts take their input files and the output folder; the R scripts read installed packages and take only the output folder. The header of each script gives its peak memory, which is under 1 GB for all eleven.

```sh
# PBMC 3k: pbmc.json, pbmc-panel.f32
uv run --with anndata --with scipy python scripts/demo-data/make_pbmc.py \
    <pbmc3k_processed.h5ad> docs/data

# airway and TCGA LAML: airway.json, laml.json
# Needs the R packages DESeq2, airway, SummarizedExperiment, maftools,
# survival and jsonlite.
Rscript scripts/demo-data/make_data.R docs/data

# AML1 from clonevol: aml1-clones.json
# Needs clonevol, from remotes::install_github("hdng/clonevol"), and
# jsonlite.
Rscript scripts/demo-data/make_clonevol.R docs/data

# TCGA LAML mutation spectrum: sbs.json
# The two maftools files are in the folder that
#   Rscript -e 'cat(system.file("extdata", package = "maftools"))'
# prints; hg19.2bit is the UCSC file named above.
uv run python scripts/demo-data/make_laml_sbs.py \
    <tcga_laml.maf.gz> <tcga_laml_annot.tsv> <hg19.2bit> docs/data

# TCGA LAML copy number: laml-cn.json, laml-gistic.json
# The maftools folder is the one that
#   Rscript -e 'cat(system.file("extdata", package = "maftools"))'
# prints.
uv run python scripts/demo-data/make_laml_cn.py <maftools_extdata> docs/data

# TCGA LAML variants: laml-variants.json
uv run python scripts/demo-data/make_laml_variants.py <maftools_extdata> docs/data

# TCGA BRCA SNVs: brca-snv.json
# brca.maf.gz is in the same maftools folder.
uv run python scripts/demo-data/make_brca_snv.py <brca.maf.gz> docs/data

# Type 2 diabetes GWAS: gwas-t2d.bin, gwas-t2d.json
# GCST90468151.h.tsv.gz is the 423 MB file named above.
uv run --with pandas python scripts/demo-data/make_gwas_t2d.py \
    <GCST90468151.h.tsv.gz> docs/data

# Visium: visium.json, visium-hne.jpg
uv run --with anndata --with pillow python scripts/demo-data/make_visium.py \
    <visium_hne_adata.h5ad> docs/data

# Micro-C: hic.json, hic-counts.u16
uv run --with cooler python scripts/demo-data/make_hic.py \
    <test.mcool> docs/data

# STRING: string.json from the STRING API, in two calls
uv run python scripts/demo-data/make_string.py api \
    docs/data/airway.json docs/data
# STRING: string-scale.json from the bulk files named above, in
# <string_dir>, and the network of every mapped airway gene in
# <full_out.json> for a local scale run
uv run python scripts/demo-data/make_string.py bulk \
    docs/data/airway.json <string_dir> docs/data <full_out.json>
```

After a rebuild, redraw the gallery with `node scripts/landing-thumbnails.mjs`.
