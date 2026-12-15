"""Protein domain lollipop widget."""

from __future__ import annotations

import math
from collections import Counter
from collections.abc import Mapping
from numbers import Real
from typing import Any

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _column,
    _keyed_colors,
    _level_colors,
    _na_text,
    _not_in,
    _text_or_none,
    _titles,
    _to_float32,
    pack_columns,
)


def _rows(table: Any, fields: tuple[str, ...], name: str) -> list[dict[str, Any]]:
    """The rows of ``table`` as mappings of ``fields``.

    ``table`` is a list or tuple of mappings, or a table with one column per
    field: a pandas or polars DataFrame, a pyarrow Table or a dict of arrays.
    A DataFrame refuses to be read as true or false, so it is never asked.
    """
    wanted = ", ".join(f"`{f}`" for f in fields[:-1]) + f" and `{fields[-1]}`"
    message = f"`{name}` has to have the columns {wanted}."
    if isinstance(table, (list, tuple)):
        if not all(
            isinstance(r, Mapping) and all(f in r for f in fields) for r in table
        ):
            raise ValueError(message)
        return [{f: r[f] for f in fields} for r in table]
    columns = {f: _column(table, f) for f in fields}
    if any(c is None for c in columns.values()):
        raise ValueError(message)
    # One row given as a single dict holds a value per field, not a column.
    if any(
        isinstance(c, (str, bytes)) or not hasattr(c, "__iter__")
        for c in columns.values()
    ):
        raise ValueError(
            f"`{name}` has to be a list of dicts or a data frame with columns "
            f"{wanted}, not a single dict; put one row in a list."
        )
    # A pyarrow value, null included, as the Python value it holds.
    values = {
        f: [v.as_py() if hasattr(v, "as_py") else v for v in c]
        for f, c in columns.items()
    }
    n = len(values[fields[0]])
    if any(len(v) != n for v in values.values()):
        raise ValueError(f"The columns of `{name}` have to be the same length.")
    return [{f: values[f][i] for f in fields} for i in range(n)]


def _choice(value: Any, name: str, choices: tuple[str, ...]) -> str:
    """``value`` when it is one of ``choices``, else a ValueError that lists
    them, in the words R uses."""
    if not isinstance(value, str) or value not in choices:
        listed = ", ".join(f'"{c}"' for c in choices)
        raise ValueError(f"`{name}` has to be one of {listed}.")
    return value


