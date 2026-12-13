"""Clustered heatmap widget with dendrograms."""

from __future__ import annotations

import warnings
from typing import Any, Literal, Mapping

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _as_matrix,
    _check_choice,
    _check_labels,
    pack_columns,
)

_METRICS = ("euclidean", "correlation")
_LINKAGES = ("average", "complete", "ward")
_COLORMAPS = ("viridis", "rdbu", "ltc", "ltcdiv")


class Clustermap(PlotomicsWidget):
    """Hierarchically-clustered expression heatmap with dendrograms.

    The plot follows the style of ``seaborn.clustermap`` and Morpheus. The
    matrix is drawn on a GPU or canvas data layer, so large matrices stay
    smooth, and the dendrograms, tick labels and colorbar are vector overlays.
    Agglomerative clustering reorders the rows and columns, so structure
    appears as blocks along the diagonal. A matrix with more rows or columns
    than the plot has pixels is pooled for drawing: each pixel shows the mean
    of the cells under it, so a lone outlier row still shows, fainter the more
    rows share its pixel.

    Clustering builds a full distance matrix, so its cost is at least
    ``O(n^2)`` in the number of rows or columns. Clustering therefore runs
    automatically only when a dimension has at most 2000 leaves. For a larger
    matrix, compute a leaf order (or dendrogram) elsewhere and pass it as
    ``row_linkage`` or ``col_linkage`` to skip clustering. The heatmap itself
    can draw much larger matrices.

    Parameters
    ----------
    matrix:
        A 2D NumPy array or a pandas ``DataFrame``. For a ``DataFrame``, the
        index becomes the row labels and the columns become the column labels.
        Values are packed as ``float32`` and sent in row-major order. A missing
        cell (NaN) is drawn grey, and distances between rows or columns use the
        cells both have, scaled up as R's ``dist()`` does. Where several rows
        or columns share a pixel, the pixel shows the mean of their finite
        cells, so it is grey only when all of them are missing.
    metric:
        Distance metric for clustering: ``"euclidean"`` or ``"correlation"``
        (1 - Pearson correlation).
    linkage:
        Agglomeration method: ``"average"``, ``"complete"`` or ``"ward"``.
        ``"ward"`` is Ward's method as scipy and R's ``ward.D2`` compute it,
        and it assumes the euclidean metric (a warning says so for
        correlation).
    colormap:
        Color ramp: sequential ``"viridis"`` or ``"ltc"`` (an earthy teal to
        sand to rust ramp), or diverging ``"rdbu"`` or ``"ltcdiv"`` (its
        counterpart, neutral cream at the midpoint), whose range is symmetric
        about zero. ``None`` (the default) uses ``"rdbu"`` when ``z_score`` is
        on, so values above and below the row mean get opposite colours, and
        ``"viridis"`` otherwise.
    z_score:
        Standardize each row to mean 0 and sd 1 before coloring.
    cluster_rows, cluster_cols:
        Cluster and reorder the rows or the columns. Ignored for an axis that
        has a precomputed ``row_linkage`` or ``col_linkage``.
    show_row_dendrogram, show_col_dendrogram:
        Draw the row or column dendrogram.
    show_labels:
        Draw the row and column tick labels. They are hidden when the cells get
        too small.
    legend_title:
        Colorbar legend title.
    row_labels, col_labels:
        Explicit labels. They override any labels taken from a DataFrame.
    row_linkage, col_linkage:
        Optional precomputed leaf order or dendrogram, which skips clustering
        on that axis. Either a list of 0-based leaf indices, or a dict with
        ``order`` (0-based) and ``merges`` (each
        ``{"left", "right", "height"}``; leaves are ``0..n-1`` and internal
        node ``k`` is ``n + k``).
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
    >>> import numpy as np
    >>> # Two blocks of rows, one with a raised mean and one with a lowered mean.
    >>> mat = np.vstack([
    ...     np.random.randn(20, 10) + 2,
    ...     np.random.randn(20, 10) - 2,
    ... ])
    >>> Clustermap(mat, colormap="rdbu", z_score=True)  # doctest: +SKIP
    """

    _esm = STATIC / "clustermap.js"

    def __init__(
        self,
        matrix: Any,
        *,
        metric: str = "euclidean",
        linkage: str = "average",
        colormap: Literal["viridis", "rdbu", "ltc", "ltcdiv"] | None = None,
        z_score: bool = False,
        cluster_rows: bool = True,
        cluster_cols: bool = True,
        show_row_dendrogram: bool = True,
        show_col_dendrogram: bool = True,
        show_labels: bool = True,
        legend_title: str = "value",
        row_labels: Any | None = None,
        col_labels: Any | None = None,
        row_linkage: Any | None = None,
        col_linkage: Any | None = None,
        theme: dict | None = None,
        height: int = 560,
        **kwargs: Any,
    ) -> None:
        if metric not in _METRICS:
            raise ValueError(
                "`metric` must be 'euclidean' or 'correlation'."
            )
        if linkage not in _LINKAGES:
            raise ValueError(
                "`linkage` must be 'average', 'complete' or 'ward'."
            )
        if linkage == "ward" and metric != "euclidean":
            warnings.warn(
                "Ward linkage assumes euclidean distances; with "
                f"metric={metric!r} its merge heights have no clear meaning.",
                stacklevel=2,
            )
        if colormap is not None:
            _check_choice(colormap, "colormap", _COLORMAPS)

        arr, inferred_rows, inferred_cols = _as_matrix(matrix)
        if arr.ndim != 2:
            raise ValueError("`matrix` must be 2-dimensional.")
        nrows, ncols = arr.shape
        if nrows == 0 or ncols == 0:
            raise ValueError("`matrix` must contain at least one row and one column.")

        if row_linkage is not None:
            _validate_linkage(row_linkage, int(nrows), "row_linkage")
        if col_linkage is not None:
            _validate_linkage(col_linkage, int(ncols), "col_linkage")

        # Row-major float32 buffer (C-contiguous flatten matches the JS layout).
        try:
            values = np.ascontiguousarray(arr, dtype=np.float32).reshape(-1)
        except (ValueError, TypeError):
            raise ValueError(
                f"`matrix` must be numeric; got dtype {arr.dtype.name}"
            ) from None
        buffer, schema = pack_columns(
            {"values": values}, names={"values": "matrix"}
        )

        meta: dict[str, Any] = {"nrows": int(nrows), "ncols": int(ncols)}
        # A label list of the wrong length would make the browser drop every
        # label without a word, so it fails here, as in Heatmap.
        rlabels = _check_labels(
            row_labels if row_labels is not None else inferred_rows,
            int(nrows),
            "row_labels",
        )
        clabels = _check_labels(
            col_labels if col_labels is not None else inferred_cols,
            int(ncols),
            "col_labels",
        )
        if rlabels is not None:
            meta["rowLabels"] = rlabels
        if clabels is not None:
            meta["colLabels"] = clabels
        if row_linkage is not None:
            meta["rowLinkage"] = row_linkage
        if col_linkage is not None:
            meta["colLinkage"] = col_linkage

        # A None colormap lets the browser pick: "rdbu" for z-scores and
        # "viridis" otherwise.
        options: dict[str, Any] = {
            "metric": metric,
            "linkage": linkage,
            "colormap": colormap,
            "zScore": z_score,
            "clusterRows": cluster_rows,
            "clusterCols": cluster_cols,
            "showRowDendrogram": show_row_dendrogram,
            "showColDendrogram": show_col_dendrogram,
            "showLabels": show_labels,
            "legendTitle": legend_title,
        }
        if theme is not None:
            options["theme"] = theme

        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": {}, "meta": meta},
            options=options,
            _height=height,
            **kwargs,
        )


