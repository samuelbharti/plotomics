"""Every plot takes a title, a subtitle and a caption."""

import inspect
import math

import numpy as np
import pandas as pd
import pytest

import plotomics
from plotomics._base import _check_title, _titles

TEXTS = {
    "title": "Overall survival",
    "subtitle": "Two arms",
    "caption": "Source: a trial",
}


def _plots():
    m = np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 7.0]])
    return {
        "Clustermap": lambda **k: plotomics.Clustermap(m, **k),
        "CopyNumber": lambda **k: plotomics.CopyNumber(
            {"chrom": [5], "start": [89908905], "end": [157726274], "value": [-0.94]},
            **k,
        ),
        "CopyNumberHeatmap": lambda **k: plotomics.CopyNumberHeatmap(
            {
                "sample": ["TCGA-AB-2878"],
                "chrom": [5],
                "start": [89908905],
                "end": [157726274],
                "value": [-0.94],
            },
            **k,
        ),
        "Dotplot": lambda **k: plotomics.Dotplot(
            pd.DataFrame(
                {
                    "gene": ["CD3D", "MS4A1", "CD3D", "MS4A1"],
                    "cluster": ["T", "T", "B", "B"],
                    "pct": [88, 4, 6, 91],
                    "value": [2.4, 0.1, 0.2, 2.7],
                }
            ),
            **k,
        ),
        "Embedding": lambda **k: plotomics.Embedding(
            {"x": [1.0, 2.0], "y": [2.0, 1.0]}, **k
        ),
        "Fishplot": lambda **k: plotomics.Fishplot(
            [[100.0, 100.0], [40.0, 90.0]], [0, 1], **k
        ),
        "Gistic": lambda **k: plotomics.Gistic(
            {
                "Type": ["Amp"],
                "Chromosome": [11],
                "Start": [118345896],
                "End": [118349414],
                "-log10(q-value)": [7.94],
                "G-score": [0.189],
            },
            **k,
        ),
        "Heatmap": lambda **k: plotomics.Heatmap(m, **k),
        "HiC": lambda **k: plotomics.HiC(np.array([[4.0, 1.0], [1.0, 4.0]]), **k),
        "IGV": lambda **k: plotomics.IGV(**k),
        "Karyotype": lambda **k: plotomics.Karyotype(
            {"chrom": ["21"], "pos": [36252869]}, **k
        ),
        "Km": lambda **k: plotomics.Km({"time": [0, 5], "surv": [1, 0.5]}, **k),
        "Lollipop": lambda **k: plotomics.Lollipop(
            {"position": [10], "count": [2]}, length=100, **k
        ),
        "Manhattan": lambda **k: plotomics.Manhattan(
            {
                "chrom": [10],
                "pos": [112995025],
                "p": [2.55e-41],
                "rsid": ["rs35198068"],
            },
            **k,
        ),
        "Network": lambda **k: plotomics.Network(
            {"id": ["a", "b"]}, {"source": ["a"], "target": ["b"]}, **k
        ),
        "Oncoplot": lambda **k: plotomics.Oncoplot(
            pd.DataFrame({"gene": ["TP53"], "sample": ["S1"], "class": ["Missense"]}),
            **k,
        ),
        "Profile": lambda **k: plotomics.Profile({"value": [1.0, 2.0]}, **k),
        "Rainfall": lambda **k: plotomics.Rainfall(
            {
                "Chromosome": ["1", "1"],
                "Start_Position": [11383606, 11603178],
                "Reference_Allele": ["G", "C"],
                "Tumor_Seq_Allele2": ["C", "T"],
            },
            **k,
        ),
        "Spatial": lambda **k: plotomics.Spatial(
            {"x": [1.0, 2.0], "y": [2.0, 1.0]}, **k
        ),
        "Treemap": lambda **k: plotomics.Treemap(
            {"id": ["a", "b"], "parent": [None, None], "value": [1.0, 2.0]}, **k
        ),
        "Upset": lambda **k: plotomics.Upset(
            {"size": [4, 2]},
            sets=["A", "B"],
            membership=[[True, False], [True, True]],
            **k,
        ),
        "Violin": lambda **k: plotomics.Violin(
            {"feature": ["CD3D", "CD3D"], "group": ["T", "B"]},
            grid=np.linspace(0.0, 3.0, 4),
            density=np.ones((2, 4)),
            **k,
        ),
        "Volcano": lambda **k: plotomics.Volcano(
            {"x": [-1.0, 1.0], "y": [2.0, 3.0]}, **k
        ),
    }


def test_every_plot_takes_the_three_texts():
    plots = _plots()
    assert len(plots) == 23
    for name in plots:
        params = inspect.signature(getattr(plotomics, name).__init__).parameters
        for key in TEXTS:
            assert key in params, (name, key)
            assert params[key].default is None, (name, key)
            assert params[key].kind is inspect.Parameter.KEYWORD_ONLY, (name, key)


@pytest.mark.parametrize("name", sorted(_plots()))
def test_every_plot_sends_the_texts_given(name):
    make = _plots()[name]
    w = make(**TEXTS)
    assert w.options["subtitle"] == TEXTS["subtitle"]
    assert w.options["caption"] == TEXTS["caption"]
    # The profile plot sends its title with the data, as it always has.
    title = w.data["meta"]["title"] if name == "Profile" else w.options["title"]
    assert title == TEXTS["title"]
    plain = make()
    assert not set(TEXTS) & set(plain.options)
    none = make(title=None, subtitle=math.nan, caption=pd.NA)
    assert not set(TEXTS) & set(none.options)
    assert "title" not in none.data["meta"]


def test_a_title_that_is_not_one_string_is_an_error():
    df = {"time": [0, 5], "surv": [1, 0.5]}
    with pytest.raises(ValueError, match="`title` has to be a single string, or None."):
        plotomics.Km(df, title=["a", "b"])
    with pytest.raises(ValueError, match="`subtitle` has to be a single string"):
        plotomics.Km(df, subtitle=1)
    with pytest.raises(ValueError, match="`caption` has to be a single string"):
        plotomics.Volcano({"x": [1.0], "y": [1.0]}, caption=b"bytes")
    with pytest.raises(ValueError, match="`title` has to be a single string"):
        plotomics.Profile({"value": [1.0]}, title=5)


def test_check_title():
    assert _check_title("a", "title") == "a"
    assert _check_title(np.str_("a"), "title") == "a"
    assert _check_title(None, "title") is None
    assert _check_title(float("nan"), "title") is None
    assert _check_title(np.float64("nan"), "title") is None
    assert _check_title(pd.NA, "title") is None
    assert _titles({"x": 1}, "T", None, "C") == {"x": 1, "title": "T", "caption": "C"}
