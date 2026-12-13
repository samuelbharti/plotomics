"""Volcano plot widget."""

from __future__ import annotations

import math
import warnings
from typing import Any

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _column,
    _require_flag,
    _text_or_none,
    _to_float32,
    pack_columns,
)


class Volcano(PlotomicsWidget):
    """GPU-accelerated volcano plot for differential-expression results.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or a mapping of arrays, with numeric ``x`` (log2
        fold change) and ``y`` (``-log10`` p-value) columns. An optional
        ``label`` column supplies gene names for tooltips and top-hit labels. A
        ``y`` of ``inf`` (p = 0) is drawn just above the highest finite value
        and the p-value threshold, and counts as significant. Rows with NaN in
        ``x`` or ``y``, or a ``y`` of ``-inf``, are not drawn, and a warning
        gives their count. R gives the same warning.
    fc_threshold:
        Absolute log2 fold-change cutoff for calling a hit.
    p_threshold:
        P-value cutoff (applied on the ``-log10`` scale).
    point_size, opacity:
        Point radius (px) and opacity in ``[0, 1]``.
    x_label, y_label:
        Axis titles.
    label_top_n:
        Number of top up- and down-regulated genes to label. ``math.inf``
        labels every up- and down-regulated gene, as in ``Lollipop`` and as
        ``Inf`` does in R. ``0`` labels none, and so does NaN, as ``NA`` does
        in R.
    colors:
        Optional mapping that overrides the point colors for up, down and not
        significant (keys ``"up"``, ``"down"``, ``"ns"``). ``None`` keeps the
        defaults.
    show_threshold_lines:
        Draw the fold-change and p-value threshold guide lines. The y axis then
        always reaches the p-value guide.
    bounded_view:
        Keep pan and zoom inside the data: zooming out stops at the view that
        shows all of it, a pan stops at its edges, and zooming in stops at
        1/10,000 of its range. ``False`` lets the view move freely. Either way,
        a double-click or the reset button in the top right corner of the plot
        goes back to the view of all the data.
    theme:
        Optional theme overrides, forwarded to the JS renderer.
        Its ``padding`` entry is the space in px between the edge of the widget
        and the plot: one number for every side, or a dict with any of the keys
        ``top``, ``right``, ``bottom`` and ``left``. A side left out keeps the
        default of 10.
        A colour given as a CSS custom property, such as
        ``"background": "var(--bg)"``, takes the value the page gives it when
        the plot draws. When the page later changes the property, the parts
        drawn on a canvas keep the old colour until the plot draws again. To
        update them, resize the widget or display it again.
    height:
        Initial widget height in CSS pixels.

    Examples
    --------
    >>> import numpy as np, pandas as pd
    >>> n = 200_000
    >>> df = pd.DataFrame({
    ...     "x": np.random.randn(n),
    ...     "y": np.abs(np.random.randn(n)) * 3,
    ...     "label": [f"GENE{i}" for i in range(n)],
    ... })
    >>> Volcano(df)  # doctest: +SKIP
    """

    _esm = STATIC / "volcano.js"

    def __init__(
        self,
        data: Any,
        *,
        fc_threshold: float = 1.0,
        p_threshold: float = 0.05,
        point_size: float = 3.0,
        opacity: float = 0.8,
        x_label: str = "log2 fold change",
        y_label: str = "-log10 p-value",
        label_top_n: int = 10,
        colors: dict | None = None,
        show_threshold_lines: bool = True,
        bounded_view: bool = True,
        theme: dict | None = None,
        height: int = 480,
        **kwargs: Any,
    ) -> None:
        x = _column(data, "x")
        y = _column(data, "y")
        if x is None or y is None:
            raise ValueError("`data` must provide `x` and `y` columns.")

        bounded_view = _require_flag(bounded_view, "bounded_view")
        x_arr = _to_float32(x, "x")
        y_arr = _to_float32(y, "y")
        if x_arr.size == 0:
            raise ValueError("`data` must contain at least one row.")

        # p = 0 gives a y of inf, which is drawn at the top. The warning
        # counts only the rows the browser leaves out, in the words R uses.
        y_gone = int(np.count_nonzero(np.isnan(y_arr) | (y_arr == -np.inf)))
        if y_gone:
            warnings.warn(
                f"`y` has {y_gone} value(s) that are missing (NA or NaN) or "
                "-Inf; those rows are not drawn.",
                stacklevel=2,
            )
        buffer, schema = pack_columns({"x": x_arr, "y": y_arr}, quiet=("y",))
        # JSON has no inf or NaN. Inf labels are asked for as one per gene,
        # and NaN goes as null, as R sends NA, which labels none.
        top_n: Any = label_top_n
        if isinstance(label_top_n, (float, np.floating)):
            if math.isnan(label_top_n):
                top_n = None
            elif math.isinf(label_top_n):
                top_n = int(x_arr.size) if label_top_n > 0 else 0

        json_columns: dict[str, list] = {}
        label = _column(data, "label")
        if label is not None:
            # A missing symbol crosses as null, as from R, never as "nan".
            json_columns["label"] = _text_or_none(label)

        options: dict[str, Any] = {
            "fcThreshold": fc_threshold,
            "pThreshold": p_threshold,
            "pointSize": point_size,
            "opacity": opacity,
            "xLabel": x_label,
            "yLabel": y_label,
            "labelTopN": top_n,
            "showThresholdLines": show_threshold_lines,
            "boundedView": bounded_view,
        }
        if colors is not None:
            options["colors"] = dict(colors)
        if theme is not None:
            options["theme"] = theme

        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": json_columns, "meta": {}},
            options=options,
            _height=height,
            **kwargs,
        )
