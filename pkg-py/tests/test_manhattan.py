"""Manhattan, manhattan_thin and Rainfall: points along the genome."""

import doctest
import math
import warnings

import numpy as np
import pandas as pd
import pytest

import plotomics
from plotomics import Manhattan, Rainfall, kataegis, manhattan_thin
from plotomics import manhattan as manhattan_module

# The strongest variants of six chromosomes in a GWAS of type 2 diabetes
# (GWAS Catalog GCST90468151, hg38).
T2D = pd.DataFrame(
    {
        "chromosome": [2, 6, 9, 10, 10, 12],
        "base_pair_location": [
            43304165,
            20680447,
            22133285,
            92675916,
            112995025,
            4275678,
        ],
        "p_value": [9.65e-09, 3.14e-08, 1.37e-09, 2.3e-08, 2.55e-41, 4.55e-19],
        "rsid": [
            "rs10179816",
            "rs9348441",
            "rs10965250",
            "rs35906730",
            "rs35198068",
            "rs76895963",
        ],
    }
)

# Fifteen variants in 3 kb around rs35198068, from the same GWAS.
NEAR_LEAD = pd.DataFrame(
    {
        "chrom": [10] * 15,
        "pos": [
            112994041,
            112994312,
            112994329,
            112995025,
            112995089,
            112995098,
            112995403,
            112995930,
            112996110,
            112996282,
            112996320,
            112996365,
            112996568,
            112996678,
            112996700,
        ],
        "p": [
            1.33e-08,
            3.37e-41,
            1.69e-35,
            2.55e-41,
            0.932,
            0.126,
            0.707,
            0.435,
            0.2,
            8.87e-36,
            0.00254,
            0.572,
            0.255,
            0.91,
            0.000988,
        ],
        "rsid": [
            "rs34347733",
            "rs34872471",
            "rs7901695",
            "rs35198068",
            "rs565855914",
            "rs113562445",
            "rs142171284",
            "rs111970335",
            "rs189483932",
            "rs4506565",
            "rs139031044",
            "rs553239365",
            "rs557003284",
            "rs190785161",
            "rs117987174",
        ],
    }
)

# SNVs of the breast cancer TCGA-A8-A08B, from brca.maf.gz in maftools
# (hg19): five on chromosome 17 and four on chromosome 8.
BRCA = pd.DataFrame(
    {
        "Hugo_Symbol": ["KRT23"] * 5 + ["TBC1D31"] * 4,
        "Chromosome": ["17"] * 5 + ["8"] * 4,
        "Start_Position": [
            39094891,
            39094915,
            39095031,
            39095172,
            39095267,
            124090377,
            124090506,
            124091009,
            124091018,
        ],
        "Reference_Allele": ["C"] * 5 + ["G"] * 4,
        "Tumor_Seq_Allele2": ["T", "T", "G", "T", "T", "A", "C", "A", "A"],
        "Tumor_Sample_Barcode": ["TCGA-A8-A08B"] * 9,
    }
)
BRCA_DIST = [24, 116, 141, 95, 129, 503, 9]


def _column(w, name):
    """A packed numeric column of a widget, as a numpy array."""
    for spec in w.schema["columns"]:
        if spec["name"] == name:
            dtype = np.dtype(spec["dtype"]).newbyteorder("<")
            return np.frombuffer(
                w.buffer,
                dtype=dtype,
                count=spec["length"],
                offset=spec["byteOffset"],
            )
    raise KeyError(name)


