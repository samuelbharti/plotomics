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
    _titles,
    _to_float32,
    pack_columns,
)
from .link import _link_scatter


class Volcano(PlotomicsWidget):
    """GPU-accelerated volcano plot for differential-expression results.

    Up to 100,000 genes, each point has a thin outline in the theme
    background colour, so points that overlap stay distinct. Past that the
    points have no outline, as it slows drawing.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or a mapping of arrays, with numeric ``x`` (log2
        fold change) and ``y`` (``-log10`` p-value) columns. An optional
        ``label`` column supplies gene names for tooltips and top-hit labels. A
        ``y`` of ``inf`` (p = 0) is drawn just above the highest finite value
        and the p-value threshold, and counts as significant. Rows with NaN in
        ``x`` or ``y``, or a ``y`` of ``-inf``, are not drawn, and a warning
        gives their count.
    fc_threshold:
        Absolute log2 fold-change cutoff for calling a hit.
    p_threshold:
        P-value cutoff (applied on the ``-log10`` scale).
    point_size, opacity:
        Point diameter (px) and opacity in ``[0, 1]``.
    x_label, y_label:
        Axis titles.
    label_top_n:
        Number of top up- and down-regulated genes to label. ``math.inf``
        labels every up- and down-regulated gene, as in ``Lollipop``. ``0``
        labels none, and so does NaN. The up and down genes take turns for
        room, most significant first, so neither side loses all its labels.
        Each label goes next to its point, or a little further out with a
        leader line, inside the plot and clear of the other labels and the
        labelled points. When the labels do not all fit, the most significant
        keep theirs: a label with no free place near its point is left out. The
        labels are placed again after each pan and zoom.
    select_labels:
        Optional gene names (one string or a list of them) to label whatever
        their p-value, fold change and ``label_top_n``, matched against the
        ``label`` column. Their labels are placed first, and one with no free
        place next to its point is drawn over the others. A name not in
        ``label`` gives a warning.
    colors:
        Optional mapping that overrides the point colours for up, down and not
        significant (keys ``"up"``, ``"down"``, ``"ns"``). ``None`` keeps the
        defaults.
    show_threshold_lines:
        Draw the fold-change and p-value threshold guide lines. The axes then
        always reach the guides, also when no gene passes.
    bounded_view:
        Keep pan and zoom inside the data: zooming out stops at the view that
        shows all of it, a pan stops at its edges, and zooming in stops at
        1/10,000 of its range. ``False`` lets the view move freely. Either way,
        a double-click or the reset button in the top right corner of the plot
        goes back to the view of all the data.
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
        Initial widget height in CSS pixels.
    link_group:
        Name of a link group: a selection or hover in this plot then shows in
        the other plots of the group, as :func:`~plotomics.link_plots`
        describes. ``None`` (the default) links the plot to none.
    link_key:
        Name of the data column whose values match marks across linked
        plots, such as gene names. ``None`` (the default) takes the ``label``
        column, or the row number when the data has none.
    legend_position:
        Where the legend of the up, down and not significant classes goes:
        ``"none"``, the default, draws none; ``"right"``, in a column right of
        the plot; ``"top"``, in a row above it; or ``"bottom"``, in a row under
        it. Hovering a legend entry fades the genes of the other classes and
        their labels. A click keeps one class picked out until a second click
        on it or a click on empty space.
    title, subtitle, caption:
        Optional text around the plot, each a single string. The title goes
        at the top left in semibold, and the subtitle under it in a muted
        colour, on up to two lines. The caption goes at the bottom left in a
        smaller muted font, such as for the source of the data. The plot
        takes the height they leave, and the PNG and SVG exports keep them.
        ``None``, the default, draws none.

    Notes
    -----
    A click on a point selects it, and a drag with Shift held draws a lasso.
    ``widget.selected`` then holds the 0-based rows of the selected points in
    the data, as a list of ints, and an empty list when a double-click clears
    the selection. Observe it with ``widget.observe(fn, names="selected")``.
    A selection the plot takes from its link group goes there too.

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
        select_labels: Any = None,
        colors: dict | None = None,
        show_threshold_lines: bool = True,
        bounded_view: bool = True,
        theme: dict | None = None,
        height: int = 480,
        link_group: str | None = None,
        link_key: str | None = None,
        legend_position: str = "none",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        x = _column(data, "x")
        y = _column(data, "y")
        if x is None or y is None:
            raise ValueError("`data` must provide `x` and `y` columns.")

        bounded_view = _require_flag(bounded_view, "bounded_view")
        if not isinstance(legend_position, str) or legend_position not in (
            "top",
            "bottom",
            "right",
            "none",
        ):
            raise ValueError(
                '`legend_position` has to be one of "top", "bottom", "right" or "none".'
            )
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
        chosen = _select_labels(select_labels, json_columns.get("label"))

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
            "legendPosition": legend_position,
        }
        if chosen is not None:
            options["selectLabels"] = chosen
        if colors is not None:
            options["colors"] = dict(colors)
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


def _select_labels(select_labels: Any, label: list[str | None] | None) -> Any:
    """The gene names ``select_labels`` gives, checked as R checks them.

    One string counts as one name. A missing entry (None, NaN) is dropped,
    and a name given twice is sent once. A name the ``label`` column lacks
    gives a warning, in the words R uses.
    """
    if select_labels is None:
        return None
    if isinstance(select_labels, str):
        select_labels = [select_labels]
    message = "`select_labels` has to be a list of gene labels."
    try:
        values = list(select_labels)
    except TypeError:
        raise ValueError(message) from None
    texts = _text_or_none(values)
    for value, text in zip(values, texts):
        if text is not None and not isinstance(value, str):
            raise ValueError(message)
    if label is None:
        raise ValueError(
            "`select_labels` names genes by their `label`, so `data` has to "
            "have a `label` column."
        )
    wanted = list(dict.fromkeys(t for t in texts if t is not None))
    known = set(label)
    absent = [name for name in wanted if name not in known]
    if absent:
        warnings.warn(
            f"`select_labels` names {len(absent)} gene(s) not in the `label` "
            f"column: {', '.join(absent[:10])}.",
            stacklevel=3,
        )
    return wanted