class Lollipop(PlotomicsWidget):
    """Variants along a protein, drawn over its domain architecture.

    A backbone spans the sequence with domain rectangles on it, each mutation
    stem has a head whose area is proportional to recurrence, and an optional
    post-translational modification track runs below. Variants at one residue
    stack on one stem, most recurrent at the bottom, so the top of a stem is
    the residue's total. A hotspot inside a functional domain stands out from
    truncating variants scattered across one.

    Stems and domains are drawn on a canvas, so a protein with thousands of
    variants stays responsive. Labels, axis and legend are a vector overlay.

    A head large enough to hold its count shows it, in a colour that reads on
    the head. The heads and stems of rare variants are smaller and lighter,
    so a dense run of one-off variants reads as a quiet band along the
    baseline. No two heads overlap: a head that would lie over another moves
    sideways off its stem, at the height of its count, joined to the stem by
    a thin line, and every head stays clear of the domains. The variant
    labels sit above the plot by default (see ``label_layout``).

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or mapping of arrays with ``position``
        (amino-acid position, 1-based) and ``count`` (recurrence, zero or
        more). A variant with a missing position or count is not drawn, and
        is labelled last. Optional ``class`` and ``label`` columns set the
        colour and the text labels.
    length:
        Protein length in residues.
    gene, uniprot:
        Identifiers shown on the axis title.
    domains:
        Optional domain rectangles with ``name``, ``start`` and ``end``: a
        pandas or polars ``DataFrame`` with those columns, or a list of
        mappings with those keys. A domain whose name is
        missing (``None``, NaN or pandas NA) is drawn with no name.
    ptms:
        Optional modification sites with ``position`` and ``type``, as a
        ``DataFrame`` or a list of mappings, as for ``domains``. The legend
        ends with a key that names the types, and the tooltip over a site
        names its type and residue.
    classes:
        Fixes the legend order and colour assignment. Defaults to the classes
        present, most frequent first.
    class_colors, domain_colors:
        Hex colours. A dict, or a pandas Series indexed by class, gives each
        class the colour under its name, whatever the order, and every class
        needs one; a list goes to the classes in order. ``None`` gives the
        classes the colours :class:`~plotomics.Oncoplot` gives them, so a
        class has one colour in both plots: a fixed colour for each common
        class of a MAF file, such as ``Missense_Mutation`` or
        ``Frame_Shift_Del``, and for other classes colours that no common
        class uses. A ``categorical`` palette set in ``theme`` goes to the
        classes in order instead. The domains never take a class colour:
        ``None`` gives them light, muted colours of their own, ``#73BDBF``,
        ``#ABA87C``, ``#A3E4D3``, ``#BC9986``, ``#BBDDE4``, ``#F4C9AA``,
        ``#8EA5A1`` and ``#C3D9AD``, repeated past the eighth domain, less
        any close to a class colour of the plot, so a domain never reads as
        a head. Each domain name is dark or light, whichever reads on its
        fill. A name too long for its domain goes whole in a row under the
        domains, or in a second row, and is cut with an ellipsis only when
        neither has room.
    label_top_n:
        Label the n most recurrent variants. The stems to label are chosen here
        and sent to the browser, so a redraw, an export and any static
        counterpart all label the same ones. ``0`` labels none and ``math.inf``
        labels all.
    show_ptms, show_domains, show_legend:
        Toggle the surrounding tracks.
    min_head_radius, max_head_radius:
        Range of the stem head radius, in pixels. The head area, not the
        radius, is proportional to recurrence, so the two values bound the
        mapping and do not set a size. Raise ``max_head_radius`` when one
        hotspot dwarfs the rest and the difference has to read at a
        glance. A head with a quarter of the top count or more is drawn at
        least large enough to hold its count in the font of the page, up to
        twice ``max_head_radius``. Where the heads crowd, the others are
        drawn smaller, down to half of these radii; a head with no room even
        so is left out, and its stem is drawn in its class colour.
    y_label:
        Axis title for the recurrence axis. It also names the count in the
        tooltip: "12 samples" with the default, and "frequency: 0.3" for
        ``y_label="frequency"``.
    backbone_color, stem_color:
        Hex colours for the protein backbone rectangle and the mutation stems.
    theme:
        Optional dict of theme overrides, such as colours and fonts, merged
        over the defaults of the plot in the browser. ``None`` uses the default
        theme. Its ``padding`` entry is the space in px between the edge of the
        widget and the plot: one number for every side, or a dict with any of
        the keys ``top``, ``right``, ``bottom`` and ``left``. A side left out
        keeps the default of 10.
        Its ``categorical`` palette colours the variant classes only, and never
        the domains (see ``domain_colors``).
        A colour given as a CSS custom property, such as
        ``"background": "var(--bg)"``, takes the value the page gives it when
        the plot draws. When the page later changes the property, the parts
        drawn on a canvas keep the old colour until the plot draws again. To
        update them, resize the widget or display it again.
    height:
        Initial widget height in CSS pixels.
    label_layout:
        Where the variant labels go. ``"above"``, the default, sets them
        above the plot, rotated, each joined to its stem by a thin leader line
        that fans out sideways where hotspots crowd, so no two labels touch.
        A label too long for the room is cut with an ellipsis, and when the
        labels do not all fit across the plot, the least recurrent are left
        out. ``"beside"`` puts each label next to its head, which suits small
        widgets. When no label fits above the plot, or more than half of
        them would be cut, the labels go beside their heads, where a label
        shows whole or not at all.
    y_scale:
        Scale of the count axis: ``"linear"`` (the default), ``"sqrt"`` or
        ``"log"`` (log10). A square-root or log axis spreads out the low
        counts when a few hotspots dwarf the rest. The log axis starts at 1,
        so a variant seen once sits on the baseline; counts below 1, such as
        frequencies, start it at the power of ten under the smallest count.
    legend_position:
        Where the legend of the classes goes: ``"bottom"``, the default, in
        rows under the residue axis; ``"top"``, in rows above the plot;
        ``"right"``, in a column right of the stems; or ``"none"``. The key of
        the modification sites comes last. Hovering a class in the legend
        fades the heads, stems and labels of the other classes. A click on a
        class, in the legend or on a head, keeps it picked out until a second
        click on it or a click on empty space.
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
    >>> v = pd.DataFrame({
    ...     "position": [175, 248, 273],
    ...     "count": [21, 15, 13],
    ...     "class": ["Missense"] * 3,
    ...     "label": ["R175H", "R248Q", "R273H"],
    ... })
    >>> Lollipop(v, length=393, gene="TP53", uniprot="P04637")  # doctest: +SKIP
    """

    _esm = STATIC / "lollipop.js"

    def __init__(
        self,
        data: Any,
        *,
        length: int,
        gene: str | None = None,
        uniprot: str | None = None,
        domains: Any = None,
        ptms: Any = None,
        classes: list[str] | None = None,
        class_colors: list[str] | dict[str, str] | None = None,
        domain_colors: list[str] | None = None,
        label_top_n: int | float = 12,
        show_ptms: bool = True,
        show_domains: bool = True,
        show_legend: bool = True,
        min_head_radius: float = 3,
        max_head_radius: float = 11,
        y_label: str = "samples",
        backbone_color: str = "#E6DCC8",
        stem_color: str = "#93a1b8",
        theme: dict | None = None,
        height: int = 440,
        label_layout: str = "above",
        y_scale: str = "linear",
        legend_position: str = "bottom",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        pos = _column(data, "position")
        cnt = _column(data, "count")
        if pos is None or cnt is None:
            raise ValueError("`data` has to have the columns `position` and `count`.")
        # numbers.Real covers numpy scalars, such as the np.int64 a pandas
        # lookup returns.
        if (
            isinstance(length, bool)
            or not isinstance(length, Real)
            or not math.isfinite(length)
            or length < 1
        ):
            raise ValueError("`length` has to be a single positive protein length.")
        _choice(label_layout, "label_layout", ("above", "beside"))
        _choice(y_scale, "y_scale", ("linear", "sqrt", "log"))
        if legend_position not in ("top", "bottom", "right", "none"):
            raise ValueError(
                '`legend_position` has to be one of "top", "bottom", "right" '
                'or "none".'
            )

        position = _to_float32(pos, "position")
        count = _to_float32(cnt, "count")
        if position.size == 0:
            raise ValueError("`data` has to hold at least one row.")
        if position.size != count.size:
            raise ValueError("`position` and `count` have to be the same length.")
        if np.any(position < 1) or np.any(position > length):
            raise ValueError("`position` has to fall within 1..length.")
        if np.any(count < 0):
            raise ValueError("`count` has to be zero or more.")

        cls_col = _column(data, "class")
        lab_col = _column(data, "label")
        # A missing class is None. R leaves NA out of the classes it counts
        # and then stops on it, so Python does the same below.
        cls = _text_or_none(cls_col) if cls_col is not None else None
        # A missing label goes as null, so the browser draws no text for it.
        lab = _text_or_none(lab_col) if lab_col is not None else None

        if classes is None and cls is not None:
            # Most frequent first, ties by name in code point order, as R
            # orders them.
            counted = Counter(c for c in cls if c is not None)
            classes = sorted(counted, key=lambda c: (-counted[c], c))
        if classes is not None:
            # A missing class given in `classes` stays None, as R keeps NA.
            classes = _text_or_none(classes)
            unknown = _not_in(cls or [], classes)
            if unknown:
                raise ValueError(
                    "Some classes in the data are not present in `classes`: "
                    + _na_text(unknown)
                    + "."
                )
            if class_colors is not None and _keyed_colors(class_colors, classes):
                # Colours keyed by class go to the class of that name; the
                # keys are not taken as colours.
                class_colors = _level_colors(
                    class_colors, classes, "`class_colors`", "class(es)"
                )
            elif class_colors is not None and len(class_colors) != len(classes):
                raise ValueError("`class_colors` has to have one entry per class.")

        buffer, schema = pack_columns({"position": position, "count": count})

        json_columns: dict[str, list] = {}
        if cls is not None:
            json_columns["class"] = cls
        if lab is not None:
            json_columns["label"] = lab

        meta: dict[str, Any] = {"length": float(length)}
        if gene is not None:
            meta["gene"] = str(gene)
        if uniprot is not None:
            meta["uniprot"] = str(uniprot)
        if classes is not None:
            meta["classes"] = classes
        if class_colors is not None:
            meta["classColors"] = [str(c) for c in class_colors]
        domain_rows = (
            []
            if domains is None
            else _rows(domains, ("name", "start", "end"), "domains")
        )
        if domain_rows:
            # A missing name goes as null, so the browser draws no name for
            # it, where str() would write "None".
            names = _text_or_none([d["name"] for d in domain_rows])
            meta["domains"] = [
                {
                    "name": names[i],
                    "start": float(d["start"]),
                    "end": float(d["end"]),
                }
                for i, d in enumerate(domain_rows)
            ]
            if domain_colors is not None:
                meta["domainColors"] = [str(c) for c in domain_colors]
        ptm_rows = [] if ptms is None else _rows(ptms, ("position", "type"), "ptms")
        if ptm_rows:
            types = _text_or_none([p["type"] for p in ptm_rows])
            meta["ptms"] = [
                {"position": float(p["position"]), "type": types[i]}
                for i, p in enumerate(ptm_rows)
            ]

        # Resolve the labelled stems once, here, so the renderer does not
        # pick on its own. With label_top_n = 0 the list is sent empty: the
        # browser labels the top 12 when it gets no list at all.
        if lab is not None:
            # min() takes math.inf down to the number of variants, and max()
            # takes -math.inf up to none, before int() sees either.
            n_top = int(max(0, min(label_top_n, count.size)))
            # A variant with no position is not drawn, so it ranks last, as
            # one with no count does: NaN sorts last.
            rank = np.where(np.isfinite(position), count, np.nan)
            top = np.argsort(-rank, kind="stable")[:n_top]
            meta["labelIndex"] = sorted(int(i) for i in top)

        options: dict[str, Any] = {
            "showPtms": show_ptms,
            "showDomains": show_domains,
            "showLegend": show_legend,
            "minHeadRadius": min_head_radius,
            "maxHeadRadius": max_head_radius,
            "yLabel": y_label,
            "backboneColor": backbone_color,
            "stemColor": stem_color,
            "labelLayout": label_layout,
            "yScale": y_scale,
            "legendPosition": legend_position,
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
