"""Kaplan-Meier survival curve widget."""

from __future__ import annotations

import warnings
from collections.abc import Mapping
from typing import Any

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _category_levels,
    _column,
    _keyed_colors,
    _level_colors,
    _text_or_none,
    _titles,
    _to_float32,
    _to_float64,
    pack_columns,
)

#: The corners ``p_label_position`` takes, and "auto".
_P_LABEL_POSITIONS = ("auto", "top-left", "top-right", "bottom-left", "bottom-right")


class Km(PlotomicsWidget):
    """Kaplan-Meier survival curves with a number-at-risk table.

    The widget draws a right-continuous step curve per stratum, with censoring
    ticks, an optional pointwise confidence band and the number-at-risk table
    underneath. The table is on by default: it shows how many patients each
    part of a curve rests on, and the tail of a curve often rests on a handful.

    The widget draws the estimates it is given and computes none itself. Pass
    the estimates of a fit from ``lifelines``, ``scikit-survival`` or any other
    library; each curve steps at the times and values given, where the plot of
    that library steps.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or mapping of arrays with numeric ``time`` and
        ``surv`` columns and optional ``lower``, ``upper``, ``group`` and
        ``n_risk`` columns. ``n_risk`` is the number at risk just before each
        row's time, which the tooltip shows. A stratum whose first row comes
        after time 0 starts at 100% at time 0, as a Kaplan-Meier curve does.
        Within a stratum, the rows need to be in ascending time order.
        A row with a missing ``time`` or ``surv`` (None or NaN) is left out
        with a warning, so the step before it runs on to the next row. An
        infinite ``time`` is not drawn, and a missing or infinite ``lower`` or
        ``upper`` leaves a gap in the band. Both give a warning.
    groups:
        Fixes the stratum order and colour assignment. Defaults to order of
        appearance, or to the categories of a pandas Categorical that have
        rows.
    group_colors:
        One hex colour per stratum. ``None`` uses the categorical palette. A
        dict, or a pandas Series indexed by stratum, goes to the stratum of
        that name, in any order, and each stratum needs one. A list goes to
        the strata in order; for a Categorical ``group`` column it may also
        be one per category, and then the colours of categories with no rows
        are not used.
    censor:
        Optional mapping with ``time`` and ``surv`` arrays, and an optional
        ``group`` array, for the censoring ticks. A tick with a missing or
        infinite ``time`` or ``surv`` has no place on the plot and is left out
        with a warning.
    risk_times:
        Times for the at-risk table, also used as the x-axis ticks.
    risk_counts:
        Array shaped (strata, len(risk_times)) of the number still at risk.
        A missing count (None or NaN) reads "NA" in the table.
    p_label:
        Optional annotation drawn inside the panel, e.g.
        ``"log-rank p = 0.02"``. The widget does not compute it: pass the
        result of a test as text. ``p_label_position`` sets the corner it goes
        in.
    show_ci, show_censors, show_risk_table, show_legend:
        Toggle the confidence band, censoring ticks, at-risk table and legend.
    y_from_zero:
        Start the y axis at zero. This is on by default and is never decided
        from the data, because zooming the y axis exaggerates the separation
        between curves.
    line_width:
        Curve stroke width in pixels.
    x_label, y_label:
        Axis titles.
    legend_title:
        Optional title for the stratum legend, such as the name of the
        variable the strata come from, in bold. In a legend in a row it comes
        first, with a colon; in a legend at the right it sits above the
        entries. ``None``, the default, draws none.
    legend_position:
        Where the stratum legend goes: ``"top"``, the default, in a row above
        the curves; ``"bottom"``, in a row under the plot; ``"right"``, in a
        column right of the curves; or ``"none"``. Hovering a legend entry or
        a curve fades the other strata. A click keeps one stratum picked out
        until a second click on it or a click on empty space.
    p_label_position:
        The corner of the panel ``p_label`` goes in. ``"auto"``, the default,
        takes the corner that the curves, their bands and their censoring
        ticks cross least: the top right when the curves fall to 0%, and the
        bottom left when they stay high or no corner is clearer.
        ``"top-left"``, ``"top-right"``, ``"bottom-left"`` or
        ``"bottom-right"`` puts it in that corner.
    theme:
        Optional dict of theme overrides, such as colours and fonts, merged
        over the defaults of the plot in the browser. ``None`` uses the default
        theme. Its ``padding`` entry is the space in px between the edge of the
        widget and the plot: one number for every side, or a dict with any of
        the keys ``top``, ``right``, ``bottom`` and ``left``. A side left out
        keeps the default of 10.
        Its ``categorical`` entry is an ordered palette: a list of colours that
        go to the strata in order. Colours are not matched by name. It can also
        name a built-in palette: ``"tol-bright"``, the default,
        ``"tol-muted"``, ``"okabe-ito"``, ``"tableau-10"``, ``"palette-20"``,
        ``"palette-28"`` or ``"palette-100"``. The default gives up to six
        strata the six hues of Paul Tol's bright scheme, and more strata the
        20-, 28- or 100-colour palette.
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
    >>> df = pd.DataFrame({
    ...     "time": [0, 5, 12, 0, 7, 15],
    ...     "surv": [1, 0.9, 0.7, 1, 0.8, 0.5],
    ...     "group": ["treated"] * 3 + ["control"] * 3,
    ... })
    >>> Km(df)  # doctest: +SKIP
    """

    _esm = STATIC / "km.js"

    def __init__(
        self,
        data: Any,
        *,
        groups: list[str] | None = None,
        group_colors: list[str] | dict[str, str] | None = None,
        censor: Any = None,
        risk_times: Any = None,
        risk_counts: Any = None,
        p_label: str | None = None,
        show_ci: bool = True,
        show_censors: bool = True,
        show_risk_table: bool = True,
        show_legend: bool = True,
        y_from_zero: bool = True,
        line_width: float = 2.0,
        x_label: str = "time",
        y_label: str = "overall survival",
        legend_title: str | None = None,
        legend_position: str = "top",
        p_label_position: str = "auto",
        theme: dict | None = None,
        height: int = 520,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        if legend_title is not None and not isinstance(legend_title, str):
            raise ValueError(
                "`legend_title` has to be one string, or None for no title."
            )
        if legend_position not in ("top", "bottom", "right", "none"):
            raise ValueError(
                '`legend_position` has to be one of "top", "bottom", "right" '
                'or "none".'
            )
        if p_label_position not in _P_LABEL_POSITIONS:
            raise ValueError(
                '`p_label_position` has to be one of "auto", "top-left", '
                '"top-right", "bottom-left" or "bottom-right".'
            )
        t = _column(data, "time")
        s = _column(data, "surv")
        if t is None or s is None:
            raise ValueError("`data` has to have the columns `time` and `surv`.")

        time = _to_float32(t, "time")
        surv = _to_float32(s, "surv")
        if time.size == 0:
            raise ValueError("`data` has to hold at least one row.")

        numeric: dict[str, Any] = {"time": time, "surv": surv}
        for name in ("lower", "upper"):
            col = _column(data, name)
            if col is not None:
                numeric[name] = _to_float32(col, name)
        # The number at risk, for the tooltip; a missing one is left out of
        # it. float64 holds every whole count.
        n_risk = _column(data, "n_risk")
        if n_risk is not None:
            numeric["risk"] = _to_float64(n_risk, "n_risk")
        grp_col = _column(data, "group")
        # A missing group goes as null (no curve), never as a group "nan".
        grp = _text_or_none(grp_col) if grp_col is not None else None

        # Every column has one value per row. This is checked before any row
        # is left out, so a short column is never paired with the wrong rows.
        sizes = {
            ("n_risk" if k == "risk" else k): int(v.size)
            for k, v in numeric.items()
        }
        if grp is not None:
            sizes["group"] = len(grp)
        if len(set(sizes.values())) > 1:
            detail = ", ".join(f"`{k}` ({n})" for k, n in sizes.items())
            raise ValueError(
                f"All columns have to be the same length; got {detail}."
            )

        # A row with no time or no estimate has no place on the curve. Drawn,
        # it would join its neighbours with a slope; left out, the step
        # before it runs on to the next row. R leaves it out with the same
        # warning.
        keep = ~(np.isnan(time) | np.isnan(surv))
        if not keep.all():
            warnings.warn(
                f"Left out {int(keep.size - keep.sum())} row(s) with a "
                "missing `time` or `surv`.",
                stacklevel=2,
            )
            if not keep.any():
                raise ValueError("`data` has to hold at least one row.")
            numeric = {k: v[keep] for k, v in numeric.items()}
            if grp is not None:
                grp = [g for g, k in zip(grp, keep) if k]
        # An infinite time has no place on the axis, and the browser leaves
        # the row out. An infinite surv fails the check below. R words both
        # the same way.
        n_inf = int(np.count_nonzero(np.isinf(numeric["time"])))
        if n_inf:
            warnings.warn(
                f"`time` has {n_inf} infinite value(s); those rows are not "
                "drawn.",
                stacklevel=2,
            )
        surv = numeric["surv"]
        if np.any(surv < 0) or np.any(surv > 1):
            raise ValueError("`surv` has to be a probability in [0, 1].")
        # A missing or infinite bound leaves a gap in the band, with the
        # warning R gives.
        for name in ("lower", "upper"):
            if name not in numeric:
                continue
            n_gap = int(np.count_nonzero(~np.isfinite(numeric[name])))
            if n_gap:
                warnings.warn(
                    f"`{name}` has {n_gap} value(s) that are missing (NA or "
                    "NaN) or infinite; the confidence band has a gap there.",
                    stacklevel=2,
                )
        buffer, schema = pack_columns(
            numeric,
            quiet=("time", "surv", "lower", "upper", "risk"),
            names={"risk": "n_risk"},
        )

        json_columns: dict[str, list] = {}
        if grp is not None:
            json_columns["group"] = grp

        meta: dict[str, Any] = {}
        # Which categories have rows, when colours or counts come one per
        # category.
        used: list[bool] | None = None
        cats: list[str] | None = None
        if groups is None and grp_col is not None:
            # A pandas Categorical is the caller stating the stratum order.
            cats = _category_levels(grp_col)
            if cats is not None:
                # A category with no rows draws no curve, so it has no place
                # in the legend or the risk table, as in R.
                present = {g for g in grp if g is not None}
                groups = [c for c in cats if c in present]
                if len(groups) != len(cats):
                    used = [c in present for c in cats]
            else:
                seen: list[str] = []
                for g in grp:
                    if g is not None and g not in seen:
                        seen.append(g)
                groups = seen
        if groups is not None:
            groups = [str(g) for g in groups]
            unknown = sorted({g for g in grp or [] if g is not None} - set(groups))
            if unknown:
                raise ValueError(
                    "Some strata in the data are not present in `groups`: "
                    + ", ".join(unknown)
                    + "."
                )
            meta["groups"] = groups
        # A single curve has one stratum, so its colour is sent too.
        if group_colors is not None:
            n_strata = 1 if groups is None else len(groups)
            if groups is not None and _keyed_colors(group_colors, groups) is not None:
                # Colours keyed by stratum go to that stratum, as in R.
                group_colors = _level_colors(
                    group_colors, groups, "`group_colors`", "stratum/strata"
                )
            elif isinstance(group_colors, Mapping):
                # A single curve has no stratum names to match.
                group_colors = list(group_colors.values())
            else:
                group_colors = list(group_colors)
                if used is not None and len(group_colors) == len(used):
                    group_colors = [c for c, u in zip(group_colors, used) if u]
            if len(group_colors) != n_strata:
                raise ValueError("`group_colors` has to have one entry per stratum.")
            meta["groupColors"] = [str(c) for c in group_colors]

        if censor is not None:
            ct = _column(censor, "time")
            cs = _column(censor, "surv")
            if ct is None or cs is None:
                # R stops too; leaving the ticks out would hide the mistake.
                raise ValueError(
                    "`censor` has to have the columns `time` and `surv`."
                )
            ct_arr = _to_float64(ct, "time")
            cs_arr = _to_float64(cs, "surv")
            cg = _column(censor, "group")
            # A tick with no group is left out, like its curve.
            cg_list = _text_or_none(cg) if cg is not None else None
            lengths = {"time": int(ct_arr.size), "surv": int(cs_arr.size)}
            if cg_list is not None:
                lengths["group"] = len(cg_list)
            if len(set(lengths.values())) > 1:
                detail = ", ".join(f"`{k}` ({n})" for k, n in lengths.items())
                raise ValueError(
                    "All columns of `censor` have to be the same length; got "
                    f"{detail}."
                )
            # A tick with no time or no survival has no place on the plot;
            # sent, NaN made the widget data invalid JSON. R leaves it out
            # with the same warning.
            keep = np.isfinite(ct_arr) & np.isfinite(cs_arr)
            if not keep.all():
                warnings.warn(
                    f"Left out {int(keep.size - keep.sum())} censor mark(s) "
                    "with a missing or infinite `time` or `surv`.",
                    stacklevel=2,
                )
            if keep.any():
                meta["censorTime"] = [float(v) for v in ct_arr[keep]]
                meta["censorSurv"] = [float(v) for v in cs_arr[keep]]
                if cg_list is not None:
                    meta["censorGroup"] = [
                        g for g, k in zip(cg_list, keep) if k
                    ]

        if risk_times is not None:
            times = [float(v) for v in risk_times]
            meta["riskTimes"] = times
            if risk_counts is not None:
                counts = np.atleast_2d(_to_float64(risk_counts, "risk_counts"))
                index = getattr(risk_counts, "index", None)
                labelled = (
                    hasattr(risk_counts, "iloc")
                    and type(index).__name__ != "RangeIndex"
                )
                # Counts for every category: those of the categories drawn,
                # by index when it names them.
                if used is not None and counts.shape[0] == len(used):
                    if labelled:
                        labels = [str(v) for v in index]
                        if set(labels) == set(cats or []) and len(
                            set(labels)
                        ) == len(labels):
                            counts = counts[[labels.index(g) for g in groups]]
                    else:
                        counts = counts[np.asarray(used)]
                if counts.shape[1] != len(times):
                    raise ValueError(
                        "`risk_counts` has to have one column per `risk_times` entry."
                    )
                if groups is not None and counts.shape[0] != len(groups):
                    raise ValueError(
                        "`risk_counts` has to have one row per stratum."
                    )
                # A DataFrame indexed by stratum is put in `groups` order, as
                # R does with a matrix that has row names.
                if groups is not None and labelled and len(index) == len(groups):
                    labels = [str(v) for v in index]
                    if len(set(labels)) == len(labels) and set(labels) == set(groups):
                        counts = counts[[labels.index(g) for g in groups]]
                # Row-major: the component indexes it as group * ntimes + j.
                # A missing count goes as null, which the table prints
                # "NA".
                meta["riskCounts"] = [
                    int(v) if np.isfinite(v) else None
                    for v in counts.reshape(-1)
                ]

        if p_label is not None:
            meta["pLabel"] = str(p_label)

        options: dict[str, Any] = {
            "showCI": show_ci,
            "showCensors": show_censors,
            "showRiskTable": show_risk_table,
            "showLegend": show_legend,
            "yFromZero": y_from_zero,
            "lineWidth": line_width,
            "xLabel": x_label,
            "yLabel": y_label,
        }
        if legend_title is not None:
            options["legendTitle"] = legend_title
        options["legendPosition"] = legend_position
        options["pLabelPosition"] = p_label_position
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
