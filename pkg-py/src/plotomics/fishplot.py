"""Fish plot widget: the clones of a tumour over time points."""

from __future__ import annotations

import math
from collections import Counter
from typing import Any, Literal

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _as_list,
    _check_choice,
    _reject_lazy,
    _require_flag,
    _text_or_none,
    _titles,
    pack_columns,
)

_SHAPES = ("spline", "polygon")
_LEGEND_POSITIONS = ("right", "top", "bottom", "none")
# Sums that differ by less than this count as equal, in percent.
_TOLERANCE = 1e-6


class Fishplot(PlotomicsWidget):
    """The clones of a tumour across time points, as nested shapes.

    The height of a clone at a time point is its cell fraction: the percent
    of the cells that carry its mutations, the cells of its descendants
    included. Each clone sits inside its parent, so the shapes nest the way
    the clones descend from each other, and between time points the
    heights change along a smooth curve. A clone tree beside the shapes
    shows which clone descends from which, and a legend names the clones.
    A clone can carry a short text, such as the genes of its driver
    mutations, shown after its id in the tree and in the tooltip.

    Hovering a clone, in the shapes, the tree or the legend, picks out the
    clone and its descendants and fades the others, and the tooltip gives
    its parent and its cell fraction at each time point. A click keeps the
    clone picked out until a second click on it or a click on empty space.
    The shapes are drawn on a canvas, and the time marks, the tree and the
    legend are an SVG overlay.

    Parameters
    ----------
    fractions:
        A pandas ``DataFrame`` or a 2-D array of numbers: one row per clone
        and one column per time point, each value the cell fraction of the
        clone at that time point in percent, from 0 to 100. A clone's
        fraction includes the cells of its descendants, so the children of
        a clone add up to no more than it at every time point, and the
        founding clone is usually 100. This is the clonal prevalence that a
        clonal deconvolution of the variant allele frequencies estimates,
        as a percent.
    parents:
        The parent of each clone, one per row of ``fractions``: a clone id from
        ``clones``, with None, NaN or ``""`` for the founding clone. A list of
        whole numbers gives the row of the parent, counted from 1, with 0, None
        or NaN for the founding clone. There is one founding clone, and every
        other clone descends from it.
    clones:
        The id of each clone, one per row, each given once. It names the
        clone in the legend, the tree and the tooltip. Defaults to the
        index of a ``DataFrame`` when it holds text, else ``"1"``, ``"2"``
        and on.
    times:
        The label of each time point, one per column. Defaults to the
        columns of a ``DataFrame``, else ``"1"``, ``"2"`` and on.
    time_values:
        Optional numbers that place the time points along the axis, such as
        days from diagnosis: one per time point, finite and increasing.
        None (the default) spaces the time points evenly.
    colors:
        Optional colour of each clone, one per row. None takes the colours
        of ``theme["categorical"]`` in the order of the rows.
    annotations:
        Optional text for each clone, such as the genes of its driver
        mutations: a list with one entry per row, or a dict, or a pandas
        ``Series`` with an index of text, keyed by clone id, where a clone
        left out has none. None, NaN or ``""`` is none. The tree shows the
        text after the id of the clone, cut short with an ellipsis where the
        room ends, and the tooltip shows all of it.
    show_tree:
        Draw the clone tree beside the shapes. On a plot too narrow for it
        the tree is left out.
    shape:
        How the heights change between time points: ``"spline"`` (the
        default), along a smooth curve that is flat at each time point, or
        ``"polygon"``, along straight lines.
    pad_left:
        The room before the first time point, where the clones present there
        come in, the founding clone first and each level of descendants a
        little later, as a share of the span from the first time point to
        the last: a number of 0 or more. 0 starts them at full height at the
        left edge.
    legend_position:
        Where the legend of the clones goes: ``"right"`` (the default),
        above the tree; ``"top"`` or ``"bottom"``, in rows; or ``"none"``.
    legend_title, tree_title:
        The title of the legend and of the clone tree; ``""`` draws none.
    time_label:
        Optional title under the time point labels.
    theme:
        Optional dict of theme overrides, such as colours and fonts, merged
        over the defaults of the plot in the browser. ``None`` uses the default
        theme. Its ``padding`` entry is the space in px between the edge of the
        widget and the plot: one number for every side, or a dict with any of
        the keys ``top``, ``right``, ``bottom`` and ``left``. A side left out
        keeps the default of 10.
        Its ``categorical`` entry is an ordered palette: a list of colours that
        go to the clones in the order of the rows. Colours are not matched by
        name.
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
    >>> import pandas as pd
    >>> fractions = pd.DataFrame(
    ...     {"primary": [100, 51.917, 37.319, 7.357, 0],
    ...      "relapse": [100, 0, 96.725, 95.758, 93.004]},
    ...     index=["1", "2", "3", "4", "5"],
    ... )
    >>> Fishplot(fractions, [None, "1", "1", "3", "4"])  # doctest: +SKIP

    The genes of the driver mutations of clones 1 and 5 in clonevol's
    ``data(aml1)``, after the id of each clone:

    >>> Fishplot(
    ...     fractions,
    ...     [None, "1", "1", "3", "4"],
    ...     annotations={"1": "SMC3, PTPRT", "5": "MYO18B, ETV6"},
    ... )  # doctest: +SKIP
    """

    _esm = STATIC / "fishplot.js"

    def __init__(
        self,
        fractions: Any,
        parents: Any,
        *,
        clones: Any = None,
        times: Any = None,
        time_values: Any = None,
        colors: Any = None,
        annotations: Any = None,
        show_tree: bool = True,
        shape: Literal["spline", "polygon"] = "spline",
        pad_left: float = 0.25,
        legend_position: Literal["right", "top", "bottom", "none"] = "right",
        legend_title: str = "clone",
        tree_title: str = "clone tree",
        time_label: str | None = None,
        theme: dict | None = None,
        height: int = 480,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        _check_choice(shape, "shape", _SHAPES)
        _check_choice(legend_position, "legend_position", _LEGEND_POSITIONS)
        m, row_names, col_names = _fractions(fractions)
        n, nt = m.shape
        if clones is None:
            clones = row_names or [str(i + 1) for i in range(n)]
        ids = _ids(clones, n)
        if times is None:
            times = col_names or [str(t + 1) for t in range(nt)]
        labels = _text_or_none(times)
        if len(labels) != nt or any(t is None for t in labels):
            raise ValueError(
                f"`times` has {len(labels)} entries; it has to have one label "
                f"per column of `fractions` ({nt})."
            )
        up = _parents(parents, ids)
        _check_nesting(m, up, ids, labels)

        meta: dict[str, Any] = {"times": labels}
        if time_values is not None:
            meta["timeValues"] = _time_values(time_values, nt)
        columns: dict[str, Any] = {
            "clone": ids,
            "parent": ["" if p < 0 else ids[p] for p in up],
        }
        if colors is not None:
            text = _text_or_none(colors)
            if len(text) != n or any(c is None for c in text):
                raise ValueError(
                    f"`colors` has {len(text)} entries; it has to have one "
                    f"colour per clone ({n})."
                )
            columns["color"] = text
        if annotations is not None:
            columns["annotation"] = _annotations(annotations, ids)

        options: dict[str, Any] = {
            "showTree": _require_flag(show_tree, "show_tree"),
            "shape": shape,
            "padLeft": _pad_left(pad_left),
            "legendPosition": legend_position,
            "legendTitle": _text(legend_title, "legend_title"),
            "treeTitle": _text(tree_title, "tree_title"),
        }
        if time_label is not None:
            options["timeLabel"] = _text(time_label, "time_label")
        if theme is not None:
            options["theme"] = theme

        # Clone by clone, one value per time point, as float64: the tooltip
        # reads the values as given, as R sends them.
        buffer, schema = pack_columns({"fraction": m.reshape(-1)})
        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": columns, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _fractions(fractions: Any) -> tuple[np.ndarray, list[str] | None, list[str] | None]:
    """The cell fractions as a float64 matrix, with the names of a frame.

    The names are those of the index and the columns of a ``DataFrame``
    when they hold text (see :func:`_names`).
    """
    _reject_lazy(fractions)
    message = (
        "`fractions` has to be a numeric matrix: one row per clone, one "
        "column per time point."
    )
    if isinstance(fractions, (str, bytes)):
        raise ValueError(message)
    is_frame = hasattr(fractions, "index") and hasattr(fractions, "columns")
    rows: list[str] | None = None
    cols: list[str] | None = None
    try:
        if is_frame:
            kinds = {getattr(dt, "kind", "") for dt in fractions.dtypes}
            if not kinds <= {"f", "i", "u", "b"}:
                raise ValueError(
                    "`fractions` has to be numeric: one row per clone, one "
                    "column per time point."
                )
            m = fractions.to_numpy(dtype=np.float64, na_value=np.nan)
            rows = _names(fractions.index)
            cols = _names(fractions.columns)
        else:
            m = np.asarray(fractions, dtype=np.float64)
    except (TypeError, ValueError) as err:
        if str(err).startswith("`fractions`"):
            raise
        raise ValueError(message) from None
    if m.ndim != 2:
        raise ValueError(message)
    if m.shape[0] == 0 or m.shape[1] == 0:
        raise ValueError("`fractions` needs at least one clone and one time point.")
    with np.errstate(invalid="ignore"):
        bad = int(np.count_nonzero(~np.isfinite(m) | (m < 0) | (m > 100)))
    if bad:
        raise ValueError(
            "`fractions` has to hold numbers from 0 to 100, the percent of "
            f"cells in each clone; {bad} value(s) are missing or outside that "
            "range."
        )
    return np.ascontiguousarray(m), rows, cols


def _names(index: Any) -> list[str] | None:
    """The names an index of a frame holds; None for an index of numbers.

    An index of numbers counts rows or columns, as a frame made from a list
    has, and names nothing.
    """
    if getattr(getattr(index, "dtype", None), "kind", "") not in ("O", "U", "S"):
        return None
    return [str(v) for v in _as_list(index)]


def _ids(clones: Any, n: int) -> list[str]:
    """Clone ids, one per clone and each once, else an error."""
    ids = _text_or_none(clones)
    if len(ids) != n:
        raise ValueError(
            f"`clones` has {len(ids)} entries; it has to have one id per row "
            f"of `fractions` ({n})."
        )
    if any(i is None or i == "" for i in ids):
        raise ValueError("`clones` has a missing or empty id.")
    seen: set[str] = set()
    repeated: list[str] = []
    for i in ids:
        if i in seen and i not in repeated:
            repeated.append(i)
        seen.add(i)
    if repeated:
        raise ValueError(
            f"`clones` has to name each clone once; repeated: {', '.join(repeated)}."
        )
    return [str(i) for i in ids]


def _is_number(v: Any) -> bool:
    return isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(
        v, (bool, np.bool_)
    )


def _annotations(annotations: Any, ids: list[str]) -> list[str | None]:
    """The text of each clone, None for none, else an error.

    Takes one entry per clone in the order of the rows, or a dict or a
    ``Series`` with an index of text keyed by clone id, as R takes a named
    vector.
    """
    _reject_lazy(annotations)
    n = len(ids)
    keyed: dict[str, Any] | None = None
    if isinstance(annotations, dict):
        keyed = {str(k): v for k, v in annotations.items()}
        keys = [str(k) for k in annotations]
    elif hasattr(annotations, "index") and not hasattr(annotations, "columns"):
        names = _names(annotations.index)
        if names is not None:
            keys = names
            keyed = dict(zip(names, _as_list(annotations.to_numpy()), strict=True))
    if keyed is not None:
        unknown = [k for k in dict.fromkeys(keys) if k not in set(ids)]
        if unknown:
            raise ValueError(
                f"`annotations` names {', '.join(unknown)}, not among `clones`."
            )
        twice = [k for k, c in Counter(keys).items() if c > 1]
        if twice:
            raise ValueError(
                f"`annotations` names clone(s) {', '.join(twice)} more than once."
            )
        values: list[Any] = [keyed.get(i) for i in ids]
    else:
        if isinstance(annotations, (str, bytes)):
            annotations = [annotations]
        try:
            values = list(_as_list(annotations))
        except TypeError:
            raise ValueError(
                "`annotations` has to be text: one entry per clone, or a dict "
                "keyed by clone id."
            ) from None
        if len(values) != n:
            raise ValueError(
                f"`annotations` has {len(values)} entries; it has to have one "
                f"per clone ({n}), or keys that are clone ids."
            )
    text = _text_or_none(values)
    return [None if t is None or not t.strip() else t for t in text]


def _is_missing(v: Any) -> bool:
    """None, NaN or pandas' NA: a parent that is not given."""
    if v is None or type(v).__name__ == "NAType":
        return True
    return _is_number(v) and math.isnan(float(v))


def _parents(parents: Any, ids: list[str]) -> list[int]:
    """The row of each clone's parent, from 0, and -1 for the founding clone.

    Checks that there is one founding clone, that every parent is a clone,
    and that every clone descends from the founding clone.
    """
    n = len(ids)
    if isinstance(parents, (str, bytes)):
        parents = [parents]
    values = list(_as_list(parents))
    if len(values) != n:
        raise ValueError(
            f"`parents` has {len(values)} entries; it has to have one per clone ({n})."
        )
    # Numbers are rows, as in R. A missing one among them is the founding
    # clone, as 0 is, and as NA is in R.
    present = [v for v in values if not _is_missing(v)]
    numeric = bool(present) and all(_is_number(v) for v in present)
    up: list[int] = []
    if numeric:
        wrong = [
            v
            for v in present
            if not (
                math.isfinite(float(v))
                and float(v) == round(float(v))
                and 0 <= float(v) <= n
            )
        ]
        if wrong:
            raise ValueError(
                "A number in `parents` is the row of the parent, from 1 to "
                f"{n}, or 0 or None for the founding clone; got "
                f"{', '.join(_number_text(v) for v in wrong)}."
            )
        up = [-1 if _is_missing(v) else int(v) - 1 for v in values]
    else:
        text = _text_or_none(values)
        row = {i: k for k, i in enumerate(ids)}
        unknown: list[str] = []
        for p in text:
            if p is None or p == "":
                up.append(-1)
            elif p in row:
                up.append(row[p])
            else:
                up.append(-2)
                if p not in unknown:
                    unknown.append(p)
        if unknown:
            raise ValueError(
                f"The parent(s) {', '.join(unknown)} are not among `clones`."
            )
    roots = sum(1 for p in up if p < 0)
    if roots != 1:
        raise ValueError(
            "`parents` has to name one founding clone, with a parent of None, "
            f'"" or 0; it names {roots}.'
        )
    for k, p in enumerate(up):
        if p == k:
            raise ValueError(f"Clone {ids[k]} is its own parent.")
    lost = []
    for k in range(n):
        at = k
        for _ in range(n + 1):
            if at < 0:
                break
            at = up[at]
        if at >= 0:
            lost.append(ids[k])
    if lost:
        raise ValueError(
            f"Clone(s) {', '.join(lost)} do not descend from the founding "
            "clone: their parents go round in a cycle."
        )
    return up


def _number_text(v: Any) -> str:
    """A number as R prints it in a message: 3, not 3.0."""
    f = float(v)
    if math.isnan(f):
        return "NA"
    if math.isinf(f):
        return "Inf" if f > 0 else "-Inf"
    return str(int(f)) if math.isfinite(f) and f == round(f) else f"{f:g}"


def _check_nesting(
    m: np.ndarray, up: list[int], ids: list[str], times: list[str | None]
) -> None:
    """Stop when the children of a clone add up to more than it.

    A clone's fraction holds the cells of its descendants, so at each time
    point its children fit inside it. The first clone in row order, and its
    first time point, are named, as in R.
    """
    sums = np.zeros_like(m)
    for k, p in enumerate(up):
        if p >= 0:
            sums[p] += m[k]
    has_kids = sorted({p for p in up if p >= 0})
    for p in has_kids:
        over = np.nonzero(sums[p] - m[p] > _TOLERANCE)[0]
        if over.size == 0:
            continue
        t = int(over[0])
        kids = [ids[k] for k, q in enumerate(up) if q == p]
        raise ValueError(
            f"At time point {times[t]} the children of clone {ids[p]} "
            f"({', '.join(kids)}) add up to {_percent(sums[p, t])}%, more "
            f"than its {_percent(m[p, t])}%. A clone's fraction holds the "
            "cells of its descendants, so its children fit inside it."
        )


def _percent(v: float) -> str:
    """A percent to six significant digits, as R's format(digits = 6)."""
    return f"{float(v):.6g}"


def _time_values(values: Any, nt: int) -> list[float]:
    message = (
        f"`time_values` has to hold {nt} finite numbers, one per time point, "
        "in increasing order."
    )
    if isinstance(values, (str, bytes)):
        raise ValueError(message)
    try:
        v = np.asarray(values, dtype=np.float64).reshape(-1)
    except (TypeError, ValueError):
        raise ValueError(message) from None
    if v.size != nt or not np.all(np.isfinite(v)) or np.any(np.diff(v) <= 0):
        raise ValueError(message)
    return [float(x) for x in v]


def _pad_left(value: Any) -> float:
    message = "`pad_left` has to be a single number of 0 or more."
    if not _is_number(value):
        raise ValueError(message)
    v = float(value)
    if not (math.isfinite(v) and v >= 0):
        raise ValueError(message)
    return v


def _text(value: Any, name: str) -> str:
    """A single string, else an error."""
    if not isinstance(value, str):
        raise ValueError(f"`{name}` has to be a single string.")
    return value
