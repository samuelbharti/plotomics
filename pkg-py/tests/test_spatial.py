import numpy as np
import pytest

from plotomics import Spatial

IMG = {"image": "tissue.png", "img_width": 600, "img_height": 600}


def make_data():
    return {"x": [100, 150, 200], "y": [120, 160, 90]}


def test_spatial_packs_coordinates_and_image_meta():
    w = Spatial(make_data(), spot_diameter=8, **IMG)
    specs = {c["name"]: c for c in w.schema["columns"]}
    assert specs["x"]["dtype"] == "float32"
    assert specs["y"]["dtype"] == "float32"

    meta = w.data["meta"]
    assert meta["image"] == "tissue.png"
    assert meta["imgWidth"] == 600.0
    assert meta["imgHeight"] == 600.0
    assert meta["spotDiameter"] == 8.0


def test_spatial_categorical_color_travels_as_json():
    d = {**make_data(), "color": ["Cluster 1", "Cluster 2", "Cluster 1"]}
    w = Spatial(d, **IMG)
    # Strings cannot ride the binary transport, so they stay JSON columns.
    assert w.data["columns"]["color"] == ["Cluster 1", "Cluster 2", "Cluster 1"]
    assert {c["name"] for c in w.schema["columns"]} == {"x", "y"}


def test_spatial_numeric_color_rides_the_binary_transport():
    d = {**make_data(), "color": [0.5, 1.5, 2.5]}
    w = Spatial(d, **IMG)
    # A gene's expression is numeric and belongs in the buffer, which is what
    # lets one view toggle between cluster and expression colouring.
    assert "color" not in w.data["columns"]
    specs = {c["name"]: c for c in w.schema["columns"]}
    assert specs["color"]["dtype"] == "float64"
    offset = specs["color"]["byteOffset"]
    packed = np.frombuffer(w.buffer, dtype=np.float64, count=3, offset=offset)
    assert packed.tolist() == [0.5, 1.5, 2.5]


def test_spatial_levels_and_colors():
    d = {**make_data(), "color": ["A", "B", "A"]}
    w = Spatial(d, levels=["B", "A"], colors=["#f00", "#00f"], **IMG)
    assert w.data["meta"]["levels"] == ["B", "A"]
    assert w.data["meta"]["colors"] == ["#f00", "#00f"]


def test_spatial_label_column():
    d = {**make_data(), "label": ["s1", "s2", "s3"]}
    w = Spatial(d, **IMG)
    assert w.data["columns"]["label"] == ["s1", "s2", "s3"]


def test_spatial_options_passthrough():
    w = Spatial(make_data(), color_mode="continuous", colormap="ltc",
                spot_scale=1.5, spot_opacity=0.5, image_opacity=0.3,
                show_image=False, show_legend=False,
                theme={"background": "#000"}, **IMG)
    assert w.options["colorMode"] == "continuous"
    assert w.options["colormap"] == "ltc"
    assert w.options["spotScale"] == 1.5
    assert w.options["spotOpacity"] == 0.5
    assert w.options["imageOpacity"] == 0.3
    assert w.options["showImage"] is False
    assert w.options["showLegend"] is False
    assert w.options["theme"] == {"background": "#000"}


def test_spatial_defaults():
    w = Spatial(make_data(), **IMG)
    assert w.options["colorMode"] == "auto"
    assert w.options["colormap"] == "viridis"
    assert w.options["spotScale"] == 1.0
    assert w.options["showImage"] is True
    assert "levels" not in w.data["meta"]


def test_spatial_validates_its_input():
    d = make_data()

    with pytest.raises(ValueError, match="the columns `x` and `y`"):
        Spatial({"x": [1, 2]}, **IMG)
    with pytest.raises(ValueError, match="at least one row"):
        Spatial({"x": [], "y": []}, **IMG)
    with pytest.raises(ValueError, match="`image` has to be a URL"):
        Spatial(d, image="", img_width=600, img_height=600)
    with pytest.raises(ValueError, match="have to be positive"):
        Spatial(d, image="t.png", img_width=0, img_height=600)
    with pytest.raises(ValueError, match="'auto', 'categorical' or 'continuous'"):
        Spatial(d, color_mode="rainbow", **IMG)
    with pytest.raises(ValueError, match="one entry per level"):
        Spatial(d, levels=["A", "B"], colors=["#f00"], **IMG)
    with pytest.raises(ValueError, match="same length"):
        Spatial({"x": [1, 2, 3], "y": [1, 2]}, **IMG)


def test_spatial_sends_missing_colours_as_null_and_reads_categorical_levels():
    pd = pytest.importorskip("pandas")
    d = {"x": [1, 2, 3], "y": [1, 2, 3],
         "color": pd.Categorical(["b", None, "a"], categories=["b", "a"])}
    w = Spatial(d, image="img.png", img_width=10, img_height=10)
    assert w.data["columns"]["color"] == ["b", None, "a"]
    assert w.data["meta"]["levels"] == ["b", "a"]


def test_spatial_keeps_a_numeric_colour_with_a_missing_value_numeric():
    d = {"x": [1, 2, 3], "y": [1, 2, 3], "color": [None, 2.0, 3.0]}
    w = Spatial(d, image="img.png", img_width=10, img_height=10)
    assert "color" not in w.data["columns"]


def test_spatial_rejects_too_few_colours_for_the_levels():
    d = {"x": [1, 2, 3], "y": [1, 2, 3], "color": ["a", "b", "c"]}
    with pytest.raises(ValueError, match="one entry per level"):
        Spatial(d, image="img.png", img_width=10, img_height=10,
                colors=["#ff0000"])


def test_spatial_checks_colours_against_categorical_levels():
    pd = pytest.importorskip("pandas")
    d = {"x": [1, 2, 3], "y": [1, 2, 3],
         "color": pd.Categorical(["a", "b", "a"])}
    w = Spatial(d, image="img.png", img_width=10, img_height=10,
                colors=["#ff0000", "#00ff00", "#0000ff"])
    assert w.data["meta"]["levels"] == ["a", "b"]
    with pytest.raises(ValueError, match="one entry per level"):
        Spatial(d, image="img.png", img_width=10, img_height=10,
                colors=["#ff0000"])


def test_spatial_sends_numbers_read_as_categories_at_full_precision():
    d = {"x": [1, 2], "y": [1, 2], "color": [0.1, 0.2]}
    w = Spatial(d, image="img.png", img_width=10, img_height=10,
                color_mode="categorical", levels=["0.1", "0.2"],
                colors=["#ff0000", "#0000ff"])
    assert w.data["columns"]["color"] == [0.1, 0.2]


def test_spatial_rejects_an_unknown_colormap():
    with pytest.raises(ValueError, match="has to be one of"):
        Spatial(make_data(), colormap="magma", **IMG)


def test_spatial_leaves_the_spot_diameter_to_the_browser_unless_given():
    w = Spatial(make_data(), **IMG)
    # The browser takes the median distance between neighbouring spots.
    assert "spotDiameter" not in w.data["meta"]
    w = Spatial(make_data(), spot_diameter=np.float32(55), **IMG)
    assert w.data["meta"]["spotDiameter"] == 55.0
    for bad in (0, -1.0, float("nan"), float("inf"), "8", True, [4, 8]):
        with pytest.raises(ValueError, match="`spot_diameter` has to be a positive"):
            Spatial(make_data(), spot_diameter=bad, **IMG)


def test_spatial_takes_any_real_spot_diameter():
    from decimal import Decimal
    from fractions import Fraction

    for good in (55, 55.0, np.float32(55), np.int64(55), np.array(55.0),
                 np.array(55), Decimal("55"), Fraction(55)):
        w = Spatial(make_data(), spot_diameter=good, **IMG)
        assert w.data["meta"]["spotDiameter"] == 55.0, repr(good)
        assert type(w.data["meta"]["spotDiameter"]) is float, repr(good)
    for bad in (np.nan, np.inf, -np.inf, 0, -2, Decimal("NaN"), Decimal("sNaN"),
                Decimal("-Infinity"), Fraction(-1, 2), np.bool_(True),
                np.array(True), np.array("55"), np.array([55.0]), (55,),
                complex(55, 0), np.complex64(55), b"55"):
        with pytest.raises(ValueError, match="`spot_diameter` has to be a positive"):
            Spatial(make_data(), spot_diameter=bad, **IMG)


