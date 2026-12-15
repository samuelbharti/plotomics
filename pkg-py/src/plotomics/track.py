"""Track widget: bars, a line or an area of values along an axis."""

from __future__ import annotations

import math
from typing import Any, Literal

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _category_levels,
    _check_choice,
    _require_flag,
    _text_or_none,
    _titles,
    pack_columns,
)

_TYPES = ("bar", "line", "area")
_ORIENTATIONS = ("horizontal", "vertical")
_LEGEND_POSITIONS = ("right", "top", "bottom", "none")


class Track(PlotomicsWidget):
    """Bars, a line or an area of values along an axis of positions.

    A track shows one value per item, such as the column sums of a heatmap,
    a covariate per sample, or read coverage along a chromosome. Put it in
    `stack_plots` with a heatmap, a clustermap, a Hi-C map or a lollipop
    plot to line it up with their columns, rows, bins or residues.

    With ``x``, each value sits at the position ``x`` gives, such as a
    genome coordinate. Without it, value ``i`` takes slot ``i``, in order,
    as column ``i`` of a heatmap does. A horizontal track (the default) runs
    the positions left to right and the values up; a vertical track runs
    the positions top to bottom, as the rows of a heatmap, and the values to
    the right.

    Where the values in view outnumber the pixels along the axis, each pixel
    column draws the lowest and the highest value under it, so a narrow peak
    still shows among a million points. The tooltip reads the exact value
    under the pointer. The wheel zooms the positions, a drag pans them, and
    a double-click or the reset button shows them all again.

    Parameters
    ----------
    values:
        The value of each item: a list, a NumPy array or a pandas Series.
        A missing value (None or NaN) draws nothing, and a line breaks
        there. A Series with an index of names, such as ``df.sum()``, gives
        its index as ``labels``.
    x:
        Optional position of each value, such as genome coordinates, each a
        finite number, in any order. ``None`` (the default) puts the values
        in order, one per slot.
    type:
        How the values are drawn: ``"bar"`` (the default), ``"line"`` or
        ``"area"``.
    labels:
        Optional names of the items, one per value, for the tooltip and,
        without ``x``, for the axis of the positions.
    group:
        Optional group of each item, one per value. The marks take the
        colour of their group, from ``theme["categorical"]``, with a
        legend. A pandas Categorical keeps its category order; other values
        go in order of first appearance.
    orientation:
        ``"horizontal"`` (the default) or ``"vertical"``, for a track beside
        the rows of a heatmap.
    color:
        The colour of the marks when there is no ``group``, a single CSS
        colour. ``None`` takes the first colour of ``theme["categorical"]``.
    x_domain, y_domain:
        Optional range of the x or the y axis shown, as ``(low, high)``. On
        the axis of the positions it shows that part of them, until a zoom,
        a pan or a reset; on the axis of the values it fixes the range,
        which otherwise runs from 0 (for bars and areas) to the largest
        value. ``None`` (the default) shows all of them.
    x_label, y_label:
        Optional axis titles, each a single string.
    position_axis:
        Draw the axis of the positions with its tick labels: ``True`` or
        ``False``. ``None`` (the default) draws it with ``x`` and leaves it
        out without, since the plot next to the track labels the slots.
    zoom:
        Zoom the positions with the wheel and pan them by drag: ``True``
        (the default) or ``False``.
    legend_position:
        Where the legend of the groups goes: ``"right"`` (the default),
        ``"top"``, ``"bottom"`` or ``"none"``. In a stack the stack draws
        one legend for every plot.
    legend_title:
        Optional title of the legend, a single string.
    theme:
        Optional dict of theme overrides, such as colours and fonts, merged
        over the defaults of the plot in the browser. ``None`` uses the default
        theme. Its ``padding`` entry is the space in px between the edge of the
        widget and the plot: one number for every side, or a dict with any of
        the keys ``top``, ``right``, ``bottom`` and ``left``. A side left out
        keeps the default of 10.
        A colour given as a CSS custom property, such as
        ``"background": "var(--bg)"``, takes the value the page gives it when
        the plot draws. When the page later changes the property, the parts
        drawn on a canvas keep the old colour until the plot draws again. To
        update them, resize the widget or display it again.
    height:
        Height of the widget in CSS px. 240 by default.
    title, subtitle, caption:
        Optional text around the plot, each a single string, as for every
        plot. ``None``, the default, draws none.

    Examples
    --------
    >>> import numpy as np
    >>> from plotomics import Track
    >>> reads = [31.0, 28.5, 40.2, 22.1]
    >>> w = Track(reads, group=["treated", "treated", "control", "control"],
    ...           y_label="reads (M)", legend_title="condition")
    >>> pos = np.arange(1_000_000, 2_000_000, 100)
    >>> cov = Track(20 + 10 * np.sin(pos / 5e4), x=pos, type="area",
    ...             y_label="coverage")
    """

    _esm = STATIC / "track.js"

    def __init__(
        self,
        values: Any,
        x: Any = None,
        *,
        type: Literal["bar", "line", "area"] = "bar",
        labels: Any = None,
        group: Any = None,
        orientation: Literal["horizontal", "vertical"] = "horizontal",
        color: str | None = None,
        x_domain: Any = None,
        y_domain: Any = None,
        x_label: str | None = None,
        y_label: str | None = None,
        position_axis: bool | None = None,
        zoom: bool = True,
        legend_position: Literal["right", "top", "bottom", "none"] = "right",
        legend_title: str | None = None,
        theme: dict | None = None,
        height: int = 240,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        _check_choice(type, "type", _TYPES)
        _check_choice(orientation, "orientation", _ORIENTATIONS)
        _check_choice(legend_position, "legend_position", _LEGEND_POSITIONS)
        if labels is None:
            labels = _index_labels(values)
        y = _numbers(values, "values")
        n = int(y.size)
        if n == 0:
            raise ValueError("`values` has to hold at least one value.")
        numeric: dict[str, Any] = {"y": y}
        if x is not None:
            xs = _numbers(x, "x")
            if xs.size != n:
                raise ValueError(
                    f"`x` has {xs.size} entries; it has to have one per value ({n})."
                )
            if not np.all(np.isfinite(xs)):
                raise ValueError("`x` has to hold finite numbers.")
            numeric["x"] = xs
        columns: dict[str, Any] = {}
        if labels is not None:
            text = _text_or_none(labels)
            if len(text) != n:
                raise ValueError(
                    f"`labels` has {len(text)} entries; it has to have one per "
                    f"value ({n})."
                )
            columns["label"] = text
        meta: dict[str, Any] = {}
        if group is not None:
            levels = _category_levels(group)
            text = _text_or_none(group)
            if len(text) != n:
                raise ValueError(
                    f"`group` has {len(text)} entries; it has to have one per "
                    f"value ({n})."
                )
            columns["group"] = text
            if levels is not None:
                meta["groups"] = levels

        options: dict[str, Any] = {
            "type": type,
            "orientation": orientation,
            "zoom": _require_flag(zoom, "zoom"),
            "legendPosition": legend_position,
        }
        if color is not None:
            options["color"] = _text(color, "color")
        if x_domain is not None:
            options["xDomain"] = _range(x_domain, "x_domain")
        if y_domain is not None:
            options["yDomain"] = _range(y_domain, "y_domain")
        if x_label is not None:
            options["xLabel"] = _text(x_label, "x_label")
        if y_label is not None:
            options["yLabel"] = _text(y_label, "y_label")
        if position_axis is not None:
            options["positionAxis"] = _require_flag(position_axis, "position_axis")
        if legend_title is not None:
            options["legendTitle"] = _text(legend_title, "legend_title")
        if theme is not None:
            options["theme"] = theme

        # A missing value is a gap in the track, not a mistake to warn about.
        buffer, schema = pack_columns(numeric, quiet=("y",))
        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": columns, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _numbers(values: Any, name: str) -> np.ndarray:
    """``values`` as float64, a missing value as NaN, else an error.

    float64 keeps every genome coordinate exact, which float32 rounds past
    16,777,216.
    """
    if isinstance(values, (str, bytes)):
        raise ValueError(f"`{name}` has to be numeric.")
    try:
        arr = np.asarray(values, dtype=np.float64)
    except (TypeError, ValueError):
        try:
            arr = np.asarray(
                [math.nan if v is None else v for v in _plain(values)],
                dtype=np.float64,
            )
        except (TypeError, ValueError):
            raise ValueError(f"`{name}` has to be numeric.") from None
    if arr.ndim != 1:
        arr = arr.reshape(-1)
    return arr


def _plain(values: Any) -> list[Any]:
    """The values as a list, a pandas NA or a pyarrow null as None."""
    out = []
    for v in values:
        if hasattr(v, "as_py"):
            v = v.as_py()
        if type(v).__name__ == "NAType":
            v = None
        out.append(v)
    return out


def _index_labels(values: Any) -> list[str | None] | None:
    """The index of a pandas Series as labels, when it holds names.

    An index of numbers counts rows, as one left by filtering does, and
    names nothing.
    """
    index = getattr(values, "index", None)
    if index is None or not hasattr(values, "dtype"):
        return None
    if getattr(getattr(index, "dtype", None), "kind", "") not in ("O", "U", "S"):
        return None
    return _text_or_none(index)


def _text(value: Any, name: str) -> str:
    """A single string, else an error."""
    if not isinstance(value, str):
        raise ValueError(f"`{name}` has to be a single string.")
    return value


def _range(value: Any, name: str) -> list[float]:
    """Two finite numbers, the low one first, else an error."""
    message = f"`{name}` has to be two finite numbers, the low one first."
    if isinstance(value, (str, bytes)):
        raise ValueError(message)
    try:
        lo, hi = (float(v) for v in value)
    except (TypeError, ValueError):
        raise ValueError(message) from None
    if not (math.isfinite(lo) and math.isfinite(hi) and hi > lo):
        raise ValueError(message)
    return [lo, hi]
