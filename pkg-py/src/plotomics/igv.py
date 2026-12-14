"""Genome viewer widget (igv.js)."""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from ._base import STATIC, PlotomicsWidget, _titles


class IGV(PlotomicsWidget):
    """Embeddable interactive genome browser built on igv.js.

    Unlike the other plotomics widgets, this one is driven by its
    configuration. igv.js streams and tiles remote indexed files (BAM/CRAM,
    bigWig, VCF, BED, ...) itself, so the data arrives as URLs in the browser
    configuration, not as columns.

    Pass either a full igv.js ``config`` or the convenience arguments
    ``genome``, ``locus`` and ``tracks``, which build a config when ``config``
    is ``None``. In both cases, a later change to ``options["locus"]`` or
    ``options["tracks"]`` applies to the live browser. ``export("svg")`` and
    ``export("png")`` save the view igv.js shows, with the padding around it.

    The view shows the look of the default plotomics theme: track names
    without boxes in the muted text colour and font, the ruler, the ideogram
    and the data axes in quiet greys, features that have no colour of their
    own in the first theme colour, and the theme background. A reference with
    no cytoband file shows no ideogram, unless ``config`` sets
    ``showIdeogram``. The exports show the same look. With no genome, the
    widget shows "No genome loaded".

    Parameters
    ----------
    genome:
        Genome identifier understood by igv.js (e.g. ``"hg38"``, ``"hg19"``,
        ``"mm10"``). Used when ``config`` is ``None``. ``None`` sends no
        genome, so igv.js starts with no reference loaded, as ``genome: null``
        does in JavaScript. For an assembly igv.js does not know, pass a
        ``config`` with a ``reference``. Tracks need a genome, so ``None``
        with ``tracks`` and no ``config`` raises an error, as in R.
    locus:
        Optional initial locus, e.g. ``"chr8:127,736,588-127,739,371"``, or a
        gene symbol.
    tracks:
        A list of igv.js track configuration dicts (each with at least a
        ``url``). Used when ``config`` is ``None``. Wrap a single track in a
        list too. Tracks are additive: a track already shown is not loaded
        again, a changed track loads as a new one, and a track left out stays
        shown.
    config:
        Optional full igv.js browser configuration dict. When it is given, it
        is passed through unchanged, and ``genome``, ``locus`` and ``tracks``
        are not sent.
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
    >>> IGV(genome="hg38")  # doctest: +SKIP
    >>> IGV(  # doctest: +SKIP
    ...     genome="hg38",
    ...     locus="chr8:127,690,000-127,790,000",
    ...     tracks=[{
    ...         "name": "CTCF, GM12878 (ENCODE ENCFF734CUT)",
    ...         "url": "https://encode-public.s3.amazonaws.com/2020/10/01/"
    ...                "a42c46dc-c33f-4906-8469-ba93e2cf30d3/ENCFF734CUT.bigWig",
    ...         "format": "bigWig",
    ...     }],
    ... )
    """

    _esm = STATIC / "igv.js"

    def __init__(
        self,
        *,
        genome: str | None = "hg38",
        locus: str | None = None,
        tracks: Sequence[Mapping[str, Any]] | None = None,
        config: Mapping[str, Any] | None = None,
        height: int = 480,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        # The checks and their messages are the ones R's igv() has.
        if config is not None and not isinstance(config, Mapping):
            raise ValueError("`config` needs to be a dict (an igv.js browser config).")
        if tracks is not None and not _is_track_list(tracks):
            raise ValueError(
                "`tracks` needs to be a list of igv.js track configurations."
            )
        if genome is not None and not isinstance(genome, str):
            raise ValueError("`genome` needs to be one string, or None for no genome.")
        if locus is not None and not isinstance(locus, str):
            raise ValueError("`locus` needs to be one string.")
        # igv.js places tracks on a genome; with none it never finishes
        # loading.
        if config is None and genome is None and tracks:
            raise ValueError(
                '`genome` has to be given with `tracks`, such as "hg38". For '
                "an assembly igv.js does not know, pass a `config` with a "
                "`reference`."
            )

        options: dict[str, Any] = {}
        if config is not None:
            options["config"] = dict(config)
        else:
            # None crosses as null, so the browser's "hg38" default does not
            # take its place.
            options["genome"] = genome
            if locus is not None:
                options["locus"] = locus
            if tracks:
                options["tracks"] = [dict(t) for t in tracks]

        # igv streams via config URLs, so there are no data columns.
        super().__init__(
            data={"columns": {}, "meta": {}},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def _is_track_list(tracks: Any) -> bool:
    """Whether ``tracks`` is a sequence of non-empty mappings.

    A single track given without a list around it is a dict, and an empty
    dict is no track, so both are refused, as in R. A string is a sequence
    too, but not of tracks.
    """
    return (
        isinstance(tracks, Sequence)
        and not isinstance(tracks, (str, bytes))
        and all(isinstance(t, Mapping) and len(t) > 0 for t in tracks)
    )
