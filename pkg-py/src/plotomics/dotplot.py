"""Marker gene dot plot widget."""

from __future__ import annotations

import warnings
from collections import Counter
from typing import Any, Literal

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _category_levels,
    _check_choice,
    _check_legend_position,
    _column,
    _na_text,
    _not_in,
    _positive_cap,
    _text_or_none,
    _titles,
    _to_float32,
    pack_columns,
)


class Dotplot(PlotomicsWidget):
    """Dot plot with features down the rows and groups across the columns.

    Dot size is the fraction of the group that expresses the gene, and dot
    colour is the expression level. With the two channels, a gene high in a few
    cells and a gene moderate in all of them look different, which colour alone
    cannot show.

    Dot area, not radius, is proportional to the percentage. A radius scaled
    linearly would quadruple the ink for a doubled percentage and overstate the
    strongest cells.

    Rows and columns are drawn in the order given. The component does not sort
    genes by the group they mark best: that order is a choice of the analysis.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or mapping of arrays in long form, one row per
        dot, with ``gene`` and ``cluster`` key columns, a ``pct`` column
        (percent expressing, 0-100) that sets the dot size, and a ``value``
        column (expression level) that sets the dot colour. A missing
        ``value``, such as the NaN of a scaled gene that is constant across
        groups, is drawn as an open ring and left out of the colour scale. A
        missing ``pct`` draws no dot.
    genes, clusters:
        Fix the row and column order, naming each gene or cluster once. A
        pandas Categorical supplies it from its categories. Defaults to the
        order of appearance.
    value_label, size_label:
        Legend titles.
    colormap:
        Colour ramp for the colour channel: ``"viridis"``, ``"rdbu"``,
        ``"ltc"`` (an earthy teal to sand to rust sequential ramp) or
        ``"ltcdiv"`` (its diverging counterpart, neutral cream at the midpoint).
        A diverging ramp puts its middle colour on 0, so scaled expression
        reads above and below the mean.
    max_radius:
        Radius in pixels of the largest dot, the dot of a percentage of
        ``size_max`` or more. A single positive number.
    size_max:
        The percentage that gets the largest dot, a single number above 0 and
        at most 100. Lower it when every group has few cells expressing, so
        the dots stay large enough to read. A higher percentage draws the
        largest dot too.
    value_domain:
        ``(min, max)`` fixing the colour scale. ``None`` uses the data range,
        or for a diverging ramp a range centred on 0. Set it when comparing
        two dot plots side by side.
    show_grid, show_legend:
        Toggle the gridlines and the legends.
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
        Where the colour bar and the size legend go: ``"right"``, the
        default, one under the other right of the grid; ``"top"`` or
        ``"bottom"``, side by side in a band above the grid or under its
        column labels; or ``"none"``, as ``show_legend=False``.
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
    ...     "gene": ["CD3D", "MS4A1", "CD3D", "MS4A1"],
    ...     "cluster": ["T", "T", "B", "B"],
    ...     "pct": [88, 4, 6, 91],
    ...     "value": [2.4, 0.1, 0.2, 2.7],
    ... })
    >>> Dotplot(df)  # doctest: +SKIP
    """

    _esm = STATIC / "dotplot.js"

    def __init__(
        self,
        data: Any,
        *,
        genes: list[str] | None = None,
        clusters: list[str] | None = None,
        value_label: str = "mean expression",
        size_label: str = "% expressing",
        colormap: Literal["viridis", "rdbu", "ltc", "ltcdiv"] = "viridis",
        max_radius: float = 9.0,
        size_max: float = 100.0,
        value_domain: tuple[float, float] | None = None,
        show_grid: bool = True,
        show_legend: bool = True,
        theme: dict | None = None,
        height: int = 560,
        legend_position: str = "right",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        gene = _column(data, "gene")
        cluster = _column(data, "cluster")
        pct_col = _column(data, "pct")
        value_col = _column(data, "value")
        missing = [
            name
            for name, col in (
                ("gene", gene), ("cluster", cluster),
                ("pct", pct_col), ("value", value_col),
            )
            if col is None
        ]
        if missing:
            raise ValueError(
                "`data` is missing column(s): " + ", ".join(missing) + "."
            )

        _check_choice(colormap, "colormap", ("viridis", "rdbu", "ltc", "ltcdiv"))
        pct = _to_float32(pct_col, "pct")
        value = _to_float32(value_col, "value")
        if pct.size == 0:
            raise ValueError("`data` has to hold at least one row.")
        if np.any(pct < 0) or np.any(pct > 100):
            raise ValueError("`pct` has to be a percentage in [0, 100].")

        radius = _positive_cap(max_radius, "max_radius")
        if radius is None:
            # None or infinity: no radius to draw at.
            raise ValueError("`max_radius` has to be a single positive number.")
        try:
            top = _positive_cap(size_max, "size_max")
        except ValueError:
            top = None
        if top is None or top > 100:
            raise ValueError(
                "`size_max` has to be a single number above 0 and at most 100."
            )
        finite = pct[np.isfinite(pct)]
        if finite.size and 0 < finite.max() <= 1 and top > 1:
            warnings.warn(
                "Every `pct` is 1 or less. `pct` is a percentage from 0 to "
                "100, so fractions from 0 to 1 draw every dot tiny. Multiply "
                "fractions by 100, or lower `size_max` when every group has "
                "few cells expressing.",
                stacklevel=2,
            )

        buffer, schema = pack_columns({"pct": pct, "value": value})
        # A missing gene or cluster goes as null.
        json_columns: dict[str, list] = {
            "gene": _text_or_none(gene),
            "cluster": _text_or_none(cluster),
        }

        # A pandas Categorical is the caller stating the order they want, which
        # for a dot plot is the point: the diagonal only appears under one.
        if genes is None:
            genes = _category_levels(gene)
        if clusters is None:
            clusters = _category_levels(cluster)

        meta: dict[str, Any] = {
            "valueLabel": value_label,
            "sizeLabel": size_label,
        }
        for key, order, col in (
            ("genes", genes, json_columns["gene"]),
            ("clusters", clusters, json_columns["cluster"]),
        ):
            if order is None:
                continue
            order = _text_or_none(order)
            # A name given twice leaves one row or column empty, and its dots
            # all go to the other.
            counts = Counter(order)
            twice = [o for o in dict.fromkeys(order) if counts[o] > 1]
            if twice:
                raise ValueError(
                    f"`{key}` has to name each {key[:-1]} once; repeated: "
                    + _na_text(twice[:5])
                    + "."
                )
            unknown = _not_in(col, order)
            if unknown:
                raise ValueError(
                    f"Some {key} in the data are not present in `{key}`: "
                    + _na_text(unknown[:5])
                    + "."
                )
            meta[key] = order

        options: dict[str, Any] = {
            "colormap": colormap,
            "maxRadius": radius,
            "sizeMax": top,
            "showGrid": show_grid,
            "showLegend": show_legend,
            "legendPosition": _check_legend_position(legend_position),
        }
        if value_domain is not None:
            if len(value_domain) != 2:
                raise ValueError("`value_domain` has to have two values.")
            if not np.all(np.isfinite(np.asarray(value_domain, dtype=float))):
                raise ValueError(
                    "`value_domain` has to be two finite numbers; for a column "
                    "with missing values, use np.nanmin and np.nanmax."
                )
            options["valueDomain"] = [float(v) for v in value_domain]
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
