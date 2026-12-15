import numpy as np
import pytest

from plotomics import Lollipop


def make_data():
    return {
        "position": [175, 248, 273, 282],
        "count": [21, 15, 13, 4],
        "class": ["Missense", "Missense", "Missense", "Truncating"],
        "label": ["R175H", "R248Q", "R273H", "R282W"],
    }


def test_lollipop_packs_position_and_count():
    w = Lollipop(make_data(), length=393)
    specs = {c["name"]: c for c in w.schema["columns"]}
    assert specs["position"]["dtype"] == "float32"
    assert specs["count"]["dtype"] == "float32"
    packed = np.frombuffer(w.buffer, dtype=np.float32)
    assert packed[:4].tolist() == [175.0, 248.0, 273.0, 282.0]
    assert w.data["meta"]["length"] == 393.0


def test_lollipop_carries_identifiers_and_columns():
    w = Lollipop(make_data(), length=393, gene="TP53", uniprot="P04637")
    assert w.data["meta"]["gene"] == "TP53"
    assert w.data["meta"]["uniprot"] == "P04637"
    assert w.data["columns"]["label"][0] == "R175H"
    assert w.data["columns"]["class"][-1] == "Truncating"


def test_lollipop_resolves_labelled_stems_server_side():
    w = Lollipop(make_data(), length=393, label_top_n=2)
    # The two most recurrent variants are at indices 0 (21) and 1 (15).
    # Resolving this here, not in the renderer, is what keeps a redraw,
    # an export and any static counterpart labelling the same stems.
    assert w.data["meta"]["labelIndex"] == [0, 1]


def test_lollipop_label_index_is_sorted_not_rank_ordered():
    d = dict(make_data())
    d["count"] = [4, 21, 13, 15]  # index 1 is the most recurrent
    w = Lollipop(d, length=393, label_top_n=2)
    # Indices come back ascending so the renderer can walk stems in order.
    assert w.data["meta"]["labelIndex"] == [1, 3]


def test_lollipop_omits_label_index_without_labels():
    d = make_data()
    del d["label"]
    w = Lollipop(d, length=393)
    assert "labelIndex" not in w.data["meta"]
    assert "label" not in w.data["columns"]


def test_lollipop_classes_default_to_most_frequent_first():
    w = Lollipop(make_data(), length=393)
    assert w.data["meta"]["classes"][0] == "Missense"


def test_lollipop_domains_and_ptms():
    w = Lollipop(
        make_data(), length=393,
        domains=[{"name": "P53 DNA-binding", "start": 100, "end": 288}],
        ptms=[{"position": 15, "type": "phosphorylation"}],
        domain_colors=["#abc"],
    )
    meta = w.data["meta"]
    assert meta["domains"] == [
        {"name": "P53 DNA-binding", "start": 100.0, "end": 288.0}
    ]
    assert meta["ptms"] == [{"position": 15.0, "type": "phosphorylation"}]
    assert meta["domainColors"] == ["#abc"]


def test_lollipop_domain_colors_sent_only_when_given():
    # Without domain_colors the browser fills the domains from its own muted
    # palette, as it does for R.
    w = Lollipop(
        make_data(), length=393,
        domains=[{"name": "P53 DNA-binding", "start": 100, "end": 288}],
    )
    assert "domainColors" not in w.data["meta"]


def test_lollipop_options_passthrough():
    w = Lollipop(make_data(), length=393, show_ptms=False, show_domains=False,
                 show_legend=False, theme={"background": "#000"})
    assert w.options["showPtms"] is False
    assert w.options["showDomains"] is False
    assert w.options["showLegend"] is False
    assert w.options["theme"] == {"background": "#000"}


def test_lollipop_validates_its_input():
    d = make_data()

    with pytest.raises(ValueError, match="`position` and `count`"):
        Lollipop({"position": [1]}, length=393)
    with pytest.raises(ValueError, match="positive protein length"):
        Lollipop(d, length=0)
    with pytest.raises(ValueError, match="positive protein length"):
        Lollipop(d, length=True)
    with pytest.raises(ValueError, match="positive protein length"):
        Lollipop(d, length=float("nan"))
    with pytest.raises(ValueError, match="at least one row"):
        Lollipop({"position": [], "count": []}, length=393)
    # A position past the C-terminus means the protein or the variants are
    # from a different isoform.
    with pytest.raises(ValueError, match=r"within 1\.\.length"):
        Lollipop(d, length=200)
    with pytest.raises(ValueError, match="not present in `classes`"):
        Lollipop(d, length=393, classes=["Missense"])
    with pytest.raises(ValueError, match="one entry per class"):
        Lollipop(d, length=393, classes=["Missense", "Truncating"],
                 class_colors=["#f00"])


def test_lollipop_forwards_head_size_label_and_colour_options():
    d = Lollipop(make_data(), length=393)
    assert d.options["minHeadRadius"] == 3
    assert d.options["maxHeadRadius"] == 11
    assert d.options["yLabel"] == "samples"
    assert d.options["backboneColor"] == "#E6DCC8"
    assert d.options["stemColor"] == "#93a1b8"

    w = Lollipop(make_data(), length=393, min_head_radius=1, max_head_radius=30,
                 y_label="patients", backbone_color="#111111",
                 stem_color="#222222")
    assert w.options["minHeadRadius"] == 1
    assert w.options["maxHeadRadius"] == 30
    assert w.options["yLabel"] == "patients"
    assert w.options["backboneColor"] == "#111111"
    assert w.options["stemColor"] == "#222222"


def test_lollipop_sends_the_label_layout_and_the_count_scale():
    d = Lollipop(make_data(), length=393)
    assert d.options["labelLayout"] == "above"
    assert d.options["yScale"] == "linear"
    w = Lollipop(make_data(), length=393, label_layout="beside", y_scale="log")
    assert w.options["labelLayout"] == "beside"
    assert w.options["yScale"] == "log"
    assert Lollipop(make_data(), length=393, y_scale="sqrt").options["yScale"] == "sqrt"


@pytest.mark.parametrize(
    ("kwargs", "message"),
    [
        ({"label_layout": "left"}, '`label_layout` has to be one of "above", "beside".'),
        ({"label_layout": None}, '`label_layout` has to be one of "above", "beside".'),
        ({"y_scale": "log2"}, '`y_scale` has to be one of "linear", "sqrt", "log".'),
        ({"y_scale": ["log"]}, '`y_scale` has to be one of "linear", "sqrt", "log".'),
    ],
)
def test_lollipop_says_what_label_layout_and_count_scale_to_pass(kwargs, message):
    with pytest.raises(ValueError) as err:
        Lollipop(make_data(), length=393, **kwargs)
    assert str(err.value) == message


def test_lollipop_takes_a_numpy_length():
    # A pandas lookup returns np.int64, which is not a Python int.
    w = Lollipop(make_data(), length=np.int64(393))
    assert w.data["meta"]["length"] == 393.0


def test_lollipop_rejects_a_negative_count():
    d = make_data()
    d["count"] = [21, -1, 13, 4]
    with pytest.raises(ValueError, match="zero or more"):
        Lollipop(d, length=393)


def test_lollipop_orders_tied_classes_by_name_as_r_does():
    d = {"position": [1, 2], "count": [1, 1], "class": ["Nonsense", "Missense"]}
    w = Lollipop(d, length=10)
    assert w.data["meta"]["classes"] == ["Missense", "Nonsense"]


def test_lollipop_sends_a_missing_label_as_null():
    d = make_data()
    d["label"] = ["R175H", float("nan"), None, "R282W"]
    w = Lollipop(d, length=393)
    assert w.data["columns"]["label"] == ["R175H", None, None, "R282W"]


def test_lollipop_stops_on_a_missing_class_as_r_does():
    # R: class(es) not present in `classes`: NA
    d = make_data()
    d["class"] = ["Missense", None, "Missense", "Truncating"]
    with pytest.raises(ValueError, match="not present in `classes`: NA"):
        Lollipop(d, length=393)


def test_lollipop_sends_an_empty_label_index_for_label_top_n_0():
    # Without a list the browser labels the top 12 itself.
    w = Lollipop(make_data(), length=393, label_top_n=0)
    assert w.data["meta"]["labelIndex"] == []


def test_lollipop_orders_equal_class_counts_by_code_point_as_r():
    # The same classes in R give ["B", "a", "b"], whatever the locale.
    d = {"position": [1, 2, 3], "count": [1, 1, 1], "class": ["b", "B", "a"]}
    assert Lollipop(d, length=10).data["meta"]["classes"] == ["B", "a", "b"]


def test_lollipop_labels_every_variant_for_label_top_n_inf():
    import math

    # R: label_top_n = Inf labels all.
    w = Lollipop(make_data(), length=393, label_top_n=math.inf)
    assert w.data["meta"]["labelIndex"] == [0, 1, 2, 3]


def test_lollipop_keeps_a_missing_class_given_in_classes_as_r_does():
    import pandas as pd

    # R: lollipop(data.frame(position = c(10, 20), count = c(3, 2),
    # class = c("Missense", NA)), length = 100, classes = c("Missense", NA))
    # sends class ["Missense", null] and classes ["Missense", null].
    d = pd.DataFrame({"position": [10, 20], "count": [3, 2],
                      "class": ["Missense", None]})
    w = Lollipop(d, length=100, classes=["Missense", None])
    assert w.data["columns"]["class"] == ["Missense", None]
    assert w.data["meta"]["classes"] == ["Missense", None]


def test_lollipop_labels_none_for_label_top_n_minus_inf():
    import math

    # R gives an empty list, as for 0.
    w = Lollipop(make_data(), length=393, label_top_n=-math.inf)
    assert w.data["meta"]["labelIndex"] == []


def test_lollipop_sends_a_missing_domain_name_as_null():
    # R sends NA as null, and the browser draws no name for it. The text
    # "None", from str(None), would be drawn as a name.
    for missing in (None, float("nan")):
        w = Lollipop(
            make_data(), length=393,
            domains=[
                {"name": missing, "start": 10, "end": 90},
                {"name": "Kinase", "start": 100, "end": 200},
            ],
        )
        assert w.data["meta"]["domains"] == [
            {"name": None, "start": 10.0, "end": 90.0},
            {"name": "Kinase", "start": 100.0, "end": 200.0},
        ]


def test_lollipop_takes_domains_and_ptms_as_a_pandas_frame():
    pd = pytest.importorskip("pandas")
    # R takes data frames here, and a DataFrame works the same.
    domains = pd.DataFrame({
        "name": ["P53 DNA-binding", None],
        "start": [100, 300],
        "end": [288, 350],
    })
    ptms = pd.DataFrame({"position": [15, 382], "type": ["Phospho", "Acetyl"]})
    w = Lollipop(make_data(), length=393, domains=domains, ptms=ptms)
    meta = w.data["meta"]
    assert meta["domains"] == [
        {"name": "P53 DNA-binding", "start": 100.0, "end": 288.0},
        {"name": None, "start": 300.0, "end": 350.0},
    ]
    assert meta["ptms"] == [
        {"position": 15.0, "type": "Phospho"},
        {"position": 382.0, "type": "Acetyl"},
    ]
    # An empty frame draws no domains, as an empty list does.
    empty = pd.DataFrame({"name": [], "start": [], "end": []})
    assert "domains" not in Lollipop(make_data(), length=393, domains=empty).data["meta"]


def test_lollipop_takes_domains_as_a_polars_frame():
    pl = pytest.importorskip("polars")
    domains = pl.DataFrame({
        "name": ["P53 DNA-binding", None],
        "start": [100, 300],
        "end": [288, 350],
    })
    w = Lollipop(make_data(), length=393, domains=domains)
    assert w.data["meta"]["domains"] == [
        {"name": "P53 DNA-binding", "start": 100.0, "end": 288.0},
        {"name": None, "start": 300.0, "end": 350.0},
    ]


def test_lollipop_names_the_columns_domains_and_ptms_need():
    pd = pytest.importorskip("pandas")
    # The messages R gives.
    need = "`domains` has to have the columns `name`, `start` and `end`"
    with pytest.raises(ValueError, match=need):
        Lollipop(make_data(), length=393,
                 domains=pd.DataFrame({"name": ["a"], "start": [1]}))
    with pytest.raises(ValueError, match=need):
        Lollipop(make_data(), length=393, domains=[{"name": "a", "start": 1}])
    with pytest.raises(ValueError, match="`ptms` has to have the columns `position` and `type`"):
        Lollipop(make_data(), length=393, ptms=pd.DataFrame({"position": [5]}))


def test_lollipop_says_how_to_pass_a_single_domain():
    # A single dict stops with this message, not "'int' object is not
    # iterable".
    need = "list of dicts or a data frame"
    with pytest.raises(ValueError, match=need):
        Lollipop(make_data(), length=393,
                 domains={"name": "Kinase", "start": 10, "end": 90})
    with pytest.raises(ValueError, match=need):
        Lollipop(make_data(), length=393, ptms={"position": 15, "type": "P"})
    # A dict of columns is a table, and is read as one.
    w = Lollipop(make_data(), length=393,
                 domains={"name": ["Kinase"], "start": [10], "end": [90]})
    assert w.data["meta"]["domains"] == [
        {"name": "Kinase", "start": 10.0, "end": 90.0}
    ]


def test_lollipop_labels_a_variant_with_no_position_last():
    data = {"position": [np.nan, 50, 120], "count": [9, 4, 3], "label": ["p.?", "A50B", "C120D"]}
    with pytest.warns(UserWarning):
        w = Lollipop(data, length=200, label_top_n=2)
    # The variant with no position is not drawn, so its 9 takes no label.
    assert w.data["meta"]["labelIndex"] == [1, 2]


def test_lollipop_matches_class_colours_by_name():
    data = {"position": [5, 9], "count": [2, 3], "class": ["a", "b"]}
    w = Lollipop(data, length=20, class_colors={"b": "#000000", "a": "#00ff00"})
    assert w.data["meta"]["classes"] == ["a", "b"]
    # The colours go to the classes they name; the keys are not colours.
    assert w.data["meta"]["classColors"] == ["#00ff00", "#000000"]
    pd = pytest.importorskip("pandas")
    w = Lollipop(
        data, length=20, class_colors=pd.Series({"b": "#000000", "a": "#00ff00"})
    )
    assert w.data["meta"]["classColors"] == ["#00ff00", "#000000"]
    with pytest.raises(ValueError, match=r"`class_colors` has no colour for class\(es\): b"):
        Lollipop(data, length=20, class_colors={"a": "#00ff00", "c": "#000000"})
    w = Lollipop(data, length=20, class_colors=["#111111", "#222222"])
    assert w.data["meta"]["classColors"] == ["#111111", "#222222"]


def test_legend_position_goes_to_the_browser():
    assert Lollipop(make_data(), length=393).options["legendPosition"] == "bottom"
    for p in ("top", "right", "none"):
        w = Lollipop(make_data(), length=393, legend_position=p)
        assert w.options["legendPosition"] == p
    for bad in ("left", ["top"], None, 1):
        with pytest.raises(ValueError, match="`legend_position` has to be one of"):
            Lollipop(make_data(), length=393, legend_position=bad)


def test_lollipop_sends_the_classes_of_the_data_and_leaves_the_colours_out():
    w = Lollipop(
        {
            "position": [882, 300, 500, 635, 700],
            "count": [18, 1, 1, 3, 1],
            "class": [
                "Missense_Mutation",
                "Frame_Shift_Del",
                "Frame_Shift_Del",
                "Missense_Mutation",
                "Missense_Mutation",
            ],
        },
        length=912,
    )
    # The browser colours them as the oncoplot does: fixed colours for the
    # common classes of a MAF file.
    assert w.data["meta"]["classes"] == ["Missense_Mutation", "Frame_Shift_Del"]
    assert "classColors" not in w.data["meta"]
