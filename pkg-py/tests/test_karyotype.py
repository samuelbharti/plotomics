"""Karyotype and CopyNumberHeatmap: ideograms and the copy number of a cohort."""

import doctest

import numpy as np
import pandas as pd
import pytest

from plotomics import CopyNumberHeatmap, Karyotype
from plotomics import karyotype as karyotype_module

# Somatic variants of TCGA-AB-3009, from tcga_laml.maf.gz in maftools
# (TCGA LAML, hg19). PHF6 is on chromosome 23, as the file numbers X.
LAML_MAF = pd.DataFrame(
    {
        "Hugo_Symbol": ["RUNX1", "WT1", "PHF6", "SUZ12", "CTCF", "ANK3"],
        "Chromosome": [21, 11, 23, 17, 16, 10],
        "Start_Position": [
            36252869,
            32417909,
            133551224,
            30293198,
            67660469,
            61926581,
        ],
        "Variant_Classification": [
            "Frame_Shift_Ins",
            "Frame_Shift_Ins",
            "Missense_Mutation",
            "Missense_Mutation",
            "Nonsense_Mutation",
            "Splice_Site",
        ],
        "Protein_Change": ["p.G138fs", "p.-169fs", "p.G287V", "p.G163D", "p.R457*", ""],
        "Tumor_Sample_Barcode": ["TCGA-AB-3009"] * 6,
    }
)
# The two segments of TCGA-AB-3009 longer than 5 Mb with a mean past 0.3
# either way, from TCGA.AB.3009.hg19.seg.txt in maftools.
LAML_SEG = pd.DataFrame(
    {
        "Sample": ["TCGA-AB-3009"] * 2,
        "Chromosome": ["Y", "Y"],
        "Start": [2650438, 9387994],
        "End": [9164332, 59018259],
        "Segment_Mean": [-0.4398, -0.3877],
    }
)
# The segments longer than 5 Mb with a mean past 0.5 either way of three
# patients of the TCGA LAML cohort, from LAML_CBS_segments.tsv.gz in
# maftools (hg19).
COHORT_SEG = pd.DataFrame(
    {
        "Sample": ["TCGA-AB-2878"] * 2 + ["TCGA-AB-2904"] * 2 + ["TCGA-AB-2938"] * 2,
        "Chromosome": [5, 8, 5, 20, 5, 19],
        "Start": [89908905, 28805908, 105881818, 21201474, 110926110, 11739580],
        "End": [157726274, 42933372, 180360469, 31386157, 162221666, 19946091],
        "Seg.CN": [-0.936, 0.840, -0.833, 0.802, -0.645, 1.087],
    }
)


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


def test_karyotype_reads_the_variants_of_a_maf():
    w = Karyotype(LAML_MAF, assembly="hg19")
    cols = w.data["columns"]
    assert cols["chrom"] == ["21", "11", "23", "17", "16", "10"]
    assert _column(w, "start").tolist() == LAML_MAF["Start_Position"].tolist()
    assert _column(w, "start").dtype == np.uint32
    assert cols["label"] == [
        "RUNX1 p.G138fs",
        "WT1 p.-169fs",
        "PHF6 p.G287V",
        "SUZ12 p.G163D",
        "CTCF p.R457*",
        "ANK3",
    ]
    # The classes of a MAF, with spaces, and a legend title for them.
    assert w.data["meta"]["groups"] == [
        "Frame Shift Ins",
        "Missense Mutation",
        "Nonsense Mutation",
        "Splice Site",
    ]
    assert cols["group"][0] == "Frame Shift Ins"
    o = w.options
    assert o["legendTitle"] == "variant class"
    assert o["assembly"] == "hg19"
    assert o["layout"] == "side"
    assert o["density"] is False
    assert o["densityBin"] == 1e6
    assert "segChrom" not in w.data["meta"]
    assert w._height == 560


def test_karyotype_puts_the_segments_of_one_sample_beside_the_chromosomes():
    w = Karyotype(LAML_MAF, LAML_SEG, assembly="hg19", color_limit=1)
    m = w.data["meta"]
    assert m["segChrom"] == ["Y", "Y"]
    assert m["segStart"] == [2650438, 9387994]
    assert m["segEnd"] == [9164332, 59018259]
    assert m["segValue"] == [-0.4398, -0.3877]
    assert w.options["colorLimit"] == 1
    assert w.options["valueLabel"] == "log2 copy number ratio"
    # Segments only: the ideograms and the blocks.
    s = Karyotype(segments=LAML_SEG, assembly="hg19")
    assert s.data["columns"] == {}
    assert s.data["meta"]["segChrom"] == ["Y", "Y"]


def test_karyotype_picks_one_sample():
    two = pd.concat([LAML_SEG, LAML_SEG.assign(Sample="TCGA-AB-2878")])
    with pytest.raises(
        ValueError,
        match='holds 2 samples; pick one with `sample`, such as "TCGA-AB-3009"',
    ):
        Karyotype(segments=two)
    w = Karyotype(LAML_MAF, two, sample="TCGA-AB-3009", assembly="hg19")
    assert len(w.data["meta"]["segChrom"]) == 2
    assert len(w.data["columns"]["chrom"]) == 6
    # A cohort of variants draws whole without `sample`.
    cohort = pd.concat([LAML_MAF, LAML_MAF.assign(Tumor_Sample_Barcode="S2")])
    assert len(Karyotype(cohort).data["columns"]["chrom"]) == 12
    assert len(Karyotype(cohort, sample="S2").data["columns"]["chrom"]) == 6
    with pytest.raises(ValueError, match='has no sample "S3"'):
        Karyotype(cohort, sample="S3")
    with pytest.raises(
        ValueError, match="`sample` needs a sample column in `variants`"
    ):
        Karyotype(LAML_MAF.iloc[:, :4], sample="S2")


def test_karyotype_takes_its_groups_labels_and_colours_as_asked():
    plain = Karyotype(LAML_MAF, group=False, tick_color="#333333")
    assert "group" not in plain.data["columns"]
    assert "legendTitle" not in plain.options
    assert plain.options["tickColor"] == "#333333"
    by_gene = Karyotype(
        LAML_MAF,
        group="Hugo_Symbol",
        label="Protein_Change",
        group_colors=["#009E73"] * 6,
        legend_title="gene",
    )
    assert by_gene.data["meta"]["groups"] == LAML_MAF["Hugo_Symbol"].tolist()
    assert by_gene.data["columns"]["label"] == LAML_MAF["Protein_Change"].tolist()
    assert by_gene.data["meta"]["groupColors"] == ["#009E73"] * 6
    assert by_gene.options["legendTitle"] == "gene"
    with pytest.raises(
        ValueError, match="`group_colors` has to give a colour to each of the 4 groups"
    ):
        Karyotype(LAML_MAF, group_colors="red")
    # A table of positions only: no group, no label.
    bare = Karyotype({"chrom": ["chr21"], "pos": [36252869]})
    assert list(bare.data["columns"]) == ["chrom"]
    assert [c["name"] for c in bare.schema["columns"]] == ["start"]


def test_karyotype_sends_its_layout_strip_and_chromosomes():
    w = Karyotype(
        LAML_MAF,
        layout="stacked",
        density=True,
        density_bin=5e5,
        density_color="black",
        chromosomes=[*range(1, 23), "X"],
        legend_position="right",
    )
    o = w.options
    assert o["layout"] == "stacked"
    assert o["density"] is True
    assert o["densityBin"] == 5e5
    assert o["densityColor"] == "black"
    assert o["chromosomes"] == [str(i) for i in range(1, 23)] + ["X"]
    assert o["legendPosition"] == "right"
    with pytest.raises(ValueError, match="`density`"):
        Karyotype(LAML_MAF, density="yes")
    with pytest.raises(ValueError, match="`density_bin`"):
        Karyotype(LAML_MAF, density_bin=0)
    with pytest.raises(ValueError, match="layout"):
        Karyotype(LAML_MAF, layout="round")


def test_karyotype_takes_the_bands_of_another_genome():
    # The first eight bands of chromosome 21 of hg19, from
    # hg19_cytobands.tsv.gz in maftools, as a genome of its own.
    bands = pd.DataFrame(
        {
            "#chrom": ["chr21"] * 8,
            "chromStart": [
                0,
                2800000,
                6800000,
                10900000,
                13200000,
                14300000,
                16400000,
                24000000,
            ],
            "chromEnd": [
                2800000,
                6800000,
                10900000,
                13200000,
                14300000,
                16400000,
                24000000,
                26800000,
            ],
            "name": [
                "p13",
                "p12",
                "p11.2",
                "p11.1",
                "q11.1",
                "q11.2",
                "q21.1",
                "q21.2",
            ],
            "gieStain": [
                "gvar",
                "stalk",
                "gvar",
                "acen",
                "acen",
                "gneg",
                "gpos100",
                "gneg",
            ],
        }
    )
    w = Karyotype({"chrom": ["21"], "pos": [2e7]}, cytobands=bands)
    m = w.data["meta"]
    assert m["bandChrom"] == ["chr21"] * 8
    assert m["bandEnd"] == bands["chromEnd"].tolist()
    assert m["bandStain"] == bands["gieStain"].tolist()
    assert m["bandName"][3] == "p11.1"
    with pytest.warns(UserWarning, match="end past the end of their chromosome"):
        Karyotype({"chrom": ["21"], "pos": [36252869]}, cytobands=bands)
    with pytest.raises(ValueError, match="`cytobands` has to be a DataFrame"):
        Karyotype(cytobands=1)


def test_karyotype_reports_bad_input():
    with pytest.raises(ValueError, match="`variants` has to be a DataFrame"):
        Karyotype(1)
    with pytest.raises(ValueError, match="`segments` has to be a DataFrame"):
        Karyotype(segments=1)
    with pytest.raises(ValueError, match="has no column of chromosomes"):
        Karyotype({"x": [1]})
    with pytest.warns(
        UserWarning,
        match=r"1 variant\(s\) on chromosomes the genome does not have \(chrUn\)",
    ):
        Karyotype({"chrom": ["21", "chrUn"], "pos": [1e6, 2e6]})


def test_copy_number_heatmap_draws_a_row_per_sample():
    w = CopyNumberHeatmap(COHORT_SEG, assembly="hg19")
    o = w.options
    assert o["kind"] == "matrix"
    assert o["yLabel"] == "3 samples"
    assert o["legendTitle"] == "log2 copy number ratio"
    assert "neutralColor" not in o
    assert w.data["meta"]["groups"] == [
        "TCGA-AB-2878",
        "TCGA-AB-2904",
        "TCGA-AB-2938",
    ]
    cols = w.data["columns"]
    assert cols["group"] == COHORT_SEG["Sample"].tolist()
    assert cols["label"] == COHORT_SEG["Sample"].tolist()
    np.testing.assert_allclose(_column(w, "value"), COHORT_SEG["Seg.CN"], rtol=1e-6)
    assert w._height == 420


def test_copy_number_heatmap_orders_and_picks_the_samples():
    f = COHORT_SEG.assign(
        Sample=pd.Categorical(
            COHORT_SEG["Sample"],
            categories=["TCGA-AB-2938", "TCGA-AB-2904", "TCGA-AB-2878"],
        )
    )
    assert CopyNumberHeatmap(f).data["meta"]["groups"] == [
        "TCGA-AB-2938",
        "TCGA-AB-2904",
        "TCGA-AB-2878",
    ]
    w = CopyNumberHeatmap(
        COHORT_SEG,
        samples=["TCGA-AB-2938", "TCGA-AB-2878"],
        y_label="patients",
        neutral_color="white",
        color_limit=1,
    )
    assert w.data["meta"]["groups"] == ["TCGA-AB-2938", "TCGA-AB-2878"]
    np.testing.assert_allclose(
        _column(w, "value"), [-0.936, 0.840, -0.645, 1.087], rtol=1e-6
    )
    assert w.options["yLabel"] == "patients"
    assert w.options["neutralColor"] == "white"
    assert w.options["colorLimit"] == 1
    one = CopyNumberHeatmap(COHORT_SEG, samples="TCGA-AB-2904")
    assert one.options["yLabel"] == "1 sample"
    with pytest.raises(ValueError, match='has no sample "TCGA-AB-3009"'):
        CopyNumberHeatmap(COHORT_SEG, samples="TCGA-AB-3009")


def test_copy_number_heatmap_reports_bad_input():
    with pytest.raises(ValueError, match="`segments` has to be a DataFrame"):
        CopyNumberHeatmap(1)
    with pytest.raises(ValueError, match="has no column of samples"):
        CopyNumberHeatmap(COHORT_SEG.drop(columns="Sample"))
    with pytest.raises(ValueError, match="`samples`"):
        CopyNumberHeatmap(COHORT_SEG, samples=[None])


def test_the_examples_run():
    res = doctest.testmod(karyotype_module, optionflags=doctest.ELLIPSIS)
    assert res.failed == 0