def test_spatial_draws_the_spots_without_an_image_or_its_size():
    w = Spatial(make_data())
    meta = w.data["meta"]
    assert not {"image", "imgWidth", "imgHeight"} & set(meta)
    assert meta["scaleFactor"] == 1.0
    # An image without its size: the browser takes its natural size.
    w = Spatial(make_data(), image="https://example.org/t.png")
    assert w.data["meta"]["image"] == "https://example.org/t.png"
    assert "imgWidth" not in w.data["meta"]
    with pytest.raises(ValueError, match="have to be given together"):
        Spatial(make_data(), img_width=10)
    with pytest.raises(ValueError, match="`image` has to be a URL"):
        Spatial(make_data(), image=3)


def test_spatial_sends_the_scale_factor_and_checks_it():
    w = Spatial(make_data(), scale_factor=np.float32(0.25))
    assert w.data["meta"]["scaleFactor"] == 0.25
    for bad in (0, -1, float("nan"), float("inf"), "1", True, [1, 2]):
        with pytest.raises(ValueError, match="`scale_factor` has to be a single"):
            Spatial(make_data(), scale_factor=bad)


def test_spatial_sends_a_local_image_file_as_a_data_url(tmp_path):
    png = tmp_path / "tissue.png"
    png.write_bytes(b"\x89PNG\r\n\x1a\n\x00\x01")
    expected = "data:image/png;base64,iVBORw0KGgoAAQ=="
    assert Spatial(make_data(), image=png).data["meta"]["image"] == expected
    assert Spatial(make_data(), image=str(png)).data["meta"]["image"] == expected

    jpeg = tmp_path / "tissue.jpg"
    jpeg.write_bytes(b"\xff\xd8\xff\xe0")
    url = Spatial(make_data(), image=jpeg).data["meta"]["image"]
    assert url.startswith("data:image/jpeg;base64,")

    text = tmp_path / "notes.txt"
    text.write_text("not an image")
    with pytest.raises(ValueError, match="has to be a PNG, JPEG, GIF, WebP"):
        Spatial(make_data(), image=text)
    with pytest.raises(ValueError, match="`image` names no file"):
        Spatial(make_data(), image=tmp_path / "missing.png")
    # A string that names no file goes as it is, as a URL.
    assert Spatial(make_data(), image="tissue.png").data["meta"]["image"] == (
        "tissue.png"
    )


def _decode_png(url):
    """Width, height, colour type and pixel rows of a data URL from a PNG."""
    import base64
    import struct
    import zlib

    data = base64.b64decode(url.split(",", 1)[1])
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos, chunks = 8, {}
    while pos < len(data):
        (n,) = struct.unpack(">I", data[pos:pos + 4])
        tag = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + n]
        (crc,) = struct.unpack(">I", data[pos + 8 + n:pos + 12 + n])
        assert crc == zlib.crc32(tag + body) & 0xFFFFFFFF
        chunks[tag] = chunks.get(tag, b"") + body
        pos += 12 + n
    width, height, depth, ctype = struct.unpack(">IIBB", chunks[b"IHDR"][:10])
    assert depth == 8
    raw = zlib.decompress(chunks[b"IDAT"])
    return width, height, ctype, raw


