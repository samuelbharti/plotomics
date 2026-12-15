"""The chromosomes of a genome as ideograms, with variants and copy number
segments on them: ``Karyotype``."""

from __future__ import annotations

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
from .genome import (
    _ASSEMBLY_NAMES,
    _LEGEND_POSITIONS,
    _SEGMENT_COLUMNS,
    _SEGMENT_WHAT,
    _chrom_text,
    _find,
    _positive,
    _sizes,
)
from .manhattan import _GWAS_COLUMNS, _check_codes, _factor
from .track import _numbers, _text

_SAMPLE_COLUMNS = (
    "tumorsamplebarcode",
    "sample",
    "sampleid",
    "samplename",
    "id",
    "barcode",
)


def _bands(cytobands: Any) -> tuple[dict[str, Any], tuple[list[str], list[float]]]:
    """The cytobands of another genome as the band columns of ``meta``, and
    the chromosome names and lengths they give."""

    def find(candidates, what, required=True):
        return _find(
            cytobands,
            None,
            candidates,
            "cytobands",
            what,
            "cytobands",
            required=required,
        )

    cols = {
        "chrom": find(("chrom", "chromosome", "chr", "seqnames"), "chromosomes"),
        "start": find(("chromstart", "start", "startbp"), "band starts"),
        "end": find(("chromend", "end", "endbp"), "band ends"),
        "name": find(("name", "band", "bandname"), "band names", False),
        "stain": find(("giestain", "stain", "gie"), "Giemsa stains", False),
    }
    chroms = _chrom_text(_column(cytobands, cols["chrom"]))
    starts = _numbers(_column(cytobands, cols["start"]), cols["start"])
    ends = _numbers(_column(cytobands, cols["end"]), cols["end"])
    keep = [
        i
        for i, c in enumerate(chroms)
        if c is not None
        and np.isfinite(starts[i])
        and np.isfinite(ends[i])
        and ends[i] > starts[i]
    ]
    if not keep:
        raise ValueError("`cytobands` has no band with a start before its end.")

    def text(col):
        if col is None:
            return [""] * len(keep)
        values = _text_or_none(_column(cytobands, col))
        return ["" if values[i] is None else values[i] for i in keep]

    meta = {
        "bandChrom": [chroms[i] for i in keep],
        "bandStart": [float(starts[i]) for i in keep],
        "bandEnd": [float(ends[i]) for i in keep],
        "bandName": text(cols["name"]),
        "bandStain": text(cols["stain"]),
    }
    lengths: dict[str, float] = {}
    for c, e in zip(meta["bandChrom"], meta["bandEnd"]):
        lengths[c] = max(lengths.get(c, 0.0), e)
    return meta, (list(lengths), list(lengths.values()))


