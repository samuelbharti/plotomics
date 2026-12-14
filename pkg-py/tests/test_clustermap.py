import inspect
import json
import warnings

import numpy as np
import pytest

from plotomics import Clustermap


def test_clustermap_builds_traits_from_ndarray():
    mat = np.arange(6, dtype=float).reshape(2, 3)  # [[0,1,2],[3,4,5]]
    # Ward with correlation is allowed, with a warning.
    with pytest.warns(UserWarning, match="Ward linkage"):
        w = Clustermap(
            mat,
            metric="correlation",
            linkage="ward",
            colormap="rdbu",
            z_score=True,
            legend_title="expr",
        )

    assert w.data["meta"]["nrows"] == 2
    assert w.data["meta"]["ncols"] == 3
    assert w.options["metric"] == "correlation"
    assert w.options["linkage"] == "ward"
    assert w.options["colormap"] == "rdbu"
    assert w.options["zScore"] is True
    assert w.options["legendTitle"] == "expr"

    # values packed as one float32 column of length nrows*ncols, row-major.
    names = {c["name"] for c in w.schema["columns"]}
    assert names == {"values"}
    assert len(w.buffer) == 6 * 4
    decoded = np.frombuffer(w.buffer, dtype=np.float32, count=6)
    assert decoded.tolist() == [0.0, 1.0, 2.0, 3.0, 4.0, 5.0]


def test_clustermap_defaults_match_option_names():
    w = Clustermap(np.random.randn(4, 5))
    assert w.options["metric"] == "euclidean"
    assert w.options["linkage"] == "average"
    # No colormap is sent; the browser picks one from zScore.
    assert w.options["colormap"] is None
    assert w.options["zScore"] is False
    assert w.options["clusterRows"] is True
    assert w.options["clusterCols"] is True
    assert w.options["showRowDendrogram"] is True
    assert w.options["showColDendrogram"] is True


def test_clustermap_labels_from_dataframe_like():
    # A minimal DataFrame-like object (avoids a hard pandas dependency in tests).
    class FakeDF:
        def __init__(self, values, index, columns):
            self.values = values
            self.index = index
            self.columns = columns

    df = FakeDF(
        np.arange(6, dtype=float).reshape(2, 3),
        index=["r1", "r2"],
        columns=["c1", "c2", "c3"],
    )
    w = Clustermap(df)
    assert w.data["meta"]["rowLabels"] == ["r1", "r2"]
    assert w.data["meta"]["colLabels"] == ["c1", "c2", "c3"]


def test_clustermap_explicit_labels_override():
    w = Clustermap(
        np.random.randn(2, 2),
        row_labels=["a", "b"],
        col_labels=["x", "y"],
    )
    assert w.data["meta"]["rowLabels"] == ["a", "b"]
    assert w.data["meta"]["colLabels"] == ["x", "y"]


def test_clustermap_carries_precomputed_linkage():
    w = Clustermap(np.random.randn(3, 3), row_linkage=[2, 0, 1])
    assert w.data["meta"]["rowLinkage"] == [2, 0, 1]
    assert "colLinkage" not in w.data["meta"]


def test_clustermap_rejects_non_2d():
    with pytest.raises(ValueError, match="2-dimensional"):
        Clustermap(np.arange(5.0))


def test_clustermap_theme_in_options():
    w = Clustermap(np.random.randn(3, 3), theme={"background": "#000"})
    assert w.options["theme"] == {"background": "#000"}


def test_clustermap_rejects_invalid_metric():
    with pytest.raises(ValueError, match="metric"):
        Clustermap(np.random.randn(3, 3), metric="cosine")


def test_clustermap_rejects_invalid_linkage():
    with pytest.raises(ValueError, match="linkage"):
        Clustermap(np.random.randn(3, 3), linkage="single")


def test_clustermap_rejects_invalid_colormap():
    with pytest.raises(ValueError, match="colormap"):
        Clustermap(np.random.randn(3, 3), colormap="plasma")


def test_clustermap_rejects_bad_precomputed_linkage_length():
    with pytest.raises(ValueError, match="row_linkage"):
        Clustermap(np.random.randn(3, 3), row_linkage=[0, 1])


def test_clustermap_rejects_non_permutation_linkage():
    with pytest.raises(ValueError, match="permutation"):
        Clustermap(np.random.randn(3, 3), col_linkage=[0, 0, 1])


def test_clustermap_accepts_dict_linkage_with_order():
    w = Clustermap(
        np.random.randn(3, 3),
        row_linkage={"order": [2, 1, 0], "merges": []},
    )
    assert w.data["meta"]["rowLinkage"]["order"] == [2, 1, 0]


def test_clustermap_rejects_empty_matrix():
    with pytest.raises(ValueError, match="at least one row"):
        Clustermap(np.zeros((0, 0)))


def test_clustermap_rejects_non_numeric_matrix():
    with pytest.raises(ValueError, match="must be numeric"):
        Clustermap(np.array([["a", "b"], ["c", "d"]]))


def test_clustermap_rejects_merges_missing_keys():
    with pytest.raises(ValueError, match="merges"):
        Clustermap(
            np.random.randn(3, 3),
            row_linkage={"order": [0, 1, 2], "merges": [{"left": 0}]},
        )


def test_clustermap_rejects_non_integer_order():
    with pytest.raises(ValueError, match="integer leaf indices"):
        Clustermap(np.random.randn(3, 3), row_linkage=[0.5, 1, 2])


def test_clustermap_warns_on_ward_with_correlation():
    m = np.arange(6, dtype=float).reshape(3, 2)
    with pytest.warns(UserWarning, match="Ward linkage assumes euclidean"):
        Clustermap(m, linkage="ward", metric="correlation")


def test_clustermap_checks_label_lengths():
    m = np.arange(6, dtype=float).reshape(3, 2)
    with pytest.raises(ValueError, match="`row_labels` has 2 entries; expected 3"):
        Clustermap(m, row_labels=["a", "b"])
    with pytest.raises(ValueError, match="`col_labels` has 3 entries; expected 2"):
        Clustermap(m, col_labels=["a", "b", "c"])


def test_clustermap_leaves_the_colormap_to_the_browser_unless_given():
    m = np.random.randn(3, 3)
    # None lets the browser draw z-scores with "rdbu" and other values with
    # "viridis".
    sig = inspect.signature(Clustermap.__init__)
    assert sig.parameters["colormap"].default is None
    assert Clustermap(m, z_score=True).options["colormap"] is None
    # A colormap that is given wins over the z-score default.
    w = Clustermap(m, colormap="viridis", z_score=True)
    assert w.options["colormap"] == "viridis"


@pytest.mark.parametrize("colormap", ["viridis", "rdbu", "ltc", "ltcdiv"])
def test_clustermap_accepts_every_colormap_the_browser_draws(colormap):
    w = Clustermap(np.random.randn(3, 3), colormap=colormap)
    assert w.options["colormap"] == colormap


def test_clustermap_sends_a_missing_row_or_column_name_as_null():
    m = np.arange(4, dtype=float).reshape(2, 2)
    w = Clustermap(m, row_labels=["r1", float("nan")], col_labels=[None, "c2"])
    assert w.data["meta"]["rowLabels"] == ["r1", None]
    assert w.data["meta"]["colLabels"] == [None, "c2"]


def test_clustermap_reads_a_scipy_linkage_matrix():
    # Five leaves: (0, 1) at 1, (2, 3) at 1, then (5, 6) at 9, then (4, 7).
    z = np.array(
        [
            [0, 1, 1.0, 2],
            [2, 3, 1.0, 2],
            [5, 6, 9.0, 4],
            [4, 7, 20.0, 5],
        ]
    )
    mat = np.arange(10, dtype=float).reshape(5, 2)
    w = Clustermap(mat, row_linkage=z)
    link = w.data["meta"]["rowLinkage"]
    assert link["order"] == [4, 0, 1, 2, 3]
    assert link["merges"] == [
        {"left": 0, "right": 1, "height": 1.0},
        {"left": 2, "right": 3, "height": 1.0},
        {"left": 5, "right": 6, "height": 9.0},
        {"left": 4, "right": 7, "height": 20.0},
    ]
    json.dumps(w.data)
    with pytest.raises(ValueError, match="has 3 rows; a matrix with 5 leaves"):
        Clustermap(mat, row_linkage=z[:3])
    with pytest.raises(ValueError, match="before it exists"):
        Clustermap(mat, row_linkage=z[[1, 2, 0, 3]])


def test_clustermap_orders_leaves_as_scipy_does():
    hierarchy = pytest.importorskip("scipy.cluster.hierarchy")
    rng = np.random.default_rng(3)
    mat = rng.normal(size=(30, 4))
    z = hierarchy.linkage(mat, method="average")
    link = Clustermap(mat, row_linkage=z).data["meta"]["rowLinkage"]
    assert link["order"] == hierarchy.leaves_list(z).tolist()


def test_clustermap_sends_a_numpy_leaf_order_as_a_list():
    mat = np.arange(12, dtype=float).reshape(6, 2)
    w = Clustermap(mat, row_linkage=np.arange(6)[::-1])
    assert w.data["meta"]["rowLinkage"] == [5, 4, 3, 2, 1, 0]
    json.dumps(w.data)
    w = Clustermap(mat, row_linkage={"order": np.arange(6)})
    assert w.data["meta"]["rowLinkage"] == {"order": [0, 1, 2, 3, 4, 5]}


def test_clustermap_warns_when_an_axis_is_too_large_to_cluster():
    mat = np.arange(1001 * 2, dtype=float).reshape(1001, 2)
    with pytest.warns(UserWarning, match="`matrix` has 1001 rows, more than"):
        Clustermap(mat)
    with pytest.warns(UserWarning, match="`matrix` has 1001 columns"):
        Clustermap(mat.T)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        Clustermap(mat, cluster_rows=False)
        Clustermap(mat, row_linkage=list(range(1001)))
        Clustermap(mat[:1000])


def test_clustermap_sends_vmin_vmax_and_center_when_given():
    mat = np.arange(12, dtype=float).reshape(3, 4)
    w = Clustermap(mat, vmin=np.int64(-2), vmax=3, center=np.float32(0.5))
    assert w.options["vmin"] == -2.0
    assert w.options["vmax"] == 3.0
    assert w.options["center"] == 0.5
    json.dumps(w.options)
    auto = Clustermap(mat)
    for key in ("vmin", "vmax", "center"):
        assert key not in auto.options
    for key in ("vmin", "vmax", "center"):
        for bad in (float("nan"), float("inf"), "1", [1, 2], True):
            with pytest.raises(ValueError) as e:
                Clustermap(mat, **{key: bad})
            assert str(e.value) == f"`{key}` has to be a single finite number."
    with pytest.raises(ValueError) as e:
        Clustermap(mat, vmin=2, vmax=2)
    assert str(e.value) == "`vmax` has to be greater than `vmin`."


def test_clustermap_options_with_numpy_values_pack_as_json():
    mat = np.arange(12, dtype=float).reshape(3, 4)
    w = Clustermap(mat, z_score=np.True_, show_labels=np.bool_(False))
    assert w.options["zScore"] is True
    assert w.options["showLabels"] is False
    json.dumps(w.options)
