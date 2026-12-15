"""stack_plots(): plots lined up on a shared axis, as one widget."""

from __future__ import annotations

import numpy as np
import pytest
from ipywidgets.widgets.widget import _remove_buffers

from plotomics import (
    Clustermap,
    Heatmap,
    HiC,
    Lollipop,
    Stack,
    Track,
    Volcano,
    stack_plots,
)

M = np.arange(12, dtype=float).reshape(3, 4)


def test_stack_plots_holds_each_plot_as_its_widget_sends_it():
    track = Track(M.sum(axis=0))
    heatmap = Heatmap(M)
    s = stack_plots(track, heatmap, sizes=[1, 3], gap=4)
    assert isinstance(s, Stack)
    first, second = s.data["meta"]["plots"]
    assert first["name"] == "track"
    assert first["buffer"] == track.buffer
    assert first["schema"] == track.schema
    assert first["options"] == track.options
    assert second["name"] == "heatmap"
    assert second["data"] == heatmap.data
    assert s.options["direction"] == "vertical"
    assert s.options["sizes"] == [1.0, 3.0]
    assert s.options["gap"] == 4.0
    assert s.options["legendPosition"] == "right"


def test_the_packed_columns_of_each_plot_go_as_binary_buffers():
    s = stack_plots(Track([1.0, 2.0]), stack_plots(Heatmap(M), direction="horizontal"))
    state = s.get_state()
    _, paths, buffers = _remove_buffers(state)
    assert ["data", "meta", "plots", 0, "buffer"] in paths
    # A stack in a stack keeps the buffers of its own plots.
    assert ["data", "meta", "plots", 1, "data", "meta", "plots", 0, "buffer"] in paths
    for path, b in zip(paths, buffers):
        if path[0] == "data":
            assert len(b) > 0, path


def test_stack_plots_takes_every_plot_it_can_line_up():
    n = 4
    hic = HiC(np.eye(n) + 1.0)
    lollipop = Lollipop({"position": [10], "count": [2]}, length=100)
    s = stack_plots(
        [Track([1, 2, 3, 4]), Clustermap(M), Heatmap(M), hic, lollipop]
    )
    names = [p["name"] for p in s.data["meta"]["plots"]]
    assert names == ["track", "clustermap", "heatmap", "hic", "lollipop"]


def test_stack_plots_takes_its_height_and_sizes_from_the_plots():
    s = stack_plots(Track([1, 2]), Heatmap(M))
    assert s._height == 240 + 480 + 8
    assert s.options["sizes"] == [240.0, 480.0]
    s = stack_plots(Heatmap(M), Track([1, 2]), direction="horizontal")
    assert s._height == 480
    assert "sizes" not in s.options
    s = stack_plots(Track([1, 2], height=100), height=300, title="Counts")
    assert s._height == 300
    assert s.options["title"] == "Counts"


@pytest.mark.parametrize(
    ("plots", "kwargs", "message"),
    [
        ((), {}, "has to be given one or more plots"),
        ((Track([1.0]), "x"), {}, "plot 2 is a str"),
        (
            (Track([1.0]), Volcano({"x": [1.0], "y": [2.0]})),
            {},
            "plot 2 is a Volcano",
        ),
        ((Track([1.0]), Track([1.0])), {"sizes": [1]}, "`sizes` has to be 2 positive"),
        ((Track([1.0]),), {"sizes": [0]}, "`sizes` has to be 1 positive"),
        ((Track([1.0]),), {"gap": -1}, "`gap` has to be a single number"),
        ((Track([1.0]),), {"gap": True}, "`gap` has to be a single number"),
        ((Track([1.0]),), {"direction": "diagonal"}, "`direction` has to be one of"),
        ((Track([1.0]),), {"legend_position": "left"}, "`legend_position` has to be"),
    ],
)
def test_stack_plots_stops_on_input_it_cannot_stack(plots, kwargs, message):
    with pytest.raises(ValueError, match=message):
        stack_plots(*plots, **kwargs)
