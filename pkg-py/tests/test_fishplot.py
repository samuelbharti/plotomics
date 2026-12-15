"""Fishplot: the clones of a tumour over time points, as nested shapes."""

from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from plotomics import Fishplot

# AML1 of clonevol: the cell fraction of each clone in percent, in the
# primary tumour and the relapse.
AML1 = [
    [100, 100],
    [51.917, 0],
    [37.319, 96.725],
    [7.357, 95.758],
    [0, 93.004],
]
PARENTS = [0, 1, 1, 3, 4]


def aml1_frame() -> pd.DataFrame:
    return pd.DataFrame(
        AML1, index=["1", "2", "3", "4", "5"], columns=["primary", "relapse"]
    )


def decode_buffer(buffer: bytes, schema: dict) -> dict[str, np.ndarray]:
    """The packed columns of a widget, as the browser reads them."""
    return {
        c["name"]: np.frombuffer(
            buffer, dtype=c["dtype"], count=c["length"], offset=c["byteOffset"]
        )
        for c in schema["columns"]
    }


def test_fishplot_sends_the_clones_their_parents_and_the_fractions():
    w = Fishplot(aml1_frame(), [None, "1", "1", "3", "4"])
    cols = w.data["columns"]
    assert cols["clone"] == ["1", "2", "3", "4", "5"]
    assert cols["parent"] == ["", "1", "1", "3", "4"]
    assert "color" not in cols
    fraction = decode_buffer(w.buffer, w.schema)["fraction"]
    # float64, clone by clone, one value per time point.
    assert fraction.dtype == np.float64
    assert fraction.tolist() == [
        100,
        100,
        51.917,
        0,
        37.319,
        96.725,
        7.357,
        95.758,
        0,
        93.004,
    ]
    assert w.data["meta"]["times"] == ["primary", "relapse"]
    assert "timeValues" not in w.data["meta"]
    o = w.options
    assert o["showTree"] is True
    assert o["shape"] == "spline"
    assert o["padLeft"] == 0.25
    assert o["legendPosition"] == "right"
    assert o["legendTitle"] == "clone"
    assert o["treeTitle"] == "clone tree"
    assert "timeLabel" not in o
    assert w._height == 480


def test_numeric_parents_are_rows_counted_from_one():
    a = Fishplot(aml1_frame(), ["", "1", "1", "3", "4"])
    b = Fishplot(aml1_frame(), np.array(PARENTS))
    assert b.data["columns"]["parent"] == a.data["columns"]["parent"]
    f = aml1_frame()
    f.index = ["A", "B", "C", "D", "E"]
    w = Fishplot(f, pd.Series(PARENTS))
    assert w.data["columns"]["parent"] == ["", "A", "A", "C", "D"]
    w = Fishplot(f, pd.Series([None, "A", "A", "C", "D"]))
    assert w.data["columns"]["parent"] == ["", "A", "A", "C", "D"]


@pytest.mark.parametrize(
    "parents",
    [
        [None, 1, 1, 3, 4],
        [np.nan, 1, 1, 3, 4],
        np.array([np.nan, 1, 1, 3, 4]),
        pd.Series([None, 1, 1, 3, 4]),
        pd.Series([pd.NA, 1, 1, 3, 4], dtype="Int64"),
    ],
)
def test_a_missing_numeric_parent_is_the_founding_clone(parents):
    # As NA is in R, and as 0 is: the other numbers stay rows, not ids.
    f = aml1_frame()
    f.index = ["A", "B", "C", "D", "E"]
    w = Fishplot(f, parents)
    assert w.data["columns"]["parent"] == ["", "A", "A", "C", "D"]


# The genes of the driver mutations of clones 1 and 5 in clonevol's
# data(aml1).
DRIVERS = ["SMC3, PTPRT", None, None, None, "MYO18B, ETV6"]


@pytest.mark.parametrize(
    "annotations",
    [
        ["SMC3, PTPRT", None, "", " ", "MYO18B, ETV6"],
        ["SMC3, PTPRT", np.nan, None, None, "MYO18B, ETV6"],
        {"5": "MYO18B, ETV6", "1": "SMC3, PTPRT"},
        {5: "MYO18B, ETV6", 1: "SMC3, PTPRT"},
        pd.Series(["SMC3, PTPRT", "MYO18B, ETV6"], index=["1", "5"]),
        pd.Series(DRIVERS),
        np.array(DRIVERS, dtype=object),
    ],
)
def test_annotations_go_by_row_or_by_clone_id(annotations):
    w = Fishplot(aml1_frame(), PARENTS, annotations=annotations)
    assert w.data["columns"]["annotation"] == DRIVERS


def test_annotations_from_a_gene_and_a_cluster_column():
    variants = pd.DataFrame(
        {
            "cluster": ["1", "1", "2", "5", "5"],
            "gene": ["SMC3", "PTPRT", "-", "MYO18B", "ETV6"],
            "driver": [True, True, False, True, True],
        }
    )
    genes = (
        variants[variants["driver"]]
        .groupby("cluster", sort=False)["gene"]
        .agg(", ".join)
    )
    w = Fishplot(aml1_frame(), PARENTS, annotations=genes)
    assert w.data["columns"]["annotation"] == DRIVERS
    assert "annotation" not in Fishplot(aml1_frame(), PARENTS).data["columns"]
    one = Fishplot([[100]], [None], annotations="SMC3, PTPRT")
    assert one.data["columns"]["annotation"] == ["SMC3, PTPRT"]


@pytest.mark.parametrize(
    ("annotations", "message"),
    [
        ({"9": "ETV6"}, "`annotations` names 9, not among `clones`"),
        (
            pd.Series(["SMC3", "PTPRT"], index=["1", "1"]),
            r"`annotations` names clone\(s\) 1 more than once",
        ),
        (
            ["SMC3", "ETV6"],
            r"`annotations` has 2 entries; it has to have one per clone \(5\)",
        ),
        (3, "`annotations` has to be text"),
    ],
)
def test_annotations_stop_on_names_that_are_not_clones(annotations, message):
    with pytest.raises(ValueError, match=message):
        Fishplot(aml1_frame(), PARENTS, annotations=annotations)


def test_fishplot_takes_ids_labels_times_colours_and_options():
    w = Fishplot(
        np.array(AML1),
        PARENTS,
        clones=["founder", "a", "b", "c", "d"],
        times=["diagnosis", "relapse"],
        time_values=[0, 12],
        colors=["#cccccc", "#a6cee3", "#b2df8a", "#cab2d6", "#ff99ff"],
        show_tree=False,
        shape="polygon",
        pad_left=0,
        legend_position="bottom",
        legend_title="",
        tree_title="tree",
        time_label="months",
        title="AML1",
    )
    cols = w.data["columns"]
    assert cols["clone"] == ["founder", "a", "b", "c", "d"]
    assert cols["parent"] == ["", "founder", "founder", "b", "c"]
    assert cols["color"][0] == "#cccccc"
    assert w.data["meta"]["times"] == ["diagnosis", "relapse"]
    assert w.data["meta"]["timeValues"] == [0.0, 12.0]
    o = w.options
    assert o["showTree"] is False
    assert o["shape"] == "polygon"
    assert o["padLeft"] == 0.0
    assert o["legendPosition"] == "bottom"
    assert o["legendTitle"] == ""
    assert o["treeTitle"] == "tree"
    assert o["timeLabel"] == "months"
    assert o["title"] == "AML1"
    # Without names, as with a frame indexed by numbers, the clones and the
    # time points are numbered from 1, as in R.
    w = Fishplot(np.array(AML1), PARENTS)
    assert w.data["columns"]["clone"] == ["1", "2", "3", "4", "5"]
    assert w.data["meta"]["times"] == ["1", "2"]
    w = Fishplot(pd.DataFrame(AML1), PARENTS)
    assert w.data["columns"]["clone"] == ["1", "2", "3", "4", "5"]
    assert w.data["meta"]["times"] == ["1", "2"]


def test_a_single_time_point_works():
    f = pd.DataFrame({"diagnosis": [100, 60, 30]}, index=["x", "y", "z"])
    w = Fishplot(f, [None, "x", "y"])
    assert w.data["meta"]["times"] == ["diagnosis"]
    assert decode_buffer(w.buffer, w.schema)["fraction"].tolist() == [100, 60, 30]


def test_fishplot_stops_on_clones_that_do_not_nest():
    f = aml1_frame()
    f.loc["4", "relapse"] = 97
    with pytest.raises(
        ValueError,
        match=r"At time point relapse the children of clone 3 \(4\) add up to "
        r"97%, more than its 96.725%",
    ):
        Fishplot(f, PARENTS)
    f = aml1_frame()
    f.loc["2", "primary"] = 70
    with pytest.raises(
        ValueError,
        match=r"At time point primary the children of clone 1 \(2, 3\) add up "
        r"to 107.319%",
    ):
        Fishplot(f, PARENTS)


@pytest.mark.parametrize(
    ("parents", "message"),
    [
        (
            [0, 0, 1, 3, 4],
            r'one founding clone, with a parent of None, "" or 0; it names 2',
        ),
        ([1, 1, 1, 3, 4], "it names 0"),
        ([None, "1", "1", "3", "9"], r"The parent\(s\) 9 are not among `clones`"),
        (
            [0, 1, 1, 3, 6],
            "A number in `parents` is the row of the parent, from 1 to 5",
        ),
        ([0, 1, 1, 3, 1.5], "got 1.5"),
        ([np.inf, 1, 1, 3, 4], "or 0 or None for the founding clone; got Inf"),
        (
            [None, 0, 1, 3, 4],
            r'one founding clone, with a parent of None, "" or 0; it names 2',
        ),
        ([0, 1, 1, 5, 4], r"Clone\(s\) 4, 5 do not descend from the founding clone"),
        ([0, 1, 3, 3, 4], "Clone 3 is its own parent"),
        ([0, 1, 1, 3], r"`parents` has 4 entries; it has to have one per clone \(5\)"),
    ],
)
def test_fishplot_stops_on_a_tree_it_cannot_draw(parents, message):
    with pytest.raises(ValueError, match=message):
        Fishplot(aml1_frame(), parents)


def test_fishplot_stops_on_input_it_cannot_read():
    f = aml1_frame()
    with pytest.raises(ValueError, match="`fractions` has to be a numeric matrix"):
        Fishplot("a", [0])
    with pytest.raises(ValueError, match="`fractions` has to be a numeric matrix"):
        Fishplot([1, 2], [0, 1])
    with pytest.raises(ValueError, match="`fractions` has to be numeric"):
        Fishplot(pd.DataFrame({"a": ["x"]}), [0])
    with pytest.raises(ValueError, match="at least one clone and one time point"):
        Fishplot(np.zeros((0, 2)), [])
    g = f.copy()
    g.iloc[1, 0] = np.nan
    with pytest.raises(ValueError, match=r"1 value\(s\) are missing or outside"):
        Fishplot(g, PARENTS)
    g = f.copy()
    g.iloc[0, 0] = 101
    with pytest.raises(ValueError, match="from 0 to 100"):
        Fishplot(g, PARENTS)
    with pytest.raises(ValueError, match="repeated: a"):
        Fishplot(f, PARENTS, clones=["a", "a", "b", "c", "d"])
    with pytest.raises(ValueError, match="`clones` has 4 entries"):
        Fishplot(f, PARENTS, clones=list("abcd"))
    with pytest.raises(ValueError, match="missing or empty id"):
        Fishplot(f, PARENTS, clones=["a", None, "b", "c", "d"])
    with pytest.raises(ValueError, match="`times` has 1 entries"):
        Fishplot(f, PARENTS, times=["one"])
    with pytest.raises(ValueError, match="`time_values` has to hold 2 finite numbers"):
        Fishplot(f, PARENTS, time_values=[3, 1])
    with pytest.raises(ValueError, match="`time_values` has to hold 2 finite numbers"):
        Fishplot(f, PARENTS, time_values=[1])
    with pytest.raises(ValueError, match="`colors` has 1 entries"):
        Fishplot(f, PARENTS, colors=["red"])
    with pytest.raises(
        ValueError, match="`pad_left` has to be a single number of 0 or more"
    ):
        Fishplot(f, PARENTS, pad_left=-1)
    with pytest.raises(ValueError, match="`show_tree` .* single true or false value"):
        Fishplot(f, PARENTS, show_tree=None)
    with pytest.raises(ValueError, match="`legend_title` has to be a single string"):
        Fishplot(f, PARENTS, legend_title=None)
    with pytest.raises(ValueError, match="`time_label` has to be a single string"):
        Fishplot(f, PARENTS, time_label=1)
    with pytest.raises(ValueError, match="`shape` .* one of"):
        Fishplot(f, PARENTS, shape="curve")
    with pytest.raises(ValueError, match="`legend_position` .* one of"):
        Fishplot(f, PARENTS, legend_position="left")


def test_sixty_clones_at_forty_time_points():
    rng = np.random.default_rng(1)
    n, nt = 60, 40
    m = np.zeros((n, nt))
    m[0] = 100
    m[1:] = rng.uniform(0, 1.6, size=(n - 1, nt)).round(3)
    w = Fishplot(m, [0] + [1] * (n - 1))
    fraction = decode_buffer(w.buffer, w.schema)["fraction"]
    assert fraction.size == n * nt
    assert np.array_equal(fraction, m.reshape(-1))
