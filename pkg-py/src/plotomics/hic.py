"""Hi-C contact matrix widget."""

from __future__ import annotations

import math
import numbers
import warnings
from collections.abc import Callable
from typing import Any, Literal

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _check_choice,
    _check_legend_position,
    _column,
    _titles,
    pack_columns,
)

_COLORMAPS = ("viridis", "rdbu", "ltc", "ltcdiv")


class HiC(PlotomicsWidget):
    """GPU-accelerated Hi-C chromatin contact map.

    The contact matrix is normalised to an 8-bit texture and drawn as one WebGL
    quad, and the fragment shader applies the colormap, so panning and zooming
    stay interactive on very large matrices. A precomputed level-of-detail
    pyramid keeps interaction fast when zoomed out. Genomic coordinate ticks
    and the colour bar are vector overlays. No tile server is needed.

    Parameters
    ----------
    matrix:
        Either a 2-D square array of contact counts (dense), as a NumPy array
        or a nested list of rows, a square SciPy sparse matrix or array, or a
        COO-like triplet of ``(i, j, v)`` for the sparse form. A triplet can be
        given as a tuple ``(i, j, v)``, a mapping with keys ``i``/``j``/``v``
        (e.g. a DataFrame), or through the ``i``, ``j`` and ``v`` keyword
        arguments. A list of three sequences is also read as a triplet, unless
        it is a 3x3 nested list, which is read as a dense matrix. For a
        three-contact triplet, pass a tuple or the keywords. Triplet indices
        count bins from 0, so the first bin is 0. Indices that count from 1
        put every contact one bin off: subtract 1 from them, or pass the
        sparse matrix itself. A triplet whose smallest index is 1 gives a
        warning.
    n:
        Number of bins per axis. Required for the sparse form when it cannot be
        inferred from ``max(i, j) + 1``; ignored for a dense or a SciPy sparse
        matrix.
    bin_size:
        Genomic bin size in base pairs, a positive number. It labels the axes
        in bp, kb or Mb. ``None`` labels the axes by bin index.
    start:
        Genomic coordinate in base pairs where the first bin starts, a single
        number of 0 or more. The axes and the tooltip then read
        ``start + bin * bin_size``. It needs ``bin_size``. ``None`` starts at
        0.
    chrom:
        Optional chromosome name shown as the axis title.
    colormap:
        Colormap for intensity: sequential ``"viridis"`` (default) or ``"ltc"``
        (an earthy teal to sand to rust ramp), or diverging ``"rdbu"`` or
        ``"ltcdiv"`` (its counterpart, neutral cream at the midpoint). A
        diverging colormap puts its middle colour on 0, or on 1 with the log
        transform, as for observed/expected ratios.
    transform:
        Intensity transform. ``"log"`` (default) colours the log10 of each
        value, from the smallest positive value (or ``vmin``) up, and the
        colour bar reads the values themselves; a value of 0 or less is
        background. ``"linear"`` colours the values as they are.
    vmax:
        Upper clip of the intensity scale: a finite number greater than
        ``vmin``, and greater than 0 with the log transform. ``None`` picks a
        high percentile automatically.
    vmax_percentile:
        Percentile in (0, 1] used to pick ``vmax`` when ``vmax`` is ``None``.
        ``None`` uses the component default.
    vmin:
        Lower clip of the intensity scale, a finite number. With the log
        transform, or when ``vmin`` is 0 or more, values at or below it are
        drawn as background. With the linear transform and a negative
        ``vmin`` (for example observed/expected log2 ratios), values below it
        take the lowest colour. ``None`` picks it: 0 on the linear scale, the
        smallest positive value on the log scale, and for a diverging colormap
        the mirror of ``vmax`` about the middle.
    symmetric:
        Mirror sparse ``i``/``j``/``v`` entries across the diagonal: ``True``
        or ``False``.
    label:
        Axis title (overrides ``chrom`` when set).
    legend_title:
        Title of the colour bar, a single string. ``None`` writes
        "contacts (log)" with the log transform and "contacts" otherwise.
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
    legend_position:
        Where the colour bar goes: ``"right"``, the default, upright beside
        the map and as tall as it; ``"top"`` or ``"bottom"``, flat in a band
        above the map or under its axis; or ``"none"``.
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
    >>> n = 256
    >>> d = np.abs(np.subtract.outer(np.arange(n), np.arange(n)))
    >>> m = 1000 / (d + 1) ** 1.2 + np.random.rand(n, n)
    >>> m = (m + m.T) / 2  # symmetrize
    >>> HiC(m, bin_size=10_000, chrom="chr1")  # doctest: +SKIP

    >>> # sparse COO form
    >>> HiC((np.array([0, 1]), np.array([1, 2]), np.array([5.0, 3.0])), n=3)  # doctest: +SKIP
    """

    _esm = STATIC / "hic.js"

    def __init__(
        self,
        matrix: Any = None,
        *,
        i: Any = None,
        j: Any = None,
        v: Any = None,
        n: int | None = None,
        bin_size: float | None = None,
        start: float | None = None,
        chrom: str | None = None,
        colormap: Literal["viridis", "rdbu", "ltc", "ltcdiv"] = "viridis",
        transform: str = "log",
        vmax: float | None = None,
        vmax_percentile: float | None = None,
        vmin: float | None = None,
        symmetric: bool = True,
        label: str | None = None,
        legend_title: str | None = None,
        theme: dict | None = None,
        height: int = 480,
        legend_position: str = "right",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        if transform not in ("log", "linear"):
            raise ValueError("`transform` has to be 'log' or 'linear'.")
        _check_choice(colormap, "colormap", _COLORMAPS)
        bin_size = _number(
            bin_size, "bin_size", "a single positive number", lambda v: v > 0
        )
        if start is not None:
            try:
                start = _number(start, "start", ok=lambda v: v >= 0)
            except ValueError:
                raise ValueError(
                    "`start` has to be a single number of 0 or more."
                ) from None
            if bin_size is None:
                raise ValueError("`start` needs `bin_size`.")
        if legend_title is not None and not isinstance(legend_title, str):
            raise ValueError("`legend_title` has to be a single string.")
        vmin = _number(vmin, "vmin")
        vmax = _number(vmax, "vmax")
        vmax_percentile = _number(
            vmax_percentile, "vmax_percentile", "in (0, 1]", lambda v: 0 < v <= 1
        )
        # A vmax at or below the bottom of the scale leaves every cell
        # background.
        if vmax is not None:
            if vmax <= (0.0 if vmin is None else vmin):
                raise ValueError("`vmax` has to be greater than `vmin`.")
            if transform == "log" and vmax <= 0:
                raise ValueError(
                    "`vmax` has to be greater than 0 with the log transform."
                )
        if isinstance(symmetric, np.ndarray) and symmetric.ndim == 0:
            symmetric = symmetric.item()
        if not isinstance(symmetric, (bool, np.bool_)):
            raise ValueError("`symmetric` has to be a single true or false value.")

        columns: dict[str, Any] = {}

        # Resolve the sparse triplet from any of the accepted shapes. A SciPy
        # sparse matrix counts from 0 and states its size.
        from_sparse = False
        if i is None and j is None and v is None and matrix is not None:
            sparse = _sparse_triplet(matrix)
            if sparse is not None:
                i, j, v, n = sparse
                from_sparse = True
            else:
                i, j, v = _extract_triplet(matrix)

        if i is not None and j is not None and v is not None:
            # A contact with no row or no column index has no cell. Read as
            # whole numbers, None stopped with a message that `i` was not
            # numeric, and NaN became -2147483648. R stops with the same
            # message as this one.
            for name, values in (("i", i), ("j", j)):
                bad = int(
                    np.count_nonzero(~np.isfinite(_numeric(values, name, np.float64)))
                )
                if bad:
                    raise ValueError(
                        f"`{name}` has {bad} missing or infinite value(s); "
                        "every contact needs an `i` and a `j` index."
                    )
            i_arr = _numeric(i, "i", np.int32)
            j_arr = _numeric(j, "j", np.int32)
            v_arr = _numeric(v, "v", np.float32)
            # Empty triplet: stop here instead of building an n=0 matrix.
            if i_arr.size == 0:
                raise ValueError(
                    "`matrix` has to hold at least one contact."
                    if from_sparse
                    else "The sparse triplet `i`, `j`, `v` has to hold at least "
                    "one contact."
                )
            if not (i_arr.size == j_arr.size == v_arr.size):
                raise ValueError(
                    "All columns have to be the same length; got "
                    f"`i` ({i_arr.size}), `j` ({j_arr.size}), `v` ({v_arr.size})."
                )
            if not from_sparse and min(int(i_arr.min()), int(j_arr.min())) == 1:
                warnings.warn(
                    "The smallest `i`/`j` index is 1, but bins count from 0. "
                    "Indices that count from 1 put every contact one bin off: "
                    "subtract 1 from `i` and `j`, or pass the sparse matrix "
                    "itself.",
                    stacklevel=2,
                )
            if n is None:
                n = int(max(int(i_arr.max()), int(j_arr.max())) + 1)
            n = int(n)
            if n <= 0:
                raise ValueError("`n` has to be a positive number of bins.")
            if int(i_arr.min()) < 0 or int(j_arr.min()) < 0 or \
                    int(i_arr.max()) >= n or int(j_arr.max()) >= n:
                raise ValueError(
                    f"The indices `i` and `j` have to be in [0, {n}); got "
                    f"i in [{int(i_arr.min())}, {int(i_arr.max())}], "
                    f"j in [{int(j_arr.min())}, {int(j_arr.max())}]."
                )
            columns = {"i": i_arr, "j": j_arr, "v": v_arr}
        elif matrix is not None:
            arr = _numeric(matrix, "matrix", np.float32)
            if arr.ndim != 2 or arr.shape[0] != arr.shape[1]:
                raise ValueError("`matrix` has to be a square 2-D array.")
            n = int(arr.shape[0])
            if n == 0:
                raise ValueError(
                    "`matrix` has to hold at least one row and one column."
                )
            # Row-major (C order) flatten, the order the JS `values` column has.
            columns = {"values": np.ascontiguousarray(arr).reshape(-1)}
        else:
            raise ValueError(
                "Provide a dense `matrix` or a sparse triplet (i, j, v)."
            )

        buffer, schema = pack_columns(columns, names={"values": "matrix"})

        meta: dict[str, Any] = {"n": int(n)}
        if bin_size is not None:
            meta["binSize"] = bin_size
        if start is not None:
            meta["start"] = start
        if chrom is not None:
            meta["chrom"] = str(chrom)

        options: dict[str, Any] = {
            "colormap": colormap,
            "transform": transform,
            "symmetric": bool(symmetric),
        }
        if vmin is not None:
            options["vmin"] = vmin
        # `vmax=None` means auto; only send it when the user fixed it.
        if vmax is not None:
            options["vmax"] = vmax
        if vmax_percentile is not None:
            options["vmaxPercentile"] = vmax_percentile
        if label is not None:
            options["label"] = str(label)
        if legend_title is not None:
            options["legendTitle"] = legend_title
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


def _number(
    value: Any,
    name: str,
    what: str = "a single finite number",
    ok: Callable[[float], bool] | None = None,
) -> float | None:
    """``value`` as a float, or None when it is None (the argument is unset).

    NaN, an infinite value, text, a bool, a sequence, or a value ``ok``
    refuses raises ``ValueError("`name` has to be what.")``, as R does.
    """
    # A 0-d array holds one value, as a NumPy scalar does.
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
    if not math.isfinite(number) or (ok is not None and not ok(number)):
        raise ValueError(f"`{name}` has to be {what}.")
    return number


def _numeric(values: Any, name: str, dtype: Any) -> np.ndarray:
    """Coerce to a numeric array, with a clear column-named error on bad data."""
    try:
        return np.asarray(values, dtype=dtype)
    except (ValueError, TypeError):
        raise ValueError(f"`{name}` has to be numeric.") from None


def _sparse_triplet(matrix: Any) -> tuple[Any, Any, Any, int] | None:
    """``(i, j, v, n)`` of a SciPy sparse matrix or array, or None for others.

    Read through ``tocoo``, so SciPy is not imported. Repeated entries are
    summed, as SciPy sums them.
    """
    if isinstance(matrix, np.ndarray) or not callable(getattr(matrix, "tocoo", None)):
        return None
    shape = getattr(matrix, "shape", None)
    if shape is None or len(shape) != 2 or shape[0] != shape[1]:
        raise ValueError("`matrix` has to be a square sparse matrix.")
    coo = matrix.tocoo(copy=True)
    coo.sum_duplicates()
    return coo.row, coo.col, coo.data, int(shape[0])


def _extract_triplet(matrix: Any) -> tuple[Any, Any, Any] | tuple[None, None, None]:
    """Pull (i, j, v) out of a mapping/DataFrame or a 3-tuple; else all None."""
    # A tuple of three sequences is always a triplet.
    if isinstance(matrix, tuple) and len(matrix) == 3:
        return matrix[0], matrix[1], matrix[2]
    # A list of three sequences is a triplet too, except a 3x3 nested list,
    # which reads as a dense matrix of three rows.
    if isinstance(matrix, list) and len(matrix) == 3:
        if all(_is_row_of(row, 3) for row in matrix):
            return None, None, None
        return matrix[0], matrix[1], matrix[2]
    # A dense numpy matrix has no named columns; it is handled by the caller.
    if isinstance(matrix, np.ndarray):
        return None, None, None
    # mapping / DataFrame with i/j/v columns
    i = _column(matrix, "i")
    j = _column(matrix, "j")
    v = _column(matrix, "v")
    if i is not None and j is not None and v is not None:
        return i, j, v
    return None, None, None


def _is_row_of(row: Any, length: int) -> bool:
    """Whether ``row`` is a non-string sequence of exactly ``length`` items."""
    if isinstance(row, (str, bytes)):
        return False
    try:
        return len(row) == length
    except TypeError:
        return False