def _validate_linkage(linkage: Any, n: int, name: str) -> None:
    """Validate a precomputed leaf order / dendrogram against the axis size.

    Accepts either a sequence of 0-based leaf indices, or a mapping with an
    ``order`` key (and an optional list-like ``merges``). The order must be a
    permutation of ``0..n-1``.
    """
    if isinstance(linkage, Mapping):
        if "order" not in linkage:
            raise ValueError(f"`{name}` dict must contain an 'order' key.")
        order = list(linkage["order"])
        merges = linkage.get("merges")
        if merges is not None:
            if not isinstance(merges, (list, tuple)):
                raise ValueError(f"`{name}` 'merges' must be a list.")
            for m in merges:
                if not (
                    isinstance(m, Mapping)
                    and all(k in m for k in ("left", "right", "height"))
                ):
                    raise ValueError(
                        f"`{name}` 'merges' must each supply 'left', 'right' "
                        "and 'height'."
                    )
    else:
        try:
            order = list(linkage)
        except TypeError:
            raise ValueError(
                f"`{name}` must be a sequence of leaf indices or a dict with an "
                "'order' key."
            ) from None

    if len(order) != n:
        raise ValueError(f"`{name}` order has {len(order)} entries; expected {n}.")
    # Integer leaf indices only: accept ints and whole-valued floats (e.g. 2.0),
    # reject fractional floats and strings — matching the R wrapper, so
    # "0","1" or 0.5 are not silently coerced by int().
    cleaned: list[int] = []
    for v in order:
        if isinstance(v, bool):
            raise ValueError(f"`{name}` order must contain integer leaf indices.")
        if isinstance(v, (int, np.integer)):
            cleaned.append(int(v))
        elif isinstance(v, (float, np.floating)) and float(v).is_integer():
            cleaned.append(int(v))
        else:
            raise ValueError(f"`{name}` order must contain integer leaf indices.")
    if sorted(cleaned) != list(range(n)):
        raise ValueError(f"`{name}` order must be a permutation of 0..{n - 1}.")



