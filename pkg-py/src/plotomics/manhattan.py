"""Points along the whole genome: GWAS p-values and the distances between
the mutations of a tumour.

``Manhattan`` draws the p-values of a GWAS and ``Rainfall`` the distances
between the single base substitutions of one sample, both on the genome
component. ``manhattan_thin`` keeps the variants of a GWAS that change the
picture of a Manhattan plot.
"""

from __future__ import annotations

import math
import re
import warnings
from collections.abc import Mapping
from typing import Any, Literal

import numpy as np

from ._base import _check_choice, _column, _text_or_none, _titles, pack_columns
from ._kataegis import kataegis_foci, kataegis_regions
from .genome import (
    _ASSEMBLY_NAMES,
    _LEGEND_POSITIONS,
    _GenomeWidget,
    _check_rows,
    _chrom_text,
    _find,
    _key,
    _positive,
    _sizes,
)
from .track import _numbers, _range, _text

# The column names a GWAS file gives each field, in lower case without
# punctuation.
_GWAS_COLUMNS = {
    "chrom": ("chrom", "chromosome", "chr", "seqnames", "seqname", "hmchrom"),
    "pos": (
        "pos",
        "position",
        "bp",
        "basepairlocation",
        "start",
        "chromstart",
        "genpos",
        "hmpos",
    ),
    "p": (
        "p",
        "pvalue",
        "pval",
        "pvalues",
        "pwald",
        "plrt",
        "pboltlmm",
        "pboltlmminf",
    ),
    "nlp": ("neglog10pvalue", "neglog10p", "mlog10p", "log10p", "nlog10p"),
    "label": (
        "rsid",
        "snp",
        "snpid",
        "variantid",
        "markername",
        "markerid",
        "marker",
        "id",
        "label",
        "gene",
    ),
}
_P_SCALES = ("p", "-log10")
_SNV_CLASSES = ["C>A", "C>G", "C>T", "T>A", "T>C", "T>G"]
_COMPLEMENT = {"A": "T", "C": "G", "G": "C", "T": "A"}


def _factor(values: Any) -> tuple[np.ndarray, list[str | None]]:
    """The chromosome of each row as a code into the distinct names, and
    those names as text. Each distinct name is read once, which keeps
    millions of rows quick."""
    if hasattr(values, "factorize"):
        # A pandas Series: a missing value takes the code -1.
        codes, uniq = values.factorize()
        names = _chrom_text(np.asarray(uniq))
        codes = np.asarray(codes, dtype=np.int64)
        if (codes < 0).any():
            codes = np.where(codes < 0, len(names), codes)
            names.append(None)
        return codes, names
    arr = np.asarray(values)
    if arr.ndim != 1:
        arr = arr.reshape(-1)
    if arr.dtype.kind in "biufUS":
        uniq, inv = np.unique(arr, return_inverse=True)
        return inv.reshape(-1).astype(np.int64), _chrom_text(uniq)
    index: dict[Any, int] = {}
    codes = np.empty(arr.size, dtype=np.int64)
    for i, v in enumerate(arr.tolist()):
        k = index.get(v)
        if k is None:
            k = index[v] = len(index)
        codes[i] = k
    return codes, _chrom_text(list(index))


def _check_codes(
    codes: np.ndarray, names: list[str | None], end: np.ndarray, sizes: tuple, what: str
) -> None:
    """``_check_rows`` for chromosomes given as codes into ``names``: the
    same warnings, with one lookup per distinct name."""
    genome, lengths = sizes
    index = {_key(n): k for k, n in enumerate(genome)}
    # TCGA files number X and Y as 23 and 24.
    if "X" in index and "23" not in index:
        index["23"] = index["X"]
    if "Y" in index and "24" not in index:
        index["24"] = index["Y"]
    at = np.asarray([index.get(_key(n), -1) for n in names], dtype=np.int64)
    row_at = at[codes]
    unknown = row_at < 0
    if unknown.any():
        seen = [
            "NA" if names[c] is None else str(names[c])
            for c in dict.fromkeys(codes[unknown].tolist())
        ][:5]
        warnings.warn(
            f"{int(unknown.sum())} {what} on chromosomes the genome does not "
            f"have ({', '.join(seen)}) are left out.",
            stacklevel=3,
        )
    limit = np.append(np.asarray(lengths, dtype=float), np.inf)[row_at]
    with np.errstate(invalid="ignore"):
        past = np.isfinite(end) & (end > limit)
    if past.any():
        warnings.warn(
            f"{int(past.sum())} {what} end past the end of their chromosome; "
            "check that `assembly` is the genome of the data.",
            stacklevel=3,
        )


def _gwas_find(
    data: Any,
    chrom: str | None,
    pos: str | None,
    p: str | None,
    label: str | None,
    p_scale: str,
    *,
    want_label: bool = True,
) -> dict[str, Any]:
    """The columns of a GWAS table, with the scale of the p-values."""
    out: dict[str, Any] = {
        "chrom": _find(
            data, chrom, _GWAS_COLUMNS["chrom"], "chrom", "chromosomes", "data"
        ),
        "pos": _find(data, pos, _GWAS_COLUMNS["pos"], "pos", "positions", "data"),
        "p": _find(
            data, p, _GWAS_COLUMNS["p"], "p", "p-values", "data", required=False
        ),
        "scale": p_scale,
        "label": None,
    }
    if out["p"] is None:
        out["p"] = _find(
            data, None, _GWAS_COLUMNS["nlp"], "p", "p-values", "data", required=False
        )
        if out["p"] is None:
            raise ValueError("`data` has no column of p-values; name it with `p`.")
        out["scale"] = "-log10"
    if want_label:
        out["label"] = _find(
            data,
            label,
            _GWAS_COLUMNS["label"],
            "label",
            "labels",
            "data",
            required=label is not None,
        )
    return out


def _gwas_nlp(values: Any, scale: str, name: str) -> np.ndarray:
    """-log10 p of each row, NaN where the p-value is missing or out of
    range, with a warning that counts those rows."""
    v = _numbers(values, name)
    with np.errstate(invalid="ignore", divide="ignore"):
        if scale == "p":
            bad = ~np.isfinite(v) | (v < 0) | (v > 1)
            what = "missing or outside 0 to 1"
        else:
            bad = np.isnan(v) | (v < 0)
            what = "missing or below 0"
        if bad.any():
            warnings.warn(
                f"{int(bad.sum())} p-value(s) of `{name}` {what} are left out.",
                stacklevel=3,
            )
        nlp = -np.log10(v) if scale == "p" else v.copy()
    nlp[bad] = np.nan
    return nlp


def _p_text(p: float) -> str:
    """A p-value as a label writes it: 5e-8, 1e-5, 0.01."""
    return re.sub(r"e([+-])0*(\d)", r"e\1\2", f"{p:g}")


def _p_value(value: Any, name: str, *, below_one: bool) -> float:
    """A single p-value above 0, or a clear error."""
    ok = not isinstance(value, (bool, np.bool_)) and isinstance(
        value, (int, float, np.integer, np.floating)
    )
    out = float(value) if ok else math.nan
    if not (math.isfinite(out) and out > 0 and (out < 1 if below_one else out <= 1)):
        raise ValueError(
            f"`{name}` has to be a single p-value above 0"
            + (" and under 1" if below_one else "")
            + ", or None."
        )
    return out


def _leads(
    chroms: list[str | None],
    pos: np.ndarray,
    nlp: np.ndarray,
    cut: float,
    window: float,
) -> list[int]:
    """The lead variant of each locus: of the rows over ``cut`` in -log10 p,
    the one with the smallest p-value, then the next one more than
    ``window`` bp from every lead before it on its chromosome, and so on."""
    hits = np.flatnonzero(np.isfinite(nlp) & (nlp > cut))
    hits = hits[np.argsort(-nlp[hits], kind="stable")]
    leads: list[int] = []
    taken: dict[str, list[float]] = {}
    for i in hits.tolist():
        near = taken.setdefault(_key(chroms[i]), [])
        x = float(pos[i])
        if any(abs(x - y) <= window for y in near):
            continue
        leads.append(i)
        near.append(x)
    return leads


def _take_rows(data: Any, idx: np.ndarray) -> Any:
    """The rows ``idx`` of a DataFrame, a pyarrow Table or a dict of
    columns, as the same kind of object."""
    if hasattr(data, "iloc"):
        return data.iloc[idx]
    if hasattr(data, "take") and hasattr(data, "column_names"):
        return data.take(idx)
    if isinstance(data, Mapping):
        return {k: np.asarray(v)[idx] for k, v in data.items()}
    # polars
    return data[idx]


def manhattan_thin(
    data: Any,
    *,
    chrom: str | None = None,
    pos: str | None = None,
    p: str | None = None,
    p_scale: Literal["p", "-log10"] = "p",
    keep_p: float = 1e-3,
    bin_size: float = 1e6,
    step: float = 0.1,
) -> Any:
    """Thin the variants of a GWAS for a Manhattan plot.

    Keeps the rows of a GWAS that change the picture of a Manhattan plot:
    every variant with a p-value under ``keep_p``, and of the others only
    the one with the smallest p-value in each cell of a grid, ``bin_size``
    base pairs along each chromosome by ``step`` in -log10 p. The weak
    variants number in the millions and lie on top of each other, so one
    per cell draws the same cloud. A GWAS of 12.8 million variants thins
    to about 92,000 rows.

    Parameters
    ----------
    data:
        A pandas or polars DataFrame, a pyarrow Table or a dict of columns,
        with a row per variant, as for `Manhattan`.
    chrom, pos, p:
        The names of the columns of ``data`` that hold the chromosome, the
        position and the p-value of each variant. ``None`` (the default)
        finds them by name, as `Manhattan` does.
    p_scale:
        ``"p"`` (the default) or ``"-log10"``, as for `Manhattan`.
    keep_p:
        The p-value under which every variant is kept.
    bin_size:
        The width of a cell of the grid, in base pairs.
    step:
        The height of a cell of the grid, in -log10 p.

    Returns
    -------
    The kept rows of ``data``, in their order, as the same kind of object.
    A row with a missing or out of range p-value is left out, with a
    warning.

    Examples
    --------
    >>> from plotomics import manhattan_thin
    >>> # Fifteen variants in 3 kb around the lead variant of chromosome 10
    >>> # in a GWAS of type 2 diabetes (GCST90468151, hg38). The six with
    >>> # p < 1e-3 are kept, and of the nine others the one with the
    >>> # smallest p-value in each 0.5 of -log10 p.
    >>> gwas = {
    ...     "chrom": [10] * 15,
    ...     "pos": [112994041, 112994312, 112994329, 112995025, 112995089,
    ...             112995098, 112995403, 112995930, 112996110, 112996282,
    ...             112996320, 112996365, 112996568, 112996678, 112996700],
    ...     "p": [1.33e-08, 3.37e-41, 1.69e-35, 2.55e-41, 0.932, 0.126, 0.707,
    ...           0.435, 0.2, 8.87e-36, 0.00254, 0.572, 0.255, 0.91, 0.000988],
    ... }
    >>> kept = manhattan_thin(gwas, step=0.5)
    >>> len(kept["pos"])
    9
    """
    _check_choice(p_scale, "p_scale", _P_SCALES)
    cols = _gwas_find(data, chrom, pos, p, None, p_scale, want_label=False)
    keep_p = _p_value(keep_p, "keep_p", below_one=False)
    bin_size = _positive(bin_size, "bin_size")
    step = _positive(step, "step")
    nlp = _gwas_nlp(_column(data, cols["p"]), cols["scale"], cols["p"])
    if nlp.size == 0:
        raise ValueError("`data` has to hold at least one row.")
    starts = _numbers(_column(data, cols["pos"]), cols["pos"])
    ok = ~np.isnan(nlp) & np.isfinite(starts)
    cut = -math.log10(keep_p)
    strong = ok & (nlp > cut)
    weak = np.flatnonzero(ok & ~(nlp > cut))
    if weak.size:
        codes, names = _factor(_column(data, cols["chrom"]))
        # One code per chromosome key, so "chr7" and "7" share a cell.
        keys: dict[str, int] = {}
        per_name = np.asarray(
            [keys.setdefault(_key(n), len(keys)) for n in names], dtype=np.int64
        )
        code = per_name[codes[weak]]
        b = np.floor(starts[weak] / bin_size)
        b = (b - b.min()).astype(np.int64)
        lvl = np.floor(nlp[weak] / step)
        lvl = (lvl - lvl.min()).astype(np.int64)
        cell = (code * (int(b.max()) + 1) + b) * (int(lvl.max()) + 1) + lvl
        order = np.lexsort((-nlp[weak], cell))
        first = np.ones(order.size, dtype=bool)
        first[1:] = cell[order][1:] != cell[order][:-1]
        weak = weak[order[first]]
    idx = np.sort(np.concatenate([np.flatnonzero(strong), weak]))
    return _take_rows(data, idx)


