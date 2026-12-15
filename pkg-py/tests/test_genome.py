"""CopyNumber, Gistic and gistic_peaks: values along the genome."""

import doctest

import numpy as np
import pandas as pd
import pytest

import plotomics
from plotomics import CopyNumber, Gistic, gistic_peaks
from plotomics import genome as genome_module

# Segments of TCGA-AB-2878 from LAML_CBS_segments.tsv.gz in maftools (hg19).
SEG_2878 = pd.DataFrame(
    {
        "Sample": ["TCGA-AB-2878"] * 4,
        "Chromosome": [1, 5, 8, 16],
        "Start.bp": [3218610, 89908905, 28805908, 60271831],
        "End.bp": [79950786, 157726274, 42933372, 79288687],
        "Num.Markers": [43187, 38621, 7966, 11302],
        "Seg.CN": [0.88699, -0.935564, 0.839521, -0.725087],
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


def test_copy_number_finds_the_columns_of_a_cbs_table():
    w = CopyNumber(SEG_2878, assembly="hg19")
    cols = w.data["columns"]
    assert cols["chrom"] == ["1", "5", "8", "16"]
    assert cols["label"] == ["TCGA-AB-2878"] * 4
    # One sample: no groups to fade.
    assert "group" not in cols
    assert _column(w, "start").tolist() == SEG_2878["Start.bp"].tolist()
    assert _column(w, "end").tolist() == SEG_2878["End.bp"].tolist()
    assert _column(w, "value").dtype == np.float32
    np.testing.assert_allclose(_column(w, "value"), SEG_2878["Seg.CN"], rtol=1e-6)
    o = w.options
    assert o["kind"] == "segments"
    assert o["assembly"] == "hg19"
    assert o["colorBy"] == "value"
    assert o["gainColor"] == "#B2182B"
    assert o["lossColor"] == "#2166AC"
    assert o["segmentWidth"] == 3
    assert o["xLabel"] == "chromosome"
    assert o["yLabel"] == "log2 copy number ratio"
    assert o["legendPosition"] == "top"
    assert o["zoom"] is True
    assert w._height == 420


def test_copy_number_reads_the_names_of_other_segment_files():
    cbs = {
        "ID": ["s1", "s1", "s2"],
        "chrom": ["chr7", "chrX", "23"],
        "loc.start": [1e6, 2e6, 3e6],
        "loc.end": [2e6, 3e6, 4e6],
        "num.mark": [10, 20, 30],
        "seg.mean": [-0.5, 0.2, 0.1],
    }
    w = CopyNumber(cbs)
    cols = w.data["columns"]
    assert cols["chrom"] == ["chr7", "chrX", "23"]
    # Two samples: each is a group, in order of first appearance.
    assert cols["group"] == ["s1", "s1", "s2"]
    assert w.data["meta"]["groups"] == ["s1", "s2"]
    gdc = pd.DataFrame(
        {
            "GDC_Aliquot": ["a"],
            "Chromosome": ["1"],
            "Start": [1],
            "End": [10],
            "Num_Probes": [5],
            "Segment_Mean": [0.3],
        }
    )
    np.testing.assert_allclose(_column(CopyNumber(gdc), "value"), [0.3], rtol=1e-6)
    named = {"c": ["2"], "a": [5], "b": [9], "v": [-1.0]}
    w = CopyNumber(named, chrom="c", start="a", end="b", value="v")
    assert _column(w, "start").tolist() == [5]
    # A polars frame reads the same.
    pl = pytest.importorskip("polars")
    w = CopyNumber(pl.DataFrame(SEG_2878.to_dict("list")), assembly="hg19")
    assert w.data["columns"]["chrom"] == ["1", "5", "8", "16"]


def test_copy_number_says_which_column_it_cannot_find():
    with pytest.raises(
        ValueError,
        match="`segments` has no column of segment means; name it with `value`.",
    ):
        CopyNumber({"chrom": [1], "start": [1], "end": [2]})
    with pytest.raises(ValueError, match="`value` has to name a column of `segments`."):
        CopyNumber(SEG_2878, value="nope")
    with pytest.raises(ValueError, match="needs a sample column"):
        CopyNumber(
            {"chrom": [1], "start": [1], "end": [2], "value": [0.0]},
            color_by="sample",
        )
    with pytest.raises(ValueError, match=r"`assembly` has to be one of"):
        CopyNumber(SEG_2878, assembly="mm10")


def test_copy_number_warns_about_chromosomes_and_ends_the_genome_lacks():
    odd = {
        "chrom": ["1", "chrUn_gl000220", "1"],
        "start": [1, 1, 1],
        "end": [1e6, 1e6, 249250000],
        "value": [0.0, 0.0, 0.0],
    }
    with pytest.warns(
        UserWarning,
        match=r"1 segment\(s\) on chromosomes the genome does not have "
        r"\(chrUn_gl000220\) are left out.",
    ):
        CopyNumber(odd, assembly="hg19")
    two = {k: [v[0], v[2]] for k, v in odd.items()}
    import warnings

    with warnings.catch_warnings():
        warnings.simplefilter("error")
        CopyNumber(two, assembly="hg19")
    # 249,250,000 is inside chromosome 1 of hg19 and past its end in hg38.
    with pytest.warns(
        UserWarning,
        match=r"1 segment\(s\) end past the end of their chromosome; check that",
    ):
        CopyNumber(two)


def test_copy_number_sends_its_options():
    w = CopyNumber(
        SEG_2878,
        assembly="hg19",
        chromosomes=range(1, 23),
        region="chr5",
        color_by="sample",
        gain_color="firebrick",
        loss_color="#333333",
        neutral_color="white",
        color_limit=1.5,
        y_domain=(-2, 2),
        x_label=None,
        y_label="segment mean",
        segment_width=2,
        zoom=False,
        legend_position="right",
        legend_title="patient",
        title="Copy number",
        subtitle="TCGA LAML",
    )
    o = w.options
    assert o["chromosomes"] == [str(i) for i in range(1, 23)]
    assert o["region"] == "chr5"
    assert o["colorBy"] == "group"
    assert o["gainColor"] == "firebrick"
    assert o["neutralColor"] == "white"
    assert o["colorLimit"] == 1.5
    assert o["yDomain"] == [-2.0, 2.0]
    assert "xLabel" not in o
    assert o["segmentWidth"] == 2
    assert o["zoom"] is False
    assert o["legendPosition"] == "right"
    assert o["legendTitle"] == "patient"
    assert o["title"] == "Copy number"
    assert w.data["columns"]["group"] == ["TCGA-AB-2878"] * 4
    assert CopyNumber(SEG_2878, chromosomes="1").options["chromosomes"] == ["1"]
    with pytest.raises(ValueError, match="segment_width"):
        CopyNumber(SEG_2878, segment_width=0)
    with pytest.raises(ValueError, match="y_domain"):
        CopyNumber(SEG_2878, y_domain=(2, 1))


def test_copy_number_takes_the_chromosome_sizes_of_another_genome():
    mm10 = {"chr1": 195471971, "chr2": 182113224, "chrX": 171031299}
    seg = {
        "chrom": ["chr1", "chrX"],
        "start": [1, 1],
        "end": [1e6, 1e6],
        "value": [1.0, 1.0],
    }
    w = CopyNumber(seg, chrom_sizes=mm10)
    assert w.options["chromSizes"] == {
        "names": list(mm10),
        "lengths": [float(v) for v in mm10.values()],
    }
    frame = pd.DataFrame({"name": list(mm10), "length": list(mm10.values())})
    assert CopyNumber(seg, chrom_sizes=frame).options["chromSizes"]["names"] == list(
        mm10
    )
    with pytest.warns(UserWarning, match=r"genome does not have \(chr3\)"):
        CopyNumber(
            {"chrom": ["chr3"], "start": [1], "end": [2], "value": [0.0]},
            chrom_sizes=mm10,
        )
    with pytest.raises(ValueError, match="chrom_sizes"):
        CopyNumber(seg, chrom_sizes=[1, 2])


def test_copy_number_packs_500000_segments():
    n = 500_000
    big = {
        "sample": np.repeat([f"s{i:03d}" for i in range(500)], 1000),
        "chrom": np.tile(np.repeat([str(c) for c in range(1, 21)], 50), 500),
        "start": np.tile(np.arange(50) * 1e6 + 1, 10_000),
        "value": np.tile([-0.5, 0.0, 0.5, 1.0], n // 4),
    }
    big["end"] = big["start"] + 9e5
    w = CopyNumber(big)
    assert _column(w, "start").size == n
    assert _column(w, "start").dtype == np.float64
    assert len(w.data["columns"]["group"]) == n


# The first rows of scores.gistic of the TCGA LAML run in maftools, with
# the regions of its KMT2A and 5q31.2 peaks.
SCORES = pd.DataFrame(
    {
        "Type": ["Amp", "Amp", "Amp", "Del", "Del"],
        "Chromosome": [1, 11, 11, 5, 5],
        "Start": [3218610, 118345896, 118339575, 138609609, 1000000],
        "End": [14313480, 118349414, 118345794, 138619622, 2000000],
        "-log10(q-value)": [0.19127, 7.941179, 5.520175, 6.88704, 0.1],
        "G-score": [0.021761, 0.189224, 0.142557, 0.109965, 0.01],
    }
)


def test_gistic_draws_deletions_below_the_axis_and_fades_q_over_the_cutoff():
    w = Gistic(SCORES, assembly="hg19")
    np.testing.assert_allclose(
        _column(w, "value"),
        [0.021761, 0.189224, 0.142557, -0.109965, -0.01],
        rtol=1e-6,
    )
    assert _column(w, "highlight").tolist() == [0, 1, 1, 1, 0]
    # The tooltip names the direction, gives the G-score as the file has it
    # and the q-value of the region.
    cols = w.data["columns"]
    assert cols["label"] == ["amplification"] * 3 + ["deletion"] * 2
    np.testing.assert_allclose(
        _column(w, "tipValue"), SCORES["G-score"].to_numpy(), rtol=1e-6
    )
    assert cols["detail"] == [
        "q-value: 0.644",
        "q-value: 1.15e-08",
        "q-value: 3.02e-06",
        "q-value: 1.3e-07",
        "q-value: 0.794",
    ]
    o = w.options
    assert o["kind"] == "bars"
    assert o["colorBy"] == "sign"
    assert o["gainLabel"] == "amplification"
    assert o["lossLabel"] == "deletion"
    assert o["fadedLabel"] == "q ≥ 0.25"
    assert o["yLabel"] == "G-score"
    # A line at the lowest significant G-score on each side.
    assert [r["label"] for r in o["refLines"]] == ["q = 0.25", "q = 0.25"]
    np.testing.assert_allclose([r["y"] for r in o["refLines"]], [0.142557, -0.109965])
    strict = Gistic(SCORES, q_cutoff=1e-7, assembly="hg19")
    assert _column(strict, "highlight").tolist() == [0, 1, 0, 0, 0]
    assert strict.options["fadedLabel"] == "q ≥ 1e-07"
    with pytest.raises(ValueError, match="q_cutoff"):
        Gistic(SCORES, q_cutoff=0)
    with pytest.raises(ValueError, match="no column of G-scores"):
        Gistic(SCORES.drop(columns="G-score"))


def test_gistic_reads_scores_gistic_from_its_path(tmp_path):
    path = tmp_path / "scores.gistic"
    path.write_bytes(
        b"Type\tChromosome\tStart\tEnd\t-log10(q-value)\tG-score\t"
        b"average amplitude\tfrequency\n"
        b"Amp\t 1\t3218610\t14313480\t0.191270\t0.021761\t0.754291\t0.026178\n"
        b"Del\t 5\t138609609\t138619622\t6.887040\t0.109965\t0.9\t0.2\n"
    )
    w = Gistic(path, assembly="hg19")
    assert w.data["columns"]["chrom"] == ["1", "5"]
    np.testing.assert_allclose(_column(w, "value"), [0.021761, -0.109965], rtol=1e-6)
    assert Gistic(str(path), assembly="hg19").data["columns"]["chrom"] == ["1", "5"]


def test_gistic_reads_scores_gistic_from_its_url(monkeypatch):
    body = (
        b"Type\tChromosome\tStart\tEnd\t-log10(q-value)\tG-score\t"
        b"average amplitude\tfrequency\n"
        b"Del\t 5\t138609609\t138619622\t6.887040\t0.109965\t0.9\t0.2\n"
    )
    opened = []

    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self):
            return body

    def fake_urlopen(url):
        opened.append(url)
        return Response()

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    url = "https://example.org/gistic/scores.gistic"
    w = Gistic(url, assembly="hg19")
    assert opened == [url]
    assert w.data["columns"]["chrom"] == ["5"]
    np.testing.assert_allclose(_column(w, "value"), [-0.109965], rtol=1e-6)


def test_gistic_labels_each_peak_on_its_highest_region():
    peaks = {
        "type": ["Amp", "Del", "Del"],
        "chrom": ["chr11", "5", "9"],
        "start": [118341650, 112352080, 1],
        "end": [118354357, 156195999, 141213431],
        "label": ["11q23.3 KMT2A", "5q31.2", "9q21.32"],
    }
    m = Gistic(SCORES, peaks, assembly="hg19").data["meta"]
    # No region of the 9q21.32 peak: no label.
    assert m["labelText"] == ["11q23.3 KMT2A", "5q31.2"]
    assert m["labelChrom"] == ["11", "5"]
    assert m["labelPos"] == [
        (118345896 + 118349414) / 2,
        (138609609 + 138619622) / 2,
    ]
    np.testing.assert_allclose(m["labelValue"], [0.189224, -0.109965])
    with pytest.raises(ValueError, match="type, chrom, start and end"):
        Gistic(SCORES, {"type": ["Amp"], "chrom": ["1"]})


def test_gistic_peaks_reads_the_peaks_and_names_their_genes(tmp_path):
    lesions = tmp_path / "all_lesions.conf_99.txt"
    lesions.write_bytes(
        b"Unique Name\tDescriptor\tWide Peak Limits\tPeak Limits\tq values\n"
        b"Amplification Peak 1\t1p33    \t"
        b"chr1:47516423-47533836(probes 23153:23159)          \t"
        b"chr1:47517592-47533629(probes 23154:23158)\t0.025106\n"
        b"Amplification Peak 4\t21q22.2 \t"
        b"chr21:39509205-42282190(probes 1469472:1471687)    \t"
        b"chr21:1-2(probes 1:2)\t7.0827e-07\n"
        b"Deletion Peak  3\t7p12.1  \t"
        b"chr7:50632522-51004541(probes 692731:693047)    \t"
        b"chr7:1-2(probes 1:2)\t0.00078337\n"
        b"Amplification Peak 1 - CN values\t1p33    \t"
        b"chr1:47516423-47533836(probes 23153:23159)\tx\t0.025106\n"
    )
    amp = tmp_path / "amp_genes.conf_99.txt"
    amp.write_bytes(
        b"cytoband\t21q22.2\t1p33\t\n"
        b"q value\t7.0827e-07\t0.025106\t\n"
        b"residual q value\t7.0827e-07\t0.025106\t\n"
        b"wide peak boundaries\tchr21:39509205-42282190\tchr1:47516423-47533836\t\n"
        b"genes in wide peak\tSNORA51|ENSG00000207147.1\tCYP4Z1\t\n"
        b"\tERG\tCYP4X1\t\n"
        b"\tETS2\t\t\n"
    )
    dele = tmp_path / "del_genes.conf_99.txt"
    dele.write_bytes(
        b"cytoband\t7p12.1\t\n"
        b"q value\t0.00078337\t\n"
        b"residual q value\t0.00078337\t\n"
        b"wide peak boundaries\tchr7:50632522-51004541\t\n"
        b"genes in wide peak\tSNORA4|ENSG00000201133.1\t\n"
        b"\tGRB10\t\n"
    )
    p = gistic_peaks(lesions, amp_genes=amp, del_genes=dele)
    assert p["type"] == ["Amp", "Amp", "Del"]
    assert p["cytoband"] == ["1p33", "21q22.2", "7p12.1"]
    assert p["chrom"] == ["1", "21", "7"]
    assert p["start"] == [47516423, 39509205, 50632522]
    assert p["end"] == [47533836, 42282190, 51004541]
    assert p["q_value"] == [0.025106, 7.0827e-07, 0.00078337]
    assert p["genes"][0] == "CYP4Z1,CYP4X1"
    # Two named genes or fewer are in the label; a gene with an Ensembl id
    # does not count.
    assert p["label"] == ["1p33 CYP4Z1, CYP4X1", "21q22.2 ERG, ETS2", "7p12.1 GRB10"]
    assert gistic_peaks(lesions, amp_genes=amp, label_genes=1)["label"] == [
        "1p33",
        "21q22.2",
        "7p12.1",
    ]
    assert gistic_peaks(lesions)["label"] == ["1p33", "21q22.2", "7p12.1"]
    # The peaks label a Gistic plot as they are.
    w = Gistic(SCORES, pd.DataFrame(p), assembly="hg19")
    assert w.data["meta"]["labelText"] == []
    with pytest.raises(ValueError, match="columns of an all_lesions file"):
        gistic_peaks({"a": [1]})


def test_the_examples_run():
    failures, _ = doctest.testmod(genome_module, verbose=False)
    assert failures == 0
    assert plotomics.CopyNumber is CopyNumber
