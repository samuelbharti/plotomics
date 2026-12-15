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
    with pytest.raises(ValueError, match="has to be numeric"):
        Clustermap(np.array([["a", "b"], ["c", "d"]]))


def test_clustermap_rejects_merges_missing_keys():
    with pytest.raises(ValueError, match="merges"):
        Clustermap(
            np.random.randn(3, 3),
            row_linkage={"order": [0, 1, 2], "merges": [{"left": 0}]},
        )


def test_clustermap_rejects_non_integer_order():
    with pytest.raises(ValueError, match="leaf order has to hold integers"):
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
    mat = np.arange(3001 * 2, dtype=float).reshape(3001, 2)
    with pytest.warns(UserWarning, match="`matrix` has 3001 rows, more than the 3000"):
        Clustermap(mat)
    with pytest.warns(UserWarning, match="`matrix` has 3001 columns"):
        Clustermap(mat.T)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        Clustermap(mat, cluster_rows=False)
        Clustermap(mat, row_linkage=list(range(3001)))
        # Clustering takes time and memory as the square of the leaves, so
        # the browser clusters 3000 of them.
        Clustermap(mat[:3000])
        Clustermap(mat[:2000], row_split=3)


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


def _cm_mat():
    rng = np.random.default_rng(1)
    return rng.normal(size=(8, 5))


def test_clustermap_sends_a_split_by_a_number_of_groups():
    mat = _cm_mat()
    w = Clustermap(mat, row_split=np.int64(3), split_gap=6)
    assert w.options["rowSplit"] == 3
    assert w.options["splitGap"] == 6.0
    assert "colSplit" not in w.options
    assert Clustermap(mat).options["splitGap"] == 4.0
    # A dendrogram given as a linkage can be cut too.
    z = [[0, 1, 1.0, 2], [2, 3, 2.0, 2], [5, 6, 3.0, 4], [4, 7, 4.0, 5]]
    w = Clustermap(mat, col_split=2.0, col_linkage=np.array(z))
    assert w.options["colSplit"] == 2
    json.dumps(w.options)


def test_clustermap_sends_a_split_by_labels_with_the_group_order():
    mat = _cm_mat()
    w = Clustermap(mat, col_split=["lo", "hi", "lo", "hi", "lo"])
    assert w.options["colSplit"] == {
        "values": ["lo", "hi", "lo", "hi", "lo"],
        "levels": ["hi", "lo"],
    }
    # Numbers sort as numbers and read as R writes them; a missing label
    # stays missing.
    w = Clustermap(mat, row_split=[2, 10, 2, 10, 1, 1, 2.0, None])
    assert w.options["rowSplit"] == {
        "values": ["2", "10", "2", "10", "1", "1", "2", None],
        "levels": ["1", "2", "10"],
    }
    # One label is a list of one, and a text is one label.
    one = Clustermap(np.ones((1, 3)), row_split="x", cluster_cols=False)
    assert one.options["rowSplit"] == {"values": ["x"], "levels": ["x"]}
    json.dumps(w.options)


def test_clustermap_matches_split_labels_to_row_names():
    mat = _cm_mat()
    rows = [f"g{i}" for i in range(1, 9)]
    lab = {r: ("a" if i % 2 else "b") for i, r in enumerate(reversed(rows))}
    w = Clustermap(mat, row_labels=rows, row_split=lab)
    assert w.options["rowSplit"]["values"] == [lab[r] for r in rows]
    # Without names on that axis, a dict goes in order.
    w = Clustermap(mat, row_split=lab)
    assert w.options["rowSplit"]["values"] == list(lab.values())
    with pytest.raises(ValueError) as e:
        Clustermap(mat, row_labels=rows, row_split={"x": "a", "y": "b"})
    assert str(e.value) == "`row_split` has no label for row(s): g1, g2, g3, g4, g5."


def test_clustermap_split_reads_pandas_categories_and_index():
    pd = pytest.importorskip("pandas")
    mat = _cm_mat()
    f = pd.Categorical(["lo", "hi", "lo", "hi", "lo"], categories=["lo", "hi", "mid"])
    w = Clustermap(mat, col_split=f)
    assert w.options["colSplit"]["levels"] == ["lo", "hi", "mid"]
    assert w.options["colSplit"]["values"] == ["lo", "hi", "lo", "hi", "lo"]
    frame = pd.DataFrame(mat, index=[f"g{i}" for i in range(8)])
    lab = pd.Series(list("aabbccdd"), index=[f"g{i}" for i in reversed(range(8))])
    w = Clustermap(frame, row_split=lab)
    assert w.options["rowSplit"]["values"] == list("ddccbbaa")
    # A row-number index, as left by filtering, is read in order.
    filtered = pd.Series(list("aabbccdd"), index=range(10, 18))
    w = Clustermap(frame, row_split=filtered)
    assert w.options["rowSplit"]["values"] == list("aabbccdd")