class Karyotype(PlotomicsWidget):
    """Ideograms of the chromosomes, with variants and copy number on them.

    Draws the chromosomes of a genome as ideograms, with their Giemsa bands
    and centromeres, and marks on them: a tick at each variant, coloured by
    its class, a block over each copy number segment, coloured from losses
    through 0 to gains, and, with ``density=True``, a strip of the number
    of variants in each megabase.

    ``layout="side"`` stands the chromosomes upright side by side, the
    short arm at the top, in as many rows as their names need;
    ``layout="stacked"`` lays them flat one under the other. Each
    chromosome is drawn to scale, with an axis in Mb. The segments run on
    one side of each ideogram, and the ticks and the strip on the other.

    The bands of hg19 and hg38 are built in, from the cytoband tables of
    the R package maftools; another genome comes in through ``cytobands``.
    The tooltip names the band, the variant, the segment or the stretch of
    the strip under the pointer. The ticks of one pixel in one colour draw
    once, so 100,000 variants draw in a fraction of a second.

    Parameters
    ----------
    variants:
        A pandas or polars DataFrame, or a dict of columns, with a row per
        variant, such as a MAF file or a table of chromosomes and positions;
        ``None`` (the default) for none. The columns of a MAF are recognised:
        ``Chromosome``, ``Start_Position``, ``Variant_Classification`` for the
        class, ``Hugo_Symbol`` and ``HGVSp_Short`` or ``Protein_Change`` for
        the tooltip, and ``Tumor_Sample_Barcode`` for the sample. A chromosome
        may be named ``"7"`` or ``"chr7"``, and 23 and 24 stand for X and Y.
    segments:
        A table of copy number segments, as for `CopyNumber`: chromosome,
        start, end and value, and optionally the sample; ``None`` (the
        default) for none.
    sample:
        The one sample to draw, when ``variants`` or ``segments`` holds
        several. ``None`` (the default) draws every variant, and needs the
        segments of one sample.
    chrom, pos:
        The names of the columns of ``variants`` that hold the chromosome
        and the position of each variant. ``None`` (the default) finds them
        by name.
    group:
        The name of the column of ``variants`` whose values colour the
        ticks, with a legend. ``None`` (the default) takes the variant
        class of a MAF, written with spaces, such as "Missense Mutation";
        ``False`` draws every tick in ``tick_color``.
    label:
        The name of the column of ``variants`` that names each variant in
        the tooltip. ``None`` (the default) takes the gene and the protein
        change of a MAF.
    sample_column:
        The name of the column of ``variants`` and ``segments`` that holds
        the sample. ``None`` (the default) finds it by name.
    assembly:
        The genome of the positions: ``"hg38"`` (the default) or
        ``"hg19"``, whose bands are built in.
    cytobands:
        The bands of another genome: a table with a row per band and its
        chromosome, start, end, name and Giemsa stain, as the UCSC
        ``cytoBand.txt`` files hold them. It takes the place of
        ``assembly``.
    chromosomes:
        The chromosomes to draw, in order, such as ``range(1, 23)`` for the
        autosomes. ``None`` (the default) draws every chromosome.
    layout:
        ``"side"`` (the default) or ``"stacked"``; see above.
    density:
        Draw the strip of the number of variants: ``True`` or ``False``
        (the default).
    density_bin:
        The stretch each step of the strip counts, in base pairs: 1 Mb by
        default.
    density_color:
        The colour of the most variants on the strip.
    tick_color:
        The colour of the ticks without a group. ``None`` (the default)
        takes the foreground colour of the theme.
    group_colors:
        The colours of the groups, in the order of their levels or of their
        first rows. ``None`` (the default) gives the variant classes of a
        MAF the colours `Oncoplot` gives them.
    gain_color, loss_color:
        The colours of gains (segment values above 0) and losses (below 0).
    neutral_color:
        The colour of 0. ``None`` (the default) takes a grey that shows on
        the background.
    color_limit:
        The segment value that takes the full gain colour, and its negative
        the full loss colour. ``None`` (the default) takes the 98th
        percentile of the absolute values, rounded up.
    value_label:
        What the segment values are, for the colour bar and the tooltip.
    legend_position:
        Where the legends go: ``"top"`` (the default), ``"right"``,
        ``"bottom"`` or ``"none"``.
    legend_title:
        The title of the legend of the groups. ``None`` (the default) takes
        ``"variant class"`` for the classes of a MAF, else none.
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
        Height of the widget in CSS px. 560 by default.
    title, subtitle, caption:
        Optional text around the plot, each a single string, as for every
        plot. ``None``, the default, draws none.

    Examples
    --------
    >>> from plotomics import Karyotype
    >>> # Four somatic variants of TCGA-AB-3009, from tcga_laml.maf.gz in
    >>> # maftools (TCGA LAML, hg19), and its loss of Y, from
    >>> # TCGA.AB.3009.hg19.seg.txt.
    >>> maf = {
    ...     "Hugo_Symbol": ["RUNX1", "WT1", "PHF6", "NF1"],
    ...     "Chromosome": ["21", "11", "23", "17"],
    ...     "Start_Position": [36252869, 32417909, 133551224, 29562981],
    ...     "Variant_Classification": [
    ...         "Frame_Shift_Ins", "Frame_Shift_Ins", "Missense_Mutation",
    ...         "Nonsense_Mutation",
    ...     ],
    ... }
    >>> seg = {
    ...     "Chromosome": ["Y", "Y"], "Start": [2650438, 9387994],
    ...     "End": [9164332, 59018259], "Segment_Mean": [-0.4398, -0.3877],
    ... }
    >>> w = Karyotype(maf, seg, assembly="hg19",
    ...               title="Variants and copy number of TCGA-AB-3009")
    """

    _esm = STATIC / "karyotype.js"

    def __init__(
        self,
        variants: Any = None,
        segments: Any = None,
        *,
        sample: str | None = None,
        chrom: str | None = None,
        pos: str | None = None,
        group: str | bool | None = None,
        label: str | None = None,
        sample_column: str | None = None,
        assembly: Literal["hg38", "hg19"] = "hg38",
        cytobands: Any = None,
        chromosomes: Any = None,
        layout: Literal["side", "stacked"] = "side",
        density: bool = False,
        density_bin: float = 1_000_000,
        density_color: str = "#252525",
        tick_color: str | None = None,
        group_colors: Any = None,
        gain_color: str = "#B2182B",
        loss_color: str = "#2166AC",
        neutral_color: str | None = None,
        color_limit: float | None = None,
        value_label: str = "log2 copy number ratio",
        legend_position: Literal["top", "right", "bottom", "none"] = "top",
        legend_title: str | None = None,
        theme: dict | None = None,
        height: int = 560,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        _check_choice(assembly, "assembly", _ASSEMBLY_NAMES)
        _check_choice(layout, "layout", ("side", "stacked"))
        _check_choice(legend_position, "legend_position", _LEGEND_POSITIONS)
        if sample is not None:
            sample = _text(sample, "sample")
        meta: dict[str, Any] = {}
        sizes = _sizes(assembly, None)
        if cytobands is not None:
            meta, sizes = _bands(cytobands)

        def pick(data: Any, data_arg: str, need_one: bool) -> np.ndarray | None:
            """The rows of the sample asked for; None for all."""
            col = _find(
                data,
                sample_column,
                _SAMPLE_COLUMNS,
                "sample_column",
                "samples",
                data_arg,
                required=False,
            )
            if col is None:
                if sample is not None:
                    raise ValueError(f"`sample` needs a sample column in `{data_arg}`.")
                return None
            ids = np.asarray(_text_or_none(_column(data, col)), dtype=object)
            distinct = list(dict.fromkeys(v for v in ids.tolist() if v is not None))
            if sample is None:
                if need_one and len(distinct) > 1:
                    raise ValueError(
                        f"`{data_arg}` holds {len(distinct)} samples; pick one with "
                        f'`sample`, such as "{distinct[0]}".'
                    )
                return None
            if sample not in distinct:
                raise ValueError(
                    f'`{data_arg}` has no sample "{sample}" in its column {col}.'
                )
            return np.flatnonzero(ids == sample)

        columns: dict[str, Any] = {}
        numeric: dict[str, Any] = {}
        names: dict[str, str] = {}
        is_class = False
        if variants is not None:

            def find(given, candidates, arg, what, required=True):
                return _find(
                    variants,
                    given,
                    candidates,
                    arg,
                    what,
                    "variants",
                    required=required,
                )

            chrom_col = find(chrom, _GWAS_COLUMNS["chrom"], "chrom", "chromosomes")
            pos_col = find(
                pos,
                ("startposition", "pos", "position", "start", "startbp", "chromstart"),
                "pos",
                "positions",
            )
            group_col = (
                None
                if group is False
                else find(
                    group if isinstance(group, str) else None,
                    ("variantclassification",),
                    "group",
                    "variant classes",
                    required=False,
                )
            )
            is_class = group is None and group_col is not None
            codes, chrom_names = _factor(_column(variants, chrom_col))
            if codes.size == 0:
                raise ValueError("`variants` has to hold at least one row.")
            starts = _numbers(_column(variants, pos_col), pos_col)
            rows = pick(variants, "variants", need_one=False)
            if rows is None:
                rows = np.arange(codes.size)
            missing = np.asarray([c is None for c in chrom_names] + [True])
            ok = ~missing[np.minimum(codes[rows], len(chrom_names))] & np.isfinite(
                starts[rows]
            )
            rows = rows[ok]
            _check_codes(codes[rows], chrom_names, starts[rows], sizes, "variant(s)")
            columns["chrom"] = np.asarray(chrom_names, dtype=object)[
                codes[rows]
            ].tolist()
            picked_pos = starts[rows]
            # Whole positions go as uint32, half the bytes of float64, and exact.
            whole = bool(
                picked_pos.size
                and np.all(picked_pos >= 0)
                and np.all(picked_pos < 2**32)
                and np.all(picked_pos == np.floor(picked_pos))
            )
            numeric["start"] = picked_pos.astype(np.uint32) if whole else picked_pos
            names["start"] = pos_col
            labels = None
            if label is not None:
                lab_col = find(label, (), "label", "labels")
                labels = _text_or_none(_column(variants, lab_col))
            else:
                gene = find(
                    None,
                    ("hugosymbol", "gene", "symbol"),
                    "label",
                    "genes",
                    required=False,
                )
                change = find(
                    None,
                    ("hgvspshort", "proteinchange", "aachange"),
                    "label",
                    "protein changes",
                    required=False,
                )
                if gene is not None:
                    g = _text_or_none(_column(variants, gene))
                    ch = (
                        _text_or_none(_column(variants, change))
                        if change is not None
                        else [None] * len(g)
                    )
                    labels = [
                        a if b in (None, "", "NA", ".") or a is None else f"{a} {b}"
                        for a, b in zip(g, ch)
                    ]
            if labels is not None:
                columns["label"] = [labels[i] for i in rows.tolist()]
            if group_col is not None:
                raw = _column(variants, group_col)
                values = _text_or_none(raw)
                picked = [values[i] for i in rows.tolist()]
                levels = _category_levels(raw) or list(
                    dict.fromkeys(v for v in picked if v is not None)
                )
                if is_class:
                    picked = [
                        None if v is None else v.replace("_", " ") for v in picked
                    ]
                    levels = [v.replace("_", " ") for v in levels]
                columns["group"] = picked
                meta["groups"] = levels
                if group_colors is not None:
                    colors = (
                        [group_colors]
                        if isinstance(group_colors, str)
                        else list(group_colors)
                    )
                    if len(colors) < len(levels) or not all(
                        isinstance(c, str) for c in colors
                    ):
                        raise ValueError(
                            "`group_colors` has to give a colour to each of the "
                            f"{len(levels)} groups."
                        )
                    meta["groupColors"] = colors
        if segments is not None:
            cols = {
                k: _find(
                    segments, None, _SEGMENT_COLUMNS[k], k, _SEGMENT_WHAT[k], "segments"
                )
                for k in ("chrom", "start", "end", "value")
            }
            seg_chrom = _chrom_text(_column(segments, cols["chrom"]))
            if not seg_chrom:
                raise ValueError("`segments` has to hold at least one row.")
            rows = pick(segments, "segments", need_one=True)
            idx = np.arange(len(seg_chrom)) if rows is None else rows
            seg_start = _numbers(_column(segments, cols["start"]), cols["start"])[idx]
            seg_end = _numbers(_column(segments, cols["end"]), cols["end"])[idx]
            seg_value = _numbers(_column(segments, cols["value"]), cols["value"])[idx]
            seg_chrom = [seg_chrom[i] for i in idx.tolist()]
            codes, chrom_names = _factor(np.asarray(seg_chrom, dtype=object))
            _check_codes(codes, chrom_names, seg_end, sizes, "segment(s)")
            meta["segChrom"] = seg_chrom
            meta["segStart"] = [float(v) for v in seg_start]
            meta["segEnd"] = [float(v) for v in seg_end]
            meta["segValue"] = [
                None if not np.isfinite(v) else float(v) for v in seg_value
            ]

        options: dict[str, Any] = {
            "assembly": assembly,
            "layout": layout,
            "density": _require_flag(density, "density"),
            "densityBin": _positive(density_bin, "density_bin"),
            "densityColor": _text(density_color, "density_color"),
            "gainColor": _text(gain_color, "gain_color"),
            "lossColor": _text(loss_color, "loss_color"),
            "valueLabel": _text(value_label, "value_label"),
            "legendPosition": legend_position,
        }
        if tick_color is not None:
            options["tickColor"] = _text(tick_color, "tick_color")
        if neutral_color is not None:
            options["neutralColor"] = _text(neutral_color, "neutral_color")
        if color_limit is not None:
            options["colorLimit"] = _positive(color_limit, "color_limit")
        if chromosomes is not None:
            if isinstance(chromosomes, (str, bytes)):
                chromosomes = [chromosomes]
            picked_chroms = _chrom_text(list(chromosomes))
            if not picked_chroms or any(c is None for c in picked_chroms):
                raise ValueError("`chromosomes` has to be a list of chromosome names.")
            options["chromosomes"] = picked_chroms
        if legend_title is None and is_class:
            legend_title = "variant class"
        if legend_title is not None:
            options["legendTitle"] = _text(legend_title, "legend_title")
        if theme is not None:
            options["theme"] = theme
        buffer, schema = pack_columns(numeric, names=names, quiet=("start",))
        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": columns, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )
