"""Embedding scatter widget (UMAP / t-SNE / PCA)."""

from __future__ import annotations

import math
import numbers
from decimal import Decimal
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
from .link import _link_scatter


class Embedding(PlotomicsWidget):
    """GPU-accelerated 2-D embedding scatter viewer (UMAP / t-SNE / PCA).

    Points render on the GPU via regl-scatterplot, so hundreds of thousands to
    millions of cells stay interactive. Lasso selection is on: a drag with
    Shift held draws a lasso, and so does a drag from the circle that a click
    on empty space shows. With ``mouse_mode="lasso"`` every drag draws one. A
    click on a point selects it. Selected points keep their colours and the
    others fade, and ``widget.selected`` holds their 0-based rows.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or a mapping of arrays, with numeric ``x`` and
        ``y`` embedding coordinates. An optional ``color`` column sets the
        colours: a string or categorical column gets a discrete legend, and a
        numeric column a continuous colormap. Text categories are sorted in
        natural order ("cluster 2" before "cluster 10"). A pandas
        ``Categorical`` ``color`` column fixes the legend order and the colour
        assignment to its categories, and keeps unused ones in the legend. A
        missing ``color`` is drawn grey and keyed "NA", and a row with a
        missing ``x`` or ``y`` is not drawn. An optional ``label`` column
        supplies per-point tooltip text.
    point_scale_mode:
        How ``point_size`` responds to zoom. ``"asinh"`` and ``"linear"``
        shrink points as the view zooms out, which keeps a dense embedding
        readable, but both floor at one pixel once the camera scale drops below
        ``1 / point_size``. ``"constant"`` sizes points in literal pixels.
    point_size:
        Point diameter in px. ``None``, the default, sizes the points by how
        many there are: 6 px for up to 5,000 points, 3 px for 500,000 and
        more, and in between ``6 - 1.5 * log10(n / 5000)``, so a small
        embedding shows the shape of its clusters and a large one stays fine.
    opacity:
        Point opacity in ``[0, 1]``.
    color_mode:
        ``"auto"`` decides between categorical and continuous from the type of
        the ``color`` column. ``"categorical"`` or ``"continuous"`` forces one
        of the two. ``"continuous"`` needs a numeric ``color``.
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
        With continuous colour, draw the points with higher values over those
        with lower ones, so a few high cells stay in view in a dense cloud.
        ``False`` draws them in row order.
    x_label, y_label:
        Axis titles (shown when ``show_axes=True``).
    aspect:
        How the fitted view maps data units onto pixels. ``"fill"`` stretches
        each axis to fill the canvas, which suits a UMAP, since its axes carry
        no units. ``"equal"`` gives both axes the same units per pixel. Use it
        when the axes share units and their relative spread is part of the
        claim, as in PCA scores.
    padding:
        Fraction of the data range to add as padding around the fitted view. A
        larger value zooms out and leaves more empty space at the edges, so the
        canvas border does not clip the outermost points.
    show_axes:
        Draw the axis frame and ticks. Embeddings usually hide their axes.
    show_legend:
        Draw the legend (discrete swatches or a colour bar).
    mouse_mode:
        What a plain drag does: ``"panZoom"`` (the default) pans and zooms, and
        ``"lasso"`` draws a selection.
    bounded_view:
        Keep pan and zoom inside the data: zooming out stops at the view that
        shows all of it, a pan stops at its edges, and zooming in stops at
        1/10,000 of its range. ``False`` lets the view move freely. Either way,
        a double-click or the reset button in the top right corner of the plot
        goes back to the view of all the data. A double-click also clears the
        lasso selection.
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
        a column right of the points; ``"top"`` or ``"bottom"``, in rows above
        or under them; ``"none"``; or ``"data"``, each category's name
        on the plot at the centre of its points (the median of their ``x`` and
        ``y``), with a halo in the background colour. A category with under
        0.2 percent of the points gets no name, and a name that would overlap
        the name of a category with more points moves aside, or is left out
        when there is no room. The colour bar of a numeric ``color`` stays at
        the right for every position but ``"none"``. Hovering a legend entry
        or a point fades the other categories, and a click on an entry
        keeps that until a second click on it, a click on empty space or new
        data.
    title, subtitle, caption:
        Optional text around the plot, each a single string. The title goes
        at the top left in semibold, and the subtitle under it in a muted
        colour, on up to two lines. The caption goes at the bottom left in a
        smaller muted font, such as for the source of the data. The plot
        takes the height they leave, and the PNG and SVG exports keep them.
        ``None``, the default, draws none.

    Examples
    --------
    >>> import numpy as np, pandas as pd
    >>> n = 200_000
    >>> k = np.random.randint(0, 8, n)
    >>> df = pd.DataFrame({
    ...     "x": np.random.randn(n) + k * 4,
    ...     "y": np.random.randn(n) + (k % 2) * 4,
    ...     "color": [f"cluster {i + 1}" for i in k],
    ... })
    >>> Embedding(df)  # doctest: +SKIP
    """

    _esm = STATIC / "embedding.js"

    def __init__(
        self,
        data: Any,
        *,
        point_size: float | None = None,
        point_scale_mode: str = "asinh",
        opacity: float = 0.8,
        color_mode: str = "auto",
        colormap: Literal["viridis", "rdbu", "ltc", "ltcdiv"] = "viridis",
        vmin: float | None = None,
        vmax: float | None = None,
        vcenter: float | None = None,
        high_on_top: bool = True,
        x_label: str = "UMAP 1",
        y_label: str = "UMAP 2",
        aspect: str = "fill",
        padding: float = 0.04,
        show_axes: bool = False,
        show_legend: bool = True,
        mouse_mode: Literal["panZoom", "lasso"] = "panZoom",
        bounded_view: bool = True,
        theme: dict | None = None,
        height: int = 480,
        link_group: str | None = None,
        link_key: str | None = None,
        legend_position: str = "right",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        x = _column(data, "x")
        y = _column(data, "y")
        if x is None or y is None:
            raise ValueError("`data` must provide `x` and `y` columns.")
        _check_choice(mouse_mode, "mouse_mode", ("panZoom", "lasso"))
        _check_choice(
            point_scale_mode, "point_scale_mode", ("asinh", "linear", "constant")
        )
        _check_choice(color_mode, "color_mode", ("auto", "categorical", "continuous"))
        _check_choice(colormap, "colormap", ("viridis", "rdbu", "ltc", "ltcdiv"))
        _check_choice(aspect, "aspect", ("fill", "equal"))
        if legend_position not in ("right", "top", "bottom", "data", "none"):
            raise ValueError(
                '`legend_position` has to be one of "right", "top", "bottom", '
                '"data" or "none".'
            )
        bounded_view = _require_flag(bounded_view, "bounded_view")
        high_on_top = _require_flag(high_on_top, "high_on_top")
        size = _point_size(point_size)
        limits = {
            "vmin": _optional_number(vmin, "vmin"),
            "vmax": _optional_number(vmax, "vmax"),
            "vcenter": _optional_number(vcenter, "vcenter"),
        }

        x_arr = _to_float32(x, "x")
        y_arr = _to_float32(y, "y")
        if x_arr.size == 0:
            raise ValueError("`data` must contain at least one row.")

        numeric: dict[str, Any] = {"x": x_arr, "y": y_arr}
        json_columns: dict[str, list] = {}

        color = _column(data, "color")
        categories: list[str] | None = None
        if color is not None:
            # A pandas Categorical is the user stating the order they want, so
            # read it before np.asarray() flattens it to plain values.
            categories = _category_levels(color)
            # float64, so a tooltip shows 248,956,422 as given, not the
            # 248,956,416 float32 holds.
            values = _numeric_values(color, np.float64) if categories is None else None
            if values is None and color_mode == "continuous":
                # Text has no place on a colour ramp.
                raise ValueError(
                    '`color` has to be numeric for `color_mode="continuous"`; '
                    "it holds text."
                )
            if values is not None and color_mode != "categorical":
                # Continuous: transport as a packed numeric column, NaN for
                # a missing value.
                numeric["color"] = values
            elif values is not None:
                # Numbers read as categories travel as JSON at full
                # precision, so 0.1 is keyed "0.1", as from R. A missing
                # value crosses as null and is keyed "NA".
                json_columns["color"] = [
                    None if math.isnan(v) else float(v) for v in values.tolist()
                ]
            else:
                # Categorical: transport as a JSON string column. A missing
                # value crosses as null, which the browser keys as "NA".
                json_columns["color"] = _text_or_none(color)

        label = _column(data, "label")
        if label is not None:
            json_columns["label"] = _text_or_none(label)

        buffer, schema = pack_columns(numeric)

        options: dict[str, Any] = {
            "pointScaleMode": point_scale_mode,
            "opacity": opacity,
            "colorMode": color_mode,
            "colormap": colormap,
            "highOnTop": high_on_top,
            "xLabel": x_label,
            "yLabel": y_label,
            "aspect": aspect,
            "padding": padding,
            "showAxes": show_axes,
            "showLegend": show_legend,
            "mouseMode": mouse_mode,
            "boundedView": bounded_view,
            "legendPosition": legend_position,
        }
        # Left out when None, so the browser takes them from the data.
        if size is not None:
            options["pointSize"] = size
        options.update({k: v for k, v in limits.items() if v is not None})
        if categories is not None:
            options["categories"] = categories
        if theme is not None:
            options["theme"] = theme
        _link_scatter(options, json_columns, data, link_group, link_key, x_arr.size)

        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": json_columns, "meta": {}},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _point_size(value: Any) -> float | None:
    """The point size: None, for a size that follows the number of points,
    or one positive number, which stops with the message R gives otherwise.
    """
    if value is None:
        return None
    if isinstance(value, np.ndarray) and value.ndim == 0:
        value = value.item()
    out = math.nan
    if isinstance(value, (numbers.Real, Decimal)) and not isinstance(
        value, (bool, np.bool_)
    ):
        try:
            out = float(value)
        except (TypeError, ValueError, OverflowError):
            out = math.nan
    if not (math.isfinite(out) and out > 0):
        raise ValueError(
            "`point_size` has to be a single positive number, or None to size "
            "the points by their number."
        )
    return out


def _optional_number(value: Any, name: str) -> float | None:
    """An optional number, such as a colour limit: None, or a finite float.

    Any real number that is not a bool is taken: int, float, Fraction,
    Decimal, a numpy scalar, or a numpy array of one value with no
    dimensions. NaN, infinity, strings, bools and sequences stop with the
    message R gives.
    """
    if value is None:
        return None
    if isinstance(value, np.ndarray) and value.ndim == 0:
        value = value.item()
    out = math.nan
    if isinstance(value, (numbers.Real, Decimal)) and not isinstance(
        value, (bool, np.bool_)
    ):
        try:
            out = float(value)
        except (TypeError, ValueError, OverflowError):
            out = math.nan
    if not math.isfinite(out):
        raise ValueError(f"`{name}` has to be a single finite number, or None.")
    return out
