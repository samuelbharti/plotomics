import warnings

import numpy as np
import pytest

from plotomics import Network
from plotomics.network import _size_breaks


def test_network_builds_traits_from_dicts():
    nodes = {
        "id": ["a", "b", "c"],
        "x": [0.0, 1.0, 2.0],
        "y": [0.0, 1.0, 0.0],
        "size": [4.0, 8.0, 6.0],
        "group": ["G1", "G1", "G2"],
        "label": ["Alpha", "Beta", "Gamma"],
    }
    edges = {"source": ["a", "b"], "target": ["b", "c"], "weight": [1.5, 2.0]}
    w = Network(
        nodes, edges, layout="precomputed", iterations=100, label_threshold=5
    )

    assert w.data["columns"]["id"] == ["a", "b", "c"]
    assert w.data["columns"]["source"] == ["a", "b"]
    assert w.data["columns"]["target"] == ["b", "c"]
    assert w.data["meta"]["nodeGroup"] == ["G1", "G1", "G2"]
    assert w.data["meta"]["nodeLabels"] == ["Alpha", "Beta", "Gamma"]
    assert w.options["layout"] == "precomputed"
    assert w.options["iterations"] == 100
    assert w.options["labelThreshold"] == 5

    # x, y, size (nodes) + weight (edges) packed as float32 columns.
    names = {c["name"] for c in w.schema["columns"]}
    assert names == {"x", "y", "size", "weight"}
    # 3 node coords/sizes (3 cols x 3) + 2 weights, all float32 (4 bytes).
    assert len(w.buffer) == (3 * 3 + 2) * 4


def test_network_omits_optional_columns():
    nodes = {"id": ["a", "b"]}
    edges = {"source": ["a"], "target": ["b"]}
    w = Network(nodes, edges)

    assert "nodeGroup" not in w.data["meta"]
    assert "nodeLabels" not in w.data["meta"]
    assert w.schema["columns"] == []
    assert w.buffer == b""
    assert w.options["layout"] == "forceatlas2"


def test_network_forwards_palette():
    w = Network(
        {"id": ["a", "b"]},
        {"source": ["a"], "target": ["b"]},
        palette=["#111111", "#222222"],
    )
    assert w.options["palette"] == ["#111111", "#222222"]


def test_network_requires_id():
    with pytest.raises(ValueError, match="`id`"):
        Network({"x": [1, 2]}, {"source": ["a"], "target": ["b"]})


def test_network_requires_source_and_target():
    with pytest.raises(ValueError, match="source` and `target`"):
        Network({"id": ["a", "b"]}, {"source": ["a"]})


def test_network_accepts_numpy_id_arrays():
    nodes = {"id": np.array(["a", "b"]), "size": np.array([3.0, 5.0])}
    edges = {"source": np.array(["a"]), "target": np.array(["b"])}
    w = Network(nodes, edges)
    assert w.data["columns"]["id"] == ["a", "b"]
    assert {c["name"] for c in w.schema["columns"]} == {"size"}


def test_network_rejects_duplicate_node_id():
    with pytest.raises(ValueError, match="`nodes` has duplicate ids"):
        Network({"id": ["a", "a"]}, {"source": ["a"], "target": ["a"]})


def test_network_rejects_dangling_edge():
    with pytest.raises(ValueError, match="not found among node ids"):
        Network({"id": ["a", "b"]}, {"source": ["a"], "target": ["z"]})


def test_network_precomputed_requires_xy():
    with pytest.raises(ValueError, match="precomputed"):
        Network(
            {"id": ["a", "b"]},
            {"source": ["a"], "target": ["b"]},
            layout="precomputed",
        )


def test_network_rejects_empty_nodes():
    with pytest.raises(ValueError, match="at least one row"):
        Network({"id": []}, {"source": [], "target": []})


def test_network_theme_in_options():
    w = Network(
        {"id": ["a", "b"]},
        {"source": ["a"], "target": ["b"]},
        theme={"background": "#222"},
    )
    assert w.options["theme"] == {"background": "#222"}


def test_network_forwards_directed():
    w = Network({"id": ["a", "b"]}, {"source": ["a"], "target": ["b"]})
    assert w.options["directed"] is False
    w2 = Network(
        {"id": ["a", "b"]}, {"source": ["a"], "target": ["b"]}, directed=True
    )
    assert w2.options["directed"] is True


def test_network_per_edge_color_column():
    w = Network(
        {"id": ["a", "b", "c"]},
        {"source": ["a", "b"], "target": ["b", "c"], "color": ["#f00", "#0f0"]},
    )
    assert w.data["columns"]["color"] == ["#f00", "#0f0"]

    w2 = Network({"id": ["a", "b"]}, {"source": ["a"], "target": ["b"]})
    assert "color" not in w2.data["columns"]


def test_network_rejects_mismatched_color_length():
    with pytest.raises(ValueError, match="`color` has to have one entry per edge"):
        Network(
            {"id": ["a", "b", "c"]},
            {"source": ["a", "b"], "target": ["b", "c"], "color": ["#f00"]},
        )


def test_network_selected_trait_accepts_node_id_and_none():
    # The `selected` trait holds a clicked node id (str) or None, not only a
    # list of point indices, so a network node click can fill it.
    w = Network({"id": ["a", "b"]}, {"source": ["a"], "target": ["b"]})
    w.selected = "a"
    assert w.selected == "a"
    w.selected = None
    assert w.selected is None


def test_network_sends_missing_groups_and_labels_as_null():
    nodes = {
        "id": ["a", "b", "c", "d"],
        "group": ["g1", None, float("nan"), "g2"],
        "label": ["A", np.nan, "C", None],
    }
    w = Network(nodes, {"source": ["a"], "target": ["b"]})
    assert w.data["meta"]["nodeGroup"] == ["g1", None, None, "g2"]
    assert w.data["meta"]["nodeLabels"] == ["A", None, "C", None]


def test_network_labels_default_size_nodes_and_draws_a_group_legend():
    nodes = {"id": ["a", "b"], "group": ["G1", "G2"]}
    edges = {"source": ["a"], "target": ["b"]}
    w = Network(nodes, edges)
    # A node of the default size 4 reaches the label threshold.
    assert w.options["labelThreshold"] == 4
    assert w.options["defaultNodeSize"] == 4
    assert w.options["showLegend"] is True
    assert Network(nodes, edges, show_legend=False).options["showLegend"] is False


def test_network_sends_the_categories_of_a_categorical_group_in_order():
    pd = pytest.importorskip("pandas")
    nodes = pd.DataFrame(
        {
            "id": ["a", "b", "c"],
            "group": pd.Categorical(
                ["Low", "High", "Low"], categories=["High", "Mid", "Low"]
            ),
        }
    )
    edges = {"source": ["a"], "target": ["b"]}
    w = Network(nodes, edges)
    # The levels go with the text; from the text alone, the browser would
    # take the groups in the order the nodes have them and leave "Mid" out.
    assert w.data["meta"]["nodeGroup"] == ["Low", "High", "Low"]
    assert w.data["meta"]["nodeGroupLevels"] == ["High", "Mid", "Low"]
    # Text groups state no order.
    nodes["group"] = nodes["group"].astype(str)
    assert "nodeGroupLevels" not in Network(nodes, edges).data["meta"]


def test_network_leaves_the_edge_colour_to_the_theme_by_default():
    nodes = {"id": ["a", "b"]}
    edges = {"source": ["a"], "target": ["b"]}
    # No colour is sent, so the edges take theirs from the theme, and a dark
    # theme does not get light edges.
    assert "defaultEdgeColor" not in Network(nodes, edges).options
    w = Network(nodes, edges, default_edge_color="#d62728")
    assert w.options["defaultEdgeColor"] == "#d62728"


def test_network_sends_a_missing_edge_colour_as_null():
    pd = pytest.importorskip("pandas")
    nodes = {"id": ["a", "b", "c", "d"]}
    edges = pd.DataFrame(
        {
            "source": ["a", "a", "a", "b"],
            "target": ["b", "c", "d", "c"],
            "color": pd.Series(["#d62728", None, pd.NA, "#1f77b4"], dtype="string"),
        }
    )
    # A missing colour goes as null and takes the default colour; as the
    # text "None", "nan" or "<NA>", the browser would draw it black.
    assert Network(nodes, edges).data["columns"]["color"] == [
        "#d62728",
        None,
        None,
        "#1f77b4",
    ]
    edges = {
        "source": ["a", "a"],
        "target": ["b", "c"],
        "color": ["#d62728", float("nan")],
    }
    assert Network(nodes, edges).data["columns"]["color"] == ["#d62728", None]


def test_network_starts_with_no_node_selected():
    w = Network({"id": ["a", "b"]}, {"source": ["a"], "target": ["b"]})
    # A click on the empty canvas sets None too, so no click yet reads None.
    assert w.selected is None


def test_network_writes_whole_number_groups_as_r_does():
    pd = pytest.importorskip("pandas")
    # pandas makes an integer column with a missing value float.
    nodes = pd.DataFrame({"id": ["a", "b", "c"], "group": [1, None, 2],
                          "label": [10, 11, None]})
    w = Network(nodes, {"source": ["a"], "target": ["b"]})
    assert w.data["meta"]["nodeGroup"] == ["1", None, "2"]
    assert w.data["meta"]["nodeLabels"] == ["10", "11", None]
    nodes["group"] = pd.Categorical([1.0, 2.5, 1.0], categories=[2.5, 1.0])
    w = Network(nodes, {"source": ["a"], "target": ["b"]})
    assert w.data["meta"]["nodeGroup"] == ["1", "2.5", "1"]
    assert w.data["meta"]["nodeGroupLevels"] == ["2.5", "1"]


def test_network_sends_legend_position_and_rejects_a_bad_one():
    nodes = {"id": ["a", "b"], "group": ["G1", "G2"]}
    edges = {"source": ["a"], "target": ["b"]}
    assert Network(nodes, edges).options["legendPosition"] == "right"
    for p in ("top", "bottom", "none"):
        w = Network(nodes, edges, legend_position=p)
        assert w.options["legendPosition"] == p
    for bad in ("left", ["top"], None, 1):
        with pytest.raises(ValueError, match="`legend_position` has to be one of"):
            Network(nodes, edges, legend_position=bad)


def test_network_sends_a_value_and_a_colour_per_node():
    nodes = {
        "id": ["a", "b", "c"],
        "value": [1.5, None, -2.0],
        "color": ["#ff0000", None, "steelblue"],
    }
    # A missing value is drawn grey with an NA entry, as documented, so it
    # gives no warning.
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        w = Network(
            nodes,
            {"source": ["a"], "target": ["b"]},
            colormap="rdbu",
            vmax=3,
            legend_title="log2 fold change",
        )
    names = {c["name"] for c in w.schema["columns"]}
    assert names == {"value"}
    values = np.frombuffer(w.buffer, dtype="<f4")
    assert values[0] == 1.5 and np.isnan(values[1]) and values[2] == -2.0
    # A missing colour goes as null; the node takes the colour of its value.
    assert w.data["meta"]["nodeColor"] == ["#ff0000", None, "steelblue"]
    assert w.options["colormap"] == "rdbu"
    assert w.options["vmax"] == 3.0
    assert w.options["vmin"] is None and w.options["vcenter"] is None
    assert w.options["legendTitle"] == "log2 fold change"


def test_network_warns_on_an_infinite_value_only():
    edges = {"source": ["a"], "target": ["b"]}
    nodes = {"id": ["a", "b", "c"], "value": [np.inf, None, -np.inf]}
    with pytest.warns(UserWarning) as caught:
        w = Network(nodes, edges)
    assert [str(c.message) for c in caught] == [
        "`value` has 2 infinite value(s); those nodes are drawn as missing."
    ]
    values = np.frombuffer(w.buffer, dtype="<f4")
    assert np.isposinf(values[0]) and np.isnan(values[1]) and np.isneginf(values[2])


def _packed(w, name):
    """The values of one packed float32 column of a widget."""
    spec = next(c for c in w.schema["columns"] if c["name"] == name)
    return np.frombuffer(
        w.buffer, dtype="<f4", count=spec["length"], offset=spec["byteOffset"]
    )


def test_network_size_by_sizes_nodes_by_area_with_a_key():
    nodes = {"id": ["a", "b", "c", "d"], "partners": [1.0, 37.0, None, 19.0]}
    edges = {"source": ["a"], "target": ["b"]}
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        w = Network(nodes, edges, size_by="partners")
    size = _packed(w, "size")
    np.testing.assert_allclose(size[[0, 1]], [3, 12], rtol=1e-6)
    assert np.isnan(size[2])
    # Half way in value is half way in area.
    assert size[3] ** 2 == pytest.approx((9 + 144) / 2, rel=1e-6)
    key = w.options["sizeKey"]
    assert key["title"] == "partners"
    assert key["values"] == [10, 20, 30]
    expected = np.sqrt(9 + 135 * (np.array([10, 20, 30]) - 1) / 36)
    np.testing.assert_allclose(key["radii"], expected)
    one = Network(
        {"id": ["a", "b"], "k": [4, 4]},
        edges,
        size_by="k",
        size_range=(2, 6),
        size_title="links",
    )
    np.testing.assert_allclose(_packed(one, "size"), [np.sqrt(20)] * 2, rtol=1e-6)
    assert one.options["sizeKey"]["title"] == "links"
    assert one.options["sizeKey"]["values"] == [4]
    # Plain sizes in px send no key.
    plain = Network({"id": ["a", "b"], "size": [4.0, 8.0]}, edges)
    assert "sizeKey" not in plain.options