def test_manhattan_finds_the_columns_of_a_gwas_catalog_file():
    w = Manhattan(T2D)
    cols = w.data["columns"]
    assert cols["chrom"] == ["2", "6", "9", "10", "10", "12"]
    assert cols["label"] == T2D["rsid"].tolist()
    start = _column(w, "start")
    assert start.dtype == np.uint32
    assert start.tolist() == T2D["base_pair_location"].tolist()
    value = _column(w, "value")
    assert value.dtype == np.float32
    np.testing.assert_allclose(value, -np.log10(T2D["p_value"]), rtol=1e-6)
    o = w.options
    assert o["kind"] == "points"
    assert o["colorBy"] == "chromosome"
    assert o["chromColors"] == ["#2B5B8C", "#88AEDC"]
    assert o["pointSize"] == 3
    assert o["assembly"] == "hg38"
    assert o["yLabel"] == "-log10 p"
    assert o["legendPosition"] == "none"
    assert o["refLines"] == [
        {"y": -math.log10(5e-8), "label": "p = 5e-8"},
        {"y": 5.0, "label": "p = 1e-5"},
    ]
    assert w._height == 420


def test_manhattan_labels_the_lead_variant_of_each_locus():
    m = Manhattan(T2D).data["meta"]
    assert m["labelText"] == [
        "rs35198068",
        "rs76895963",
        "rs10965250",
        "rs10179816",
        "rs35906730",
        "rs9348441",
    ]
    assert m["labelChrom"] == ["10", "12", "9", "2", "10", "6"]
    assert m["labelValue"][0] == pytest.approx(-math.log10(2.55e-41))
    # Within 500 kb only the lead.
    assert Manhattan(NEAR_LEAD).data["meta"]["labelText"] == ["rs35198068"]
    assert Manhattan(T2D, label_p=None).data["meta"] == {}
    m = Manhattan(T2D, label_p=1e-10).data["meta"]
    assert m["labelText"] == ["rs35198068", "rs76895963"]
    m = Manhattan(T2D, label_window=3e7).data["meta"]
    assert "rs35906730" not in m["labelText"]


def test_manhattan_reads_plink_and_regenie_names_and_log10_p():
    plink = {
        "CHR": T2D["chromosome"].tolist(),
        "SNP": T2D["rsid"].tolist(),
        "BP": T2D["base_pair_location"].tolist(),
        "P": T2D["p_value"].tolist(),
    }
    w = Manhattan(plink)
    np.testing.assert_allclose(
        _column(w, "value"), -np.log10(T2D["p_value"]), rtol=1e-6
    )
    assert w.data["columns"]["label"] == plink["SNP"]
    regenie = {
        "CHROM": plink["CHR"],
        "GENPOS": plink["BP"],
        "ID": plink["SNP"],
        "LOG10P": (-np.log10(T2D["p_value"])).tolist(),
    }
    w = Manhattan(regenie)
    np.testing.assert_allclose(
        _column(w, "value"), -np.log10(T2D["p_value"]), rtol=1e-6
    )
    w = Manhattan(plink, p="P", p_scale="-log10")
    # float32 holds 2.55e-41 to four digits.
    np.testing.assert_allclose(_column(w, "value"), T2D["p_value"], rtol=1e-4)
    w = Manhattan({k: plink[k] for k in ("CHR", "BP", "P")})
    assert "label" not in w.data["columns"]
    assert w.data["meta"] == {}
    pl = pytest.importorskip("polars")
    w = Manhattan(pl.DataFrame(plink))
    assert w.data["columns"]["chrom"] == ["2", "6", "9", "10", "10", "12"]


def test_manhattan_leaves_out_bad_p_values_and_draws_p_0_at_the_top():
    d = {
        "chr": ["1", "2", "3", "4"],
        "bp": [1e6, 2e6, 3e6, 4e6],
        "p": [None, 2, 0, 1e-10],
    }
    with warnings.catch_warnings(record=True) as rec:
        warnings.simplefilter("always")
        w = Manhattan(d)
    messages = [str(r.message) for r in rec]
    assert "2 p-value(s) of `p` missing or outside 0 to 1 are left out." in messages
    assert (
        "1 p-value(s) of 0 are drawn at the highest -log10 p of the others, 10."
        in messages
    )
    assert w.data["columns"]["chrom"] == ["3", "4"]
    np.testing.assert_allclose(_column(w, "value"), [10, 10])
    with pytest.raises(ValueError, match="no variant with a position and a p-value"):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            Manhattan({"chr": [1], "bp": [1], "p": [None]})


