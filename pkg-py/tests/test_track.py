"""Track: bars, a line or an area of values along an axis of positions."""

from __future__ import annotations

import math
import warnings

import numpy as np
import pandas as pd
import pytest

from plotomics import Track


def decode_buffer(buffer: bytes, schema: dict) -> dict[str, np.ndarray]:
    """The packed columns of a widget, as the browser reads them."""
    return {
        c["name"]: np.frombuffer(
            buffer, dtype=c["dtype"], count=c["length"], offset=c["byteOffset"]
        )
        for c in schema["columns"]
    }


def test_track_sends_the_values_in_order():
    w = Track([1.0, None, 3.0])
    cols = decode_buffer(w.buffer, w.schema)
    assert cols["y"].dtype == np.float64
    assert cols["y"][0] == 1.0 and math.isnan(cols["y"][1]) and cols["y"][2] == 3.0
    assert "x" not in cols
    assert w.options["type"] == "bar"
    assert w.options["orientation"] == "horizontal"
    assert w.options["zoom"] is True
    assert w._height == 240


def test_a_missing_value_is_no_warning():
    with warnings.catch_warnings():
        warnings.simplefilter("error")
        Track([1.0, np.nan, 2.0])


def test_track_sends_positions_exactly():
    # float32 would round these genome coordinates.
    x = np.array([248_956_421, 100_000_001], dtype=np.int64)
    w = Track([5, 2], x=x)
    cols = decode_buffer(w.buffer, w.schema)
    assert cols["x"].tolist() == [248_956_421.0, 100_000_001.0]


def test_track_takes_labels_from_a_series_of_names():
    s = pd.Series([1.0, 2.0], index=["S1", "S2"])
    assert Track(s).data["columns"]["label"] == ["S1", "S2"]
    # An index of row numbers names nothing.
    assert "label" not in Track(pd.Series([1.0, 2.0])).data["columns"]
    assert "label" not in Track(pd.Series([1.0, 2.0], index=[3, 7])).data["columns"]
    assert Track([1, 2], labels=["a", None]).data["columns"]["label"] == ["a", None]


def test_track_sends_groups_and_options():
    group = pd.Categorical(["b", "a"], categories=["b", "a"])
    w = Track(
        [5, 2],
        x=[200, 100],
        type="area",
        group=group,
        orientation="vertical",
        color="#333333",
        x_domain=(0, 300),
        y_domain=[0, 10],
        x_label="position",
        y_label="depth",
        position_axis=False,
        zoom=False,
        legend_position="bottom",
        legend_title="strand",
        title="Coverage",
    )
    o = w.options
    assert w.data["columns"]["group"] == ["b", "a"]
    assert w.data["meta"]["groups"] == ["b", "a"]
    assert o["type"] == "area"
    assert o["orientation"] == "vertical"
    assert o["color"] == "#333333"
    assert o["xDomain"] == [0.0, 300.0]
    assert o["yDomain"] == [0.0, 10.0]
    assert o["xLabel"] == "position" and o["yLabel"] == "depth"
    assert o["positionAxis"] is False and o["zoom"] is False
    assert o["legendPosition"] == "bottom"
    assert o["legendTitle"] == "strand"
    assert o["title"] == "Coverage"
    # Groups that are not a Categorical go in order of first appearance.
    assert "groups" not in Track([1, 2], group=["b", "a"]).data["meta"]


def test_track_leaves_out_the_options_it_is_not_given():
    o = Track([1, 2]).options
    for key in ("color", "xDomain", "yDomain", "positionAxis", "legendTitle"):
        assert key not in o


@pytest.mark.parametrize(
    ("kwargs", "message"),
    [
        ({"values": "abc"}, "`values` has to be numeric"),
        ({"values": ["a", "b"]}, "`values` has to be numeric"),
        ({"values": []}, "`values` has to hold at least one value"),
        ({"x": [1]}, r"`x` has 1 entries; it has to have one per value \(3\)"),
        ({"x": [1, np.nan, 2]}, "`x` has to hold finite numbers"),
        ({"labels": ["a"]}, "`labels` has 1 entries"),
        ({"group": ["a", "b"]}, "`group` has 2 entries"),
        ({"x_domain": (2, 1)}, "`x_domain` has to be two finite numbers"),
        ({"y_domain": 5}, "`y_domain` has to be two finite numbers"),
        ({"color": 1}, "`color` has to be a single string"),
        ({"y_label": ["a"]}, "`y_label` has to be a single string"),
        ({"zoom": None}, "`zoom` has to be a single true or false value"),
        ({"position_axis": "yes"}, "`position_axis` has to be"),
        ({"type": "dots"}, "`type` has to be one of"),
        ({"orientation": "up"}, "`orientation` has to be one of"),
        ({"legend_position": "left"}, "`legend_position` has to be one of"),
    ],
)
def test_track_stops_on_input_it_cannot_draw(kwargs, message):
    args = {"values": [1.0, 2.0, 3.0], **kwargs}
    values = args.pop("values")
    with pytest.raises(ValueError, match=message):
        Track(values, **args)