class Manhattan(_GenomeWidget):
    """Manhattan plot of a genome-wide association study.

    Draws the p-value of each variant of a GWAS as a point at its position
    along the whole genome, at its -log10 p, so the strongest associations
    stand highest. The chromosomes alternate between two colours. A dashed
    line marks genome-wide significance, p = 5e-8, and a second one the
    suggestive p = 1e-5. The lead variant of each locus past ``label_p`` has
    a label, such as its rsID, clear of the points and of the other labels;
    a label with no free place is left out.

    The points are drawn with WebGL: on an NVIDIA GeForce RTX 4060 Ti, the
    12,781,522 variants of a whole GWAS draw in 1.11 s once the browser has
    them. The widget itself still holds every row, about 740 MB for that
    GWAS: `manhattan_thin` keeps the 91,696 variants that change the
    picture, and the widget holds 5.3 MB.

    The genome axis zooms and pans as in `CopyNumber`, down to 10 kb. The
    tooltip gives the label, the locus and the -log10 p of the variant under
    the pointer.

    Parameters
    ----------
    data:
        A pandas or polars DataFrame, or a dict of columns, with a row per
        variant: its chromosome, its position in base pairs and its p-value,
        and optionally a label such as its rsID. The column names of PLINK,
        REGENIE, BOLT-LMM and GWAS Catalog files are found without help,
        such as ``CHR``, ``BP``, ``P`` and ``SNP``, or ``chromosome``,
        ``base_pair_location``, ``p_value`` and ``rsid``. A row with a
        missing position or p-value is left out, with a warning.
    chrom, pos, p, label:
        The names of the columns of ``data`` that hold the chromosome, the
        position, the p-value and the label of each variant. ``None`` (the
        default) finds them by name.
    p_scale:
        ``"p"`` (the default) when the ``p`` column holds p-values,
        ``"-log10"`` when it holds -log10 p, as the ``LOG10P`` column of
        REGENIE. A column found by such a name, with ``p=None``, is read as
        -log10 p.
    assembly, chrom_sizes, chromosomes, region:
        The genome and the part of it to show, as for `CopyNumber`.
    significance, suggestive:
        The p-values of the two dashed lines. ``None`` leaves a line out.
    label_p:
        The p-value under which a locus gets a label on its lead variant.
        ``None`` labels none.
    label_window:
        The distance in base pairs within which variants count as one
        locus, so that only the lead variant of each locus has a label.
    chrom_colors:
        The two colours the chromosomes alternate between.
    point_size:
        The diameter of a point in px.
    y_domain:
        The range of -log10 p shown, as ``(low, high)``. ``None`` (the
        default) fits it to the data, with 0 in it.
    x_label, y_label:
        Axis titles, each a single string. ``y_label`` also names the value
        in the tooltip.
    zoom, theme, height:
        As for `CopyNumber`.
    title, subtitle, caption:
        Optional text around the plot, each a single string, as for every
        plot. ``None``, the default, draws none.

    Examples
    --------
    >>> from plotomics import Manhattan
    >>> # The strongest variants of six chromosomes in a GWAS of type 2
    >>> # diabetes in 394,626 UK Biobank participants (GWAS Catalog
    >>> # GCST90468151, hg38, CC0).
    >>> t2d = {
    ...     "chromosome": [2, 6, 9, 10, 10, 12],
    ...     "base_pair_location": [43304165, 20680447, 22133285, 92675916,
    ...                            112995025, 4275678],
    ...     "p_value": [9.65e-09, 3.14e-08, 1.37e-09, 2.3e-08, 2.55e-41,
    ...                 4.55e-19],
    ...     "rsid": ["rs10179816", "rs9348441", "rs10965250", "rs35906730",
    ...              "rs35198068", "rs76895963"],
    ... }
    >>> w = Manhattan(t2d, title="Type 2 diabetes GWAS")
    """

    def __init__(
        self,
        data: Any,
        *,
        chrom: str | None = None,
        pos: str | None = None,
        p: str | None = None,
        label: str | None = None,
        p_scale: Literal["p", "-log10"] = "p",
        assembly: Literal["hg38", "hg19"] = "hg38",
        chrom_sizes: Any = None,
        chromosomes: Any = None,
        region: str | None = None,
        significance: float | None = 5e-8,
        suggestive: float | None = 1e-5,
        label_p: float | None = 5e-8,
        label_window: float = 5e5,
        chrom_colors: Any = ("#2B5B8C", "#88AEDC"),
        point_size: float = 3,
        y_domain: Any = None,
        x_label: str | None = "chromosome",
        y_label: str | None = "-log10 p",
        zoom: bool = True,
        theme: dict | None = None,
        height: int = 420,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        _check_choice(p_scale, "p_scale", _P_SCALES)
        _check_choice(assembly, "assembly", _ASSEMBLY_NAMES)
        cols = _gwas_find(data, chrom, pos, p, label, p_scale)
        nlp = _gwas_nlp(_column(data, cols["p"]), cols["scale"], cols["p"])
        if nlp.size == 0:
            raise ValueError("`data` has to hold at least one row.")
        starts = _numbers(_column(data, cols["pos"]), cols["pos"])
        keep = np.flatnonzero(~np.isnan(nlp) & np.isfinite(starts))
        if keep.size == 0:
            raise ValueError("`data` has no variant with a position and a p-value.")
        codes, names = _factor(_column(data, cols["chrom"]))
        whole = keep.size == nlp.size
        if not whole:
            codes = codes[keep]
        chroms = np.asarray(names, dtype=object)[codes].tolist()
        nlp = nlp[keep]
        starts = starts[keep]
        labels: list[str | None] | None = None
        if cols["label"] is not None:
            raw = _text_or_none(_column(data, cols["label"]))
            labels = raw if whole else [raw[i] for i in keep.tolist()]
        zero = np.isinf(nlp)
        if zero.any():
            top = (
                float(nlp[~zero].max())
                if (~zero).any()
                else -math.log10(np.finfo(float).tiny)
            )
            nlp[zero] = top
            warnings.warn(
                f"{int(zero.sum())} p-value(s) of 0 are drawn at the highest "
                f"-log10 p of the others, {top:.4g}.",
                stacklevel=2,
            )
        _check_codes(codes, names, starts, _sizes(assembly, chrom_sizes), "variant(s)")

        ref: list[dict[str, Any]] = []
        for name, line in (("significance", significance), ("suggestive", suggestive)):
            if line is None:
                continue
            v = _p_value(line, name, below_one=True)
            ref.append({"y": -math.log10(v), "label": f"p = {_p_text(v)}"})

        columns: dict[str, Any] = {"chrom": chroms}
        meta: dict[str, Any] = {}
        if labels is not None:
            columns["label"] = labels
            if label_p is not None:
                cut = -math.log10(_p_value(label_p, "label_p", below_one=False))
                window = _positive(label_window, "label_window")
                leads = [
                    i
                    for i in _leads(chroms, starts, nlp, cut, window)
                    if labels[i] not in (None, "")
                ]
                meta = {
                    "labelChrom": [chroms[i] for i in leads],
                    "labelPos": [float(starts[i]) for i in leads],
                    "labelText": [labels[i] for i in leads],
                    "labelValue": [float(nlp[i]) for i in leads],
                }
        colors = (
            [chrom_colors]
            if isinstance(chrom_colors, str)
            else list(chrom_colors)
            if chrom_colors is not None
            else []
        )
        if len(colors) != 2 or not all(isinstance(c, str) for c in colors):
            raise ValueError("`chrom_colors` has to be two colours.")
        options: dict[str, Any] = {
            "kind": "points",
            "colorBy": "chromosome",
            "chromColors": colors,
            "pointSize": _positive(point_size, "point_size"),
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
            legend_position="none",
            legend_title=None,
            theme=theme,
        )
        # Whole positions go as uint32, half the bytes of float64, and exact.
        whole_pos = (
            bool(np.all(starts == np.floor(starts)) and starts.min() >= 0)
            and float(starts.max()) < 2**32
        )
        buffer, schema = pack_columns(
            {
                "start": starts.astype(np.uint32) if whole_pos else starts,
                "value": nlp.astype(np.float32),
            },
            quiet=("start", "value"),
        )
        super().__init__(
            buffer=buffer,
            schema=schema,
            data={"columns": columns, "meta": meta},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _snv_class(ref: str | None, alt: str | None) -> str | None:
    """The class of a substitution read on the pyrimidine strand, so that
    G>T reads C>A; None for anything but one base to another."""
    if ref is None or alt is None:
        return None
    r = ref.strip().upper()
    a = alt.strip().upper()
    if r not in _COMPLEMENT or a not in _COMPLEMENT or r == a:
        return None
    if r in ("A", "G"):
        r, a = _COMPLEMENT[r], _COMPLEMENT[a]
    return f"{r}>{a}"


def _rainfall_snvs(
    variants: Any,
    sample: str | None,
    chrom: str | None,
    pos: str | None,
    ref: str | None,
    alt: str | None,
    sample_column: str | None,
    gene: str | None,
) -> dict[str, Any]:
    """The single base substitutions of one sample of ``variants``, for
    `Rainfall` and `kataegis`: their chromosome, position, bases and gene."""

    def find(given, candidates, arg, what, required=True):
        return _find(
            variants, given, candidates, arg, what, "variants", required=required
        )

    cols = {
        "chrom": find(chrom, _GWAS_COLUMNS["chrom"], "chrom", "chromosomes"),
        "pos": find(
            pos,
            ("startposition", "pos", "position", "start", "startbp", "chromstart"),
            "pos",
            "positions",
        ),
        "ref": find(
            ref,
            ("referenceallele", "ref", "refallele", "reference"),
            "ref",
            "reference bases",
        ),
        "alt": find(
            alt,
            (
                "tumorseqallele2",
                "alt",
                "altallele",
                "alternate",
                "tumorseqallele",
            ),
            "alt",
            "alternative bases",
        ),
        "sample": find(
            sample_column,
            ("tumorsamplebarcode", "sample", "sampleid", "samplename", "barcode"),
            "sample_column",
            "samples",
            required=False,
        ),
        "gene": find(
            gene,
            ("hugosymbol", "gene", "symbol", "genesymbol", "genename"),
            "gene",
            "genes",
            required=False,
        ),
    }
    codes, names = _factor(_column(variants, cols["chrom"]))
    chroms_all = np.asarray(names, dtype=object)[codes].tolist()
    n = len(chroms_all)
    if n == 0:
        raise ValueError("`variants` has to hold at least one row.")
    rows = np.arange(n)
    if cols["sample"] is not None:
        samples = _text_or_none(_column(variants, cols["sample"]))
        distinct = list(dict.fromkeys(s for s in samples if s is not None))
        if sample is None:
            if len(distinct) > 1:
                raise ValueError(
                    f"`variants` holds {len(distinct)} samples; pick one with "
                    f'`sample`, such as "{distinct[0]}".'
                )
        else:
            sample = _text(sample, "sample")
            if sample not in distinct:
                raise ValueError(
                    f'`variants` has no sample "{sample}" in its column '
                    f"{cols['sample']}."
                )
            rows = np.flatnonzero(np.asarray([s == sample for s in samples]))
    elif sample is not None:
        raise ValueError("`sample` needs a sample column in `variants`.")

    refs = _text_or_none(_column(variants, cols["ref"]))
    alts = _text_or_none(_column(variants, cols["alt"]))
    starts_all = _numbers(_column(variants, cols["pos"]), cols["pos"])
    genes = (
        _text_or_none(_column(variants, cols["gene"]))
        if cols["gene"] is not None
        else None
    )
    snv = [
        i
        for i in rows.tolist()
        if chroms_all[i] is not None
        and math.isfinite(starts_all[i])
        and _snv_class(refs[i], alts[i]) is not None
    ]
    if not snv:
        raise ValueError("`variants` has no single base substitution.")
    return {
        "chrom": [chroms_all[i] for i in snv],
        "start": np.asarray(starts_all[snv], dtype=np.float64),
        "ref": [refs[i] for i in snv],
        "alt": [alts[i] for i in snv],
        "gene": [genes[i] for i in snv] if genes is not None else None,
    }


def kataegis(
    variants: Any,
    *,
    sample: str | None = None,
    chrom: str | None = None,
    pos: str | None = None,
    ref: str | None = None,
    alt: str | None = None,
    sample_column: str | None = None,
    min_snvs: int = 6,
    max_distance: float = 1000,
) -> dict[str, list]:
    """Kataegis foci of a tumour.

    Finds the kataegis foci among the single base substitutions of one
    sample: runs of six or more substitutions on one chromosome whose mean
    distance to the next is 1,000 bp or less. It follows the rule that
    ``rainfallPlot()`` of the R package maftools documents (Mayakonda et
    al. 2018, Genome Research, doi:10.1101/gr.239244.118): a window of six
    consecutive substitutions moves along each chromosome until their mean
    distance is 1,000 bp or less; it then takes in the next substitution
    while the mean stays there, and the substitutions in it make one focus.
    The window starts again with the six substitutions after the focus. The
    code of maftools 2.28 starts it again with seven, so it leaves out a
    focus of exactly six that follows another on the same chromosome, such
    as the one at 136.1 Mb on chromosome 8 of the breast cancer
    TCGA-A8-A08B. `Rainfall` marks the foci on the plot.

    Parameters
    ----------
    variants, sample, chrom, pos, ref, alt, sample_column:
        The substitutions of one sample, as for `Rainfall`.
    min_snvs:
        The fewest substitutions in a focus.
    max_distance:
        The largest mean distance between the substitutions of a focus, in
        base pairs.

    Returns
    -------
    dict
        A column per field, a row per focus, in the order of the
        chromosomes and the positions: ``chrom``, the ``start`` and ``end``
        of the focus (the positions of its first and last substitution),
        its ``size`` in base pairs, the number of substitutions in it
        (``snvs``) and their mean distance (``mean_distance``).

    Examples
    --------
    >>> from plotomics import kataegis
    >>> # 22 SNVs of the breast cancer TCGA-A8-A08B on chromosome 8, from
    >>> # brca.maf.gz in maftools (TCGA BRCA, hg19).
    >>> snv = {
    ...     "Chromosome": ["8"] * 22,
    ...     "Start_Position": [
    ...         124090377, 124090506, 124091009, 124091018, 124091656,
    ...         124091805, 124091827, 124091831, 124092011, 124092129,
    ...         124092228, 124093190, 124094558, 124094929, 124095002,
    ...         124095118, 124095583, 124096160, 124096205, 124096282,
    ...         124096356, 124096810],
    ...     "Reference_Allele": ["G"] * 22,
    ...     "Tumor_Seq_Allele2": ["A", "C"] + ["A"] * 20,
    ... }
    >>> foci = kataegis(snv)
    >>> foci["start"], foci["end"], foci["snvs"]
    ([124090377], [124096810], [22])
    """
    if (
        isinstance(min_snvs, (bool, np.bool_))
        or not isinstance(min_snvs, (int, float, np.integer, np.floating))
        or not math.isfinite(float(min_snvs))
        or float(min_snvs) < 2
        or not float(min_snvs).is_integer()
    ):
        raise ValueError("`min_snvs` has to be a whole number of 2 or more.")
    if (
        isinstance(max_distance, (bool, np.bool_))
        or not isinstance(max_distance, (int, float, np.integer, np.floating))
        or not math.isfinite(float(max_distance))
        or float(max_distance) <= 0
    ):
        raise ValueError("`max_distance` has to be a single number above 0.")
    s = _rainfall_snvs(variants, sample, chrom, pos, ref, alt, sample_column, None)
    return kataegis_foci(s["chrom"], s["start"], int(min_snvs), float(max_distance))


class Rainfall(_GenomeWidget):
    """Rainfall plot of the mutations of a tumour.

    Draws each single base substitution of one sample at its position along
    the genome and at its distance to the substitution before it on the
    same chromosome, on a log scale. Most lie a megabase or more from the
    one before, near the top; a run of points far down, each a few hundred
    base pairs from the next, is a cluster of mutations such as kataegis.
    Each point takes the colour of its class read on the pyrimidine strand:
    C>A, C>G, C>T, T>A, T>C or T>G, so G>T counts as C>A.

    The first substitution of each chromosome has none before it and is left
    out, and so are other variants, such as insertions and deletions. The
    genome axis zooms and pans as in `CopyNumber`, and the tooltip gives the
    gene and the change, the locus, the distance and the class of the
    substitution under the pointer.

    With ``kataegis=True`` (the default), a bracket over the plot marks each
    kataegis focus that `kataegis` finds, with its chromosome and its size
    over it. A label with no room clear of the others is left out; zoom in
    to read it.

    Parameters
    ----------
    variants:
        A pandas or polars DataFrame, or a dict of columns, with a row per
        variant, such as a MAF: its chromosome, its position, its reference
        and its alternative base, and optionally its sample and gene. The
        column names of MAF and VCF files are found without help, such as
        ``Chromosome``, ``Start_Position``, ``Reference_Allele``,
        ``Tumor_Seq_Allele2``, ``Tumor_Sample_Barcode`` and
        ``Hugo_Symbol``, or ``CHROM``, ``POS``, ``REF`` and ``ALT``.
    sample:
        The sample to draw, when ``variants`` holds several.
    chrom, pos, ref, alt, sample_column, gene:
        The names of the columns of ``variants`` that hold the chromosome,
        the position, the reference base, the alternative base, the sample
        and the gene of each variant. ``None`` (the default) finds them by
        name.
    assembly, chrom_sizes, chromosomes, region:
        The genome and the part of it to show, as for `CopyNumber`.
    class_colors:
        The colours of the six classes, in the order C>A, C>G, C>T, T>A,
        T>C, T>G. ``None`` (the default) takes the first six of
        ``theme["categorical"]``, as `Profile` colours the same classes.
    point_size:
        The diameter of a point in px.
    y_domain:
        The range of distances shown, as ``(low, high)`` in base pairs,
        both above 0. ``None`` (the default) runs from the power of ten
        under the shortest distance to the one over the longest.
    x_label, y_label:
        Axis titles, each a single string. ``y_label`` also names the
        distance in the tooltip.
    legend_title:
        The title of the legend of the classes.
    kataegis:
        Whether to mark the kataegis foci, as `kataegis` finds them with its
        defaults.
    zoom, legend_position, theme, height:
        As for `CopyNumber`.
    title, subtitle, caption:
        Optional text around the plot, each a single string, as for every
        plot. ``None``, the default, draws none.

    Examples
    --------
    >>> from plotomics import Rainfall
    >>> # A cluster of 22 SNVs on chromosome 8 of the breast cancer
    >>> # TCGA-A8-A08B, from brca.maf.gz in maftools (hg19).
    >>> snv = {
    ...     "Chromosome": ["8"] * 22,
    ...     "Start_Position": [
    ...         124090377, 124090506, 124091009, 124091018, 124091656,
    ...         124091805, 124091827, 124091831, 124092011, 124092129,
    ...         124092228, 124093190, 124094558, 124094929, 124095002,
    ...         124095118, 124095583, 124096160, 124096205, 124096282,
    ...         124096356, 124096810],
    ...     "Reference_Allele": ["G"] * 22,
    ...     "Tumor_Seq_Allele2": ["A", "C"] + ["A"] * 20,
    ... }
    >>> w = Rainfall(snv, assembly="hg19", region="chr8",
    ...              title="A cluster of mutations in a breast cancer")
    """

    def __init__(
        self,
        variants: Any,
        *,
        sample: str | None = None,
        chrom: str | None = None,
        pos: str | None = None,
        ref: str | None = None,
        alt: str | None = None,
        sample_column: str | None = None,
        gene: str | None = None,
        assembly: Literal["hg38", "hg19"] = "hg38",
        chrom_sizes: Any = None,
        chromosomes: Any = None,
        region: str | None = None,
        class_colors: Any = None,
        point_size: float = 4,
        y_domain: Any = None,
        x_label: str | None = "chromosome",
        y_label: str | None = "intermutation distance (bp)",
        zoom: bool = True,
        legend_position: Literal["top", "right", "bottom", "none"] = "top",
        legend_title: str | None = "substitution",
        kataegis: bool = True,
        theme: dict | None = None,
        height: int = 420,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        _check_choice(assembly, "assembly", _ASSEMBLY_NAMES)
        _check_choice(legend_position, "legend_position", _LEGEND_POSITIONS)

        if not isinstance(kataegis, (bool, np.bool_)):
            raise ValueError("`kataegis` has to be True or False.")
        s = _rainfall_snvs(variants, sample, chrom, pos, ref, alt, sample_column, gene)
        snv = list(range(len(s["chrom"])))
        chroms_all = s["chrom"]
        starts_all = s["start"]
        refs = s["ref"]
        alts = s["alt"]
        genes = s["gene"]
        _check_rows(
            [chroms_all[i] for i in snv],
            starts_all[snv],
            _sizes(assembly, chrom_sizes),
            "substitution(s)",
        )

        # The distance of each substitution to the one before it on its
        # chromosome; the first of each chromosome has none.
        order = sorted(snv, key=lambda i: (_key(chroms_all[i]), starts_all[i]))
        out_chrom: list[str | None] = []
        out_start: list[float] = []
        out_dist: list[float] = []
        out_class: list[str | None] = []
        out_label: list[str] = []
        for k in range(1, len(order)):
            i, prev = order[k], order[k - 1]
            if _key(chroms_all[i]) != _key(chroms_all[prev]):
                continue
            d = float(starts_all[i] - starts_all[prev])
            if not d > 0:
                continue
            change = f"{refs[i].strip().upper()}>{alts[i].strip().upper()}"
            g = genes[i] if genes is not None else None
            out_chrom.append(chroms_all[i])
            out_start.append(float(starts_all[i]))
            out_dist.append(d)
            out_class.append(_snv_class(refs[i], alts[i]))
            out_label.append(change if g in (None, "", "Unknown") else f"{g} {change}")
        if not out_dist:
            raise ValueError(
                "`variants` has no two substitutions on one chromosome, so no "
                "distance to draw."
            )
        meta: dict[str, Any] = {"groups": list(_SNV_CLASSES)}
        if class_colors is not None:
            colors = (
                [class_colors] if isinstance(class_colors, str) else list(class_colors)
            )
            if len(colors) != 6 or not all(isinstance(c, str) for c in colors):
                raise ValueError("`class_colors` has to be six colours.")
            meta["groupColors"] = colors
        if kataegis:
            foci = kataegis_foci(chroms_all, starts_all)
            if foci["snvs"]:
                meta.update(kataegis_regions(foci))
        options: dict[str, Any] = {
            "kind": "points",
            "yScale": "log",
            "colorBy": "group",
            "pointSize": _positive(point_size, "point_size"),
        }
        if y_domain is not None:
            y_domain = _range(y_domain, "y_domain")
            if y_domain[0] <= 0:
                raise ValueError("`y_domain` has to be two distances above 0.")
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
                "start": np.asarray(out_start, dtype=np.float64),
                "value": np.asarray(out_dist, dtype=np.float64),
            },
            quiet=("start", "value"),
        )
        super().__init__(
            buffer=buffer,
            schema=schema,
            data={
                "columns": {
                    "chrom": out_chrom,
                    "group": out_class,
                    "label": out_label,
                },
                "meta": meta,
            },
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )
