import inspect
import json
import warnings

import numpy as np
import pytest

from plotomics import Dotplot


def make_data():
    return {
        "gene": ["CD3D", "MS4A1", "CD3D", "MS4A1"],
        "cluster": ["T", "T", "B", "B"],
        "pct": [88, 4, 6, 91],
        "value": [2.4, 0.1, 0.2, 2.7],
    }


def test_dotplot_packs_pct_and_value():
    w = Dotplot(make_data())
    specs = {c["name"]: c for c in w.schema["columns"]}
    assert specs["pct"]["dtype"] == "float32"
    assert specs["value"]["dtype"] == "float32"
    assert specs["pct"]["length"] == 4
    packed = np.frombuffer(w.buffer, dtype=np.float32)
    assert packed[:4].tolist() == [88.0, 4.0, 6.0, 91.0]


def test_dotplot_carries_key_columns_and_labels():
    w = Dotplot(make_data())
    assert w.data["columns"]["gene"] == ["CD3D", "MS4A1", "CD3D", "MS4A1"]
    assert w.data["columns"]["cluster"] == ["T", "T", "B", "B"]
    assert w.data["meta"]["valueLabel"] == "mean expression"
    assert w.data["meta"]["sizeLabel"] == "% expressing"


def test_dotplot_explicit_order_is_kept():
    w = Dotplot(make_data(), genes=["MS4A1", "CD3D"], clusters=["B", "T"])
    assert w.data["meta"]["genes"] == ["MS4A1", "CD3D"]
    assert w.data["meta"]["clusters"] == ["B", "T"]


def test_dotplot_order_from_pandas_categorical():
    pd = pytest.importorskip("pandas")
    d = make_data()
    df = pd.DataFrame({
        "gene": pd.Categorical(d["gene"], categories=["MS4A1", "CD3D"]),
        "cluster": pd.Categorical(d["cluster"], categories=["B", "T"]),
        "pct": d["pct"],
        "value": d["value"],
    })
    w = Dotplot(df)
    # The diagonal a dot plot is read for only appears under a stated order,
    # so a Categorical is taken as the caller stating it.
    assert w.data["meta"]["genes"] == ["MS4A1", "CD3D"]
    assert w.data["meta"]["clusters"] == ["B", "T"]


def test_dotplot_omits_order_when_not_given():
    w = Dotplot(make_data())
    assert "genes" not in w.data["meta"]
    assert "clusters" not in w.data["meta"]


def test_dotplot_value_domain_and_options():
    w = Dotplot(make_data(), colormap="ltc", max_radius=12.0,
                value_domain=(0.0, 3.0), show_grid=False, show_legend=False,
                theme={"background": "#000"})
    assert w.options["colormap"] == "ltc"
    assert w.options["maxRadius"] == 12.0
    assert w.options["valueDomain"] == [0.0, 3.0]
    assert w.options["showGrid"] is False
    assert w.options["showLegend"] is False
    assert w.options["theme"] == {"background": "#000"}


def test_dotplot_defaults():
    w = Dotplot(make_data())
    assert w.options["colormap"] == "viridis"
    assert w.options["maxRadius"] == 9.0
    assert w.options["showGrid"] is True
    assert "valueDomain" not in w.options
    assert "theme" not in w.options


def test_dotplot_validates_its_input():
    d = make_data()

    with pytest.raises(ValueError, match="missing column"):
        Dotplot({"gene": ["A"], "cluster": ["T"]})
    with pytest.raises(ValueError, match="at least one row"):
        Dotplot({"gene": [], "cluster": [], "pct": [], "value": []})
    # pct is a percentage, not a fraction: 0.88 would silently draw a dot at
    # nearly zero area, not at 88 percent.
    with pytest.raises(ValueError, match=r"percentage in \[0, 100\]"):
        Dotplot({**d, "pct": [88, 4, 6, 140]})
    with pytest.raises(ValueError, match="not present in `genes`"):
        Dotplot(d, genes=["CD3D"])
    with pytest.raises(ValueError, match="not present in `clusters`"):
        Dotplot(d, clusters=["T"])
    with pytest.raises(ValueError, match="has to have two values"):
        Dotplot(d, value_domain=(0.0, 1.0, 2.0))


