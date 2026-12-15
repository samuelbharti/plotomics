"""Oncoplot (OncoPrint) widget."""

from __future__ import annotations

import numbers
from collections import Counter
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
    _na_text,
    _not_in,
    _positive_cap,
    _require_flag,
    _text_or_none,
    _titles,
    _to_float32,
    pack_columns,
)


def memo_sort(
    genes: list[str] | None,
    samples: list[str],
    alt_gene: list[str],
    alt_sample: list[str],
    sort_genes: bool = False,
) -> tuple[list[str], list[str]]:
    """Return the conventional oncoplot row and column order.

    With ``genes=None``, the genes are those of ``alt_gene``, ordered by the
    number of samples in ``samples`` they are altered in (several mutations in
    one sample count once); a gene altered only in other samples comes last, by
    name. Given genes keep their order; ``sort_genes=True`` orders them by that
    count too. Samples are then ordered so that the carriers of the top gene
    come first, with ties broken by the next gene down. This is the "memo sort"
    that cBioPortal popularised, and it shows mutual exclusivity between
    drivers as a staircase.

    Remaining ties go by name in code point order, whatever the locale.

    The function is exported on its own so that a caller can compute the order
    once and reuse it for both an interactive widget and a static rendering.
    Two implementations then cannot break ties differently.
    """
    # A row with no gene or no sample counts for neither, as in Oncoplot.
    pairs = {
        (g, s)
        for g, s in zip(alt_gene, alt_sample)
        if g is not None and s is not None
    }
    if genes is None or sort_genes:
        # Only the samples shown count, as in R.
        shown = set(samples)
        counts = Counter(g for g, s in pairs if s in shown)
        if genes is None:
            genes = sorted({g for g, _ in pairs})
        genes = sorted(genes, key=lambda g: (-counts.get(g, 0), g))
    else:
        genes = list(genes)
    gi = {g: i for i, g in enumerate(genes)}
    hits: dict[str, int] = {s: 0 for s in samples}
    # One bit per gene, most frequent gene in the highest bit, so ordinary
    # descending sort reproduces the staircase without a per-row pass.
    for g, s in zip(alt_gene, alt_sample):
        if g in gi and s in hits:
            hits[s] |= 1 << (len(genes) - 1 - gi[g])
    samples = sorted(samples, key=lambda s: (-hits[s], s))
    return genes, samples