def test_clustermap_checks_the_split_arguments():
    mat = _cm_mat()
    cases = [
        ({"row_split": 9}, "`row_split` asks for 9 groups, but `matrix` has 8 rows."),
        (
            {"col_split": 6},
            "`col_split` asks for 6 groups, but `matrix` has 5 columns.",
        ),
        (
            {"row_split": 2, "cluster_rows": False},
            "`row_split` as a number cuts the row dendrogram, and there is none: "
            "cluster the rows (at most 3000), or pass a linkage with merges.",
        ),
        (
            {"row_split": 2, "row_linkage": list(range(8))},
            "`row_split` as a number cuts the row dendrogram, and there is none: "
            "cluster the rows (at most 3000), or pass a linkage with merges.",
        ),
        ({"row_split": ["a", "b", "a"]}, "`row_split` has 3 labels; `matrix` has 8 rows."),
        (
            {"col_split": True},
            "`col_split` has to be a number of groups or a sequence of one label "
            "per column.",
        ),
    ]
    for bad in (0, 1.5, -2, float("nan"), float("inf")):
        cases.append(
            (
                {"row_split": bad},
                "`row_split` has to be a whole number of groups, 1 or more, or "
                "one label per row.",
            )
        )
    for bad in (-1, None, "4", [1, 2], float("inf"), True):
        cases.append(
            ({"split_gap": bad}, "`split_gap` has to be a single number of 0 or more.")
        )
    for kwargs, message in cases:
        with pytest.raises(ValueError) as e:
            Clustermap(mat, **kwargs)
        assert str(e.value) == message, kwargs
    # One group is no split, and needs no dendrogram.
    assert Clustermap(mat, row_split=1, cluster_rows=False).options["rowSplit"] == 1


def test_clustermap_warns_about_a_group_too_large_to_cluster():
    mat = np.arange(3200 * 2, dtype=float).reshape(3200, 2)
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        Clustermap(mat, row_split=["a"] * 1600 + ["b"] * 1600)
    with pytest.warns(
        UserWarning, match="The split has 3100 rows in groups that keep their order"
    ):
        Clustermap(mat, row_split=["a"] * 3100 + ["b"] * 100)


def test_clustermap_warns_when_the_groups_of_a_split_cost_too_much_to_cluster():
    # Two groups of 3000 rows would hold the page twice as long as 3000 rows:
    # the browser clusters one of them.
    mat = np.arange(6000 * 2, dtype=float).reshape(6000, 2)
    with pytest.warns(
        UserWarning, match="The split has 3000 rows in groups that keep their order"
    ):
        Clustermap(mat, row_split=["a"] * 3000 + ["b"] * 3000)
    # A group of 3000 rows still clusters beside small ones, and many small
    # groups cost little.
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        Clustermap(mat, row_split=["a"] * 3000 + [f"g{i % 20}" for i in range(3000)])
        Clustermap(mat, row_split=[f"g{i % 20}" for i in range(6000)])
    # The sizes squared count: two groups of 2500 are past 1.25 times 3000
    # squared.
    with pytest.warns(
        UserWarning, match="The split has 2500 rows in groups that keep their order"
    ):
        Clustermap(mat[:5000], row_split=["a"] * 2500 + ["b"] * 2500)


def test_clustermap_sends_annotation_variables_of_the_rows_and_columns():
    mat = _cm_mat()
    samples = {
        "batch": ["b", "a", "b", "a", "b"],
        "depth": np.array([3, np.nan, 1, 2, np.inf]),
        "treated": [True, False, True, None, False],
    }
    genes = {"kind": ["x", "y", "x", "y", "z", "z", None, "x"]}
    w = Clustermap(mat, col_annotations=samples, row_annotations=genes)
    col = w.options["colAnnotations"]
    assert [t["name"] for t in col] == ["batch", "depth", "treated"]
    assert col[0] == {
        "name": "batch",
        "values": ["b", "a", "b", "a", "b"],
        "levels": ["a", "b"],
    }
    # Numbers go as numbers, with no levels; a value that is not finite is
    # missing.
    assert col[1] == {"name": "depth", "values": [3.0, None, 1.0, 2.0, None]}
    assert col[2]["levels"] == ["False", "True"]
    assert col[2]["values"] == ["True", "False", "True", None, "False"]
    row = w.options["rowAnnotations"]
    assert row[0]["levels"] == ["x", "y", "z"]
    assert row[0]["values"][6] is None
    json.dumps(w.options)
    assert "rowAnnotations" not in Clustermap(mat).options


def test_clustermap_reads_numeric_frame_columns_as_values_given_one_by_one():
    pd = pytest.importorskip("pandas")
    mat = pd.DataFrame(_cm_mat(), columns=[f"s{i}" for i in range(1, 6)])
    names = [f"s{i}" for i in range(5, 0, -1)]
    frame = pd.DataFrame(
        {
            "depth": [np.inf, 2.0, 1.0, np.nan, 3.0],
            "count": np.array([5, 4, 3, 2, 1], dtype=np.int32),
            "empty": [np.nan] * 5,
        },
        index=names,
    )
    by_frame = Clustermap(mat, col_annotations=frame).options["colAnnotations"]
    by_dict = Clustermap(
        mat, col_annotations={k: frame[k].tolist()[::-1] for k in frame.columns}
    ).options["colAnnotations"]
    assert by_frame == by_dict
    assert by_frame[0] == {"name": "depth", "values": [3.0, None, 1.0, 2.0, None]}
    assert by_frame[1]["values"] == [1.0, 2.0, 3.0, 4.0, 5.0]
    assert all(isinstance(v, float) for v in by_frame[1]["values"])
    # A column with no value at all goes as text, as a list of them does.
    assert by_frame[2] == {"name": "empty", "values": [None] * 5, "levels": []}
    json.dumps(by_frame)


def test_clustermap_matches_annotation_rows_by_name_else_in_order():
    pd = pytest.importorskip("pandas")
    mat = pd.DataFrame(_cm_mat(), columns=[f"s{i}" for i in range(1, 6)])
    shuffled = pd.DataFrame(
        {"batch": list("edcba")}, index=[f"s{i}" for i in range(5, 0, -1)]
    )
    w = Clustermap(mat, col_annotations=shuffled)
    assert w.options["colAnnotations"][0]["values"] == list("abcde")
    # Without names on that axis of the matrix, the rows go in order.
    w = Clustermap(mat.to_numpy(), col_annotations=shuffled)
    assert w.options["colAnnotations"][0]["values"] == list("edcba")
    cat = pd.DataFrame(
        {"grade": pd.Categorical(["hi", "lo"] * 4, categories=["lo", "hi"])}
    )
    w = Clustermap(mat, row_annotations=cat)
    assert w.options["rowAnnotations"][0]["levels"] == ["lo", "hi"]
    cases = [
        (
            {"col_annotations": pd.DataFrame({"a": range(5)}, index=list("vwxyz"))},
            "`col_annotations` has no row for column(s): s1, s2, s3, s4, s5.",
        ),
        (
            {"row_annotations": pd.DataFrame({"a": range(3)})},
            "`row_annotations` has 3 rows; `matrix` has 8 rows.",
        ),
        (
            {"row_annotations": [1, 2, 3]},
            "`row_annotations` has to be a DataFrame with one row per row of "
            "`matrix`, or a dict of sequences keyed by variable name.",
        ),
        (
            {"row_annotations": {"a": [1, 2]}},
            "`row_annotations` entry 'a' has 2 values; `matrix` has 8 rows.",
        ),
        (
            {"row_annotations": {"a": 1}},
            "`row_annotations` entry 'a' has to be a sequence of one value per row.",
        ),
        (
            {
                "col_annotations": pd.DataFrame(
                    {"when": pd.date_range("2026-01-01", periods=5)}
                )
            },
            "`col_annotations` column 'when' has to hold numbers, text, a "
            "category or true and false values.",
        ),
    ]
    for kwargs, message in cases:
        with pytest.raises(ValueError) as e:
            Clustermap(mat, **kwargs)
        assert str(e.value) == message, kwargs


def test_clustermap_takes_annotation_colours_by_name():
    mat = _cm_mat()
    samples = {"batch": ["b", "a", "b", "a", "b"], "depth": [1, 2, 3, 4, 5]}
    w = Clustermap(
        mat,
        col_annotations=samples,
        annotation_colors={
            "batch": {"b": "grey", "a": "#123456"},
            "depth": ["white", "black"],
        },
    )
    ann = w.options["colAnnotations"]
    # In level order (a, b).
    assert ann[0]["colors"] == ["#123456", "grey"]
    assert ann[1]["colors"] == ["white", "black"]
    cases = [
        ({"kind": "red"}, "`annotation_colors` names no annotation: kind."),
        (
            {"batch": {"a": "red"}},
            "`annotation_colors` for 'batch' has no colour for level(s): b.",
        ),
        (
            {"depth": "red"},
            "`annotation_colors` for 'depth' has to give two or more colours, "
            "from low to high, as 'depth' holds numbers.",
        ),
        (
            ["red"],
            "`annotation_colors` has to be a dict of colours keyed by "
            "annotation name.",
        ),
    ]
    for colors, message in cases:
        with pytest.raises(ValueError) as e:
            Clustermap(mat, col_annotations=samples, annotation_colors=colors)
        assert str(e.value) == message, colors


def test_clustermap_legend_position_goes_to_the_browser():
    mat = np.array([[1.0, 5.0], [2.0, 8.0], [3.0, 9.0]])
    assert Clustermap(mat).options["legendPosition"] == "right"
    for p in ("top", "bottom", "none"):
        assert Clustermap(mat, legend_position=p).options["legendPosition"] == p
    for bad in ("left", None, 1):
        with pytest.raises(ValueError, match="`legend_position` has to be one of"):
            Clustermap(mat, legend_position=bad)
    # Last before the titles.
    params = list(inspect.signature(Clustermap.__init__).parameters)
    assert params[params.index("title") - 1] == "legend_position"
