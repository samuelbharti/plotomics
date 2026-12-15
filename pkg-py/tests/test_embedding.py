import numpy as np
import pytest

from plotomics import Embedding


def test_embedding_builds_traits_from_dict():
    data = {
        "x": [-2.0, 0.0, 2.0],
        "y": [3.0, 0.1, 4.0],
        "color": ["A", "B", "A"],
        "label": ["c1", "c2", "c3"],
    }
    w = Embedding(data, point_size=5, color_mode="categorical", show_axes=True)

    assert w.options["pointSize"] == 5
    assert w.options["colorMode"] == "categorical"
    assert w.options["showAxes"] is True
    assert w.options["showLegend"] is True
    # A categorical `color` and a `label` travel as JSON string columns.
    assert w.data["columns"]["color"] == ["A", "B", "A"]
    assert w.data["columns"]["label"] == ["c1", "c2", "c3"]
    # x + y packed as two float32 columns of length 3.
    names = {c["name"] for c in w.schema["columns"]}
    assert names == {"x", "y"}
    assert len(w.buffer) == 3 * 4 * 2


def test_embedding_packs_numeric_color_as_continuous():
    data = {"x": [1.0, 2.0, 3.0], "y": [1.0, 2.0, 3.0], "color": [0.1, 0.5, 0.9]}
    w = Embedding(data)

    # A numeric `color` column is packed into the binary buffer, not JSON columns.
    assert "color" not in w.data["columns"]
    names = {c["name"] for c in w.schema["columns"]}
    assert names == {"x", "y", "color"}
    assert w.options["colorMode"] == "auto"


def test_embedding_requires_x_and_y():
    with pytest.raises(ValueError, match="x` and `y`"):
        Embedding({"x": [1, 2, 3]})


def test_embedding_omits_optional_columns_when_absent():
    w = Embedding({"x": [1, 2], "y": [1, 2]})
    assert "color" not in w.data["columns"]
    assert "label" not in w.data["columns"]
    names = {c["name"] for c in w.schema["columns"]}
    assert names == {"x", "y"}


def test_embedding_mouse_mode_defaults_and_override():
    assert Embedding({"x": [1, 2], "y": [1, 2]}).options["mouseMode"] == "panZoom"
    w = Embedding({"x": [1, 2], "y": [1, 2]}, mouse_mode="lasso")
    assert w.options["mouseMode"] == "lasso"


def test_embedding_rejects_invalid_mouse_mode():
    with pytest.raises(ValueError, match="mouse_mode"):
        Embedding({"x": [1, 2], "y": [1, 2]}, mouse_mode="spin")


def test_embedding_theme_in_options():
    w = Embedding({"x": [1, 2], "y": [1, 2]}, theme={"background": "#111"})
    assert w.options["theme"] == {"background": "#111"}


def test_embedding_rejects_empty_data():
    with pytest.raises(ValueError, match="at least one row"):
        Embedding({"x": [], "y": []})


def test_embedding_selection_trait_and_export():
    w = Embedding({"x": [1, 2], "y": [1, 2]}, mouse_mode="lasso")
    # JS -> Python selection channel (front-end writes it on lasso select).
    assert "selected" in w.traits()
    assert w.selected == []
    # Front-end-triggered figure download.
    assert callable(w.export)


def test_embedding_accepts_pandas_nullable_dtypes():
    pd = pytest.importorskip("pandas")
    # Nullable extension dtypes (Int64/Float64) surface as object under
    # np.asarray; a clean column (no missing values) still builds, and is not
    # rejected as non-numeric.
    df = pd.DataFrame({"x": [1, 2, 3], "y": [4.0, 5.0, 6.0]}).convert_dtypes()
    assert str(df["x"].dtype) == "Int64"
    w = Embedding(df)
    names = {c["name"] for c in w.schema["columns"]}
    assert names == {"x", "y"}
    assert len(w.buffer) == 3 * 4 * 2


def test_embedding_export_rejects_bad_format():
    w = Embedding({"x": [1, 2], "y": [1, 2]})
    with pytest.raises(ValueError, match="`fmt` has to be"):
        w.export("jpg")


def test_embedding_export_sends_message():
    from unittest.mock import patch

    w = Embedding({"x": [1, 2], "y": [1, 2]})
    with patch.object(w, "send") as send:
        w.export("svg")
    send.assert_called_once_with({"plotomics": "export", "format": "svg"})


def test_embedding_carries_the_aspect_option():
    d = {"x": [1.0, 2.0, 3.0], "y": [1.0, 2.0, 3.0]}
    # Default suits a UMAP; "equal" is for axes that share units, like PCA.
    assert Embedding(d).options["aspect"] == "fill"
    assert Embedding(d, aspect="equal").options["aspect"] == "equal"


def test_embedding_carries_the_point_scale_mode():
    d = {"x": [1.0, 2.0, 3.0], "y": [1.0, 2.0, 3.0]}
    # Under the zoom-scaled default, point_size floors at one pixel on a
    # widely-scaled plot; "constant" is what makes it literal.
    assert Embedding(d).options["pointScaleMode"] == "asinh"
    assert Embedding(d, point_scale_mode="constant").options["pointScaleMode"] == "constant"


