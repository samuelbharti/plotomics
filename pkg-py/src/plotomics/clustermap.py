"""Clustered heatmap widget with dendrograms."""

from __future__ import annotations

import math
import numbers
import warnings
from collections import Counter
from typing import Any, Literal, Mapping

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _as_matrix,
    _category_levels,
    _check_choice,
    _check_legend_position,
    _check_labels,
    _level_colors,
    _text_or_none,
    _titles,
    pack_columns,
)
from .oncoplot import _number_text

_METRICS = ("euclidean", "correlation")
_LINKAGES = ("average", "complete", "ward")
_COLORMAPS = ("viridis", "rdbu", "ltc", "ltcdiv")
# Clustering runs in the browser, where it holds the page; past this many
# leaves an axis keeps its order (MAX_CLUSTER_N in clustermap-cluster.ts).
_MAX_CLUSTER = 3000


class Clustermap(PlotomicsWidget):
    """Hierarchically-clustered expression heatmap with dendrograms.

    The plot follows the style of ``seaborn.clustermap`` and Morpheus. The
    matrix is drawn on a canvas, so large matrices stay interactive, and the
    dendrograms, tick labels and colour bar are vector overlays. Agglomerative
    clustering reorders the rows and columns, so structure appears as blocks
    along the diagonal. A matrix with more rows or columns than the plot has
    pixels is pooled for drawing: each pixel shows the mean of the cells under
    it, so a lone outlier row still shows, fainter the more rows share its
    pixel.

    Clustering builds a full distance matrix, so its time and memory grow
    with the square of the number of rows or columns, and it runs in the
    browser while the page waits: 3000 rows of 200 values take about a
    second. Clustering therefore runs automatically only when a dimension has
    at most 3000 leaves, and a warning says when a larger one keeps its
    order. For a larger matrix, cluster it in Python, for example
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
        Colour ramp: sequential ``"viridis"`` or ``"ltc"`` (an earthy teal to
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
        Standardise each row to mean 0 and sd 1 before colouring.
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
        Colour bar legend title.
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
    row_split, col_split:
        Split the rows or the columns into groups, with a gap of
        ``split_gap`` px between two groups. A single whole number k cuts the
        dendrogram into k groups, as R's ``cutree()`` does: the dendrogram
        stays whole, grey above the cut, and the branches of each group take
        a colour of the theme's categorical palette. A cut needs a dendrogram
        on that axis: the axis has to be clustered, with at most 3000 rows or
        columns, or have a ``row_linkage`` or ``col_linkage`` with merges.
        Otherwise a sequence with one group label per row (or column), such
        as a column of ``row_annotations``: the rows are clustered inside
        each group, and each group gets a dendrogram of its own, in its
        colour. The groups are clustered smallest first, while together they
        take about as long as 3000 rows clustered at once: the time grows
        with the square of a group's size, so four groups of 1500 rows cost
        as much as one of 3000. A group past that, or of more than 3000 rows,
        keeps its order, with a warning. A dict, or a pandas Series whose
        index names the rows, is matched to the row (or column) labels. The
        groups follow the categories of a pandas Categorical, else the sorted
        values; a missing label makes the group ``"NA"``, drawn last. With a
        ``row_linkage``, the rows of each group keep the order of the linkage
        and no dendrogram is drawn. ``None`` (the default) does not split.
    split_gap:
        The gap between two groups of a split, in px: a single number of 0
        or more. The gaps take at most a quarter of the heatmap's height or
        width.
    row_annotations, col_annotations:
        Annotation variables of the rows or the columns: a pandas
        ``DataFrame`` with one row per row (or column) of ``matrix``, each
        column a variable, or a dict of sequences keyed by variable name. A
        ``DataFrame`` index of names, or a Series in the dict whose index
        names the rows, is matched to the row (or column) labels of
        ``matrix``; otherwise the values are taken in order. Each variable is
        drawn as a strip of coloured cells: row strips right of the heatmap,
        named under it, and column strips above it, named on the right.
        Text, a pandas Categorical or bool values take the theme's
        categorical palette, in the order of the categories or of the sorted
        values; numbers take a light to dark purple ramp. A missing value is
        grey. Each variable gets an entry in the legend, under the colour
        bar, and the tooltip gives its value.
    annotation_colors:
        Colours of the annotation variables: a dict keyed by variable name.
        For categories, a dict of colours keyed by level, every level needing
        one, or a list of colours in level order. For numbers, a list of two
        or more colours, from the low end of the ramp to the high end.
    legend_position:
        Where the legend goes: the colour bar, the groups of each split and
        an entry per annotation. ``"right"``, the default, in columns right of
        the heatmap, at most 45% of the width; ``"top"`` or ``"bottom"``, in
        rows above or below the plot, at most 30% of the height, which gives
        the heatmap the full width; or ``"none"``. A long list of levels ends
        with a "+N more" line, and when even that leaves no room, the groups
        go first.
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
    >>> # Cut the rows into two groups, and draw two annotations of the samples.
    >>> samples = {
    ...     "batch": ["A"] * 5 + ["B"] * 5,
    ...     "depth": list(range(10, 30, 2)),
    ... }
    >>> Clustermap(
    ...     mat,
    ...     colormap="rdbu",
    ...     z_score=True,
    ...     row_split=2,
    ...     col_annotations=samples,
    ...     annotation_colors={"batch": {"A": "#4E79A7", "B": "#F28E2B"}},
    ... )  # doctest: +SKIP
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
        row_split: Any | None = None,
        col_split: Any | None = None,
        split_gap: float = 4,
        row_annotations: Any | None = None,
        col_annotations: Any | None = None,
        annotation_colors: Mapping[str, Any] | None = None,
        legend_position: str = "right",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        if metric not in _METRICS:
            raise ValueError(
                "`metric` has to be 'euclidean' or 'correlation'."
            )
        if linkage not in _LINKAGES:
            raise ValueError(
                "`linkage` has to be 'average', 'complete' or 'ward'."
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
            raise ValueError("`matrix` has to be 2-dimensional.")
        nrows, ncols = arr.shape
        if nrows == 0 or ncols == 0:
            raise ValueError("`matrix` has to hold at least one row and one column.")

        if row_linkage is not None:
            row_linkage = _validate_linkage(row_linkage, int(nrows), "row_linkage")
        if col_linkage is not None:
            col_linkage = _validate_linkage(col_linkage, int(ncols), "col_linkage")
        gap = _finite_or_none(split_gap, "split_gap", "a single number of 0 or more")
        if gap is None or gap < 0:
            raise ValueError("`split_gap` has to be a single number of 0 or more.")
        # Labels name the rows and columns for a split or an annotation given
        # by name.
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
        row_split = _split(
            row_split, int(nrows), rlabels, "row", "row_split", cluster_rows,
            row_linkage,
        )
        col_split = _split(
            col_split, int(ncols), clabels, "column", "col_split", cluster_cols,
            col_linkage,
        )
        for axis, size, on, given, arg, split in (
            ("rows", nrows, cluster_rows, row_linkage, "row_linkage", row_split),
            ("columns", ncols, cluster_cols, col_linkage, "col_linkage", col_split),
        ):
            if not on or given is not None:
                continue
            if isinstance(split, dict):
                # A split by labels clusters each group alone, within about
                # the time of _MAX_CLUSTER leaves.
                left = _unclustered(split["values"])
                if left:
                    warnings.warn(
                        f"The split has {left} {axis} in groups that keep their "
                        "order: the browser clusters the groups smallest first, "
                        "while together they take about as long as "
                        f"{_MAX_CLUSTER} {axis} clustered at once, and none of "
                        f"more than {_MAX_CLUSTER}.",
                        stacklevel=2,
                    )
            elif size > _MAX_CLUSTER:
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
                f"`matrix` has to be numeric; got dtype {arr.dtype.name}."
            ) from None
        buffer, schema = pack_columns(
            {"values": values}, names={"values": "matrix"}
        )

        if annotation_colors is not None and not isinstance(
            annotation_colors, Mapping
        ):
            raise ValueError(
                "`annotation_colors` has to be a dict of colours keyed by "
                "annotation name."
            )
        colors = {str(k): v for k, v in (annotation_colors or {}).items()}
        row_tracks = _annotations(
            row_annotations, int(nrows), rlabels, "row", "row_annotations", colors
        )
        col_tracks = _annotations(
            col_annotations, int(ncols), clabels, "column", "col_annotations", colors
        )
        named = {t["name"] for t in row_tracks + col_tracks}
        unknown = [k for k in colors if k not in named]
        if unknown:
            raise ValueError(
                "`annotation_colors` names no annotation: "
                + ", ".join(unknown[:5])
                + "."
            )

        meta: dict[str, Any] = {"nrows": int(nrows), "ncols": int(ncols)}
        # A label list of the wrong length would make the browser drop every
        # label without a word, so it fails above, as in Heatmap.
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
        if row_split is not None:
            options["rowSplit"] = row_split
        if col_split is not None:
            options["colSplit"] = col_split
        options["splitGap"] = gap
        if row_tracks:
            options["rowAnnotations"] = row_tracks
        if col_tracks:
            options["colAnnotations"] = col_tracks
        if theme is not None:
            options["theme"] = theme
        options["legendPosition"] = _check_legend_position(legend_position)

        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": {}, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _finite_or_none(
    value: Any, name: str, what: str = "a single finite number"
) -> float | None:
    """``value`` as a float, None when it is None, else a ValueError.

    ``what`` says what the value has to be, in the error.
    """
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
        raise ValueError(f"`{name}` has to be {what}.")
    return number


def _is_number(v: Any) -> bool:
    """Whether ``v`` is one real number, and not a bool."""
    return isinstance(v, numbers.Real) and not isinstance(v, (bool, np.bool_))


def _by_name(
    values: Any, labels: list[str | None] | None, owner: str, axis: str
) -> list[Any] | None:
    """The values of a dict or a pandas Series in the order of ``labels``.

    A dict is matched by key. A Series is matched when its index names the
    rows (or columns): an index of text, or one that shares a name with
    ``labels``; a row-number index, as left by filtering a table, gives None,
    so the values are read in order. None as well when ``labels`` is None or
    ``values`` is neither.
    """
    if labels is None:
        return None
    keyed = None
    if isinstance(values, Mapping):
        keyed = {str(k): v for k, v in values.items()}
    elif hasattr(values, "tolist") and hasattr(values, "index"):
        index = values.index
        if type(index).__name__ == "RangeIndex":
            return None
        names = [str(k) for k in index]
        kind = getattr(getattr(index, "dtype", None), "kind", "O")
        if kind in "iu" and not set(names) & set(labels):
            return None
        keyed = dict(zip(names, values.tolist()))
    if keyed is None:
        return None
    missing = [lab for lab in labels if lab not in keyed]
    if missing:
        raise ValueError(
            f"{owner} has no label for {axis}(s): "
            + ", ".join(str(m) for m in missing[:5])
            + "."
        )
    return [keyed[lab] for lab in labels]


def _split(
    split: Any,
    n: int,
    labels: list[str | None] | None,
    axis: str,
    arg: str,
    cluster: bool,
    linkage: Any,
) -> int | dict[str, list[str | None]] | None:
    """A split of one axis as the browser reads it, as R's ``clustermap()``.

    A single whole number is a number of groups to cut the dendrogram into.
    A sequence gives a group label per row (or column), sent with the group
    order.
    """
    if split is None:
        return None
    if isinstance(split, np.ndarray) and split.ndim == 0:
        split = split.item()
    if _is_number(split):
        k = float(split)
        if not math.isfinite(k) or not k.is_integer() or k < 1:
            raise ValueError(
                f"`{arg}` has to be a whole number of groups, 1 or more, or one "
                f"label per {axis}."
            )
        if k > n:
            raise ValueError(
                f"`{arg}` asks for {int(k)} groups, but `matrix` has {n} {axis}s."
            )
        if linkage is None:
            tree = bool(cluster) and n <= _MAX_CLUSTER
        else:
            tree = isinstance(linkage, Mapping) and bool(linkage.get("merges"))
        if k > 1 and not tree:
            raise ValueError(
                f"`{arg}` as a number cuts the {axis} dendrogram, and there is "
                f"none: cluster the {axis}s (at most {_MAX_CLUSTER}), or pass a "
                "linkage with merges."
            )
        return int(k)
    if isinstance(split, str):
        split = [split]
    if isinstance(split, (bool, np.bool_)) or not hasattr(split, "__iter__"):
        raise ValueError(
            f"`{arg}` has to be a number of groups or a sequence of one label "
            f"per {axis}."
        )
    levels = _category_levels(split)
    raw = _by_name(split, labels, f"`{arg}`", axis)
    if raw is None:
        raw = list(split.values()) if isinstance(split, Mapping) else list(split)
    if len(raw) != n:
        raise ValueError(f"`{arg}` has {len(raw)} labels; `matrix` has {n} {axis}s.")
    if levels is not None:
        values = _text_or_none(raw)
    else:
        values, numeric = _labels_of(raw)
        if numeric is not None:
            levels = [
                _number_text(v) for v in sorted({v for v in numeric if v is not None})
            ]
        else:
            levels = sorted({v for v in values if v is not None})
    return {"values": values, "levels": levels}


def _unclustered(values: list[str | None], max_n: int = _MAX_CLUSTER) -> int:
    """How many rows (or columns) of a split by labels keep their order.

    The browser clusters the groups of 2 to ``max_n`` members smallest
    first, while the sum of their sizes squared stays within 1.25 times
    ``max_n`` squared (``clusteredGroups`` in ``clustermap-groups.ts``), so
    the groups hold the page about as long as one axis of ``max_n`` leaves
    at most. The other groups of two or more keep their order.
    """
    sizes = [c for c in Counter(values).values() if c >= 2]
    budget = 1.25 * max_n**2
    used = 0
    clustered = 0
    for c in sorted(c for c in sizes if c <= max_n):
        if used + c**2 > budget:
            break
        used += c**2
        clustered += c
    return sum(sizes) - clustered


def _labels_of(raw: list[Any]) -> tuple[list[str | None], list[float | None] | None]:
    """Text of each label, and the labels as numbers when they all are.

    Labels are numbers when every one that is not missing is a real number,
    and not a bool; a whole number reads "1", not "1.0", as R writes it.
    """
    text = _text_or_none(raw)
    nums: list[float | None] = []
    for v, t in zip(raw, text):
        if hasattr(v, "as_py"):
            v = v.as_py()
        if t is None:
            nums.append(None)
        elif _is_number(v):
            nums.append(float(v))
        else:
            return text, None
    if all(v is None for v in nums):
        return text, None
    return [None if v is None else _number_text(v) for v in nums], nums


def _annotations(
    ann: Any,
    n: int,
    labels: list[str | None] | None,
    axis: str,
    arg: str,
    colors: dict[Any, Any],
) -> list[dict[str, Any]]:
    """Annotation variables of one axis as the browser reads them.

    Each variable becomes a dict with ``name`` and ``values``, plus
    ``levels`` for categories and ``colors`` when ``colors`` names it.
    """
    if ann is None:
        return []
    is_frame = hasattr(ann, "columns") and hasattr(ann, "index")
    if not hasattr(ann, "columns") and not isinstance(ann, Mapping):
        raise ValueError(
            f"`{arg}` has to be a DataFrame with one row per {axis} of `matrix`, "
            "or a dict of sequences keyed by variable name."
        )
    rows = None
    if is_frame:
        rows = _frame_rows(ann, n, labels, arg, axis)
        columns = {str(c): ann[c] for c in ann.columns}
    elif isinstance(ann, Mapping):
        columns = {str(k): v for k, v in ann.items()}
    else:
        # A table without an index, such as a polars DataFrame, is read in
        # order.
        columns = {str(c): ann[c] for c in ann.columns}
    out = []
    for name, col in columns.items():
        kind = getattr(getattr(col, "dtype", None), "kind", "")
        if kind in ("m", "M"):
            raise ValueError(
                f"`{arg}` column '{name}' has to hold numbers, text, a category "
                "or true and false values."
            )
        levels = _category_levels(col)
        # A frame column of plain numbers is read without a loop in Python.
        nums = None
        if rows is not None and levels is None:
            nums = _frame_numbers(col, rows)
        raw: list[Any] = []
        if nums is None and rows is not None:
            every = col.tolist() if hasattr(col, "tolist") else list(col)
            raw = [every[i] for i in rows]
        elif nums is None:
            if isinstance(col, (str, bytes)) or not hasattr(col, "__iter__"):
                raise ValueError(
                    f"`{arg}` entry '{name}' has to be a sequence of one value "
                    f"per {axis}."
                )
            raw = _by_name(col, labels, f"`{arg}` entry '{name}'", axis)
            if raw is None:
                raw = col.tolist() if hasattr(col, "tolist") else list(col)
            if len(raw) != n:
                raise ValueError(
                    f"`{arg}` entry '{name}' has {len(raw)} values; `matrix` "
                    f"has {n} {axis}s."
                )
        given = colors.get(name)
        if isinstance(given, str):
            given = [given]
        if nums is None and levels is None:
            nums = _numbers_of(raw)
        if nums is not None:
            track: dict[str, Any] = {"name": name, "values": nums}
            if given is not None:
                if isinstance(given, Mapping):
                    given = list(given.values())
                given = [str(c) for c in given]
                if len(given) < 2:
                    raise ValueError(
                        f"`annotation_colors` for '{name}' has to give two or "
                        f"more colours, from low to high, as '{name}' holds "
                        "numbers."
                    )
                track["colors"] = given
            out.append(track)
            continue
        values = _text_or_none(raw)
        if levels is None:
            levels = sorted({v for v in values if v is not None})
        track = {"name": name, "values": values, "levels": levels}
        if given is not None:
            track["colors"] = _level_colors(
                given, levels, f"`annotation_colors` for '{name}'"
            )
        out.append(track)
    return out


def _frame_rows(
    frame: Any, n: int, labels: list[str | None] | None, arg: str, axis: str
) -> list[int]:
    """The row of ``frame`` for each row (or column) of the matrix.

    An index of names is matched to ``labels``; a row-number index, or a
    matrix without labels, takes the rows in order.
    """
    index = frame.index
    names = [str(k) for k in index]
    kind = getattr(getattr(index, "dtype", None), "kind", "O")
    by_name = (
        labels is not None
        and type(index).__name__ != "RangeIndex"
        and (kind not in "iu" or bool(set(names) & set(labels)))
    )
    if by_name:
        where = {}
        for i, k in enumerate(names):
            where.setdefault(k, i)
        missing = [lab for lab in labels if lab not in where]
        if missing:
            raise ValueError(
                f"`{arg}` has no row for {axis}(s): "
                + ", ".join(str(m) for m in missing[:5])
                + "."
            )
        return [where[lab] for lab in labels]
    if len(names) != n:
        raise ValueError(f"`{arg}` has {len(names)} rows; `matrix` has {n} {axis}s.")
    return list(range(n))


def _frame_numbers(col: Any, rows: list[int]) -> list[float | None] | None:
    """A column of plain numpy numbers, in the order of ``rows``, as
    ``_numbers_of`` reads it, with no loop in Python.

    None for any other column, such as text, booleans, a pandas nullable
    type or a polars Series, and for a column with no value at all; the
    caller then reads it value by value.
    """
    dtype = getattr(col, "dtype", None)
    if not isinstance(dtype, np.dtype) or dtype.kind not in "iuf":
        return None
    arr = np.asarray(col, dtype=np.float64)[np.asarray(rows, dtype=np.intp)]
    if np.isnan(arr).all():
        return None
    out = arr.astype(object)
    out[~np.isfinite(arr)] = None
    return out.tolist()


def _numbers_of(raw: list[Any]) -> list[float | None] | None:
    """The values as numbers, a missing or infinite one None, or None for text.

    Values are numbers when every value that is not missing (None, NaN,
    pandas NA) is a real number, and not a bool.
    """
    out: list[float | None] = []
    seen = False
    for v, t in zip(raw, _text_or_none(raw)):
        if hasattr(v, "as_py"):
            v = v.as_py()
        if t is None:
            out.append(None)
        elif _is_number(v):
            x = float(v)
            out.append(x if math.isfinite(x) else None)
            seen = True
        else:
            return None
    return out if seen else None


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
            raise ValueError(
                f"`{name}` has to have an `order` entry (0-based leaf order)."
            )
        order = list(linkage["order"])
        merges = linkage.get("merges")
        if merges is not None:
            if not isinstance(merges, (list, tuple)):
                raise ValueError(f"`{name}['merges']` has to be a list.")
            for m in merges:
                if not (
                    isinstance(m, Mapping)
                    and all(k in m for k in ("left", "right", "height"))
                ):
                    raise ValueError(
                        f"Each entry of `{name}['merges']` has to have `left`, "
                        "`right` and `height`."
                    )
    else:
        try:
            order = list(linkage)
        except TypeError:
            raise ValueError(
                f"`{name}` has to be a sequence of leaf indices or a dict with "
                "an `order` entry."
            ) from None

    if len(order) != n:
        raise ValueError(
            f"`{name}` leaf order has {len(order)} entries; expected {n}."
        )
    # Integer leaf indices only: accept ints and whole-valued floats (e.g. 2.0),
    # reject fractional floats and strings, as the R wrapper does, so
    # "0","1" or 0.5 are not silently coerced by int().
    cleaned: list[int] = []
    for v in order:
        if isinstance(v, bool):
            raise ValueError(f"`{name}` leaf order has to hold integers.")
        if isinstance(v, (int, np.integer)):
            cleaned.append(int(v))
        elif isinstance(v, (float, np.floating)) and float(v).is_integer():
            cleaned.append(int(v))
        else:
            raise ValueError(f"`{name}` leaf order has to hold integers.")
    if sorted(cleaned) != list(range(n)):
        raise ValueError(
            f"`{name}` leaf order has to be a length-{n} permutation of "
            f"0..{n - 1}."
        )
    if isinstance(linkage, Mapping):
        return {**linkage, "order": cleaned}
    return cleaned



