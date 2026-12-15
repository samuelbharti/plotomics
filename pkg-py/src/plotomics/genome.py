"""Plots along the whole genome: copy number segments and GISTIC scores.

``CopyNumber``, ``CopyNumberHeatmap`` and ``Gistic`` draw on the genome
component, which lays the chromosomes end to end on one axis. ``gistic_peaks`` reads the peaks of a
GISTIC run for the labels of ``Gistic``.
"""

from __future__ import annotations

import csv
import io
import math
import os
import re
import warnings
from collections.abc import Mapping
from typing import Any, Literal

import numpy as np

from ._base import (
    STATIC,
    PlotomicsWidget,
    _category_levels,
    _check_choice,
    _column,
    _require_flag,
    _text_or_none,
    _titles,
    pack_columns,
)
from .track import _numbers, _range, _text

# The chromosome lengths of the built-in assemblies, 1 to 22, X and Y: the
# end of the last cytoband of each, from the cytoband tables of maftools,
# as the JavaScript holds them.
_HUMAN = [str(i) for i in range(1, 23)] + ["X", "Y"]
# fmt: off
_ASSEMBLIES: dict[str, list[float]] = {
    "hg19": [
        249250621, 243199373, 198022430, 191154276, 180915260, 171115067,
        159138663, 146364022, 141213431, 135534747, 135006516, 133851895,
        115169878, 107349540, 102531392, 90354753, 81195210, 78077248,
        59128983, 63025520, 48129895, 51304566, 155270560, 59373566,
    ],
    "hg38": [
        248956422, 242193529, 198295559, 190214555, 181538259, 170805979,
        159345973, 145138636, 138394717, 133797422, 135086622, 133275309,
        114364328, 107043718, 101991189, 90338345, 83257441, 80373285,
        58617616, 64444167, 46709983, 50818468, 156040895, 57227415,
    ],
}
# fmt: on
_ASSEMBLY_NAMES = ("hg38", "hg19")
_LEGEND_POSITIONS = ("top", "right", "bottom", "none")

_SEGMENT_COLUMNS = {
    "chrom": ("chrom", "chromosome", "chr", "seqnames", "seqname"),
    "start": ("start", "locstart", "startbp", "startposition", "chromstart"),
    "end": ("end", "locend", "endbp", "endposition", "chromend"),
    "value": (
        "segmean",
        "segmentmean",
        "segcn",
        "log2ratio",
        "log2",
        "mean",
        "value",
    ),
    "sample": (
        "sample",
        "id",
        "sampleid",
        "samplename",
        "tumorsamplebarcode",
        "barcode",
    ),
}
_SEGMENT_WHAT = {
    "chrom": "chromosomes",
    "start": "start positions",
    "end": "end positions",
    "value": "segment means",
    "sample": "samples",
}


def _key(name: Any) -> str:
    """A chromosome name as it is looked up: no "chr", upper case, M for MT."""
    if name is None:
        return ""
    k = str(name).strip()
    if k[:3].lower() == "chr":
        k = k[3:]
    k = k.upper()
    return "M" if k == "MT" else k


def _names(data: Any) -> list[str]:
    """The column names of a DataFrame, a pyarrow Table or a mapping."""
    if isinstance(data, Mapping):
        return [str(k) for k in data]
    names = getattr(data, "column_names", None)
    if names is None:
        names = getattr(data, "columns", None)
    if names is None:
        raise ValueError("Expected a pandas DataFrame or a dict of named columns.")
    return [str(k) for k in names]


def _find(
    data: Any,
    given: str | None,
    candidates: tuple[str, ...],
    arg: str,
    what: str,
    data_arg: str,
    required: bool = True,
) -> str | None:
    """The column named by ``given``, else the first whose name, in lower
    case and without punctuation, is one of ``candidates``."""
    try:
        names = _names(data)
    except ValueError:
        raise ValueError(
            f"`{data_arg}` has to be a DataFrame or a dict of columns."
        ) from None
    if given is not None:
        if not isinstance(given, str) or given not in names:
            raise ValueError(f"`{arg}` has to name a column of `{data_arg}`.")
        return given
    plain = [re.sub(r"[^a-z0-9]", "", n.lower()) for n in names]
    for c in candidates:
        if c in plain:
            return names[plain.index(c)]
    if required:
        raise ValueError(f"`{data_arg}` has no column of {what}; name it with `{arg}`.")
    return None


def _chrom_text(values: Any) -> list[str | None]:
    """Chromosome names as text: 1.0 read from a file as 1, as R writes it."""
    arr = np.asarray(values)
    if arr.dtype.kind == "f":
        return [
            None if not math.isfinite(v) else str(int(v)) if v == int(v) else str(v)
            for v in arr.tolist()
        ]
    return _text_or_none(values)


def _sizes(assembly: str, chrom_sizes: Any) -> tuple[list[str], list[float]]:
    """The names and lengths of the genome to draw."""
    if chrom_sizes is None:
        return list(_HUMAN), list(_ASSEMBLIES[assembly])
    message = (
        "`chrom_sizes` has to be a dict of chromosome names and lengths, or a "
        "DataFrame of names and lengths."
    )
    if isinstance(chrom_sizes, Mapping):
        names = [str(k) for k in chrom_sizes]
        lengths = list(chrom_sizes.values())
    else:
        try:
            cols = _names(chrom_sizes)
        except ValueError:
            raise ValueError(message) from None
        if len(cols) < 2:
            raise ValueError(message)
        names = [str(v) for v in _text_or_none(_column(chrom_sizes, cols[0]))]
        lengths = list(np.asarray(_column(chrom_sizes, cols[1])).tolist())
    try:
        out = [float(v) for v in lengths]
    except (TypeError, ValueError):
        raise ValueError(message) from None
    if (
        not names
        or not all(n and n != "None" for n in names)
        or not all(math.isfinite(v) and v > 0 for v in out)
    ):
        raise ValueError(
            "`chrom_sizes` has to give each chromosome a name and a length above 0."
        )
    return names, out