def test_network_size_key_round_values_match_r_and_javascript():
    assert _size_breaks(1, 37) == [10, 20, 30]
    assert _size_breaks(0, 1) == [0, 0.2, 0.4, 0.6, 0.8, 1]
    assert _size_breaks(3, 1200) == [200, 400, 600, 800, 1000, 1200]
    assert _size_breaks(5, 5) == [5]


def test_network_size_by_checks_its_column_and_the_range():
    nodes = {"id": ["a", "b"], "k": [1.0, np.inf], "size": [3.0, 4.0]}
    edges = {"source": ["a"], "target": ["b"]}
    with pytest.raises(ValueError, match="`size_by` has to name a column"):
        Network(nodes, edges, size_by="deg")
    with pytest.raises(ValueError, match="Give `size_by` or a `size` column"):
        Network(nodes, edges, size_by="k")
    del nodes["size"]
    with pytest.raises(ValueError, match="`size_range` has to be two numbers"):
        Network(nodes, edges, size_by="k", size_range=(0, 4))
    with pytest.raises(ValueError, match="`size_range` has to be two numbers"):
        Network(nodes, edges, size_by="k", size_range="big")
    with pytest.raises(ValueError, match="`size_title` has to be a single string"):
        Network(nodes, edges, size_by="k", size_title=3)
    with pytest.warns(UserWarning) as caught:
        w = Network(nodes, edges, size_by="k")
    assert [str(c.message) for c in caught] == [
        "`k` has 1 infinite value(s); those nodes take `default_node_size`."
    ]
    assert np.isnan(_packed(w, "size")[1])


def test_network_checks_its_colour_options():
    nodes = {"id": ["a", "b"]}
    edges = {"source": ["a"], "target": ["b"]}
    with pytest.raises(ValueError, match="`colormap` has to be one of"):
        Network(nodes, edges, colormap="magma")
    with pytest.raises(ValueError, match="`vmin` has to be a single finite"):
        Network(nodes, edges, vmin=float("nan"))
    with pytest.raises(ValueError, match="`legend_title` has to be a single string"):
        Network(nodes, edges, legend_title=3)
    with pytest.raises(ValueError, match="`value` has 1 entries; expected 2"):
        Network({"id": ["a", "b"], "value": [1.0]}, edges)


def test_network_select_labels_names_node_ids():
    nodes = {"id": ["JUN", "FOS", "MYC"]}
    edges = {"source": ["JUN"], "target": ["FOS"]}
    w = Network(nodes, edges, select_labels=["JUN", "MYC", "JUN", None])
    assert w.options["selectLabels"] == ["JUN", "MYC"]
    w = Network(nodes, edges, select_labels="FOS")
    assert w.options["selectLabels"] == ["FOS"]
    with pytest.warns(UserWarning, match="names 1 node\\(s\\) not in the `id`"):
        w = Network(nodes, edges, select_labels=["JUN", "TP53"])
    assert w.options["selectLabels"] == ["JUN"]
    with pytest.raises(ValueError, match="list of node ids"):
        Network(nodes, edges, select_labels=[1, 2])
    assert "selectLabels" not in Network(nodes, edges).options


def test_network_link_arguments():
    nodes = {"id": ["n1", "n2"], "gene": ["JUN", "FOS"]}
    edges = {"source": ["n1"], "target": ["n2"]}
    w = Network(nodes, edges, link_group="genes", link_key="gene")
    assert w.options["linkGroup"] == "genes"
    assert w.options["linkKey"] == "key"
    assert w.data["columns"]["key"] == ["JUN", "FOS"]
    w = Network(nodes, edges)
    assert "linkGroup" not in w.options and "linkKey" not in w.options
    with pytest.raises(ValueError, match="which `data` does not have"):
        Network(nodes, edges, link_key="symbol")
