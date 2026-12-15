"""Grouped categorical bar profile widget."""

from __future__ import annotations

from typing import Any

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _check_title,
    _column,
    _na_text,
    _not_in,
    _text_or_none,
    _titles,
    _to_float64,
    pack_columns,
)


class Profile(PlotomicsWidget):
    """An ordered bar profile whose categories collapse into coloured blocks.

    It was built for the 96-context mutational signature plot, where the bars
    are the trinucleotide contexts and the six blocks are the substitution
    classes. This layout is the standard one and reads without a legend. The
    widget works for any ordered categorical profile that groups into runs,
    hence the generic name.

    Bars are drawn on a canvas, so a few thousand bins (a binned copy-number
    profile, a coverage track) work as well as 96 contexts.

    Bars are drawn in the order given. For SBS96 that order is part of the
    convention, so the component does not sort.

    In R this plot is ``bioprofile()``, with the alias
    ``profile_plotomics()``. A function named ``profile()`` would mask the
    ``stats::profile()`` generic, which profiles a fitted model's
    likelihood, when the R package is attached. Python has no such clash,
    so the class keeps the name ``Profile``.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or mapping of arrays with a numeric ``value``
        column. Optional ``group`` (category per bar, whose contiguous runs
        become the header blocks) and ``label`` (per-bar tick label) columns.
    groups:
        Fixes the group order and colour assignment. Defaults to the order of
        appearance. A missing group (None or NaN) is sent as null and is a
        group of its own, drawn as an unnamed block.
    group_colors:
        One hex colour per group. ``None`` uses the categorical palette.
    title:
        Optional title over the plot, a single string, at the top left in
        semibold, as the ``title`` of every plot. ``None``, the default,
        draws none.
    bar_width:
        Fraction of each slot the bar occupies, in ``(0, 1]``.
    as_fraction:
        ``True`` to show each value as a share of the total, in place of the
        raw count. Every finite value then has to be 0 or more.
    show_header, show_bar_labels:
        Toggle the header band and the tick labels. A group name too long for
        its block is cut with an ellipsis, and hovering a block shows its
        group, its number of bars and their total.
    y_label:
        Axis label.
    theme:
        Optional dict of theme overrides, such as colours and fonts, merged
        over the defaults of the plot in the browser. ``None`` uses the default
        theme. Its ``padding`` entry is the space in px between the edge of the
        widget and the plot: one number for every side, or a dict with any of
        the keys ``top``, ``right``, ``bottom`` and ``left``. A side left out
        keeps the default of 10.
        Its ``categorical`` entry is an ordered palette: a list of colours that
        go to the groups in order. Colours are not matched by name.
        A colour given as a CSS custom property, such as
        ``"background": "var(--bg)"``, takes the value the page gives it when
        the plot draws. When the page later changes the property, the parts
        drawn on a canvas keep the old colour until the plot draws again. To
        update them, resize the widget or display it again.
    height:
        Initial widget height in CSS pixels.
    subtitle, caption:
        Optional text around the plot, each a single string. The subtitle
        goes under the title in a muted colour, on up to two lines. The
        caption goes at the bottom left in a smaller muted font, such as for
        the source of the data. The plot takes the height they leave, and the
        PNG and SVG exports keep them. ``None``, the default, draws none.

    Examples
    --------
    >>> import pandas as pd
    >>> df = pd.DataFrame({
    ...     "value": [3, 5, 2, 8],
    ...     "group": ["C>A", "C>A", "C>T", "C>T"],
    ...     "label": ["ACA", "ACC", "TCA", "TCT"],
    ... })
    >>> Profile(df)  # doctest: +SKIP
    """

    _esm = STATIC / "profile.js"

    def __init__(
        self,
        data: Any,
        *,
        groups: list[str] | None = None,
        group_colors: list[str] | None = None,
        title: str | None = None,
        bar_width: float = 0.62,
        as_fraction: bool = False,
        show_header: bool = True,
        show_bar_labels: bool = True,
        y_label: str = "mutations",
        theme: dict | None = None,
        height: int = 380,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        val = _column(data, "value")
        if val is None:
            raise ValueError("`data` has to have a `value` column.")
        if not 0 < bar_width <= 1:
            raise ValueError("`bar_width` has to be in (0, 1].")
        # One True or False, so the check below and the plot read it alike.
        if not isinstance(as_fraction, (bool, np.bool_)):
            raise ValueError(
                "`as_fraction` has to be a single true or false value."
            )
        as_fraction = bool(as_fraction)
        # float64, as R sends a number: float32 would turn 248,956,422 into
        # 248,956,416 in the tooltip, and -1e-50 into -0.
        value = _to_float64(val, "value")
        if value.size == 0:
            raise ValueError("`data` has to hold at least one row.")
        # Shares of a total with negative values are not defined.
        if as_fraction:
            finite = value[np.isfinite(value)]
            negative = int(np.count_nonzero(finite < 0))
            if negative:
                raise ValueError(
                    "`as_fraction` needs every `value` to be 0 or more; "
                    f"found {negative} negative value(s)."
                )

        buffer, schema = pack_columns({"value": value})

        json_columns: dict[str, list] = {}
        grp_col = _column(data, "group")
        grp = _text_or_none(grp_col) if grp_col is not None else None
        if grp is not None:
            json_columns["group"] = grp
        lab_col = _column(data, "label")
        if lab_col is not None:
            json_columns["label"] = _text_or_none(lab_col)

        meta: dict[str, Any] = {}
        if groups is None and grp is not None:
            seen: list[str] = []
            for g in grp:
                if g not in seen:
                    seen.append(g)
            groups = seen
        if groups is not None:
            groups = _text_or_none(groups)
            unknown = _not_in(grp or [], groups)
            if unknown:
                raise ValueError(
                    "Some groups in the data are not present in `groups`: "
                    + _na_text(unknown)
                    + "."
                )
            meta["groups"] = groups
            if group_colors is not None:
                if len(group_colors) != len(groups):
                    raise ValueError(
                        "`group_colors` has to have one entry per group."
                    )
                meta["groupColors"] = [str(c) for c in group_colors]
        title = _check_title(title, "title")
        if title is not None:
            meta["title"] = title

        options: dict[str, Any] = {
            "barWidth": bar_width,
            "asFraction": as_fraction,
            "showHeader": show_header,
            "showBarLabels": show_bar_labels,
            "yLabel": y_label,
        }
        if theme is not None:
            options["theme"] = theme

        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": json_columns, "meta": meta},
            options=_titles(options, subtitle=subtitle, caption=caption),
            _height=height,
            **kwargs,
        )