def _check_rows(
    chrom: list[str | None], end: np.ndarray, sizes: tuple, what: str
) -> None:
    """Warn about rows on chromosomes the genome lacks, and rows that end
    past the end of their chromosome, as rows on another assembly do."""
    names, lengths = sizes
    index = {_key(n): k for k, n in enumerate(names)}
    # TCGA files number X and Y as 23 and 24.
    if "X" in index and "23" not in index:
        index["23"] = index["X"]
    if "Y" in index and "24" not in index:
        index["24"] = index["Y"]
    seen: dict[Any, int] = {}
    unknown: list[str] = []
    n_unknown = 0
    n_past = 0
    for c, e in zip(chrom, end.tolist()):
        k = seen.get(c)
        if k is None:
            k = index.get(_key(c), -1)
            seen[c] = k
            if k < 0 and len(unknown) < 5:
                unknown.append("NA" if c is None else c)
        if k < 0:
            n_unknown += 1
        elif math.isfinite(e) and e > lengths[k]:
            n_past += 1
    if n_unknown:
        warnings.warn(
            f"{n_unknown} {what} on chromosomes the genome does not have "
            f"({', '.join(unknown)}) are left out.",
            stacklevel=3,
        )
    if n_past:
        warnings.warn(
            f"{n_past} {what} end past the end of their chromosome; check that "
            "`assembly` is the genome of the data.",
            stacklevel=3,
        )


def _positive(value: Any, name: str) -> float:
    """A single number above 0, else an error."""
    if isinstance(value, (bool, np.bool_)) or not isinstance(
        value, (int, float, np.integer, np.floating)
    ):
        raise ValueError(f"`{name}` has to be a single number above 0.")
    out = float(value)
    if not (math.isfinite(out) and out > 0):
        raise ValueError(f"`{name}` has to be a single number above 0.")
    return out


def _is_del(types: list[str | None]) -> np.ndarray:
    """Whether each type of a GISTIC table is a deletion."""
    return np.array(
        [t is not None and t.strip()[:3].upper() == "DEL" for t in types],
        dtype=bool,
    )


def _q_text(q: float) -> str:
    """A q-value as R's format() writes it: 0.25, 1e-07."""
    return f"{q:g}"


class _GenomeWidget(PlotomicsWidget):
    """The genome component, which ``CopyNumber`` and ``Gistic`` draw on."""

    _esm = STATIC / "genome.js"

    def _shared_options(
        self,
        options: dict[str, Any],
        *,
        assembly: str,
        chrom_sizes: Any,
        chromosomes: Any,
        region: Any,
        y_domain: Any,
        x_label: Any,
        y_label: Any,
        zoom: Any,
        legend_position: str,
        legend_title: Any,
        theme: Any,
    ) -> dict[str, Any]:
        options["assembly"] = assembly
        if chrom_sizes is not None:
            names, lengths = _sizes(assembly, chrom_sizes)
            options["chromSizes"] = {"names": names, "lengths": lengths}
        if chromosomes is not None:
            if isinstance(chromosomes, (str, bytes)):
                chromosomes = [chromosomes]
            picked = _chrom_text(list(chromosomes))
            if not picked or any(c is None for c in picked):
                raise ValueError("`chromosomes` has to be a list of chromosome names.")
            options["chromosomes"] = picked
        if region is not None:
            options["region"] = _text(region, "region")
        if y_domain is not None:
            options["yDomain"] = _range(y_domain, "y_domain")
        if x_label is not None:
            options["xLabel"] = _text(x_label, "x_label")
        if y_label is not None:
            options["yLabel"] = _text(y_label, "y_label")
        options["zoom"] = _require_flag(zoom, "zoom")
        options["legendPosition"] = legend_position
        if legend_title is not None:
            options["legendTitle"] = _text(legend_title, "legend_title")
        if theme is not None:
            options["theme"] = theme
        return options


class CopyNumber(_GenomeWidget):
    """Copy number segments along the genome.

    Draws the segments of a copy number caller, such as CBS, along the whole
    genome: each segment is a horizontal line over its stretch of the
    chromosome, at its mean log2 ratio, coloured on a diverging scale from
    losses through 0 to gains, with a colour bar. The segments of several
    samples draw over each other, and hovering one fades the others.

    The chromosomes lie end to end in bands of two shades, with their names
    under the axis where they fit. The wheel zooms and a drag pans; zoomed
    in, the axis gives positions in Mb. A double-click on a chromosome zooms
    to it, and a second one, or the reset button, shows the whole genome
    again. Zooming in stops at 10 kb: base-level views are for `IGV`.

    The tooltip gives the sample, the locus and the value of the segment
    under the pointer. The segments are drawn on a canvas, once per pixel
    where they pile up, so 500,000 segments draw in well under a second.

    Parameters
    ----------
    segments:
        A pandas or polars DataFrame, or a dict of columns, with a row per
        segment: its chromosome, its start and end in base pairs and its value,
        and optionally its sample. The column names of CBS output and of TCGA
        and GDC segment files are recognised, such as ``Chromosome``,
        ``Start``, ``End``, ``Segment_Mean`` and ``Sample``, or ``chrom``,
        ``loc.start``, ``loc.end``, ``seg.mean`` and ``ID``. A chromosome may
        be named ``"7"`` or ``"chr7"``, and 23 and 24 stand for X and Y. A row
        with a missing position or value is left out.
    sample, chrom, start, end, value:
        The names of the columns of ``segments`` that hold the sample, the
        chromosome, the start, the end and the value of each segment.
        ``None`` (the default) finds them by name.
    assembly:
        The genome of the positions: ``"hg38"`` (the default) or
        ``"hg19"``. A segment that ends past the end of its chromosome gives
        a warning, as data on another assembly does.
    chrom_sizes:
        The chromosomes of another genome, such as the mouse: a dict of
        their names and lengths in base pairs, or a DataFrame of names and
        lengths, in the order to draw them. It takes the place of
        ``assembly``. ``None`` (the default) uses ``assembly``.
    chromosomes:
        The chromosomes to draw, in order, such as ``range(1, 23)`` for the
        autosomes. ``None`` (the default) draws every chromosome of the
        genome, and X and Y only when a segment is on them.
    region:
        The part of the genome to show first: a chromosome, such as
        ``"chr7"``, or a locus, such as ``"chr7:50,000,000-60,000,000"``.
        ``None`` (the default) shows the whole genome.
    color_by:
        ``"value"`` (the default) colours the segments by their value, with
        a colour bar; ``"sample"`` gives each sample a colour of
        ``theme["categorical"]``, with a legend.
    gain_color, loss_color:
        The colours of gains (values above 0) and losses (below 0).
    neutral_color:
        The colour of 0 on the diverging scale. ``None`` (the default) takes
        a grey that shows on the theme background.
    color_limit:
        The value that takes the full gain colour, and its negative the full
        loss colour. ``None`` (the default) takes the 98th percentile of the
        absolute values, rounded up.
    y_domain:
        The range of values shown, as ``(low, high)``. ``None`` (the
        default) fits it to the data, with 0 in it.
    x_label, y_label:
        Axis titles, each a single string. ``y_label`` also names the value
        in the tooltip and titles the colour bar.
    segment_width:
        The thickness of a segment in px.
    zoom:
        Zoom with the wheel and pan by drag: ``True`` (the default) or
        ``False``.
    legend_position:
        Where the colour bar or the legend goes: ``"top"`` (the default),
        ``"right"``, ``"bottom"`` or ``"none"``.
    legend_title:
        Optional legend title, a single string. ``None`` titles the colour
        bar with ``y_label``.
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
        Height of the widget in CSS px. 420 by default.
    title, subtitle, caption:
        Optional text around the plot, each a single string, as for every
        plot. ``None``, the default, draws none.

    Examples
    --------
    >>> from plotomics import CopyNumber
    >>> # The 5q and 16q losses and the 1p and 8p gains of TCGA-AB-2878,
    >>> # from LAML_CBS_segments.tsv.gz in maftools (TCGA LAML, hg19).
    >>> seg = {
    ...     "Sample": ["TCGA-AB-2878"] * 4,
    ...     "Chromosome": [1, 5, 8, 16],
    ...     "Start.bp": [3218610, 89908905, 28805908, 60271831],
    ...     "End.bp": [79950786, 157726274, 42933372, 79288687],
    ...     "Seg.CN": [0.887, -0.936, 0.840, -0.725],
    ... }
    >>> w = CopyNumber(seg, assembly="hg19", y_label="segment mean",
    ...                title="Copy number changes of TCGA-AB-2878")
    """

    def __init__(
        self,
        segments: Any,
        *,
        sample: str | None = None,
        chrom: str | None = None,
        start: str | None = None,
        end: str | None = None,
        value: str | None = None,
        assembly: Literal["hg38", "hg19"] = "hg38",
        chrom_sizes: Any = None,
        chromosomes: Any = None,
        region: str | None = None,
        color_by: Literal["value", "sample"] = "value",
        gain_color: str = "#B2182B",
        loss_color: str = "#2166AC",
        neutral_color: str | None = None,
        color_limit: float | None = None,
        y_domain: Any = None,
        x_label: str | None = "chromosome",
        y_label: str | None = "log2 copy number ratio",
        segment_width: float = 3,
        zoom: bool = True,
        legend_position: Literal["top", "right", "bottom", "none"] = "top",
        legend_title: str | None = None,
        theme: dict | None = None,
        height: int = 420,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        _check_choice(assembly, "assembly", _ASSEMBLY_NAMES)
        _check_choice(color_by, "color_by", ("value", "sample"))
        _check_choice(legend_position, "legend_position", _LEGEND_POSITIONS)
        given = {
            "chrom": chrom,
            "start": start,
            "end": end,
            "value": value,
            "sample": sample,
        }
        cols = {
            k: _find(
                segments,
                given[k],
                _SEGMENT_COLUMNS[k],
                k,
                _SEGMENT_WHAT[k],
                "segments",
                required=k != "sample",
            )
            for k in _SEGMENT_COLUMNS
        }
        chroms = _chrom_text(_column(segments, cols["chrom"]))
        n = len(chroms)
        if n == 0:
            raise ValueError("`segments` has to hold at least one row.")
        starts = _numbers(_column(segments, cols["start"]), cols["start"])
        ends = _numbers(_column(segments, cols["end"]), cols["end"])
        values = _numbers(_column(segments, cols["value"]), cols["value"])
        sizes = _sizes(assembly, chrom_sizes)
        _check_rows(chroms, ends, sizes, "segment(s)")

        columns: dict[str, Any] = {"chrom": chroms}
        meta: dict[str, Any] = {}
        if cols["sample"] is not None:
            raw = _column(segments, cols["sample"])
            names = _text_or_none(raw)
            columns["label"] = names
            distinct = list(dict.fromkeys(v for v in names if v is not None))
            # Hovering a sample fades the others, once there are several.
            if len(distinct) > 1 or color_by == "sample":
                columns["group"] = names
                meta["groups"] = _category_levels(raw) or distinct
        elif color_by == "sample":
            raise ValueError('`color_by="sample"` needs a sample column.')

        options: dict[str, Any] = {
            "kind": "segments",
            "colorBy": "group" if color_by == "sample" else "value",
            "gainColor": _text(gain_color, "gain_color"),
            "lossColor": _text(loss_color, "loss_color"),
            "segmentWidth": _positive(segment_width, "segment_width"),
        }
        if neutral_color is not None:
            options["neutralColor"] = _text(neutral_color, "neutral_color")
        if color_limit is not None:
            options["colorLimit"] = _positive(color_limit, "color_limit")
        options = self._shared_options(
            options,
            assembly=assembly,
            chrom_sizes=chrom_sizes,
            chromosomes=chromosomes,
            region=region,
            y_domain=y_domain,
            x_label=x_label,
            y_label=y_label,
            zoom=zoom,
            legend_position=legend_position,
            legend_title=legend_title,
            theme=theme,
        )
        buffer, schema = pack_columns(
            {
                "start": starts,
                "end": ends,
                "value": values.astype(np.float32),
            },
            names={"start": cols["start"], "end": cols["end"], "value": cols["value"]},
            quiet=("start", "end"),
        )
        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": columns, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


class CopyNumberHeatmap(_GenomeWidget):
    """Copy number of a cohort as a heatmap.

    Draws the copy number segments of many samples as a heatmap: one row
    per sample, with the genome across, and each segment filled in its row
    on a diverging scale from losses through 0 to gains, with a colour bar.
    The chromosomes are named above the rows, in a strip of two shades, and
    the sample names are left of the rows when each row is tall enough for
    one.

    The wheel zooms and a drag pans, as in `CopyNumber`; a double-click on
    a chromosome zooms to it. The tooltip gives the sample, the locus and
    the value of the segment under the pointer. The rows are drawn as an
    image of one pixel per row and column: where the rows are thinner than
    a pixel, or the segments narrower, a pixel takes the value farthest
    from 0 of those on it, so a focal change stays in sight. 2,000 samples
    draw in well under a second.

    Parameters
    ----------
    segments:
        A pandas or polars DataFrame, or a dict of columns, with a row per
        segment: its sample, its chromosome, its start and end in base pairs
        and its value. The column names of CBS output and of TCGA and GDC
        segment files are recognised, as for `CopyNumber`.
    sample, chrom, start, end, value:
        The names of the columns of ``segments`` that hold the sample, the
        chromosome, the start, the end and the value of each segment.
        ``None`` (the default) finds them by name.
    samples:
        The samples to draw, in order from the top. ``None`` (the default)
        draws every sample, in the order of the categories of the sample
        column when it is categorical, else in the order of their first
        rows.
    assembly:
        The genome of the positions: ``"hg38"`` (the default) or ``"hg19"``.
    chrom_sizes:
        The chromosomes of another genome, as for `CopyNumber`.
    chromosomes:
        The chromosomes to draw, in order, such as ``range(1, 23)`` for the
        autosomes. ``None`` (the default) draws every chromosome of the
        genome, and X and Y only when a segment is on them.
    region:
        The part of the genome to show first: a chromosome, such as
        ``"chr7"``, or a locus, such as ``"chr7:50,000,000-60,000,000"``.
        ``None`` (the default) shows the whole genome.
    gain_color, loss_color:
        The colours of gains (values above 0) and losses (below 0).
    neutral_color:
        The colour of 0 on the diverging scale. ``None`` (the default) takes
        a near white.
    color_limit:
        The value that takes the full gain colour, and its negative the full
        loss colour. ``None`` (the default) takes the 98th percentile of the
        absolute values, rounded up.
    x_label, y_label:
        Axis titles, each a single string: ``x_label`` over the chromosome
        names, ``y_label`` left of the rows. ``None`` draws no ``x_label``,
        and a ``y_label`` that counts the samples, such as
        ``"191 samples"``.
    zoom:
        Zoom with the wheel and pan by drag: ``True`` (the default) or
        ``False``.
    legend_position:
        Where the colour bar goes: ``"top"`` (the default), ``"right"``,
        ``"bottom"`` or ``"none"``.
    legend_title:
        The title of the colour bar, which also names the value in the
        tooltip.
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
        Height of the widget in CSS px. 420 by default.
    title, subtitle, caption:
        Optional text around the plot, each a single string, as for every
        plot. ``None``, the default, draws none.

    Examples
    --------
    >>> from plotomics import CopyNumberHeatmap
    >>> # Segments longer than 5 Mb with a mean past 0.5 either way of three
    >>> # patients of TCGA LAML, from LAML_CBS_segments.tsv.gz in maftools.
    >>> seg = {
    ...     "Sample": ["TCGA-AB-2878"] * 2 + ["TCGA-AB-2904"] * 2
    ...     + ["TCGA-AB-2938"] * 2,
    ...     "Chromosome": [5, 8, 5, 20, 5, 19],
    ...     "Start": [89908905, 28805908, 105881818, 21201474, 110926110, 11739580],
    ...     "End": [157726274, 42933372, 180360469, 31386157, 162221666, 19946091],
    ...     "Seg.CN": [-0.936, 0.840, -0.833, 0.802, -0.645, 1.087],
    ... }
    >>> w = CopyNumberHeatmap(seg, assembly="hg19", legend_title="segment mean",
    ...                       title="Large copy number changes of three patients")
    """

    def __init__(
        self,
        segments: Any,
        *,
        sample: str | None = None,
        chrom: str | None = None,
        start: str | None = None,
        end: str | None = None,
        value: str | None = None,
        samples: Any = None,
        assembly: Literal["hg38", "hg19"] = "hg38",
        chrom_sizes: Any = None,
        chromosomes: Any = None,
        region: str | None = None,
        gain_color: str = "#B2182B",
        loss_color: str = "#2166AC",
        neutral_color: str | None = None,
        color_limit: float | None = None,
        x_label: str | None = None,
        y_label: str | None = None,
        zoom: bool = True,
        legend_position: Literal["top", "right", "bottom", "none"] = "top",
        legend_title: str | None = "log2 copy number ratio",
        theme: dict | None = None,
        height: int = 420,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        _check_choice(assembly, "assembly", _ASSEMBLY_NAMES)
        _check_choice(legend_position, "legend_position", _LEGEND_POSITIONS)
        given = {
            "chrom": chrom,
            "start": start,
            "end": end,
            "value": value,
            "sample": sample,
        }
        cols = {
            k: _find(
                segments, given[k], _SEGMENT_COLUMNS[k], k, _SEGMENT_WHAT[k], "segments"
            )
            for k in _SEGMENT_COLUMNS
        }
        raw = _column(segments, cols["sample"])
        names = _text_or_none(raw)
        n = len(names)
        if n == 0:
            raise ValueError("`segments` has to hold at least one row.")
        order = _category_levels(raw) or list(
            dict.fromkeys(v for v in names if v is not None)
        )
        rows = np.arange(n)
        if samples is not None:
            if isinstance(samples, (str, bytes)):
                samples = [samples]
            picked = _text_or_none(list(samples))
            if not picked or any(s is None for s in picked):
                raise ValueError("`samples` has to be a list of sample names.")
            picked = list(dict.fromkeys(picked))
            known = set(names)
            unknown = [s for s in picked if s not in known]
            if unknown:
                raise ValueError(
                    "`segments` has no sample "
                    + ", ".join(f'"{s}"' for s in unknown[:3])
                    + "."
                )
            order = picked
            wanted = set(picked)
            rows = np.flatnonzero(np.asarray([s in wanted for s in names]))
        chroms_all = _chrom_text(_column(segments, cols["chrom"]))
        chroms = [chroms_all[i] for i in rows.tolist()]
        starts = _numbers(_column(segments, cols["start"]), cols["start"])[rows]
        ends = _numbers(_column(segments, cols["end"]), cols["end"])[rows]
        values = _numbers(_column(segments, cols["value"]), cols["value"])[rows]
        _check_rows(chroms, ends, _sizes(assembly, chrom_sizes), "segment(s)")
        if y_label is None:
            y_label = f"{len(order):,} sample{'' if len(order) == 1 else 's'}"
        row_names = [names[i] for i in rows.tolist()]
        options: dict[str, Any] = {
            "kind": "matrix",
            "gainColor": _text(gain_color, "gain_color"),
            "lossColor": _text(loss_color, "loss_color"),
        }
        if neutral_color is not None:
            options["neutralColor"] = _text(neutral_color, "neutral_color")
        if color_limit is not None:
            options["colorLimit"] = _positive(color_limit, "color_limit")
        options = self._shared_options(
            options,
            assembly=assembly,
            chrom_sizes=chrom_sizes,
            chromosomes=chromosomes,
            region=region,
            y_domain=None,
            x_label=x_label,
            y_label=y_label,
            zoom=zoom,
            legend_position=legend_position,
            legend_title=legend_title,
            theme=theme,
        )
        buffer, schema = pack_columns(
            {
                "start": starts,
                "end": ends,
                "value": values.astype(np.float32),
            },
            names={"start": cols["start"], "end": cols["end"], "value": cols["value"]},
            quiet=("start", "end"),
        )
        super().__init__(
            buffer=buffer,
            schema=schema,
            data={
                "columns": {"chrom": chroms, "label": row_names, "group": row_names},
                "meta": {"groups": order},
            },
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


_SCORE_COLUMNS = {
    "type": (("type",), "types (Amp or Del)"),
    "chrom": (("chromosome", "chrom", "chr"), "chromosomes"),
    "start": (("start",), "starts"),
    "end": (("end",), "ends"),
    "gscore": (("gscore", "g"), "G-scores"),
    "nlq": (("log10qvalue", "xlog10qvalue", "log10q"), "-log10 q-values"),
}


def _rows(path: Any) -> list[list[str]]:
    """The rows of a tab-separated file, from its path or its URL."""
    if isinstance(path, str) and re.match(r"^https?://", path):
        from urllib.request import urlopen

        with urlopen(path) as r:  # noqa: S310 (a URL the caller gives)
            text = r.read().decode("utf-8")
        return list(csv.reader(io.StringIO(text, newline=""), delimiter="\t"))
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.reader(f, delimiter="\t"))


def _read_table(path: Any) -> dict[str, list[str]]:
    """A tab-separated file with a header row, as columns of text."""
    rows = _rows(path)
    if not rows:
        raise ValueError(f"{os.fspath(path)} is empty.")
    head = rows[0]
    return {
        name: [r[k] if k < len(r) else "" for r in rows[1:]]
        for k, name in enumerate(head)
    }


def _is_path(value: Any) -> bool:
    return isinstance(value, (str, os.PathLike))


class Gistic(_GenomeWidget):
    """GISTIC scores along the genome.

    Draws the regions of a GISTIC 2.0 run along the whole genome: the
    G-score of each amplified region as a bar above the axis and of each
    deleted region below it. Regions with a q-value under ``q_cutoff`` are
    in full colour and the others faded, and a dashed line on each side
    marks the lowest G-score that reaches the cutoff. With ``peaks``, each
    peak has a label on its highest bar, clear of the bars and of the other
    labels; a label with no free place is left out.

    The genome axis zooms and pans as in `CopyNumber`. The tooltip names
    the region under the pointer an amplification or a deletion and gives
    its locus, its G-score as the file gives it, positive for both, and its
    q-value.

    Parameters
    ----------
    scores:
        The regions of the run: the ``scores.gistic`` file GISTIC writes,
        as its path or URL, or as a DataFrame or dict of columns read from
        it, with
        the columns ``Type`` (``"Amp"`` or ``"Del"``), ``Chromosome``,
        ``Start``, ``End``, ``-log10(q-value)`` and ``G-score``. Names that
        differ only in case and punctuation are found too.
    peaks:
        Optional peaks to label: a dict of columns as `gistic_peaks`
        returns, or a DataFrame, with columns ``type``, ``chrom``,
        ``start``, ``end`` and ``label``, one row per peak. A peak's label
        goes on the highest region of its type between ``start`` and
        ``end``.
    q_cutoff:
        The q-value under which a region counts as significant.
    assembly, chrom_sizes, chromosomes, region:
        The genome and the part of it to show, as for `CopyNumber`.
    amp_color, del_color:
        The colours of amplifications and deletions.
    y_domain:
        The range of G-scores shown, as ``(low, high)``. ``None`` (the
        default) fits it to the data.
    x_label, y_label:
        Axis titles, each a single string.
    zoom, legend_position, legend_title, theme, height:
        As for `CopyNumber`.
    title, subtitle, caption:
        Optional text around the plot, each a single string, as for every
        plot. ``None``, the default, draws none.

    Examples
    --------
    >>> from plotomics import Gistic
    >>> # The highest region of four GISTIC peaks of the TCGA LAML cohort,
    >>> # from scores.gistic in maftools (hg19).
    >>> scores = {
    ...     "Type": ["Amp", "Amp", "Del", "Del"],
    ...     "Chromosome": [11, 21, 5, 7],
    ...     "Start": [118345896, 39703136, 138609609, 131244686],
    ...     "End": [118349414, 40182177, 138619622, 132437663],
    ...     "-log10(q-value)": [7.941, 6.150, 6.887, 4.467],
    ...     "G-score": [0.1892, 0.1525, 0.1100, 0.0748],
    ... }
    >>> peaks = {
    ...     "type": scores["Type"], "chrom": scores["Chromosome"],
    ...     "start": scores["Start"], "end": scores["End"],
    ...     "label": ["11q23.3 KMT2A", "21q22.2", "5q31.2", "7q32.3"],
    ... }
    >>> w = Gistic(scores, peaks, assembly="hg19",
    ...            title="GISTIC peaks of copy number change in AML")
    """

    def __init__(
        self,
        scores: Any,
        peaks: Any = None,
        *,
        q_cutoff: float = 0.25,
        assembly: Literal["hg38", "hg19"] = "hg38",
        chrom_sizes: Any = None,
        chromosomes: Any = None,
        region: str | None = None,
        amp_color: str = "#B2182B",
        del_color: str = "#2166AC",
        y_domain: Any = None,
        x_label: str | None = "chromosome",
        y_label: str | None = "G-score",
        zoom: bool = True,
        legend_position: Literal["top", "right", "bottom", "none"] = "top",
        legend_title: str | None = None,
        theme: dict | None = None,
        height: int = 420,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        _check_choice(assembly, "assembly", _ASSEMBLY_NAMES)
        _check_choice(legend_position, "legend_position", _LEGEND_POSITIONS)
        if _is_path(scores):
            scores = _read_table(scores)
        cols: dict[str, Any] = {}
        for k, (candidates, what) in _SCORE_COLUMNS.items():
            name = _find(
                scores, None, candidates, "scores", what, "scores", required=False
            )
            if name is None:
                raise ValueError(
                    f"`scores` has no column of {what}, as scores.gistic has."
                )
            cols[k] = _column(scores, name)
        types = _text_or_none(cols["type"])
        chroms = [None if c is None else c.strip() for c in _chrom_text(cols["chrom"])]
        if not chroms:
            raise ValueError("`scores` has to hold at least one row.")
        starts = _numbers(_num(cols["start"]), "Start")
        ends = _numbers(_num(cols["end"]), "End")
        g = _numbers(_num(cols["gscore"]), "G-score")
        nlq = _numbers(_num(cols["nlq"]), "-log10(q-value)")
        if (
            isinstance(q_cutoff, (bool, np.bool_))
            or not isinstance(q_cutoff, (int, float, np.integer, np.floating))
            or not math.isfinite(float(q_cutoff))
            or not 0 < float(q_cutoff) <= 1
        ):
            raise ValueError(
                "`q_cutoff` has to be a single number above 0 and at most 1."
            )
        is_del = _is_del(types)
        values = np.where(is_del, -np.abs(g), np.abs(g))
        strong = np.isfinite(nlq) & (nlq > -math.log10(float(q_cutoff)))
        _check_rows(chroms, ends, _sizes(assembly, chrom_sizes), "region(s)")

        q_text = _q_text(float(q_cutoff))
        ref: list[dict[str, Any]] = []
        amp = strong & ~is_del
        dele = strong & is_del
        if amp.any():
            ref.append({"y": float(values[amp].min()), "label": f"q = {q_text}"})
        if dele.any():
            ref.append({"y": float(values[dele].max()), "label": f"q = {q_text}"})
        meta: dict[str, Any] = {}
        if peaks is not None:
            meta = _labels(peaks, chroms, starts, ends, values, is_del)
        options: dict[str, Any] = {
            "kind": "bars",
            "colorBy": "sign",
            "gainColor": _text(amp_color, "amp_color"),
            "lossColor": _text(del_color, "del_color"),
            "gainLabel": "amplification",
            "lossLabel": "deletion",
            "fadedLabel": f"q ≥ {q_text}",
            "refLines": ref,
        }
        options = self._shared_options(
            options,
            assembly=assembly,
            chrom_sizes=chrom_sizes,
            chromosomes=chromosomes,
            region=region,
            y_domain=y_domain,
            x_label=x_label,
            y_label=y_label,
            zoom=zoom,
            legend_position=legend_position,
            legend_title=legend_title,
            theme=theme,
        )
        # The tooltip names the direction and gives the G-score as the
        # file has it, with the q-value of the region.
        with np.errstate(over="ignore"):
            q = 10.0**-nlq
        labels = ["deletion" if d else "amplification" for d in is_del]
        detail = [f"q-value: {v:.3g}" if math.isfinite(v) else "" for v in q]
        buffer, schema = pack_columns(
            {
                "start": starts,
                "end": ends,
                "value": values.astype(np.float32),
                "highlight": strong.astype(np.uint8),
                "tipValue": np.abs(g).astype(np.float32),
            },
            quiet=("start", "end", "value", "tipValue"),
        )
        super().__init__(
            buffer=buffer,
            schema=schema,
            data={
                "columns": {"chrom": chroms, "label": labels, "detail": detail},
                "meta": meta,
            },
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _num(values: Any) -> Any:
    """Numbers read from a file as text, as numbers; anything else as is."""
    if isinstance(values, list) and values and isinstance(values[0], str):
        out = []
        for v in values:
            try:
                out.append(float(v))
            except ValueError:
                out.append(math.nan)
        return out
    return values


def _labels(
    peaks: Any,
    chroms: list[str | None],
    starts: np.ndarray,
    ends: np.ndarray,
    values: np.ndarray,
    is_del: np.ndarray,
) -> dict[str, list]:
    """The labels of the peaks, each on the highest region of its type
    inside it."""
    names = _names(peaks)
    if not all(k in names for k in ("type", "chrom", "start", "end")):
        raise ValueError(
            "`peaks` has to have the columns type, chrom, start and end, as "
            "gistic_peaks returns."
        )
    if "label" in names:
        text = _text_or_none(_column(peaks, "label"))
    elif "cytoband" in names:
        text = _text_or_none(_column(peaks, "cytoband"))
    else:
        raise ValueError("`peaks` has to have a label or a cytoband column.")
    p_del = _is_del(_text_or_none(_column(peaks, "type")))
    p_chrom = [_key(c) for c in _chrom_text(_column(peaks, "chrom"))]
    p_start = _numbers(_num(_column(peaks, "start")), "start")
    p_end = _numbers(_num(_column(peaks, "end")), "end")
    key = np.array([_key(c) for c in chroms], dtype=object)
    absv = np.abs(values)
    out: dict[str, list] = {
        "labelChrom": [],
        "labelPos": [],
        "labelText": [],
        "labelValue": [],
    }
    for k, label in enumerate(text):
        if not label:
            continue
        inside = (
            (key == p_chrom[k])
            & (is_del == p_del[k])
            & (ends >= p_start[k])
            & (starts <= p_end[k])
            & np.isfinite(values)
        )
        if not inside.any():
            continue
        at = np.flatnonzero(inside)
        best = int(at[np.argmax(absv[at])])
        out["labelChrom"].append(chroms[best])
        out["labelPos"].append(float((starts[best] + ends[best]) / 2))
        out["labelText"].append(label)
        out["labelValue"].append(float(values[best]))
    return out


_LIMITS = re.compile(r"^(?:chr)?([^:]+):(\d+)-(\d+)$")


def _genes(path: Any, kind: str) -> dict[str, list[str]]:
    """The genes of each wide peak of an amp_genes or del_genes file, by
    "<type> <wide peak limits>"."""
    if path is None:
        return {}
    if not _is_path(path):
        raise ValueError(
            f"`{kind.lower()}_genes` has to be the path or URL of a "
            f"{kind.lower()}_genes file."
        )
    rows = _rows(path)
    first = [r[0].strip() if r else "" for r in rows]
    if "wide peak boundaries" not in first:
        raise ValueError(
            f"The {kind.lower()}_genes file has no row of wide peak boundaries."
        )
    at = first.index("wide peak boundaries")
    bounds = [b.strip() for b in rows[at][1:]]
    out: dict[str, list[str]] = {}
    for j, b in enumerate(bounds):
        if not b:
            continue
        genes = []
        for r in rows[at + 1 :]:
            g = r[j + 1].strip() if len(r) > j + 1 else ""
            if g:
                genes.append(g)
        out[f"{kind} {b}"] = genes
    return out


def gistic_peaks(
    lesions: Any,
    amp_genes: Any = None,
    del_genes: Any = None,
    label_genes: int = 2,
) -> dict[str, list]:
    """Read the peaks of a GISTIC run.

    Reads the peaks of a GISTIC 2.0 run from the ``all_lesions.conf_XX.txt``
    file it writes, and the genes of each peak from its
    ``amp_genes.conf_XX.txt`` and ``del_genes.conf_XX.txt`` files, for the
    labels of `Gistic`.

    A peak's label is its cytoband, followed by its genes when the wide
    peak holds ``label_genes`` named genes or fewer, such as
    ``"11q23.3 KMT2A"``. Genes GISTIC lists with an Ensembl id, such as
    small RNAs written ``"SNORA51|ENSG00000207147.1"``, do not count as
    named.

    Parameters
    ----------
    lesions:
        The path or URL of an ``all_lesions.conf_XX.txt`` file, or a
        DataFrame or dict of columns read from it.
    amp_genes, del_genes:
        Optional paths or URLs of the ``amp_genes.conf_XX.txt`` and
        ``del_genes.conf_XX.txt`` files of the same run. ``None`` labels
        each peak with its cytoband alone.
    label_genes:
        The most named genes a peak can hold and still name them in its
        label. 0 names none.

    Returns
    -------
    dict
        Columns with one entry per peak, which ``pandas.DataFrame`` takes:
        ``type`` (``"Amp"`` or ``"Del"``), ``cytoband``, ``chrom``,
        ``start`` and ``end`` (the wide peak limits), ``q_value``, ``genes``
        (the genes of the wide peak, separated by commas) and ``label``.

    Examples
    --------
    >>> import os, tempfile
    >>> from plotomics import gistic_peaks
    >>> # Two peaks of the TCGA LAML run in maftools, as
    >>> # all_lesions.conf_99.txt gives them.
    >>> path = os.path.join(tempfile.mkdtemp(), "all_lesions.conf_99.txt")
    >>> with open(path, "w") as f:
    ...     _ = f.write(
    ...         "Unique Name\\tDescriptor\\tWide Peak Limits\\tq values\\n"
    ...         "Amplification Peak 2\\t11q23.3 \\t"
    ...         "chr11:118341650-118354357(probes 1039906:1039930)\\t1.145e-08\\n"
    ...         "Deletion Peak  2\\t5q31.2  \\t"
    ...         "chr5:112352080-156195999(probes 526770:552945)\\t1.2971e-07\\n"
    ...     )
    >>> gistic_peaks(path)["label"]
    ['11q23.3', '5q31.2']
    """
    if _is_path(lesions):
        lesions = _read_table(lesions)
    need = ("Unique Name", "Descriptor", "Wide Peak Limits", "q values")
    try:
        names = _names(lesions)
    except ValueError:
        names = []
    if not all(k in names for k in need):
        raise ValueError(
            "`lesions` has to have the columns of an all_lesions file: "
            + ", ".join(need)
            + "."
        )
    if (
        isinstance(label_genes, (bool, np.bool_))
        or not isinstance(label_genes, (int, float, np.integer, np.floating))
        or not math.isfinite(float(label_genes))
        or label_genes < 0
    ):
        raise ValueError("`label_genes` has to be a single number of 0 or more.")
    unique = _text_or_none(_column(lesions, "Unique Name"))
    bands = _text_or_none(_column(lesions, "Descriptor"))
    limits = _text_or_none(_column(lesions, "Wide Peak Limits"))
    qs = _text_or_none(_column(lesions, "q values"))
    genes_of = {**_genes(amp_genes, "Amp"), **_genes(del_genes, "Del")}
    out: dict[str, list] = {
        k: []
        for k in (
            "type",
            "cytoband",
            "chrom",
            "start",
            "end",
            "q_value",
            "genes",
            "label",
        )
    }
    for name, band, lim, q in zip(unique, bands, limits, qs):
        if name is None or "CN values" in name:
            continue
        kind = "Amp" if name.strip().startswith("Amp") else "Del"
        wide = re.sub(r"\(.*$", "", lim or "").strip()
        m = _LIMITS.match(wide)
        if m is None:
            raise ValueError(
                "A wide peak limit of `lesions` does not read as chr:start-end."
            )
        cyto = (band or "").strip()
        genes = genes_of.get(f"{kind} {wide}", [])
        named = [g for g in genes if "|" not in g]
        label = (
            f"{cyto} {', '.join(named)}"
            if named and len(named) <= label_genes
            else cyto
        )
        try:
            qv = float(q) if q is not None else math.nan
        except ValueError:
            qv = math.nan
        out["type"].append(kind)
        out["cytoband"].append(cyto)
        out["chrom"].append(m.group(1))
        out["start"].append(float(m.group(2)))
        out["end"].append(float(m.group(3)))
        out["q_value"].append(qv)
        out["genes"].append(",".join(genes))
        out["label"].append(label)
    return out