class Oncoplot(PlotomicsWidget):
    """Oncoplot (OncoPrint) of the alteration landscape of a cohort.

    The plot is a gene x sample grid of categorical alteration classes. A
    per-sample burden barplot sits above the grid, a per-gene frequency barplot
    to its right, and optional clinical annotation strips below it. The grid
    renders on a canvas, so cohort-scale matrices (hundreds of genes by
    thousands of samples) stay interactive. Labels and the legend are an SVG
    overlay.

    The component draws rows and columns in the order it is given. The caller
    decides the order: an order worked out again in the browser could let two
    renderings of the same data disagree. Pass ``genes`` or ``samples`` to
    override the default :func:`memo_sort` order.

    Parameters
    ----------
    data:
        A pandas ``DataFrame`` or mapping of arrays of altered pairs only, with
        columns ``gene``, ``sample`` and ``class``. Unaltered pairs are not in
        it, and the full grid is rebuilt from ``genes`` and ``samples``. A row
        with a missing gene or sample is left out before anything is counted,
        so it adds no sample column, gene row or class.
    genes, samples:
        Explicit row and column order. Defaults to the memo-sorted order of the
        genes and samples present in the data; with ``samples`` given, only
        those samples count to order the genes. Given ``genes`` keep their
        order, and the samples are sorted by it. The frequency bars divide by
        the number of samples shown, so pass ``samples`` to count unaltered
        samples of the cohort too.
    classes:
        Alteration classes, fixing both legend order and colour assignment.
        Defaults to the classes present, most frequent first, with equal counts
        by name. A missing class stops with an error, unless ``classes`` holds
        None too: then it is a class of its own, sent as null. A gene and
        sample with two or more different classes is drawn as ``"Multi-hit"``,
        in dark grey, which is added to the classes when it occurs.
    class_colors:
        One hex colour per entry of ``classes``. A dict, or a pandas Series
        indexed by class, gives each class the colour under its name,
        whatever the order, and every class needs one but ``"Multi-hit"``,
        which keeps its dark grey unless named. A list goes to the classes in
        order. ``None`` gives each common
        class a fixed colour, so a class keeps its colour from plot to plot.
        The common classes are those of MAF files (``Missense_Mutation``,
        ``Nonsense_Mutation``, ``Frame_Shift_Del``, ``Frame_Shift_Ins``,
        ``Splice_Site``, ``In_Frame_Del``, ``In_Frame_Ins``,
        ``Nonstop_Mutation``, ``Translation_Start_Site``), the copy-number
        classes (``Amplification``, ``Gain``, ``Deep_Deletion``,
        ``Shallow_Deletion``), ``Fusion`` and ``Multi-hit``, with their usual
        other names, such as ``Truncating`` or ``Amp``. A name matches in any
        case, and spaces, underscores and hyphens count as the same. Other
        classes take colours that no common class uses.
    burden:
        One value per sample for the top barplot. Defaults to the number of
        altered genes per sample.
    annotations:
        Optional clinical strips, each a mapping with ``name``, ``values`` and
        optional ``colors``. ``values`` keyed by sample (a dict, or a pandas
        Series whose index names samples) are matched to the columns by name. A
        plain list, or a Series indexed by row number, is read in the order of
        ``samples``, so it needs ``samples``. The levels of a strip, in legend
        order, are the categories of a pandas Categorical, unused ones
        included, the distinct numbers in increasing order for numeric values,
        so 10 comes after 2, written without a trailing ``.0`` (``1``, not
        ``1.0``), and otherwise the distinct values in code point order.
        ``colors`` as a dict, or a pandas Series whose index names levels,
        gives each level the colour under its name, whatever the order, and
        every level needs one. A list of ``colors``, or a Series whose index
        names no level, goes to the levels in that order.
    show_burden, show_frequency, show_annotations, show_legend:
        Toggle the surrounding panels.
    empty_color:
        Fill for a gene x sample cell with no alteration.
    burden_color, frequency_color:
        Hex fills for the per-sample burden bars above the grid and the per-gene
        frequency bars to its right.
    x_label, burden_label:
        Axis titles for the sample axis and the burden barplot.
    cell_gap_x, cell_gap_y:
        Gap between cells as a fraction of cell size. Set both to ``0`` for a
        solid block once a cohort is wide enough that the gaps take more pixels
        than the cells.
    max_cell_width, max_cell_height:
        Largest width and height of a cell, in px. Without a cap, a few
        samples or genes would stretch each cell into a large block. The grid
        then ends short of the widget, and the frequency bars, the strips, the
        sample count and the legend follow it. ``None`` or infinity turns a
        cap off.
    show_sample_labels:
        Write each sample's name under its column, below the annotation
        strips. The names are drawn only when the cells are wide enough: every
        name when a cell is as wide as the text is tall and 2 px, every second,
        third or fourth name when the cells are a little narrower, and none
        past that. Off by default.
    legend_position:
        Where the legend of the classes and the annotation strips goes:
        ``"bottom"``, the default, in rows under the plot; ``"top"``, in rows
        above the burden bars; ``"right"``, in a column right of the
        frequency bars; or ``"none"``. Hovering a class in the legend fades
        the cells of the other classes. A click on a class, in the legend or
        on a cell, keeps it picked out until a second click on it or a click
        on empty space.
    theme:
        Optional dict of theme overrides, such as colours and fonts, merged
        over the defaults of the plot in the browser. ``None`` uses the default
        theme. Its ``padding`` entry is the space in px between the edge of the
        widget and the plot: one number for every side, or a dict with any of
        the keys ``top``, ``right``, ``bottom`` and ``left``. A side left out
        keeps the default of 10.
        Its ``categorical`` entry is an ordered palette: a list of colours that
        go to the alteration classes in order, in place of the fixed colours of
        the common classes. Colours are not matched by name.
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
    >>> alt = pd.DataFrame({
    ...     "gene": ["TP53", "TP53", "PIK3CA", "PIK3CA", "GATA3"],
    ...     "sample": ["S1", "S2", "S2", "S3", "S1"],
    ...     "class": ["Missense", "Truncating", "Missense", "Amplification",
    ...               "Missense"],
    ... })
    >>> Oncoplot(alt)  # doctest: +SKIP
    """

    _esm = STATIC / "oncoplot.js"

    def __init__(
        self,
        data: Any,
        *,
        genes: list[str] | None = None,
        samples: list[str] | None = None,
        classes: list[str] | None = None,
        class_colors: list[str] | dict[str, str] | None = None,
        burden: Any = None,
        annotations: list[dict[str, Any]] | None = None,
        show_burden: bool = True,
        show_frequency: bool = True,
        show_annotations: bool = True,
        show_legend: bool = True,
        empty_color: str = "#EFE9DC",
        burden_color: str = "#0E7175",
        frequency_color: str = "#ED773C",
        x_label: str = "samples",
        burden_label: str = "alterations",
        cell_gap_x: float = 0.12,
        cell_gap_y: float = 0.16,
        max_cell_width: float | None = 48,
        max_cell_height: float | None = 32,
        show_sample_labels: bool = False,
        legend_position: str = "bottom",
        theme: dict | None = None,
        height: int = 560,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        show_sample_labels = _require_flag(show_sample_labels, "show_sample_labels")
        if legend_position not in ("top", "bottom", "right", "none"):
            raise ValueError(
                '`legend_position` has to be one of "top", "bottom", "right" '
                'or "none".'
            )
        max_cell_width = _positive_cap(max_cell_width, "max_cell_width")
        max_cell_height = _positive_cap(max_cell_height, "max_cell_height")
        g_col = _column(data, "gene")
        s_col = _column(data, "sample")
        c_col = _column(data, "class")
        if g_col is None or s_col is None or c_col is None:
            raise ValueError(
                "`data` has to have the columns `gene`, `sample` and `class`."
            )
        # A missing gene, sample or class is None, never the text "nan".
        alt_gene = _text_or_none(g_col)
        alt_sample = _text_or_none(s_col)
        alt_class = _text_or_none(c_col)
        if not alt_gene:
            raise ValueError("`data` has to hold at least one row.")
        # A row with no gene or no sample names no cell. It is left out before
        # anything is counted, as in R, so it adds no column, row, class or
        # Multi-hit.
        rows = [
            (g, s_, c)
            for g, s_, c in zip(alt_gene, alt_sample, alt_class)
            if g is not None and s_ is not None
        ]
        if not rows:
            raise ValueError("`data` has to hold at least one row.")
        alt_gene = [g for g, _, _ in rows]
        alt_sample = [s_ for _, s_, _ in rows]
        alt_class = [c for _, _, c in rows]

        if classes is None:
            # Most frequent first, equal counts by name in code point order,
            # as R orders them. A missing class is not counted; it stops
            # below, as in R, unless the given classes hold None.
            counted = Counter(c for c in alt_class if c is not None)
            classes = sorted(counted, key=lambda c: (-counted[c], c))
        # A missing class given in `classes` stays None, as R keeps NA.
        classes = _text_or_none(classes)
        unknown = _not_in(alt_class, classes)
        if unknown:
            raise ValueError(
                "Some classes in the data are not present in `classes`: "
                + _na_text(unknown)
                + "."
            )
        keyed_colors = (
            class_colors is not None
            and _keyed_colors(class_colors, classes) is not None
        )
        if (
            class_colors is not None
            and not keyed_colors
            and len(class_colors) != len(classes)
        ):
            raise ValueError("`class_colors` has to have one entry per class.")

        # A gene and sample with two or more different classes is one cell,
        # drawn as "Multi-hit"; otherwise the last row would win silently.
        by_pair: dict[tuple[str, str], set[str]] = {}
        for g, s_, c in zip(alt_gene, alt_sample, alt_class):
            by_pair.setdefault((g, s_), set()).add(c)
        multi = {k for k, v in by_pair.items() if len(v) > 1}
        if multi:
            if MULTI_HIT not in classes:
                classes = [*classes, MULTI_HIT]
                if class_colors is not None and not keyed_colors:
                    class_colors = [*class_colors, MULTI_HIT_COLOR]
            alt_class = [
                MULTI_HIT if (g, s_) in multi else c
                for g, s_, c in zip(alt_gene, alt_sample, alt_class)
            ]

        present_samples = sorted(set(alt_sample))
        genes_in = list(genes) if genes is not None else None
        samples_in = list(samples) if samples is not None else present_samples
        if genes is None or samples is None:
            # Given genes keep their order, and the samples follow it. Only
            # the samples shown count to order the genes.
            sorted_genes, sorted_samples = memo_sort(
                genes_in, samples_in, alt_gene, alt_sample
            )
            genes_in = list(genes) if genes is not None else sorted_genes
            samples_in = list(samples) if samples is not None else sorted_samples

        nrows, ncols = len(genes_in), len(samples_in)
        if nrows == 0 or ncols == 0:
            raise ValueError("`data` has to hold at least one row.")

        gi = {g: i for i, g in enumerate(genes_in)}
        si = {s: i for i, s in enumerate(samples_in)}
        ci = {c: i + 1 for i, c in enumerate(classes)}

        # Row-major codes: 0 is unaltered, k is classes[k - 1].
        codes = np.zeros(nrows * ncols, dtype=np.float32)
        for g, s, c in zip(alt_gene, alt_sample, alt_class):
            r, col = gi.get(g), si.get(s)
            if r is None or col is None:
                continue
            codes[r * ncols + col] = ci[c]

        grid = codes.reshape(nrows, ncols) > 0
        freq = np.round(100.0 * grid.sum(axis=1) / ncols, 1).astype(np.float32)
        if burden is None:
            tmb = grid.sum(axis=0).astype(np.float32)
        else:
            tmb = _to_float32(burden, "burden")
            if tmb.size != ncols:
                raise ValueError("`burden` has to have one value per sample.")

        # Three different lengths on purpose: the grid is nrows * ncols, the
        # burden is one per sample and the frequency one per gene. The schema
        # carries each column's own length and offset, so they share a buffer.
        buffer, schema = pack_columns(
            {"codes": codes, "tmb": tmb, "freq": freq},
            equal_length=False,
            names={"tmb": "burden"},
        )

        meta: dict[str, Any] = {
            "nrows": nrows,
            "ncols": ncols,
            "genes": genes_in,
            "samples": samples_in,
            "classes": classes,
        }
        if keyed_colors:
            # Colours keyed by class go to the class of that name; the keys
            # are not taken as colours. Multi-hit, which the plot adds, keeps
            # its grey unless a colour names it.
            keyed = _keyed_colors(class_colors, classes) or {}
            if MULTI_HIT in classes:
                keyed.setdefault(MULTI_HIT, MULTI_HIT_COLOR)
            class_colors = _level_colors(
                keyed, classes, "`class_colors`", "class(es)"
            )
        if class_colors is not None:
            meta["classColors"] = [str(c) for c in class_colors]
        if annotations:
            meta["annotations"] = [
                _annotation(a, samples_in, samples is not None)
                for a in annotations
            ]

        options: dict[str, Any] = {
            "showBurden": show_burden,
            "showFrequency": show_frequency,
            "showAnnotations": show_annotations,
            "showLegend": show_legend,
            "emptyColor": empty_color,
            "burdenColor": burden_color,
            "frequencyColor": frequency_color,
            "xLabel": x_label,
            "burdenLabel": burden_label,
            "cellGapX": cell_gap_x,
            "cellGapY": cell_gap_y,
            # None reaches the browser as null: no cap.
            "maxCellWidth": max_cell_width,
            "maxCellHeight": max_cell_height,
            "showSampleLabels": show_sample_labels,
            "legendPosition": legend_position,
        }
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


def _annotation(
    a: dict[str, Any], samples: list[str], samples_given: bool
) -> dict[str, Any]:
    """Encode one clinical strip as levels plus 0-based codes.

    Values keyed by sample (a dict, or a pandas Series whose index names
    samples) are matched to the columns by name. A plain sequence, or a
    Series indexed by row number, is read in the order of ``samples``, so it
    needs ``samples`` to have been given.
    """
    name = a.get("name")
    values = a.get("values")
    if name is None or values is None:
        raise ValueError("Each annotation needs `name` and `values`.")
    keyed = None
    if isinstance(values, Mapping):
        keyed = {str(k): v for k, v in values.items()}
    elif hasattr(values, "to_dict") and hasattr(values, "index"):
        # A pandas Series is keyed when its index names samples. A row-number
        # index, as left by filtering a table, is read by position.
        index = [str(k) for k in values.index]
        if set(index) & set(samples):
            dup = sorted({k for k in index if index.count(k) > 1})
            if dup:
                raise ValueError(
                    f"Annotation '{name}' has more than one value for "
                    "sample(s): " + ", ".join(dup[:5]) + "."
                )
            keyed = dict(zip(index, values.tolist()))
    if keyed is not None:
        missing = [s for s in samples if s not in keyed]
        if missing:
            raise ValueError(
                f"Annotation '{name}' has no value for sample(s): "
                + ", ".join(missing[:5])
                + "."
            )
        raw = [keyed[s] for s in samples]
    elif not samples_given:
        raise ValueError(
            f"Annotation '{name}' needs sample names: pass `values` as a dict "
            "or a pandas Series keyed by sample, or pass `samples` so a list "
            "can be read in that order."
        )
    else:
        raw = list(values)
    # A pandas Categorical states the level order, as an R factor does.
    # Numbers sort as numbers, so 10 comes after 2, and a whole number reads
    # "1", not "1.0", as R writes it. Other values take code point order, as
    # R's oncoplot() sorts them.
    levels = _category_levels(values)
    nums = None if levels is not None else _annotation_numbers(raw)
    if nums is not None:
        vals = [None if v is None else _number_text(v) for v in nums]
    else:
        vals = _text_or_none(raw)
    if len(vals) != len(samples):
        raise ValueError(f"Annotation '{name}' has to have one value per sample.")
    if nums is not None:
        levels = [
            _number_text(v) for v in sorted({v for v in nums if v is not None})
        ]
    elif levels is None:
        levels = sorted({v for v in vals if v is not None})
    idx = {lv: i for i, lv in enumerate(levels)}
    out: dict[str, Any] = {
        "name": str(name),
        "levels": levels,
        # -1 renders as an empty cell, and does not borrow level 0's colour.
        "codes": [idx.get(v, -1) for v in vals],
    }
    colors = a.get("colors")
    if colors is not None:
        out["colors"] = _level_colors(colors, levels, f"Annotation '{name}'")
    return out


def _annotation_numbers(raw: list[Any]) -> list[float | None] | None:
    """The values of a strip as numbers, a missing one None, or None for text.

    Values are numbers when every value that is not missing (None, NaN,
    pandas NA) is a real number, and not a bool.
    """
    out: list[float | None] = []
    seen = False
    for v, text in zip(raw, _text_or_none(raw)):
        if hasattr(v, "as_py"):
            v = v.as_py()
        if text is None:
            out.append(None)
        elif isinstance(v, numbers.Real) and not isinstance(v, (bool, np.bool_)):
            out.append(float(v))
            seen = True
        else:
            return None
    return out if seen else None


def _number_text(v: float) -> str:
    """A number as R's ``as.character()`` writes a common one: 1, not 1.0."""
    return str(int(v)) if v.is_integer() and abs(v) < 1e15 else repr(v)


# The class for a gene and sample altered in two or more different ways.
MULTI_HIT = "Multi-hit"
MULTI_HIT_COLOR = "#3A3A3A"