def test_dotplot_rejects_a_value_domain_with_a_missing_end():
    d = {"gene": ["A", "B"], "cluster": ["x", "x"], "pct": [10, 20],
         "value": [1.0, 2.0]}
    with pytest.raises(ValueError, match="two finite numbers"):
        Dotplot(d, value_domain=(float("nan"), 2.0))


def test_dotplot_takes_a_missing_pct_and_value():
    d = {"gene": ["A", "B"], "cluster": ["x", "x"], "pct": [float("nan"), 20],
         "value": [1.0, float("nan")]}
    w = Dotplot(d)
    assert w.options.get("valueDomain") is None


def test_dotplot_rejects_an_unknown_colormap():
    with pytest.raises(ValueError, match="has to be one of"):
        Dotplot(make_data(), colormap="magma")


def test_dotplot_sends_a_missing_gene_or_cluster_as_null():
    d = {"gene": ["A", None], "cluster": [float("nan"), "c"],
         "pct": [10, 20], "value": [1.0, 2.0]}
    w = Dotplot(d)
    assert w.data["columns"]["gene"] == ["A", None]
    assert w.data["columns"]["cluster"] == [None, "c"]
    # R stops on a gene missing from `genes`, NA included.
    with pytest.raises(ValueError, match="not present in `genes`: NA"):
        Dotplot(d, genes=["A"])


def test_dotplot_names_a_gene_or_cluster_given_twice():
    # A repeated name would leave a row empty and send its dots to the other
    # row.
    with pytest.raises(ValueError) as e:
        Dotplot(make_data(), genes=["CD3D", "MS4A1", "CD3D"])
    assert str(e.value) == "`genes` has to name each gene once; repeated: CD3D."
    with pytest.raises(ValueError) as e:
        Dotplot(make_data(), clusters=["T", "B", "B", "T"])
    assert str(e.value) == (
        "`clusters` has to name each cluster once; repeated: T, B."
    )


@pytest.mark.parametrize(
    "radius", [0, -2, float("nan"), float("inf"), "9", [5, 9], None, True]
)
def test_dotplot_checks_max_radius(radius):
    with pytest.raises(ValueError) as e:
        Dotplot(make_data(), max_radius=radius)
    assert str(e.value) == "`max_radius` has to be a single positive number."


@pytest.mark.parametrize(
    "size", [0, -1, 101, float("nan"), float("inf"), "50", [20, 40], None]
)
def test_dotplot_checks_size_max(size):
    with pytest.raises(ValueError) as e:
        Dotplot(make_data(), size_max=size)
    assert str(e.value) == (
        "`size_max` has to be a single number above 0 and at most 100."
    )


def test_dotplot_sends_max_radius_and_size_max_as_floats():
    w = Dotplot(make_data(), max_radius=np.int64(12), size_max=np.float32(40))
    assert w.options["maxRadius"] == 12.0
    assert type(w.options["maxRadius"]) is float
    assert w.options["sizeMax"] == 40.0
    assert Dotplot(make_data()).options["sizeMax"] == 100.0


def test_dotplot_warns_when_every_percentage_looks_like_a_fraction():
    frac = make_data()
    frac["pct"] = [p / 100 for p in frac["pct"]]
    with pytest.warns(UserWarning, match="Every `pct` is 1 or less"):
        Dotplot(frac)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        # Percentages of 1 or less are fine once size_max says so.
        Dotplot(frac, size_max=1)
        Dotplot(make_data())
        none = make_data()
        none["pct"] = [0, 0, 0, 0]
        Dotplot(none)


def test_dotplot_options_with_numpy_values_pack_as_json():
    w = Dotplot(make_data(), show_grid=np.bool_(False), show_legend=np.True_)
    assert w.options["showGrid"] is False
    assert w.options["showLegend"] is True
    json.dumps(w.options)


def test_dotplot_legend_position_goes_to_the_browser():
    assert Dotplot(make_data()).options["legendPosition"] == "right"
    for p in ("top", "bottom", "none"):
        assert Dotplot(make_data(), legend_position=p).options["legendPosition"] == p
    for bad in ("left", None, 1):
        with pytest.raises(ValueError, match="`legend_position` has to be one of"):
            Dotplot(make_data(), legend_position=bad)
    # Last before the titles.
    params = list(inspect.signature(Dotplot.__init__).parameters)
    assert params[params.index("title") - 1] == "legend_position"