def test_spatial_sends_an_array_of_pixels_as_a_png():
    rgb = np.zeros((2, 3, 3), dtype=np.uint8)
    rgb[0, 0] = [255, 0, 0]
    w = Spatial(make_data(), image=rgb)
    meta = w.data["meta"]
    # The size comes from the array, so the spots sit right from the start.
    assert (meta["imgWidth"], meta["imgHeight"]) == (3.0, 2.0)
    width, height, ctype, raw = _decode_png(meta["image"])
    assert (width, height, ctype) == (3, 2, 2)
    assert raw[:4] == b"\x00\xff\x00\x00"
    assert len(raw) == 2 * (1 + 3 * 3)

    # Floats from 0 to 1, grey, and RGBA.
    _, _, ctype, raw = _decode_png(
        Spatial(make_data(), image=np.array([[0.0, 1.0]])).data["meta"]["image"]
    )
    assert (ctype, raw) == (0, b"\x00\x00\xff")
    rgba = np.full((1, 1, 4), 7, dtype=np.int64)
    _, _, ctype, raw = _decode_png(
        Spatial(make_data(), image=rgba).data["meta"]["image"]
    )
    assert (ctype, raw) == (6, b"\x00\x07\x07\x07\x07")
    grey = np.ones((1, 2, 1), dtype=bool)
    _, _, ctype, raw = _decode_png(
        Spatial(make_data(), image=grey).data["meta"]["image"]
    )
    assert (ctype, raw) == (0, b"\x00\xff\xff")
    # A size given wins.
    w = Spatial(make_data(), image=rgb, img_width=30, img_height=20)
    assert (w.data["meta"]["imgWidth"], w.data["meta"]["imgHeight"]) == (30, 20)

    for bad, words in (
        (np.zeros((2, 2, 2)), "has to have the shape"),
        (np.zeros(4), "has to have the shape"),
        (np.full((1, 1), 256), "from 0 to 255"),
        (np.full((1, 1), 1.5), "from 0 to 1"),
        (np.full((1, 1), np.nan), "from 0 to 1"),
        (np.array([["a"]]), "has to hold numbers"),
    ):
        with pytest.raises(ValueError, match=words):
            Spatial(make_data(), image=bad)


def test_spatial_sends_a_pil_image_as_a_png():
    image_module = pytest.importorskip("PIL.Image")
    picture = image_module.new("RGB", (4, 3), (10, 20, 30))
    meta = Spatial(make_data(), image=picture).data["meta"]
    assert (meta["imgWidth"], meta["imgHeight"]) == (4.0, 3.0)
    width, height, ctype, raw = _decode_png(meta["image"])
    assert (width, height, ctype) == (4, 3, 2)
    # PIL picks a filter per row. On the first row, every filter leaves the
    # first pixel as it is.
    assert raw[1:4] == b"\x0a\x14\x1e"


def test_spatial_warns_when_levels_leave_out_values_of_color():
    d = {**make_data(), "color": ["Cluster 1", "Cluster 2", "Cluster 3"]}
    with pytest.warns(
        UserWarning,
        match=r"`levels` leaves out 2 value\(s\) of `color`: Cluster 2, Cluster 3",
    ):
        w = Spatial(d, levels=["Cluster 1", "cluster 2"])
    assert w.data["meta"]["levels"] == ["Cluster 1", "cluster 2"]
    # Numbers read as categories are keyed as the browser keys them.
    d["color"] = [1.0, 2.0, 0.5]
    with pytest.warns(UserWarning, match=r"leaves out 1 value\(s\) of `color`: 0.5"):
        Spatial(d, color_mode="categorical", levels=["1", "2"])
    # A numeric colour on a ramp has no levels to leave out.
    import warnings

    with warnings.catch_warnings():
        warnings.simplefilter("error")
        Spatial(d, levels=["a"])


def test_spatial_forwards_the_colour_limits_and_the_drawing_order():
    d = {**make_data(), "color": [-1.0, 0.5, 2.0]}
    w = Spatial(d, colormap="rdbu", vmin=-2, vmax=np.float64(4), vcenter=1,
                high_on_top=False)
    assert (w.options["vmin"], w.options["vmax"], w.options["vcenter"]) == (
        -2.0, 4.0, 1.0
    )
    assert w.options["highOnTop"] is False
    w = Spatial(d)
    assert w.options["highOnTop"] is True
    assert not {"vmin", "vmax", "vcenter"} & set(w.options)
    with pytest.raises(ValueError, match="`vmin` has to be a single finite number"):
        Spatial(d, vmin="1")
    with pytest.raises(ValueError, match="high_on_top"):
        Spatial(d, high_on_top=None)


def test_spatial_legend_position_goes_to_the_browser():
    d = make_data()
    assert Spatial(d).options["legendPosition"] == "right"
    for p in ("top", "bottom", "data", "none"):
        assert Spatial(d, legend_position=p).options["legendPosition"] == p
    for bad in ("left", ["top"], None, 1):
        with pytest.raises(ValueError, match="`legend_position` has to be one of"):
            Spatial(d, legend_position=bad)
