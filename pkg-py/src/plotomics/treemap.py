"""Gene / pathway treemap widget."""

from __future__ import annotations

import warnings
from collections import Counter
from typing import Any, Literal

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _as_list,
    _check_choice,
    _column,
    _text_or_none,
    _titles,
    _to_float64,
    pack_columns,
)

_COLORMAPS = ("viridis", "rdbu", "ltc", "ltcdiv")


class Treemap(PlotomicsWidget):
    """Hierarchical treemap of gene-set / pathway composition.

    ``d3-hierarchy`` builds the hierarchy from a flat edge list (``stratify``
    and ``treemap``), and the tiles are drawn on a canvas, so thousands of
    leaves stay interactive. Tile labels and a drill-down breadcrumb are an SVG
    overlay. Every group is set off by a gap, and named in a header strip
    when its tile has room. Tiles have 1 px borders in the background colour,
    and every label is dark or white, whichever reads on its tile. The
    tooltip gives a tile's value and its share of its parent and of the
    total. Click a tile to zoom one level down, and click the breadcrumb to
    zoom back out.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or a mapping of arrays describing a tree as an
        edge list. Required columns: ``id`` (unique node id) and ``parent``
        (id of the parent, ``None``/``NaN``/``""`` for a row with no parent).
        One row with no parent is the root; several are the top-level groups
        under a root named by ``root_label``. A numeric ``value`` column
        supplies leaf weights. A group's size is the sum of its leaves; a
        value given on an internal node is ignored, and a leaf value below 0
        draws no tile, with a warning. Without a ``value`` column every leaf
        weighs 1, so tiles show leaf counts. An optional ``label`` column
        supplies display names.
    tile:
        Tiling algorithm, ``"squarify"`` (golden-ratio rectangles) or
        ``"binary"`` (balanced binary partition).
    padding_inner:
        Padding between sibling tiles, in pixels. It shows the background, so
        the default of 1 draws a 1 px border between tiles. In a group whose
        tiles are so small that these borders would cover more than a third
        of it, the tiles are drawn edge to edge, so a group of thousands of
        tiles shows its colour, not the background.
    color_by:
        Colour the tiles by ``"parent"`` (their top-level group) or by
        ``"value"`` (a ramp). With ``"parent"``, the header strip of a group
        right under the root takes the group's palette colour, and the groups
        and tiles inside take tints of it, mixed toward the background a step
        further each level down, so the levels read as layers.
    colormap:
        Ramp used when ``color_by="value"``: ``"viridis"``, ``"rdbu"``,
        ``"ltc"`` (an earthy teal to sand to rust sequential ramp) or
        ``"ltcdiv"`` (its diverging counterpart, neutral cream at the
        midpoint). The ramp runs from the smallest leaf value in view to
        the largest, so a diverging ramp has its midpoint halfway between
        the two.
    label_min_size:
        Minimum tile side (px) before a label is drawn, at the default font
        size. It grows with ``theme["fontSize"]``.
    theme:
        Optional dict of theme overrides, such as colours and fonts, merged
        over the defaults of the plot in the browser. ``None`` uses the default
        theme. Its ``padding`` entry is the space in px between the edge of the
        widget and the plot: one number for every side, or a dict with any of
        the keys ``top``, ``right``, ``bottom`` and ``left``. A side left out
        keeps the default of 10.
        Its ``categorical`` entry is an ordered palette: a list of colours that
        go to the top-level branches in the order of their rows in the data,
        whatever their size. Colours are not matched by name.
        A colour given as a CSS custom property, such as
        ``"background": "var(--bg)"``, takes the value the page gives it when
        the plot draws. When the page later changes the property, the parts
        drawn on a canvas keep the old colour until the plot draws again. To
        update them, resize the widget or display it again.
    root_label:
        Name of the root that holds the rows with no parent when there are
        several of them. A tree with one such row keeps it as its root, with
        its own name.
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
    >>> df = pd.DataFrame({
    ...     "id": ["root", "P1", "P2", "g1", "g2", "g3"],
    ...     "parent": [None, "root", "root", "P1", "P1", "P2"],
    ...     "value": [0, 0, 0, 3, 5, 2],
    ...     "label": ["All", "Pathway 1", "Pathway 2", "Gene 1", "Gene 2", "Gene 3"],
    ... })
    >>> Treemap(df)  # doctest: +SKIP
    """

    _esm = STATIC / "treemap.js"

    def __init__(
        self,
        data: Any,
        *,
        tile: str = "squarify",
        padding_inner: float = 1.0,
        color_by: str = "parent",
        colormap: Literal["viridis", "rdbu", "ltc", "ltcdiv"] = "viridis",
        label_min_size: float = 32.0,
        root_label: str = "All",
        theme: dict | None = None,
        height: int = 480,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        ids = _column(data, "id")
        parents = _column(data, "parent")
        if ids is None or parents is None:
            raise ValueError("`data` has to have the columns `id` and `parent`.")
        if not isinstance(root_label, str):
            raise ValueError("`root_label` has to be a single string.")
        if tile not in ("squarify", "binary"):
            raise ValueError("`tile` has to be 'squarify' or 'binary'.")
        if color_by not in ("parent", "value"):
            raise ValueError("`color_by` has to be 'parent' or 'value'.")
        _check_choice(colormap, "colormap", _COLORMAPS)

        # String columns travel as JSON. Missing / NaN parents mark the root and
        # are normalised to empty strings (the JS side treats "" / "NA" as root).
        id_list = [_id_str(v) for v in _as_list(ids)]
        id_set_all = set(id_list)
        parent_list = [_parent_str(v, id_set_all) for v in _as_list(parents)]
        n = len(id_list)

        # Structural integrity: a row with no parent, unique ids, no orphan
        # parents. Several rows with no parent go under one root in the
        # browser.
        if n == 0:
            raise ValueError("`data` has to hold at least one row.")
        dupes = sorted({i for i, c in Counter(id_list).items() if c > 1})
        if dupes:
            raise ValueError("`data` has duplicate ids: " + ", ".join(dupes) + ".")
        if "" not in parent_list:
            raise ValueError(
                "The treemap needs a root: at least one row whose `parent` is "
                'None, NaN or "".'
            )
        id_set = set(id_list)
        missing = sorted({p for p in parent_list if p != "" and p not in id_set})
        if missing:
            raise ValueError(
                "Some parents are not found among ids: " + ", ".join(missing) + "."
            )
        # Every node has to reach the root by following parents; a self-parent or a
        # cycle disjoint from the root passes the checks above but crashes
        # d3.stratify in the browser.
        parent_of = dict(zip(id_list, parent_list))
        good: set[str] = set()
        for start in id_list:
            seen: set[str] = set()
            cur = start
            while cur != "" and cur not in good:
                if cur in seen:
                    raise ValueError(
                        f"The treemap has a cycle in the parent chain, at '{cur}'."
                    )
                seen.add(cur)
                cur = parent_of.get(cur, "")
            good |= seen

        json_columns: dict[str, list] = {"id": id_list, "parent": parent_list}

        # Numeric leaf weights travel via the binary transport, as float64,
        # as R sends a number: float32 would turn 248,956,422 into
        # 248,956,416 in the tooltip.
        # Without a value column the browser weighs every leaf as 1.
        value = _column(data, "value")
        if value is not None:
            value_arr = _to_float64(value, "value")
            if value_arr.size != n:
                raise ValueError(
                    f"`value` has {value_arr.size} entries; expected {n}."
                )
            # A tile shows a share of its group, so a leaf below 0 draws no
            # tile, as R warns.
            parent_set = set(parent_list)
            with np.errstate(invalid="ignore"):
                negative = np.flatnonzero(value_arr < 0)
            below = sum(1 for k in negative if id_list[k] not in parent_set)
            if below:
                warnings.warn(
                    f"`value` has {below} leaf value(s) below 0; they draw no "
                    "tile.",
                    stacklevel=2,
                )
            buffer, schema = pack_columns({"value": value_arr})
        else:
            buffer, schema = b"", {"columns": []}

        meta: dict[str, Any] = {}
        label = _column(data, "label")
        if label is not None:
            # A missing label goes as null, and the browser shows the id in
            # its place.
            meta["labels"] = _text_or_none(label)

        options: dict[str, Any] = {
            "tile": tile,
            "paddingInner": padding_inner,
            "colorBy": color_by,
            "colormap": colormap,
            "labelMinSize": label_min_size,
            "rootLabel": root_label,
        }
        if theme is not None:
            options["theme"] = theme

        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": json_columns, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _id_str(v: Any) -> str:
    """Text of an id. A whole-number float prints as an integer.

    A parent column that holds None is stored by pandas as float64, so parent
    1 arrives as 1.0 while the id column still says 1. Both have to read "1".
    """
    if type(v) is str:
        return v
    if isinstance(v, (float, np.floating)) and np.isfinite(v) and float(v).is_integer():
        return str(int(v))
    return str(v)


def _parent_str(v: Any, ids: set[str]) -> str:
    """Coerce a parent cell to a string, mapping None/NaN to the root marker.

    A whole-number float parent matches an id written either way: "1" for an
    integer id column, or "1.0" for ids that were cast to text from floats.
    """
    if type(v) is str:
        return "" if v in _ROOT_TEXT else v
    if v is None:
        return ""
    # NaN (float) is not equal to itself; also catch pandas' NA-like values.
    if isinstance(v, (float, np.floating)) and np.isnan(v):
        return ""
    s = _id_str(v)
    if s not in ids and str(v) in ids:
        s = str(v)
    return "" if s in _ROOT_TEXT else s


# The text of a missing parent, which marks a root.
_ROOT_TEXT = ("nan", "NA", "None", "<NA>")
