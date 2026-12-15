"""Linked plots: link_plots() and the link arguments of the plots that link."""

from __future__ import annotations

import pytest

from plotomics import (
    Embedding,
    Heatmap,
    Network,
    Spatial,
    Treemap,
    Volcano,
    link_plots,
)
from plotomics.link import LinkedPlots

CELLS = {
    "x": [0.0, 1.0, 5.0],
    "y": [0.0, 1.0, 0.0],
    "label": ["c1", "c2", "c3"],
    "barcode": ["AAA", "CCC", None],
}


def message(channel: str, stamp: float, group: str, **payload):
    return {"channel": channel, "group": group, "source": "p", "stamp": stamp, **payload}


def test_link_plots_puts_every_plot_in_one_group():
    plots = [
        Embedding(CELLS),
        Spatial(CELLS),
        Volcano(CELLS),
        Heatmap([[1, 2], [3, 4], [5, 6]], row_labels=["c1", "c2", "c3"]),
    ]
    linked = link_plots(*plots)
    assert isinstance(linked, LinkedPlots)
    assert list(linked) == plots
    assert len(linked) == 4 and linked[1] is plots[1]
    for w in plots:
        assert w.options["linkGroup"] == linked.group
        assert w.options["linkChannels"] == ["select", "hover"]
    # Each call makes a group of its own.
    assert link_plots(Embedding(CELLS)).group != linked.group


def test_link_plots_takes_a_list_and_a_group():
    a, b = Embedding(CELLS), Embedding(CELLS)
    linked = link_plots([a, b], group="cells", channels="view")
    assert linked.group == "cells"
    assert a.options["linkChannels"] == ["view"]
    assert b.options["linkGroup"] == "cells"


def test_a_message_goes_to_the_other_plots_once():
    a, b, c = Embedding(CELLS), Spatial(CELLS), Volcano(CELLS)
    linked = link_plots(a, b, c)
    first = message("select", 10.0, linked.group, keys=["c1"])
    a._link_out = first
    assert b._link_in == first
    assert c._link_in == first
    # Nothing goes back to the plot that sent it.
    assert a._link_in is None

    # An older message, or one on a channel the group leaves out, goes no
    # further.
    b._link_out = message("select", 5.0, linked.group, keys=["c2"])
    assert c._link_in == first
    b._link_out = message("view", 20.0, linked.group, view={"x": [0, 1], "y": [0, 1]})
    assert c._link_in == first
    # Nor does one from another group.
    b._link_out = message("select", 30.0, "other", keys=["c3"])
    assert c._link_in == first

    hover = message("hover", 11.0, linked.group, key="c2")
    c._link_out = hover
    assert a._link_in == hover and b._link_in == hover


def test_a_message_skips_widgets_shown_only_in_its_page():
    # The plots of one page have the message from the page already, so a
    # large selection crosses the kernel only to the other frames.
    a, b, c = Embedding(CELLS), Embedding(CELLS), Embedding(CELLS)
    linked = link_plots(a, b, c)
    a._link_pages = ["p1"]
    b._link_pages = ["p1"]
    c._link_pages = ["p1", "p2"]
    first = message("select", 1.0, linked.group, keys=["c1"], page="p1")
    a._link_out = first
    assert b._link_in is None
    assert c._link_in == first
    # A message with no page goes to every other widget.
    second = message("select", 2.0, linked.group, keys=["c2"])
    a._link_out = second
    assert b._link_in == second


def test_unlink_takes_the_plots_out_of_the_group():
    a, b = Embedding(CELLS), Embedding(CELLS)
    linked = link_plots(a, b, channels=["select", "view"])
    linked.unlink()
    assert a.options["linkGroup"] is None
    assert "linkChannels" not in a.options
    a._link_out = message("select", 1.0, linked.group, keys=["c1"])
    assert b._link_in is None


def test_linked_plots_display_together():
    pytest.importorskip("ipywidgets")
    linked = link_plots(Embedding(CELLS), Spatial(CELLS))
    bundle = linked._repr_mimebundle_()
    assert "application/vnd.jupyter.widget-view+json" in bundle
    assert "Embedding, Spatial" in repr(linked)


def test_link_group_and_link_key_reach_the_browser():
    w = Embedding(CELLS, link_group="cells", link_key="barcode")
    assert w.options["linkGroup"] == "cells"
    assert w.options["linkKey"] == "key"
    assert w.data["columns"]["key"] == ["AAA", "CCC", None]

    w = Spatial(CELLS, link_key="label")
    assert w.data["columns"]["key"] == ["c1", "c2", "c3"]
    w = Volcano(CELLS, link_group="genes")
    assert w.options["linkGroup"] == "genes"
    assert "key" not in w.data["columns"]
    assert "linkKey" not in w.options

    w = Heatmap([[1, 2], [3, 4]], link_group="genes", link_key="column")
    assert w.options["linkKey"] == "column"
    assert w.options["linkGroup"] == "genes"


def test_a_plot_without_link_arguments_sends_no_link_options():
    for w in (Embedding(CELLS), Spatial(CELLS), Volcano(CELLS), Heatmap([[1]])):
        assert "linkGroup" not in w.options
        assert "linkKey" not in w.options
        assert w._link_out is None and w._link_in is None


def test_bad_link_arguments_stop_with_a_clear_message():
    tree = Treemap({"id": ["a", "b"], "parent": [None, "a"]})
    with pytest.raises(TypeError, match="argument 2 is a Treemap"):
        link_plots(Embedding(CELLS), tree)
    with pytest.raises(ValueError, match="one or more widgets"):
        link_plots()
    with pytest.raises(ValueError, match="`channels` has to name one or more of"):
        link_plots(Embedding(CELLS), channels=["zoom"])
    with pytest.raises(ValueError, match="`channels` has to name one or more of"):
        link_plots(Embedding(CELLS), channels=[])
    with pytest.raises(ValueError, match="`group` has to be a single string"):
        link_plots(Embedding(CELLS), group="")
    with pytest.raises(ValueError, match="`link_group` has to be a single string"):
        Embedding(CELLS, link_group=1)
    with pytest.raises(ValueError, match="which `data` does not have"):
        Spatial(CELLS, link_key="cell")
    with pytest.raises(ValueError, match="`link_key` has to be the name of a column"):
        Volcano(CELLS, link_key=["label"])
    with pytest.raises(ValueError, match="`link_key` has to be 'row' or 'column'"):
        Heatmap([[1]], link_key="rows")


def test_link_plots_takes_a_network_and_a_volcano():
    genes = {"x": [2.0, -1.5], "y": [8.0, 3.0], "label": ["JUN", "FOS"]}
    net = Network({"id": ["JUN", "FOS"]}, {"source": ["JUN"], "target": ["FOS"]})
    vol = Volcano(genes)
    linked = link_plots(vol, net)
    assert net.options["linkGroup"] == linked.group == vol.options["linkGroup"]
    assert net.options["linkChannels"] == ["select", "hover"]
    # A selection made in the volcano goes to the network through the kernel.
    vol._link_out = message("select", 5.0, linked.group, keys=["JUN"])
    assert net._link_in["keys"] == ["JUN"]
