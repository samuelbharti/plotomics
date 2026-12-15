import inspect
import json

import numpy as np
import pytest

from plotomics import Heatmap


def test_heatmap_packs_row_major_float32():
    m = np.array([[1.0, 2.0, 3.0], [4.0, 5.0, 6.0]], dtype=np.float64)
    w = Heatmap(m, colormap="rdbu", z_score=True, show_colorbar=False)

    assert w.data["meta"]["nrows"] == 2
    assert w.data["meta"]["ncols"] == 3
    assert w.options["colormap"] == "rdbu"
    assert w.options["zScore"] is True
    assert w.options["showColorbar"] is False

    # One float32 column named "values" of length nrows * ncols, row-major.
    specs = {c["name"]: c for c in w.schema["columns"]}
    assert specs["values"]["dtype"] == "float32"
    assert specs["values"]["length"] == 6
    packed = np.frombuffer(w.buffer, dtype=np.float32)
    assert packed.tolist() == [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]


def test_heatmap_reads_dataframe_labels():
    pd = pytest.importorskip("pandas")
    df = pd.DataFrame(
        [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0]],
        index=["g1", "g2", "g3"],
        columns=["s1", "s2"],
    )
    w = Heatmap(df)
    assert w.data["meta"]["rowLabels"] == ["g1", "g2", "g3"]
    assert w.data["meta"]["colLabels"] == ["s1", "s2"]
    assert w.data["meta"]["nrows"] == 3
    assert w.data["meta"]["ncols"] == 2
    packed = np.frombuffer(w.buffer, dtype=np.float32)
    assert packed.tolist() == [1.0, 2.0, 3.0, 4.0, 5.0, 6.0]


def test_heatmap_explicit_labels_override_and_validate():
    m = np.zeros((2, 2), dtype=np.float32)
    w = Heatmap(m, row_labels=["a", "b"], col_labels=["x", "y"])
    assert w.data["meta"]["rowLabels"] == ["a", "b"]
    assert w.data["meta"]["colLabels"] == ["x", "y"]

    with pytest.raises(ValueError, match="row_labels"):
        Heatmap(m, row_labels=["only-one"])
    with pytest.raises(ValueError, match="col_labels"):
        Heatmap(m, col_labels=["x", "y", "z"])


def test_heatmap_vmin_vmax_passthrough():
    m = np.zeros((3, 3), dtype=np.float32)
    w = Heatmap(m, vmin=-2.0, vmax=2.0)
    assert w.options["vmin"] == -2.0
    assert w.options["vmax"] == 2.0
    # Auto-scale by default (None).
    w2 = Heatmap(m)
    assert w2.options["vmin"] is None
    assert w2.options["vmax"] is None


def test_heatmap_rejects_non_2d_and_bad_colormap():
    with pytest.raises(ValueError, match="2-D"):
        Heatmap(np.arange(5, dtype=np.float32))
    with pytest.raises(ValueError, match="colormap"):
        Heatmap(np.zeros((2, 2), dtype=np.float32), colormap="plasma")


def test_heatmap_omits_labels_when_absent():
    w = Heatmap(np.zeros((2, 2), dtype=np.float32))
    assert "rowLabels" not in w.data["meta"]
    assert "colLabels" not in w.data["meta"]


def test_heatmap_theme_in_options():
    w = Heatmap(np.zeros((2, 2), dtype=np.float32), theme={"background": "#000"})
    assert w.options["theme"] == {"background": "#000"}


def test_heatmap_rejects_empty_matrix():
    with pytest.raises(ValueError, match="at least one row"):
        Heatmap(np.zeros((0, 5), dtype=np.float32))


def test_heatmap_takes_a_nested_list():
    w = Heatmap([[1, 2], [3, 4]])
    assert w.data["meta"]["nrows"] == 2
    assert w.data["meta"]["ncols"] == 2
    assert "rowLabels" not in w.data["meta"]


def test_heatmap_reads_a_nullable_na_as_missing():
    pd = pytest.importorskip("pandas")
    df = pd.DataFrame({"a": [1.0, None], "b": [3.0, 4.0]}).astype("Float64")
    w = Heatmap(df)
    values = np.frombuffer(w.buffer, dtype=np.float32, count=4)
    assert np.isnan(values[2])
    assert w.data["meta"]["rowLabels"] == ["0", "1"]


def test_heatmap_rejects_text():
    with pytest.raises(ValueError, match="has to be numeric"):
        Heatmap([["a", "b"]])


def test_heatmap_rejects_a_date_column():
    pd = pytest.importorskip("pandas")
    df = pd.DataFrame({"a": pd.to_datetime(["2020-01-01", "2020-01-02"]),
                       "b": [1.0, 2.0]})
    with pytest.raises(ValueError, match="has to be numeric"):
        Heatmap(df)


def test_heatmap_names_ragged_rows():
    with pytest.raises(ValueError, match="same length"):
        Heatmap([[1, 2], [3]])


def test_heatmap_takes_a_frame_like_object_with_a_plain_to_numpy():
    class FrameLike:
        index = ["r1", "r2"]
        columns = ["c1", "c2"]
        values = np.array([[1.0, 2.0], [3.0, 4.0]])

        def to_numpy(self):
            return self.values

    w = Heatmap(FrameLike())
    assert w.data["meta"]["rowLabels"] == ["r1", "r2"]


def test_heatmap_leaves_the_colormap_to_the_browser_unless_given():
    m = np.zeros((2, 2), dtype=np.float32)
    # None lets the browser draw z-scores with "rdbu" and other values with
    # "viridis".
    assert inspect.signature(Heatmap.__init__).parameters["colormap"].default is None
    assert Heatmap(m, z_score=True).options["colormap"] is None
    assert Heatmap(m).options["colormap"] is None
    # A colormap that is given wins over the z-score default.
    w = Heatmap(m, colormap="viridis", z_score=True)
    assert w.options["colormap"] == "viridis"


@pytest.mark.parametrize("colormap", ["viridis", "rdbu", "ltc", "ltcdiv"])
def test_heatmap_accepts_every_colormap_the_browser_draws(colormap):
    w = Heatmap(np.zeros((2, 2), dtype=np.float32), colormap=colormap)
    assert w.options["colormap"] == colormap


def test_heatmap_sends_a_missing_row_or_column_name_as_null():
    import pandas as pd

    df = pd.DataFrame([[1.0, 2.0], [3.0, 4.0]], index=["r1", None],
                      columns=[float("nan"), "c2"])
    w = Heatmap(df)
    assert w.data["meta"]["rowLabels"] == ["r1", None]
    assert w.data["meta"]["colLabels"] == [None, "c2"]
    w = Heatmap(np.ones((2, 2)), row_labels=["a", None])
    assert w.data["meta"]["rowLabels"] == ["a", None]


def test_heatmap_carries_the_colour_bar_title():
    m = np.zeros((2, 2), dtype=np.float32)
    w = Heatmap(m, legend_title="log2 expression")
    assert w.options["legendTitle"] == "log2 expression"
    # None asks the browser for its default: "value", or "z-score".
    assert Heatmap(m).options["legendTitle"] is None


def test_heatmap_docstring_names_the_r_function_and_why():
    doc = " ".join((Heatmap.__doc__ or "").split())
    assert "``bioheatmap()``" in doc
    assert "``stats::heatmap()``" in doc


def test_heatmap_options_with_numpy_values_pack_as_json():
    # The Jupyter kernel writes widget state with the json module, which
    # stops at a NumPy bool or a float32.
    m = np.random.default_rng(1).normal(size=(6, 4)).astype(np.float32)
    w = Heatmap(m, z_score=np.bool_(True), vmax=m.max())
    assert w.options["zScore"] is True
    assert type(w.options["vmax"]) is float
    json.dumps(w.options)


def test_heatmap_legend_position_goes_to_the_browser():
    mat = np.arange(4.0).reshape(2, 2)
    assert Heatmap(mat).options["legendPosition"] == "right"
    for p in ("top", "bottom", "none"):
        assert Heatmap(mat, legend_position=p).options["legendPosition"] == p
    for bad in ("left", None, 1):
        with pytest.raises(ValueError, match="`legend_position` has to be one of"):
            Heatmap(mat, legend_position=bad)
    # Last before the titles.
    params = list(inspect.signature(Heatmap.__init__).parameters)
    assert params[params.index("title") - 1] == "legend_position"