def test_embedding_carries_the_fit_padding():
    d = {"x": [1.0, 2.0, 3.0], "y": [1.0, 2.0, 3.0]}
    assert Embedding(d).options["padding"] == 0.04
    assert Embedding(d, padding=0.25).options["padding"] == 0.25
    # Zero is meaningful (fit tight to the data), so it survives, and is not
    # dropped as a falsy value.
    assert Embedding(d, padding=0).options["padding"] == 0


def test_embedding_sends_a_missing_category_as_null():
    d = {"x": [0, 1, 2], "y": [0, 1, 2], "color": [float("nan"), "B", "T"]}
    w = Embedding(d)
    assert w.data["columns"]["color"] == [None, "B", "T"]


def test_embedding_keeps_a_numeric_colour_with_none_numeric():
    d = {"x": [0, 1, 2], "y": [0, 1, 2], "color": [None, 1.5, 2.5]}
    w = Embedding(d)
    assert "color" not in w.data["columns"]


@pytest.mark.parametrize(
    "kwargs",
    [
        {"colormap": "magma"},
        {"colormap": "RdBu"},
        {"point_scale_mode": "log"},
        {"color_mode": "discrete"},
        {"aspect": "square"},
    ],
)
def test_embedding_rejects_a_choice_the_browser_cannot_draw(kwargs):
    d = {"x": [0.0, 1.0], "y": [0.0, 1.0]}
    with pytest.raises(ValueError, match="has to be one of"):
        Embedding(d, **kwargs)


def test_embedding_sends_a_missing_label_as_null():
    d = {"x": [0.0, 1.0], "y": [0.0, 1.0], "label": ["a", float("nan")]}
    assert Embedding(d).data["columns"]["label"] == ["a", None]


@pytest.mark.parametrize("colormap", ["viridis", "rdbu", "ltc", "ltcdiv"])
def test_embedding_takes_every_ramp_the_browser_draws(colormap):
    d = {"x": [0.0, 1.0], "y": [0.0, 1.0], "color": [0.1, 0.9]}
    assert Embedding(d, colormap=colormap).options["colormap"] == colormap


def test_embedding_sends_the_colour_values_at_full_precision():
    import numpy as np

    data = {"x": [1.0, 2.0], "y": [1.0, 2.0], "color": [248_956_422, 0.1]}
    w = Embedding(data)
    specs = {c["name"]: c for c in w.schema["columns"]}
    assert specs["color"]["dtype"] == "float64"
    values = np.frombuffer(
        w.buffer, dtype=np.float64, count=2, offset=specs["color"]["byteOffset"]
    )
    # float32 held 248,956,416 and 0.10000000149011612.
    assert values.tolist() == [248_956_422.0, 0.1]


def test_embedding_sends_numbers_read_as_categories_as_json():
    data = {"x": [1.0, 2.0, 3.0], "y": [1.0, 2.0, 3.0],
            "color": [0.1, None, 2.0]}
    w = Embedding(data, color_mode="categorical")
    assert w.data["columns"]["color"] == [0.1, None, 2.0]
    assert {c["name"] for c in w.schema["columns"]} == {"x", "y"}


def test_embedding_stops_on_text_coloured_on_a_ramp():
    data = {"x": [1.0, 2.0], "y": [1.0, 2.0], "color": ["a", "b"]}
    with pytest.raises(ValueError, match="`color` has to be numeric"):
        Embedding(data, color_mode="continuous")


def test_embedding_forwards_the_colour_limits_and_the_drawing_order():
    data = {"x": [1.0, 2.0], "y": [1.0, 2.0], "color": [-1.0, 2.0]}
    w = Embedding(data, colormap="rdbu", vmin=-3, vcenter=0.5)
    assert w.options["vmin"] == -3.0
    assert w.options["vcenter"] == 0.5
    assert "vmax" not in w.options
    assert w.options["highOnTop"] is True
    assert Embedding(data, high_on_top=False).options["highOnTop"] is False
    for bad in ("1", float("nan"), float("inf"), [1, 2], True):
        with pytest.raises(ValueError, match="`vmax` has to be a single finite"):
            Embedding(data, vmax=bad)


def test_embedding_legend_position_goes_to_the_browser():
    data = {"x": [1.0, 2.0], "y": [1.0, 2.0], "color": ["a", "b"]}
    assert Embedding(data).options["legendPosition"] == "right"
    for p in ("top", "bottom", "data", "none"):
        assert Embedding(data, legend_position=p).options["legendPosition"] == p
    for bad in ("left", ["top"], None, 1):
        with pytest.raises(ValueError, match="`legend_position` has to be one of"):
            Embedding(data, legend_position=bad)


def test_embedding_sizes_the_points_by_their_number_unless_told():
    d = {"x": [1.0, 2.0, 3.0], "y": [1.0, 2.0, 3.0]}
    # None leaves the size out, so the browser sizes the points by their
    # number: 6 px up to 5,000 points, down to 3 px at 500,000.
    assert "pointSize" not in Embedding(d).options
    assert Embedding(d, point_size=3).options["pointSize"] == 3
    assert Embedding(d, point_size=2.5).options["pointSize"] == 2.5
    assert Embedding(d, point_size=np.float32(4)).options["pointSize"] == 4
    for bad in (0, -1, float("nan"), float("inf"), "3", [3], True):
        with pytest.raises(
            ValueError,
            match=(
                r"`point_size` has to be a single positive number, or None to "
                r"size the points by their number\."
            ),
        ):
            Embedding(d, point_size=bad)