def test_manhattan_stops_on_bad_input():
    with pytest.raises(ValueError, match="no column of p-values; name it with `p`"):
        Manhattan({"chrom": [1], "pos": [1], "beta": [0.1]})
    with pytest.raises(ValueError, match="`p` has to name a column of `data`"):
        Manhattan(T2D, p="nope")
    with pytest.raises(ValueError, match="`label` has to name a column"):
        Manhattan(T2D, label="nope")
    with pytest.raises(ValueError, match="`significance` has to be a single p-value"):
        Manhattan(T2D, significance=2)
    with pytest.raises(ValueError, match="`label_p` has to be a single p-value"):
        Manhattan(T2D, label_p=0)
    with pytest.raises(ValueError, match="`label_window` has to be"):
        Manhattan(T2D, label_window=-1)
    with pytest.raises(ValueError, match="two colours"):
        Manhattan(T2D, chrom_colors="red")
    with pytest.raises(ValueError, match="`point_size` has to be"):
        Manhattan(T2D, point_size=0)
    with pytest.raises(ValueError, match="p_scale"):
        Manhattan(T2D, p_scale="log")
    with pytest.raises(ValueError, match="at least one row"):
        Manhattan(T2D.iloc[0:0])


def test_manhattan_takes_the_options_every_genome_plot_takes():
    w = Manhattan(
        T2D,
        significance=None,
        suggestive=1e-6,
        chrom_colors=["grey", "red"],
        point_size=5,
        chromosomes=range(1, 23),
        region="chr10",
        y_domain=(0, 50),
        title="Type 2 diabetes GWAS",
        subtitle="GCST90468151",
    )
    o = w.options
    assert o["refLines"] == [{"y": 6.0, "label": "p = 1e-6"}]
    assert o["chromColors"] == ["grey", "red"]
    assert o["pointSize"] == 5
    assert o["chromosomes"] == [str(i) for i in range(1, 23)]
    assert o["region"] == "chr10"
    assert o["yDomain"] == [0, 50]
    assert o["title"] == "Type 2 diabetes GWAS"


def test_manhattan_thin_keeps_the_strong_variants_and_one_per_cell():
    k = manhattan_thin(NEAR_LEAD, step=0.5)
    assert k.index.tolist() == [0, 1, 2, 3, 5, 7, 9, 10, 14]
    assert k.columns.tolist() == NEAR_LEAD.columns.tolist()
    # With the default grid, 0.1 in -log10 p: 0.932 and 0.91 share a cell.
    k = manhattan_thin(NEAR_LEAD)
    assert "rs565855914" not in k["rsid"].tolist()
    assert "rs190785161" in k["rsid"].tolist()
    assert len(k) == 14
    k = manhattan_thin(NEAR_LEAD, keep_p=1e-30, step=100, bin_size=1e9)
    assert k["rsid"].tolist() == [
        "rs34347733",
        "rs34872471",
        "rs7901695",
        "rs35198068",
        "rs4506565",
    ]
    # chr10 and 10 are one chromosome.
    d = NEAR_LEAD.copy()
    d["chrom"] = ["10", "chr10"] * 7 + ["10"]
    assert len(manhattan_thin(d, step=0.5)) == 9
    # A dict, a polars frame and a pyarrow table give back their own kind.
    as_dict = {c: NEAR_LEAD[c].tolist() for c in NEAR_LEAD.columns}
    k = manhattan_thin(as_dict, step=0.5)
    assert (
        k["rsid"].tolist()
        == NEAR_LEAD["rsid"].iloc[[0, 1, 2, 3, 5, 7, 9, 10, 14]].tolist()
    )
    pl = pytest.importorskip("polars")
    k = manhattan_thin(pl.DataFrame(as_dict), step=0.5)
    assert isinstance(k, pl.DataFrame)
    assert k.height == 9
    pa = pytest.importorskip("pyarrow")
    k = manhattan_thin(pa.table(as_dict), step=0.5)
    assert isinstance(k, pa.Table)
    assert k.num_rows == 9


