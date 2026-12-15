"""Expression heatmap widget."""

from __future__ import annotations

from typing import Any, Literal

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _as_matrix,
    _check_choice,
    _check_legend_position,
    _check_labels,
    _titles,
    pack_columns,
)
from .link import _heatmap_link_key, _link_group

_COLORMAPS = ("viridis", "rdbu", "ltc", "ltcdiv")


class Heatmap(PlotomicsWidget):
    """GPU-accelerated heatmap for large expression matrices (samples x genes).

    The matrix is packed as a single row-major ``float32`` column, uploaded to
    the GPU as one texture and colormapped in a fragment shader, so matrices
    with a million or more cells stay interactive under pan and zoom. The
    colour bar legend and the row and column tick labels are drawn as vector
    overlays.

    A matrix with more rows or columns than the plot has pixels is pooled for
    drawing: each pixel shows the mean of the cells under it, so a lone outlier
    row still shows, fainter the more rows share its pixel. A matrix with more
    rows or columns than the GPU's texture limit is averaged in blocks of two
    or more rows (or columns) to fit. When the view is zoomed in far enough
    that each row and column in it has a pixel of its own, it shows every row
    and column once it stops moving.

    A click on a row label selects that row, and a click with Shift, Ctrl or
    Cmd held adds it to the selection or takes it out. The rows not selected
    fade, and ``widget.selected`` holds the 0-based rows selected, also for a
    selection the plot takes from its link group. With
    ``link_key="column"`` the column labels select columns.

    In R this plot is ``bioheatmap()``, with the alias
    ``heatmap_plotomics()``. A function named ``heatmap()`` would mask
    ``stats::heatmap()`` when the R package is attached. Python has no such
    clash, so the class keeps the name ``Heatmap``.

    Parameters
    ----------
    matrix:
        A 2-D ``numpy`` array, nested list or ``pandas`` DataFrame of shape
        ``(nrows, ncols)``. For a DataFrame, the index becomes the row labels
        and the columns become the column labels. A missing cell (NaN, or NA
        in a nullable column) is drawn grey and left out of the colour range
        and the z-score. Where several rows or columns share a pixel, the
        pixel shows the mean of their finite cells, so it is grey only when
        all of them are missing.
    colormap:
        Colour ramp: sequential ``"viridis"`` or ``"ltc"`` (an earthy teal to
        sand to rust ramp), or diverging ``"rdbu"`` or ``"ltcdiv"`` (its
        counterpart, neutral cream at the midpoint). ``None`` (the default)
        uses ``"rdbu"`` when ``z_score`` is on, so values above and below the
        row mean get opposite colours, and ``"viridis"`` otherwise.
    z_score:
        If ``True``, each row is z-score normalised before colouring.
    vmin, vmax:
        Lower and upper clamp of the colour domain. ``None`` (the default)
        auto-scales from the data. For a diverging colormap the auto domain is
        symmetric about zero, and a positive ``vmax`` or a negative ``vmin``
        given alone is mirrored about zero, so zero keeps the neutral colour.
    show_colorbar:
        Draw the colour bar legend.
    legend_title:
        Colour bar title. ``None`` (the default) uses ``"value"``, or
        ``"z-score"`` when ``z_score=True``.
    row_labels, col_labels:
        Optional explicit labels. They override any labels taken from a
        DataFrame.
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
        What the heatmap matches with the marks of linked plots: ``"row"``
        (the default when ``None``) its rows, by their labels, or
        ``"column"`` its columns, by their labels.
    legend_position:
        Where the colour bar goes: ``"right"``, the default, upright beside
        the matrix; ``"top"`` or ``"bottom"``, flat in a band above the matrix
        or under its column labels, which gives the matrix the full width; or
        ``"none"``, as ``show_colorbar=False``.
    title, subtitle, caption:
        Optional text around the plot, each a single string. The title goes
        at the top left in semibold, and the subtitle under it in a muted
        colour, on up to two lines. The caption goes at the bottom left in a
        smaller muted font, such as for the source of the data. The plot
        takes the height they leave, and the PNG and SVG exports keep them.
        ``None``, the default, draws none.

    Examples
    --------
    >>> import numpy as np
    >>> m = np.random.randn(1000, 1000).astype(np.float32)
    >>> Heatmap(m, z_score=True)  # doctest: +SKIP
    """

    _esm = STATIC / "heatmap.js"

    def __init__(
        self,
        matrix: Any,
        *,
        colormap: Literal["viridis", "rdbu", "ltc", "ltcdiv"] | None = None,
        z_score: bool = False,
        vmin: float | None = None,
        vmax: float | None = None,
        show_colorbar: bool = True,
        legend_title: str | None = None,
        row_labels: list[str] | None = None,
        col_labels: list[str] | None = None,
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
        if colormap is not None:
            _check_choice(colormap, "colormap", _COLORMAPS)
        link_group = _link_group(link_group)
        link_key = _heatmap_link_key(link_key)

        # A DataFrame gives its labels; a nested list or array gives none.
        arr, inferred_rows, inferred_cols = _as_matrix(matrix)
        if row_labels is None:
            row_labels = inferred_rows
        if col_labels is None:
            col_labels = inferred_cols
        if arr.ndim != 2:
            raise ValueError("`matrix` has to be a 2-D array or DataFrame.")
        nrows, ncols = int(arr.shape[0]), int(arr.shape[1])
        if nrows == 0 or ncols == 0:
            raise ValueError("`matrix` has to hold at least one row and one column.")

        # Row-major flatten: element (r, c) at index r * ncols + c.
        values = np.ascontiguousarray(arr).reshape(-1)
        buffer, schema = pack_columns(
            {"values": values}, names={"values": "matrix"}
        )

        meta: dict[str, Any] = {"nrows": nrows, "ncols": ncols}
        rlabels = _check_labels(row_labels, nrows, "row_labels")
        clabels = _check_labels(col_labels, ncols, "col_labels")
        if rlabels is not None:
            meta["rowLabels"] = rlabels
        if clabels is not None:
            meta["colLabels"] = clabels

        # A None colormap lets the browser pick: "rdbu" for z-scores and
        # "viridis" otherwise.
        options: dict[str, Any] = {
            "colormap": colormap,
            "zScore": z_score,
            "vmin": vmin,
            "vmax": vmax,
            "showColorbar": show_colorbar,
            # None asks the browser for its default title.
            "legendTitle": legend_title,
        }
        if theme is not None:
            options["theme"] = theme
        if link_group is not None:
            options["linkGroup"] = link_group
        if link_key is not None:
            options["linkKey"] = link_key
        options["legendPosition"] = _check_legend_position(legend_position)

        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": {}, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )
