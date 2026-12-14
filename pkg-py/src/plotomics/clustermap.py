"""Clustered heatmap widget with dendrograms."""

from __future__ import annotations

import math
import numbers
import warnings
from typing import Any, Literal, Mapping

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _as_matrix,
    _check_choice,
    _check_labels,
    _titles,
    pack_columns,
)

_METRICS = ("euclidean", "correlation")
_LINKAGES = ("average", "complete", "ward")
_COLORMAPS = ("viridis", "rdbu", "ltc", "ltcdiv")
# Clustering runs in the browser, where it holds the page; past this many
# leaves an axis keeps its order.
_MAX_CLUSTER = 1000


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
    ``O(n^2)`` in the number of rows or columns, and it runs in the browser
    while the page waits. Clustering therefore runs automatically only when a
    dimension has at most 1000 leaves, and a warning says when a larger one
    keeps its order. For a larger matrix, cluster it in Python, for example
    with ``scipy.cluster.hierarchy.linkage``, and pass the result as
    ``row_linkage`` or ``col_linkage``. The heatmap itself can draw much
    larger matrices.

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
    vmin, vmax:
        Ends of the colour range, each a single finite number. Values beyond
        an end take its colour. ``None`` takes the end from the data (after
        ``z_score``). For a diverging colormap, and for z-scores, an end given
        alone is mirrored about ``center``.
    center:
        The value that takes the middle colour of a diverging colormap, and of
        z-scores, a single finite number. ``None`` uses 0. A sequential
        colormap ignores it.
    z_score:
        Standardize each row to mean 0 and sd 1 before coloring.
    cluster_rows, cluster_cols:
        Cluster and reorder the rows or the columns. Ignored for an axis that
        has a precomputed ``row_linkage`` or ``col_linkage``.
    show_row_dendrogram, show_col_dendrogram:
        Draw the row or column dendrogram.
    show_labels:
        Draw the row and column tick labels. When the cells are smaller than
        the text, every 2nd, 3rd or 4th label is drawn, and when they are
        smaller still, none.
    legend_title:
        Colorbar legend title.
    row_labels, col_labels:
        Explicit labels. They override any labels taken from a DataFrame.
    row_linkage, col_linkage:
        Optional precomputed leaf order or dendrogram, which skips clustering
        on that axis. A SciPy linkage matrix, such as
        ``scipy.cluster.hierarchy.linkage(matrix)`` for the rows, draws its
        dendrogram. Otherwise a list or array of 0-based leaf indices, or a
        dict with ``order`` (0-based) and ``merges`` (each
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
        vmin: float | None = None,
        vmax: float | None = None,
        center: float | None = None,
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
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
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
        vmin = _finite_or_none(vmin, "vmin")
        vmax = _finite_or_none(vmax, "vmax")
        center = _finite_or_none(center, "center")
        if vmin is not None and vmax is not None and vmax <= vmin:
            raise ValueError("`vmax` has to be greater than `vmin`.")

        arr, inferred_rows, inferred_cols = _as_matrix(matrix)
        if arr.ndim != 2:
            raise ValueError("`matrix` must be 2-dimensional.")
        nrows, ncols = arr.shape
        if nrows == 0 or ncols == 0:
            raise ValueError("`matrix` must contain at least one row and one column.")

        if row_linkage is not None:
            row_linkage = _validate_linkage(row_linkage, int(nrows), "row_linkage")
        if col_linkage is not None:
            col_linkage = _validate_linkage(col_linkage, int(ncols), "col_linkage")
        for axis, size, on, given, arg in (
            ("rows", nrows, cluster_rows, row_linkage, "row_linkage"),
            ("columns", ncols, cluster_cols, col_linkage, "col_linkage"),
        ):
            if on and given is None and size > _MAX_CLUSTER:
                warnings.warn(
                    f"`matrix` has {size} {axis}, more than the {_MAX_CLUSTER} "
                    f"that are clustered in the browser, so the {axis} keep "
                    f"their order. To order them, pass "
                    f"`scipy.cluster.hierarchy.linkage` of them as `{arg}`.",
                    stacklevel=2,
                )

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
        for key, value in (("vmin", vmin), ("vmax", vmax), ("center", center)):
            if value is not None:
                options[key] = value
        if theme is not None:
            options["theme"] = theme

        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": {}, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _finite_or_none(value: Any, name: str) -> float | None:
    """``value`` as a float, None when it is None, else a ValueError."""
    if isinstance(value, np.ndarray) and value.ndim == 0:
        value = value.item()
    if value is None:
        return None
    number = math.nan
    if isinstance(value, numbers.Real) and not isinstance(value, (bool, np.bool_)):
        try:
            number = float(value)
        except (TypeError, ValueError, OverflowError):
            number = math.nan
    if not math.isfinite(number):
        raise ValueError(f"`{name}` has to be a single finite number.")
    return number


def _scipy_linkage(z: np.ndarray, n: int, name: str) -> dict[str, Any]:
    """The leaf order and merges of a SciPy linkage matrix.

    Row ``k`` of the matrix merges nodes ``z[k, 0]`` and ``z[k, 1]`` at
    height ``z[k, 2]``, where a node below ``n`` is a leaf and node ``n + k``
    is the merge of row ``k``: the numbering the browser reads. The leaf
    order walks the tree from the root, left node first, as
    ``scipy.cluster.hierarchy.leaves_list`` does.
    """
    if z.shape != (n - 1, 4):
        raise ValueError(
            f"`{name}` linkage matrix has {z.shape[0]} rows; a matrix with "
            f"{n} leaves on that axis has {n - 1}."
        )
    if not np.all(np.isfinite(z[:, :3])):
        raise ValueError(f"`{name}` linkage matrix has missing values.")
    nodes = z[:, :2]
    if np.any(nodes != np.floor(nodes)) or np.any(nodes < 0):
        raise ValueError(
            f"`{name}` linkage matrix has nodes that are not node numbers."
        )
    merges = [
        {"left": int(a), "right": int(b), "height": float(h)}
        for a, b, h in z[:, :3]
    ]
    for k, m in enumerate(merges):
        if m["left"] >= n + k or m["right"] >= n + k:
            raise ValueError(
                f"`{name}` linkage matrix merges a node in row {k} before it exists."
            )
    order: list[int] = []
    stack = [2 * n - 2] if n > 1 else [0]
    # A malformed matrix can reach a node twice; stop once it has.
    while stack and len(order) <= n:
        node = stack.pop()
        if node < n:
            order.append(node)
        else:
            m = merges[node - n]
            stack.extend((m["right"], m["left"]))
    if sorted(order) != list(range(n)):
        raise ValueError(f"`{name}` linkage matrix does not hold every leaf once.")
    return {"order": order, "merges": merges}


def _validate_linkage(linkage: Any, n: int, name: str) -> list[int] | dict[str, Any]:
    """Check a precomputed leaf order or dendrogram against the axis size.

    Accepts a SciPy linkage matrix, a sequence of 0-based leaf indices, or a
    mapping with an ``order`` key (and an optional list-like ``merges``). The
    order is a permutation of ``0..n-1``. Returns the linkage as the browser
    reads it: the leaf order as a list of ints, or a dict with that order.
    """
    if not isinstance(linkage, Mapping) and getattr(linkage, "ndim", 1) == 2:
        return _scipy_linkage(np.asarray(linkage, dtype=float), n, name)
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
    if isinstance(linkage, Mapping):
        return {**linkage, "order": cleaned}
    return cleaned



