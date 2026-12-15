"""UpSet set-intersection widget."""

from __future__ import annotations

import numbers
import warnings
from collections.abc import Mapping
from typing import Any

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _check_legend_position,
    _column,
    _reject_lazy,
    _require_flag,
    _text_or_none,
    _titles,
    _to_float64,
    pack_columns,
)


class Upset(PlotomicsWidget):
    """Set intersections as a bar chart over a membership matrix.

    A matrix of sets and intersections takes the place of the areas of a Venn
    diagram, so the plot stays readable for dozens of sets, where a Venn
    diagram is hard to read past four.

    Intersections are exclusive: a column counts the elements in exactly that
    combination of sets and in no other set. The columns therefore sum to the
    union, with no element counted twice, and a small ``A + B`` bar next to
    large ``A`` and ``B`` bars shows mutual exclusivity.

    Each set takes a colour of its own by default, on its set-size bar, its
    dots and the bar of the intersection that holds it alone; see
    ``color_by``. ``highlight`` colours chosen intersections on top.

    Hovering a column keeps its bar, its dots, and the names and set sizes of
    its sets at full strength, fades the rest, and gives its sets and its size
    in a tooltip. Hovering a set name or its set-size bar keeps that set's
    row and the columns that hold the set.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or mapping with a numeric ``size`` column, one
        row per intersection, in the order to draw them. Sizes count
        elements, so each has to be 0 or more. Columns are at least 3 px
        wide: when more intersections are given than fit the widget, the plot
        draws the first ones that fit and says "first k of n intersections"
        in the corner.
    sets:
        Set names, top to bottom. A missing name (None or NaN) is sent as null
        and reads "NA".
    membership:
        Boolean or numeric array shaped (intersections, sets): True, or any
        number other than 0, marks a member, and a missing value does not.
    set_sizes:
        Per-set totals for the left-hand bars, each 0 or more.
    total:
        Universe size, shown in the corner.
    bar_fraction:
        Fraction of the height given to the intersection bars. Values below
        0.2 or above 0.8 count as 0.2 or 0.8, so neither the bars nor the
        matrix vanish. When the matrix rows would be too short for the set
        names at the label size, as with many sets, the bars give the matrix
        some of their height, down to a quarter of the plot. In a 520 px
        widget the names of 30 sets keep a readable size; for more sets, see
        ``max_sets`` in :func:`upset_intersections`.
    show_set_sizes:
        Draw the per-set total bars. Without ``set_sizes`` the panel is left
        out either way.
    show_counts:
        Print each intersection size above its bar. The counts are drawn only
        when every one of them fits the width of its column.
    dot_radius:
        Matrix dot radius in pixels.
    bar_color, empty_dot_color:
        Fills for the bars and filled dots, and for dots not in the
        intersection. ``None`` uses the theme: its axis colour, a dark grey,
        for the bars, and a light grey between its grid and muted colours for
        the empty dots. With ``color_by="none"``, ``bar_color`` fills every
        bar and filled dot. With ``"set"`` or ``"degree"``, it fills only the
        marks the mode leaves without a colour of their own.
    y_label:
        Axis label for the intersection bars.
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
    color_by:
        How to colour the plot. ``"set"``, the default, gives each set a colour
        from the theme's categorical palette. The set-size bar, the filled dots
        in the set's row and the bar of the intersection that holds the set
        alone take it. Bars of two or more sets, and the lines between their
        dots, keep the bar colour. When one set or highlight colour has less
        than 3:1 contrast with the rows, every filled dot in a set or highlight
        colour takes a thin ring in the bar colour. When one has less than 3:1
        with the background, every bar in a set or highlight colour takes a
        1 px edge in the bar colour too. One faint colour edges them all, so no set
        looks picked out. Dots under 3 px in radius and bars under 4 px across
        or high get none, so their colour still shows. ``"degree"`` colours
        each intersection bar by the number of sets it joins, light to dark on
        a light theme and dark to light on a dark one, with a legend titled
        "Number of sets". The set rows keep the bar colour. ``"none"`` draws
        every mark in the bar colour, as earlier releases did.
    set_colors:
        Optional colours keyed by set name, such as
        ``{"TP53": "firebrick"}``. They replace the palette colours of those
        sets with ``color_by="set"``; the other modes leave the set rows in
        the bar colour. A name that is no set is an error.
    highlight:
        Optional intersections to colour on top of any mode: their bar, their
        filled dots and the line between the dots. A list whose entries are
        each a list of set names, such as ``[["TP53", "PIK3CA"]]``, or a dict
        with ``sets`` and a ``color``, such as
        ``[{"sets": ["TP53", "PIK3CA"], "color": "firebrick"}]``. A string
        entry names one set alone, so ``["TP53", "PIK3CA"]`` names two
        intersections of one set each. The order of the names does not
        count, and when two entries name the same intersection the later one
        wins. An entry with no colour takes the first palette colour that
        differs clearly from the colours already in the plot. A name that is
        no set is an error, and an intersection that is not in the data gives
        a warning.
    legend_position:
        Where the legend of ``color_by="degree"`` goes: ``"top"``, the
        default, ``"right"``, ``"bottom"`` or ``"none"``. At the top it sits
        on the line of the total in the corner when it fits there, and in a
        row of its own above the plot when it does not. The other modes draw
        no legend.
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
    >>> m = np.array([[1, 0], [0, 1], [1, 1]])
    >>> Upset(pd.DataFrame({"size": [40, 25, 12]}), sets=["A", "B"],
    ...       membership=m)  # doctest: +SKIP

    The number of sets on the bars, and the A + B bar in red:

    >>> Upset(pd.DataFrame({"size": [40, 25, 12]}), sets=["A", "B"],
    ...       membership=m, color_by="degree",
    ...       highlight=[{"sets": ["A", "B"], "color": "red"}])  # doctest: +SKIP
    """

    _esm = STATIC / "upset.js"

    def __init__(
        self,
        data: Any,
        *,
        sets: list[str],
        membership: Any,
        set_sizes: Any = None,
        total: float | None = None,
        bar_fraction: float = 0.55,
        show_set_sizes: bool = True,
        show_counts: bool = True,
        dot_radius: float = 5.0,
        bar_color: str | None = None,
        empty_dot_color: str | None = None,
        y_label: str = "intersection size",
        theme: dict | None = None,
        height: int = 520,
        color_by: str = "set",
        set_colors: Mapping[str, str] | None = None,
        highlight: list[Any] | None = None,
        legend_position: str = "top",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        col = _column(data, "size")
        if col is None:
            raise ValueError("`data` has to have a `size` column.")
        # float64, so a count past 2**24 arrives exact, as it does from R.
        size = _to_float64(col, "size")
        if size.size == 0:
            raise ValueError("`data` has to hold at least one row.")
        _nonnegative(size, "size")
        show_counts = _require_flag(show_counts, "show_counts")
        color_by = _color_by(color_by)
        legend_position = _check_legend_position(legend_position)

        # A missing name goes as null; it reads "NA".
        names = _text_or_none(sets)
        if not names:
            raise ValueError("`sets` has to name at least one set.")

        m = _membership(membership)
        if m.shape[0] != size.size:
            raise ValueError("`membership` has to have one row per intersection.")
        if m.shape[1] != len(names):
            raise ValueError("`membership` has to have one column per set.")
        colours = _set_colors(set_colors, names)
        marked = _highlight(highlight, names, m)

        buffer, schema = pack_columns({"size": size})

        meta: dict[str, Any] = {
            "sets": names,
            # Row-major: the component indexes it as intersection * nSets + set.
            "membership": [int(v) for v in m.reshape(-1)],
        }
        if set_sizes is not None:
            set_arr = _to_float64(np.asarray(set_sizes).reshape(-1), "set_sizes")
            if set_arr.size != len(names):
                raise ValueError("`set_sizes` has to have one entry per set.")
            _nonnegative(set_arr, "set_sizes")
            meta["setSizes"] = [float(v) for v in set_arr]
        if total is not None:
            meta["total"] = float(total)

        options: dict[str, Any] = {
            "barFraction": bar_fraction,
            "showSetSizes": show_set_sizes,
            "showCounts": show_counts,
            "dotRadius": dot_radius,
            "yLabel": y_label,
            "colorBy": color_by,
            "legendPosition": legend_position,
        }
        if colours is not None:
            options["setColors"] = colours
        if marked is not None:
            options["highlight"] = marked
        if bar_color is not None:
            options["barColor"] = str(bar_color)
        if empty_dot_color is not None:
            options["emptyDotColor"] = str(empty_dot_color)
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


def _nonnegative(values: np.ndarray, name: str) -> None:
    """Stop on sizes below 0, as R does.

    Sizes count elements, so a size below 0 is an error in the data; drawn,
    its bar would run down into the matrix.
    """
    with np.errstate(invalid="ignore"):
        negative = int(np.count_nonzero(values < 0))
    if negative:
        raise ValueError(
            f"`{name}` has to be 0 or more; found {negative} negative value(s)."
        )


def _color_by(value: Any) -> str:
    """``value`` as a colour mode, or the error R gives."""
    if not isinstance(value, str) or value not in ("set", "degree", "none"):
        raise ValueError('`color_by` has to be one of "set", "degree" or "none".')
    return value


def _set_colors(value: Any, names: list[str | None]) -> dict[str, str] | None:
    """Set colours keyed by set name, checked as R checks them.

    A name that is no set stops with the message R gives. A missing set name
    has no name to give a colour by.
    """
    if value is None:
        return None
    if not isinstance(value, Mapping) or not all(
        isinstance(k, str) and k and isinstance(v, str) for k, v in value.items()
    ):
        raise ValueError("`set_colors` has to be a dict of colours keyed by set name.")
    known = {n for n in names if n is not None}
    unknown = [k for k in value if k not in known]
    if unknown:
        raise ValueError("`set_colors` names no set: " + ", ".join(unknown[:5]) + ".")
    return {str(k): str(v) for k, v in value.items()} or None


_HIGHLIGHT_SHAPE = (
    "`highlight` has to be a list whose entries are each set names, "
    "or a dict with `sets` and an optional `color`."
)


def _highlight(
    value: Any, names: list[str | None], membership: np.ndarray
) -> list[dict[str, Any]] | None:
    """Highlighted intersections as the browser takes them, checked as R does.

    Each entry becomes a dict with its set names as ``sets`` and, when one is
    given, its colour as ``color``. A missing set name reads "NA", as the
    plot prints it. A name that is no set stops, and an intersection not in
    the data warns, with the messages R gives.
    """
    if value is None:
        return None
    if isinstance(value, np.ndarray):
        value = value.tolist()
    if not isinstance(value, (list, tuple)):
        raise ValueError(_HIGHLIGHT_SHAPE)
    out: list[dict[str, Any]] = []
    for entry in value:
        color = None
        if isinstance(entry, Mapping):
            if "sets" not in entry or any(k not in ("sets", "color") for k in entry):
                raise ValueError(_HIGHLIGHT_SHAPE)
            color = entry.get("color")
            entry = entry["sets"]
        if isinstance(entry, np.ndarray):
            entry = entry.tolist()
        sets = [entry] if isinstance(entry, str) else entry
        if (
            not isinstance(sets, (list, tuple))
            or not sets
            or not all(isinstance(s, str) for s in sets)
            or (color is not None and not isinstance(color, str))
        ):
            raise ValueError(_HIGHLIGHT_SHAPE)
        item: dict[str, Any] = {"sets": [str(s) for s in sets]}
        if color is not None:
            item["color"] = str(color)
        out.append(item)
    if not out:
        return None

    named = ["NA" if n is None else n for n in names]
    unknown = list(dict.fromkeys(s for h in out for s in h["sets"] if s not in named))
    if unknown:
        raise ValueError("`highlight` names no set: " + ", ".join(unknown[:5]) + ".")
    rows = {frozenset(named[k] for k in np.flatnonzero(row)) for row in membership}
    absent = [" + ".join(h["sets"]) for h in out if frozenset(h["sets"]) not in rows]
    if absent:
        warnings.warn(
            "`highlight` names no intersection in the data: "
            + ", ".join(absent[:5])
            + ".",
            stacklevel=3,
        )
    return out


def _membership(membership: Any) -> np.ndarray:
    """The membership table as 0/1 integers, shaped (intersections, sets).

    True, or any number other than 0, marks a member (2 and 0.5 alike); a
    missing value (None, NaN, pandas NA) does not, as in R.
    """
    to_numpy = getattr(membership, "to_numpy", None)
    try:
        if to_numpy is not None and hasattr(membership, "columns"):
            try:
                raw = to_numpy(dtype=np.float64, na_value=np.nan)
            except TypeError:
                raw = np.asarray(to_numpy(), dtype=np.float64)
        else:
            raw = np.asarray(membership, dtype=np.float64)
    except (TypeError, ValueError):
        raise ValueError(
            "`membership` has to be a boolean or numeric array."
        ) from None
    raw = np.atleast_2d(raw)
    return (~np.isnan(raw) & (raw != 0)).astype(int)


def upset_intersections(
    m: Any, max_n: int | None = 40, max_sets: int | None = None
) -> dict[str, Any]:
    """Exclusive set intersections from a membership table.

    Counts the elements that belong to exactly each combination of sets seen in
    ``m``, in this order: the largest intersection first, and equal sizes by
    their membership read as 0/1 text, so ``"01"`` (only the second set) comes
    before ``"10"``.
    Elements in no set are left out, since they have no column to sit in.

    Parameters
    ----------
    m:
        A pandas ``DataFrame`` or mapping of arrays: one row per element and
        one boolean or 0/1 column per set, named by the set. A missing value
        counts as not in the set.
    max_n:
        Keep only the ``max_n`` largest intersections, 40 by default: about
        as many as :class:`Upset` draws with readable columns at its default
        size. A warning says how many were left out. ``None`` keeps all.
    max_sets:
        Keep only the ``max_sets`` largest sets, in the order of their
        columns, and count the intersections over them alone: an element in
        a kept set and a set left out counts in the intersection of its kept
        sets, and an element in no kept set is left out. A tie in size keeps
        the earlier column. A warning says how many sets were left out.
        ``None``, the default, keeps every set. :class:`Upset` keeps the set
        names readable for about 30 sets in a 520 px widget.

    Returns
    -------
    dict
        ``size`` (integer array), ``membership`` (boolean array shaped
        (intersections, sets)), ``sets`` (the set names), ``set_sizes``
        (elements per set) and ``total`` (number of elements), ready for
        :class:`Upset`.

    Examples
    --------
    >>> import pandas as pd
    >>> m = pd.DataFrame({"A": [True, True, False], "B": [True, False, True]})
    >>> r = upset_intersections(m)
    >>> r["size"].tolist(), r["membership"].tolist()
    ([1, 1, 1], [[False, True], [True, False], [True, True]])
    >>> Upset({"size": r["size"]}, sets=r["sets"],  # doctest: +SKIP
    ...       membership=r["membership"], set_sizes=r["set_sizes"],
    ...       total=r["total"])
    """
    if max_n is not None and not _whole_count(max_n):
        raise ValueError(
            "`max_n` has to be None or a single positive whole number."
        )
    if max_sets is not None and not _whole_count(max_sets):
        raise ValueError(
            "`max_sets` has to be None or a single positive whole number."
        )
    if isinstance(m, np.ndarray):
        raise ValueError(
            "`m` has to have column names naming the sets: pass a pandas "
            "DataFrame or a dict of columns, not a plain numpy array."
        )
    _reject_lazy(m)
    names = getattr(m, "column_names", None)
    if names is None:
        names = m.keys() if isinstance(m, Mapping) else getattr(m, "columns", None)
    names = list(names) if names is not None else []
    if not names:
        raise ValueError("`m` has to have column names naming the sets.")

    cols = [_in_set(m[name], str(name)) for name in names]
    sizes = {c.size for c in cols}
    if len(sizes) > 1:
        raise ValueError("All columns of `m` have to be the same length.")
    mat = np.column_stack(cols)
    sets = [str(name) for name in names]
    total = int(mat.shape[0])
    if max_sets is not None and len(sets) > max_sets:
        # The largest sets, in column order; the stable sort keeps the
        # earlier column of a tie.
        keep = np.sort(np.argsort(-mat.sum(axis=0), kind="stable")[: int(max_sets)])
        warnings.warn(
            f"Kept the {int(max_sets)} largest of {len(sets)} sets. Set "
            "`max_sets` to a larger number, or to None, to keep more.",
            stacklevel=2,
        )
        mat = mat[:, keep]
        sets = [sets[k] for k in keep]
    set_sizes = mat.sum(axis=0).astype(np.int64)

    hit = mat[mat.any(axis=1)]
    if hit.shape[0] == 0:
        return {
            "size": np.zeros(0, dtype=np.int64),
            "membership": np.zeros((0, len(sets)), dtype=bool),
            "sets": sets,
            "set_sizes": set_sizes,
            "total": total,
        }
    # Distinct rows in 0/1 text order (False before True), then the largest
    # first; the stable sort keeps that text order for equal sizes, as R's
    # sort(table(keys), decreasing = TRUE) does.
    patterns, counts = np.unique(hit, axis=0, return_counts=True)
    order = np.argsort(-counts, kind="stable")
    if max_n is not None and order.size > max_n:
        warnings.warn(
            f"Kept the {int(max_n)} largest of {order.size} intersections. "
            "Set `max_n` to a larger number, or to None, to keep more.",
            stacklevel=2,
        )
        order = order[: int(max_n)]
    return {
        "size": counts[order].astype(np.int64),
        "membership": patterns[order].astype(bool),
        "sets": sets,
        "set_sizes": set_sizes,
        "total": total,
    }


def _whole_count(value: Any) -> bool:
    """Whether ``value`` is a single whole number of 1 or more, not a bool."""
    return (
        not isinstance(value, (bool, np.bool_))
        and isinstance(value, numbers.Real)
        and bool(np.isfinite(value))
        and value >= 1
        and float(value) == int(value)
    )


def _in_set(values: Any, name: str) -> np.ndarray:
    """A membership column as booleans; a missing value is not in the set.

    As R's ``as.logical`` on a number: zero is FALSE, any other number TRUE.
    """
    to_numpy = getattr(values, "to_numpy", None)
    try:
        if to_numpy is not None and hasattr(values, "dtype"):
            try:
                num = np.asarray(to_numpy(dtype=np.float64, na_value=np.nan))
            except TypeError:
                num = np.asarray(to_numpy(), dtype=np.float64)
        else:
            num = np.asarray(values, dtype=np.float64)
    except (TypeError, ValueError):
        raise ValueError(
            f"Column '{name}' of `m` has to be logical or 0/1."
        ) from None
    num = num.reshape(-1)
    return np.where(np.isnan(num), False, num != 0)