def test_manhattan_thin_warns_and_checks_its_arguments():
    d = pd.concat([NEAR_LEAD, NEAR_LEAD.iloc[[0]].assign(p=np.nan)])
    with pytest.warns(UserWarning, match="1 p-value\\(s\\) of `p` missing"):
        k = manhattan_thin(d)
    assert len(k) == 14
    regenie = {
        "CHROM": [10] * 15,
        "GENPOS": NEAR_LEAD["pos"].tolist(),
        "LOG10P": (-np.log10(NEAR_LEAD["p"])).tolist(),
    }
    assert len(manhattan_thin(regenie, step=0.5)["GENPOS"]) == 9
    with pytest.raises(ValueError, match="`keep_p` has to be"):
        manhattan_thin(NEAR_LEAD, keep_p=0)
    with pytest.raises(ValueError, match="`bin_size` has to be"):
        manhattan_thin(NEAR_LEAD, bin_size=0)
    with pytest.raises(ValueError, match="`step` has to be"):
        manhattan_thin(NEAR_LEAD, step=-1)


def test_rainfall_draws_the_distance_to_the_previous_snv_by_class():
    w = Rainfall(BRCA, assembly="hg19")
    cols = w.data["columns"]
    assert cols["chrom"] == ["17"] * 4 + ["8"] * 3
    assert _column(w, "start").tolist() == [
        39094915,
        39095031,
        39095172,
        39095267,
        124090506,
        124091009,
        124091018,
    ]
    assert _column(w, "value").tolist() == BRCA_DIST
    # G>C reads C>G and G>A reads C>T on the pyrimidine strand.
    assert cols["group"] == ["C>T", "C>G", "C>T", "C>T", "C>G", "C>T", "C>T"]
    assert cols["label"] == [
        "KRT23 C>T",
        "KRT23 C>G",
        "KRT23 C>T",
        "KRT23 C>T",
        "TBC1D31 G>C",
        "TBC1D31 G>A",
        "TBC1D31 G>A",
    ]
    assert w.data["meta"] == {"groups": ["C>A", "C>G", "C>T", "T>A", "T>C", "T>G"]}
    o = w.options
    assert o["kind"] == "points"
    assert o["yScale"] == "log"
    assert o["colorBy"] == "group"
    assert o["pointSize"] == 4
    assert o["yLabel"] == "intermutation distance (bp)"
    assert o["legendTitle"] == "substitution"


def test_rainfall_picks_one_sample_and_skips_other_variants():
    two = pd.concat([BRCA, BRCA.assign(Tumor_Sample_Barcode="S2")])
    with pytest.raises(
        ValueError,
        match='holds 2 samples; pick one with `sample`, such as "TCGA-A8-A08B"',
    ):
        Rainfall(two)
    assert _column(Rainfall(two, sample="S2"), "value").tolist() == BRCA_DIST
    with pytest.raises(ValueError, match='no sample "S3"'):
        Rainfall(two, sample="S3")
    # An insertion, added for the test.
    indel = pd.concat(
        [
            BRCA,
            pd.DataFrame(
                {
                    "Hugo_Symbol": ["KRT23"],
                    "Chromosome": ["17"],
                    "Start_Position": [39094900],
                    "Reference_Allele": ["-"],
                    "Tumor_Seq_Allele2": ["A"],
                    "Tumor_Sample_Barcode": ["TCGA-A8-A08B"],
                }
            ),
        ]
    )
    assert _column(Rainfall(indel), "value").tolist() == BRCA_DIST
    # Two intergenic SNVs of chromosome 1 of the same tumour: no gene name.
    igr = {
        "Hugo_Symbol": ["Unknown", "Unknown"],
        "Chromosome": ["1", "1"],
        "Start_Position": [11383606, 11603178],
        "Reference_Allele": ["G", "C"],
        "Tumor_Seq_Allele2": ["C", "T"],
    }
    w = Rainfall(igr, assembly="hg19")
    assert _column(w, "value").tolist() == [219572]
    assert w.data["columns"]["label"] == ["C>T"]
    # A VCF-like table made up for the test.
    vcf = {
        "CHROM": ["chr1", "chr1", "chr1"],
        "POS": [100, 150, 150],
        "REF": ["A", "C", "C"],
        "ALT": ["G", "T", "A"],
    }
    w = Rainfall(vcf)
    # Two SNVs at one position: the distance of 0 has no place on a log axis.
    assert _column(w, "value").tolist() == [50]
    assert w.data["columns"]["label"] == ["C>T"]
    with pytest.raises(ValueError, match="`sample` needs a sample column"):
        Rainfall(vcf, sample="x")


def test_rainfall_stops_on_bad_input_and_takes_class_colours():
    cols = ["#1f77b4", "#ff7f0e", "#2ca02c", "#d62728", "#9467bd", "#8c564b"]
    w = Rainfall(BRCA, class_colors=cols, y_domain=(1, 1e6))
    assert w.data["meta"]["groupColors"] == cols
    assert w.options["yDomain"] == [1, 1e6]
    with pytest.raises(ValueError, match="six colours"):
        Rainfall(BRCA, class_colors="red")
    with pytest.raises(ValueError, match="two distances above 0"):
        Rainfall(BRCA, y_domain=(0, 10))
    with pytest.raises(ValueError, match="no column of reference bases"):
        Rainfall(BRCA[["Chromosome", "Start_Position"]])
    with pytest.raises(ValueError, match="no single base substitution"):
        Rainfall(BRCA.assign(Tumor_Seq_Allele2="-"))
    with pytest.raises(ValueError, match="no two substitutions on one chromosome"):
        Rainfall(BRCA.iloc[[0]])
    with pytest.raises(ValueError, match="at least one row"):
        Rainfall(BRCA.iloc[0:0])


def test_rainfall_names_the_change_of_bases_with_spaces_around_them():
    spaced = BRCA.assign(
        Reference_Allele=" " + BRCA["Reference_Allele"].str.lower(),
        Tumor_Seq_Allele2=BRCA["Tumor_Seq_Allele2"] + " ",
    )
    labels = Rainfall(spaced, assembly="hg19").data["columns"]["label"]
    assert labels == Rainfall(BRCA, assembly="hg19").data["columns"]["label"]
    assert labels[4] == "TBC1D31 G>C"


# The 22 SNVs of TCGA-A8-A08B on chromosome 8 at 124.1 Mb, from
# brca.maf.gz in maftools (hg19): one kataegis focus, as maftools finds it.
KAT8 = pd.DataFrame(
    {
        "Chromosome": ["8"] * 22,
        "Start_Position": [
            124090377,
            124090506,
            124091009,
            124091018,
            124091656,
            124091805,
            124091827,
            124091831,
            124092011,
            124092129,
            124092228,
            124093190,
            124094558,
            124094929,
            124095002,
            124095118,
            124095583,
            124096160,
            124096205,
            124096282,
            124096356,
            124096810,
        ],  # fmt: skip
        "Reference_Allele": ["G"] * 22,
        "Tumor_Seq_Allele2": ["A", "C"] + ["A"] * 20,
        "Tumor_Sample_Barcode": ["TCGA-A8-A08B"] * 22,
    }
)


def _snvs(chrom, positions):
    return pd.DataFrame({"CHROM": chrom, "POS": positions, "REF": "C", "ALT": "T"})


def test_kataegis_finds_runs_of_six_or_more_snvs_with_a_mean_distance_of_1kb_or_less():
    k = kataegis(KAT8)
    assert list(k) == ["chrom", "start", "end", "size", "snvs", "mean_distance"]
    assert k["chrom"] == ["8"]
    assert k["start"] == [124090377]
    assert k["end"] == [124096810]
    assert k["size"] == [6433]
    assert k["snvs"] == [22]
    assert k["mean_distance"] == pytest.approx([6433 / 21])
    # Made up for the test: six SNVs 500 bp from the next, then one 5 kb on.
    six = _snvs("3", [1e6 + d for d in (0, 500, 1000, 1500, 2000, 2500, 7500)])
    k = kataegis(six)
    assert k["snvs"] == [6]
    assert k["end"] == [1002500]
    # Five are too few, and a mean of 1,001 bp is too far.
    assert kataegis(six.iloc[:5])["snvs"] == []
    far = _snvs("3", [1e6 + 1001 * i for i in range(7)])
    assert kataegis(far)["snvs"] == []
    assert kataegis(far, max_distance=1001)["snvs"] == [7]
    assert kataegis(six, min_snvs=7)["snvs"] == []
    # A focus of exactly six right after another on the same chromosome.
    two = pd.concat([six.iloc[:6], six.iloc[:6].assign(POS=six["POS"].iloc[:6] + 1e6)])
    k = kataegis(two)
    assert k["start"] == [1000000, 2000000]
    assert k["snvs"] == [6, 6]
    # Foci in the order of the chromosomes, 1 to 22, then X.
    many = pd.concat([six.iloc[:6].assign(CHROM=c) for c in ("X", "17", "chr8")])
    assert kataegis(many)["chrom"] == ["chr8", "17", "X"]
    with pytest.raises(ValueError, match="`min_snvs` has to be a whole number"):
        kataegis(six, min_snvs=1)
    with pytest.raises(ValueError, match="`min_snvs` has to be a whole number"):
        kataegis(six, min_snvs=6.5)
    with pytest.raises(ValueError, match="`max_distance` has to be"):
        kataegis(six, max_distance=0)


def test_rainfall_marks_each_kataegis_focus_with_its_chromosome_and_size():
    w = Rainfall(pd.concat([BRCA, KAT8.assign(Hugo_Symbol="TBC1D31")]), assembly="hg19")
    m = w.data["meta"]
    assert m["regionChrom"] == ["8"]
    assert m["regionStart"] == [124090377]
    assert m["regionEnd"] == [124096810]
    assert m["regionText"] == ["chr8, 6.4 kb"]
    # The focus with the most SNVs comes first, for its label.
    six = pd.DataFrame(
        {
            "Chromosome": "3",
            "Start_Position": [1e6 + d for d in (0, 50, 100, 150, 200, 250)],
            "Reference_Allele": "C",
            "Tumor_Seq_Allele2": "T",
            "Tumor_Sample_Barcode": "TCGA-A8-A08B",
        }
    )
    m = Rainfall(pd.concat([six, KAT8]), assembly="hg19").data["meta"]
    assert m["regionText"] == ["chr8, 6.4 kb", "chr3, 250 bp"]
    assert "regionChrom" not in Rainfall(KAT8, kataegis=False).data["meta"]
    assert "regionChrom" not in Rainfall(BRCA).data["meta"]
    with pytest.raises(ValueError, match="`kataegis` has to be True or False"):
        Rainfall(KAT8, kataegis=None)


def test_manhattan_and_rainfall_match_r():
    # The same input gives the R widget the same columns and options; the R
    # tests check the same numbers.
    w = Manhattan(T2D)
    assert w.data["meta"]["labelPos"] == [
        112995025.0,
        4275678.0,
        22133285.0,
        43304165.0,
        92675916.0,
        20680447.0,
    ]
    assert _column(Rainfall(BRCA), "value").tolist() == BRCA_DIST


def test_the_examples_of_the_module_run():
    failures, _ = doctest.testmod(manhattan_module, verbose=False)
    assert failures == 0
    assert plotomics.Manhattan is Manhattan
    assert plotomics.Rainfall is Rainfall
    assert plotomics.manhattan_thin is manhattan_thin
    assert plotomics.kataegis is kataegis
