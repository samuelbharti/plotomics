"""Spatial map over a tissue image."""

from __future__ import annotations

import base64
import io
import math
import numbers
import os
import re
import struct
import warnings
import zlib
from decimal import Decimal
from pathlib import Path
from typing import Any, Literal

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _category_levels,
    _check_choice,
    _column,
    _numeric_values,
    _require_flag,
    _text_or_none,
    _titles,
    _to_float32,
    pack_columns,
)
from .embedding import _optional_number
from .link import _link_scatter


class Spatial(PlotomicsWidget):
    """Measurements plotted at their real coordinates, over the histology.

    This is the layout of a spatial transcriptomics experiment, with the
    capture spots on the slide drawn on top of the H&E section they came from.
    A cluster that follows a structure of the tissue, such as the edge of an
    invasive front, shows on the image.

    The image and the spots share one "contain" fit, computed once, so the
    spots stay in place over the histology on resize, in full screen and on a
    high-DPI display.

    ``color`` can be strings (categorical, discrete legend) or numbers
    (continuous, sequential ramp with a colour bar), so one view can switch
    between colouring by cluster and by a gene's expression. The legend sits in
    a gutter to the right of the image, so it never covers the tissue.

    Scale
    -----
    Spots are drawn one at a time on a 2-D canvas, which suits a Visium-scale
    slide of a few thousand spots. The widget does not suit Xenium or
    CosMx-scale single-cell output: a million cells will not stay interactive
    here. For that many points, use :class:`~plotomics.Embedding`, which draws
    on the GPU via regl-scatterplot but has no image underlay. This package
    does not plot a histology image together with a million single cells.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or mapping of arrays with numeric ``x`` and
        ``y`` columns that give the spot centres: times ``scale_factor``, they
        are pixel coordinates on the image. Optional ``color`` and ``label``
        columns. A missing ``color`` is drawn grey and keyed "NA", and a spot
        with a missing ``x`` or ``y`` is not drawn.
    image:
        The tissue image: a URL the browser fetches, the path of a local image
        file (PNG, JPEG, GIF, WebP, BMP or SVG) as a string or a
        ``pathlib.Path``, a PIL image, or a numpy array of pixels. A file, a
        PIL image or an array is sent with the widget. An array has the shape
        ``(height, width)`` for grey, or ``(height, width, 3)`` or
        ``(height, width, 4)`` for RGB or RGBA, with ``uint8`` values, whole
        numbers from 0 to 255, floats from 0 to 1, or bools. A string that
        names no file is sent as a URL. ``None`` (the default) draws the spots
        on a plain panel. When the image cannot be loaded, the plot says so
        and draws the spots without it.
    img_width, img_height:
        Size of the image in pixels. ``None`` (the default) takes the size of
        a PIL image or an array, else the natural size of the image once it
        loads, and until then, or with no image, fits the spots.
    scale_factor:
        Image pixels per unit of ``x`` and ``y``, such as the
        ``tissue_lowres_scalef`` of a Visium slide drawn over its
        low-resolution image. 1 (the default) when the spots are in image
        pixels already.
    spot_diameter:
        Spot diameter in the units of ``x`` and ``y``. ``None`` (the default)
        takes the median distance from a spot to its nearest neighbour, so
        neighbouring spots touch.
    levels, colors:
        Fix the categorical order and colours. ``None`` takes the categories of
        a pandas ``Categorical`` ``color``, else the distinct values (text in
        natural order, "2" before "10"; numbers by value), and the theme
        palette. When ``levels`` is given, ``colors`` needs one entry per
        level, and without ``levels`` at least one per level. Values of
        ``color`` missing from ``levels``, as a difference in case makes them,
        follow the given levels in natural order, in palette colours, and a
        warning names them.
    color_mode:
        ``"auto"``, ``"categorical"`` or ``"continuous"``.
    colormap:
        Colour ramp for continuous colouring: ``"viridis"``, ``"rdbu"``,
        ``"ltc"`` (an earthy teal to sand to rust sequential ramp) or
        ``"ltcdiv"`` (its diverging counterpart, neutral cream at the midpoint).
    vmin, vmax:
        Low and high ends of the continuous colour range. ``None`` (the
        default) takes the range of the values, and with a diverging colormap
        (``"rdbu"``, ``"ltcdiv"``) a range symmetric about ``vcenter``. A value
        past an end takes the colour of that end.
    vcenter:
        The value a diverging colormap puts at its neutral middle. The
        automatic range is symmetric about it, and a ``vmin`` or ``vmax`` given
        alone is mirrored about it. ``None`` (the default) is 0. It changes
        nothing with a sequential colormap, or when both ``vmin`` and ``vmax``
        are given.
    high_on_top:
        With continuous colour, draw the spots with higher values over those
        with lower ones. ``False`` draws them in row order.
    spot_scale:
        Multiplier on the spot diameter. 1 draws the true size.
    spot_opacity, image_opacity:
        Opacities in ``[0, 1]``. Lower the spot opacity to read the histology
        underneath.
    show_image, show_legend:
        Toggle the underlay and the legend.
    theme:
        Optional dict of theme overrides, such as colours and fonts, merged
        over the defaults of the plot in the browser. ``None`` uses the default
        theme. Its ``padding`` entry is the space in px between the edge of the
        widget and the plot: one number for every side, or a dict with any of
        the keys ``top``, ``right``, ``bottom`` and ``left``. A side left out
        keeps the default of 10.
        Its ``categorical`` entry is an ordered palette: a list of colours that
        go to the categories in order. Colours are not matched by name. It can
        also name a built-in palette, as for :class:`~plotomics.Km`. The
        default gives up to six categories the six hues of Paul Tol's bright
        scheme, and more categories the 20-, 28- or 100-colour palette; a
        missing value is grey.
        A colour given as a CSS custom property, such as
        ``"background": "var(--bg)"``, takes the value the page gives it when
        the plot draws. When the page later changes the property, the parts
        drawn on a canvas keep the old colour until the plot draws again. To
        update them, resize the widget or display it again.
    height:
        Initial widget height in CSS pixels.
    link_group:
        Name of a link group: a selection or hover in this plot then shows in
        the other plots of the group, as :func:`~plotomics.link_plots`
        describes. ``None`` (the default) links the plot to none.
    link_key:
        Name of the data column whose values match marks across linked
        plots, such as cell barcodes. ``None`` (the default) takes the ``label``
        column, or the row number when the data has none.
    legend_position:
        Where the legend of the categories goes: ``"right"``, the default, in
        a column right of the tissue; ``"top"`` or ``"bottom"``, in rows above
        or under them; ``"none"``; or ``"data"``, each category's name
        on the tissue at the centre of its spots (the median of their ``x`` and
        ``y``), with a halo in the background colour. A category with under
        0.2 percent of the spots gets no name, and a name that would overlap
        the name of a category with more spots moves aside, or is left out
        when there is no room. The colour bar of a numeric ``color`` stays at
        the right for every position but ``"none"``. Hovering a legend entry
        or a spot fades the other categories, and a click on an entry
        keeps that until a second click on it, a click on empty space or new
        data.

    Notes
    -----
    A drag draws a lasso round spots and selects them, a click selects the
    spot under the pointer, and a click on no spot or a double-click clears
    the selection. Selected spots keep their colours and the others fade.
    ``widget.selected`` holds the 0-based rows of the selected spots in the
    data, as a list of ints, also for a selection the plot takes from its
    link group. Observe it with ``widget.observe(fn, names="selected")``.
    title, subtitle, caption:
        Optional text around the plot, each a single string. The title goes
        at the top left in semibold, and the subtitle under it in a muted
        colour, on up to two lines. The caption goes at the bottom left in a
        smaller muted font, such as for the source of the data. The plot
        takes the height they leave, and the PNG and SVG exports keep them.
        ``None``, the default, draws none.

    Examples
    --------
    The image here is a drawn stand-in, built as a data URI so the example
    needs no file. A real slide passes the path or URL of its image.

    >>> import pandas as pd
    >>> from urllib.parse import quote
    >>> svg = (
    ...     "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'>"
    ...     "<rect width='300' height='300' fill='#F4ECF0'/>"
    ...     "<ellipse cx='150' cy='130' rx='115' ry='95' fill='#D9A9C4'/>"
    ...     "</svg>"
    ... )
    >>> tissue = "data:image/svg+xml," + quote(svg, safe="")
    >>> df = pd.DataFrame({
    ...     "x": [100, 150, 200], "y": [120, 160, 90],
    ...     "color": ["Cluster 1", "Cluster 2", "Cluster 1"],
    ... })
    >>> w = Spatial(df, image=tissue, img_width=300, img_height=300,
    ...             spot_diameter=8)
    >>> w  # doctest: +SKIP
    """

    _esm = STATIC / "spatial.js"

    def __init__(
        self,
        data: Any,
        *,
        image: Any = None,
        img_width: float | None = None,
        img_height: float | None = None,
        scale_factor: float = 1.0,
        spot_diameter: float | None = None,
        levels: list[str] | None = None,
        colors: list[str] | None = None,
        color_mode: str = "auto",
        colormap: Literal["viridis", "rdbu", "ltc", "ltcdiv"] = "viridis",
        vmin: float | None = None,
        vmax: float | None = None,
        vcenter: float | None = None,
        high_on_top: bool = True,
        spot_scale: float = 1.0,
        spot_opacity: float = 0.85,
        image_opacity: float = 1.0,
        show_image: bool = True,
        show_legend: bool = True,
        theme: dict | None = None,
        height: int = 560,
        link_group: str | None = None,
        link_key: str | None = None,
        legend_position: str = "right",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        xc = _column(data, "x")
        yc = _column(data, "y")
        if xc is None or yc is None:
            raise ValueError("`data` has to have the columns `x` and `y`.")
        source, size = _image_source(image)
        if (img_width is None) != (img_height is None):
            raise ValueError("`img_width` and `img_height` have to be given together.")
        if img_width is not None:
            size_message = "`img_width` and `img_height` have to be positive numbers."
            size = (
                _positive(img_width, size_message),
                _positive(img_height, size_message),
            )
        scale = _positive(
            scale_factor, "`scale_factor` has to be a single positive number."
        )
        high_on_top = _require_flag(high_on_top, "high_on_top")
        limits = {
            "vmin": _optional_number(vmin, "vmin"),
            "vmax": _optional_number(vmax, "vmax"),
            "vcenter": _optional_number(vcenter, "vcenter"),
        }
        diameter = None if spot_diameter is None else _spot_diameter(spot_diameter)
        _check_choice(colormap, "colormap", ("viridis", "rdbu", "ltc", "ltcdiv"))
        if legend_position not in ("right", "top", "bottom", "data", "none"):
            raise ValueError(
                '`legend_position` has to be one of "right", "top", "bottom", '
                '"data" or "none".'
            )
        if color_mode not in ("auto", "categorical", "continuous"):
            raise ValueError(
                "`color_mode` has to be 'auto', 'categorical' or 'continuous'."
            )
        levels_given = levels is not None
        if levels_given and colors is not None and len(levels) != len(colors):
            raise ValueError("`colors` has to have one entry per level.")

        x = _to_float32(xc, "x")
        y = _to_float32(yc, "y")
        if x.size == 0:
            raise ValueError("`data` has to hold at least one row.")
        if x.size != y.size:
            raise ValueError("`x` and `y` have to be the same length.")

        packed: dict[str, np.ndarray] = {"x": x, "y": y}
        json_columns: dict[str, list] = {}

        col = _column(data, "color")
        if col is not None:
            # A pandas Categorical states the level order.
            cats = _category_levels(col)
            if levels is None and cats is not None:
                levels = cats
            # float64, so a tooltip shows 248,956,422 as given, not the
            # 248,956,416 float32 holds.
            values = _numeric_values(col, np.float64)
            # Numeric colours ride the binary transport; categorical ones are
            # strings and travel as JSON, a missing value as null. Numbers
            # read as categories travel as JSON too, at full precision, so
            # 0.1 matches the level "0.1" as it does from R.
            if values is not None and color_mode != "categorical":
                packed["color"] = values
            elif values is not None:
                json_columns["color"] = [
                    None if np.isnan(v) else float(v) for v in values
                ]
            else:
                json_columns["color"] = _text_or_none(col)
            if levels_given and "color" in json_columns:
                _warn_unlisted(json_columns["color"], levels)
            if not levels_given and colors is not None and values is None:
                present = (
                    levels
                    if levels is not None
                    else {v for v in json_columns["color"] if v is not None}
                )
                if len(colors) < len(present):
                    raise ValueError(
                        "`colors` has to have one entry per level: "
                        f"{len(present)} levels, {len(colors)} colours."
                    )
        lab = _column(data, "label")
        if lab is not None:
            json_columns["label"] = _text_or_none(lab)

        buffer, schema = pack_columns(packed)

        meta: dict[str, Any] = {"scaleFactor": scale}
        # Left out when not given: no image draws the spots on a plain
        # panel, and no size takes the image's own, or the extent of the
        # spots.
        if source is not None:
            meta["image"] = source
        if size is not None:
            meta["imgWidth"], meta["imgHeight"] = size
        # Left out when not given, so the browser derives it from the spacing.
        if diameter is not None:
            meta["spotDiameter"] = diameter
        if levels is not None:
            meta["levels"] = [str(v) for v in levels]
        if colors is not None:
            meta["colors"] = [str(c) for c in colors]

        options: dict[str, Any] = {
            "colorMode": color_mode,
            "colormap": colormap,
            "highOnTop": high_on_top,
            "spotScale": spot_scale,
            "spotOpacity": spot_opacity,
            "imageOpacity": image_opacity,
            "showImage": show_image,
            "showLegend": show_legend,
            "legendPosition": legend_position,
        }
        # Left out when None, so the browser takes them from the data.
        options.update({k: v for k, v in limits.items() if v is not None})
        if theme is not None:
            options["theme"] = theme
        _link_scatter(options, json_columns, data, link_group, link_key, x.size)

        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": json_columns, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _spot_diameter(value: Any) -> float:
    """A given spot diameter as a float.

    Any real number that is not a bool is taken: int, float, Fraction,
    Decimal, a numpy scalar, or a numpy array of one value with no
    dimensions. NaN, infinity, zero and negative numbers are not, and
    neither are strings, bools or sequences.
    """
    if isinstance(value, np.ndarray) and value.ndim == 0:
        value = value.item()
    out = math.nan
    # numpy registers its integer and floating scalars as numbers.Real, and
    # leaves out its complex ones.
    if isinstance(value, (numbers.Real, Decimal)) and not isinstance(
        value, (bool, np.bool_)
    ):
        try:
            out = float(value)
        except (TypeError, ValueError, OverflowError):
            out = math.nan
    if not (math.isfinite(out) and out > 0):
        raise ValueError(
            "`spot_diameter` has to be a positive number, or None to take it "
            "from the spot spacing."
        )
    return out


def _positive(value: Any, message: str) -> float:
    """``value`` as a positive finite float, or a ValueError with ``message``.

    Takes what :func:`_spot_diameter` takes.
    """
    try:
        return _spot_diameter(value)
    except ValueError:
        raise ValueError(message) from None


def _level_text(value: Any) -> str:
    """A colour value as the browser keys it: 2.0 as "2", as in R."""
    if isinstance(value, float) and value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    return str(value)


def _warn_unlisted(values: list, levels: Any) -> None:
    """Warn about values of ``color`` that ``levels`` leaves out.

    The browser puts them after the given levels; the warning names them in
    the words R uses.
    """
    listed = {str(v) for v in levels}
    present = dict.fromkeys(_level_text(v) for v in values if v is not None)
    absent = [v for v in present if v not in listed]
    if absent:
        warnings.warn(
            f"`levels` leaves out {len(absent)} value(s) of `color`: "
            f"{', '.join(absent[:10])}. They follow the given levels.",
            stacklevel=3,
        )


_URL = re.compile(r"^(https?:|data:|blob:|//)", re.IGNORECASE)
_IMAGE_MESSAGE = (
    "`image` has to be a URL, the path of an image file, a PIL image, a numpy "
    "array, or None."
)


def _image_source(image: Any) -> tuple[str | None, tuple[float, float] | None]:
    """The image as the browser takes it, and its size when known here.

    A URL, or a string that names no file, goes as it is. A file, a PIL
    image or a numpy array goes as a base64 data URL, so the widget carries
    it with it.
    """
    if image is None:
        return None, None
    if isinstance(image, np.ndarray):
        png, width, height = _png_from_array(image)
        return _data_url("image/png", png), (float(width), float(height))
    if _is_pil_image(image):
        buf = io.BytesIO()
        picture = image
        if picture.mode not in ("1", "L", "LA", "P", "RGB", "RGBA", "I", "I;16"):
            picture = picture.convert("RGBA")
        picture.save(buf, format="PNG")
        width, height = image.size
        return _data_url("image/png", buf.getvalue()), (float(width), float(height))
    if isinstance(image, str) and image:
        if _URL.match(image) or not os.path.isfile(image):
            return image, None
        return _file_url(Path(image)), None
    if isinstance(image, os.PathLike):
        path = Path(image)
        if not path.is_file():
            raise ValueError(f"`image` names no file: {path}.")
        return _file_url(path), None
    raise ValueError(_IMAGE_MESSAGE)


def _is_pil_image(value: Any) -> bool:
    """True for a PIL image, without importing PIL."""
    return any(
        cls.__module__.startswith("PIL.") and cls.__name__ == "Image"
        for cls in type(value).__mro__
    )


def _data_url(media_type: str, data: bytes) -> str:
    return f"data:{media_type};base64,{base64.b64encode(data).decode('ascii')}"


def _file_url(path: Path) -> str:
    """A local image file as a data URL, its type read from its first bytes."""
    data = path.read_bytes()
    if data.startswith(b"\x89PNG"):
        media_type = "image/png"
    elif data.startswith(b"\xff\xd8\xff"):
        media_type = "image/jpeg"
    elif data.startswith(b"GIF8"):
        media_type = "image/gif"
    elif data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        media_type = "image/webp"
    elif data.startswith(b"BM"):
        media_type = "image/bmp"
    elif path.suffix.lower() == ".svg":
        media_type = "image/svg+xml"
    else:
        raise ValueError(
            "`image` has to be a PNG, JPEG, GIF, WebP, BMP or SVG file; "
            f"{path.name} is none of them."
        )
    return _data_url(media_type, data)


def _png_from_array(array: np.ndarray) -> tuple[bytes, int, int]:
    """An array of pixels as PNG bytes, with its width and height."""
    shape = array.shape
    if array.ndim == 3 and shape[2] == 1:
        array = array[:, :, 0]
    if not (array.ndim == 2 or (array.ndim == 3 and array.shape[2] in (3, 4))):
        raise ValueError(
            "`image` as an array has to have the shape (height, width), "
            f"(height, width, 3) or (height, width, 4); got {shape}."
        )
    height, width = array.shape[:2]
    if height == 0 or width == 0:
        raise ValueError("`image` as an array has to have at least one pixel.")
    kind = array.dtype.kind
    if kind == "b":
        pixels = array.astype(np.uint8) * 255
    elif kind in "iu":
        if array.min() < 0 or array.max() > 255:
            raise ValueError(
                "`image` as an array of whole numbers has to hold values from 0 to 255."
            )
        pixels = array.astype(np.uint8)
    elif kind == "f":
        if not np.isfinite(array).all() or array.min() < 0 or array.max() > 1:
            raise ValueError(
                "`image` as an array of floats has to hold values from 0 to 1."
            )
        pixels = np.round(array * 255).astype(np.uint8)
    else:
        raise ValueError(
            f"`image` as an array has to hold numbers; got dtype {array.dtype}."
        )
    channels = 1 if pixels.ndim == 2 else pixels.shape[2]
    # PNG colour types: 0 grey, 2 RGB, 6 RGBA.
    color_type = {1: 0, 3: 2, 4: 6}[channels]
    rows = pixels.reshape(height, -1)
    # Each row starts with filter type 0 (none).
    raw = np.hstack([np.zeros((height, 1), np.uint8), rows]).tobytes()

    def chunk(tag: bytes, body: bytes) -> bytes:
        crc = zlib.crc32(tag + body) & 0xFFFFFFFF
        return struct.pack(">I", len(body)) + tag + body + struct.pack(">I", crc)

    header = struct.pack(">IIBBBBB", width, height, 8, color_type, 0, 0, 0)
    png = (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw, 6))
        + chunk(b"IEND", b"")
    )
    return png, width, height
