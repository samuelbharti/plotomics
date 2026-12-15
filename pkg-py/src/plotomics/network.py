"""Network graph widget."""

from __future__ import annotations

import math
import warnings
from collections import Counter
from typing import Any, Literal

import numpy as np
import traitlets

from ._base import (
    STATIC,
    PlotomicsWidget,
    _category_levels,
    _check_choice,
    _column,
    _require_flag,
    _text_or_none,
    _titles,
    _to_float32,
    _to_float64,
    pack_columns,
)
from .embedding import _optional_number
from .link import _link_group, _link_key_column


class Network(PlotomicsWidget):
    """GPU-accelerated node-link diagram for large interaction networks.

    Nodes and edges render with WebGL (sigma v3 over a graphology graph), so
    tens of thousands of elements stay interactive. When the nodes have no
    coordinates, a bounded ForceAtlas2 layout places them in the browser;
    otherwise the given ``x`` and ``y`` are used. Categorical node groups take
    the theme's palette: Paul Tol's bright palette (colour-blind safe) for up
    to 7 groups, and a 20-colour palette past 7. Hovering over a node fades
    the rest of the graph and keeps the node, its neighbours and their edges
    in full colour. When the nodes have groups, a legend of the groups sits
    where ``legend_position`` puts it. A numeric ``value`` column, such as a
    log2 fold change, colours the nodes on a colour scale with a colour bar
    in place of that legend, and a ``color`` column gives each node a colour
    of its own. The labels of the nodes named in ``select_labels``, such as
    the hubs of a gene network, show at any zoom. Node labels have a halo in
    the theme background colour, so they stay readable over edges and other
    nodes. With a ``link_group``, or through :func:`~plotomics.link_plots`,
    a gene selected in a linked volcano stands out in the network, and a
    node clicked in the network is selected in the volcano.

    Parameters
    ----------
    nodes:
        A pandas ``DataFrame`` or mapping of arrays describing the nodes, with
        an ``id`` column. Optional columns are ``x`` and ``y`` (precomputed
        coordinates), ``size`` (node radius in px), ``group`` (categorical,
        mapped to a palette colour), ``label`` (display name, the id by
        default), ``value`` (numeric, mapped to a colour scale, see
        ``colormap``) and ``color`` (a CSS colour per node). A pandas
        ``Categorical`` group fixes the order of the legend and the colours to
        its categories, and keeps unused ones in the legend. Other groups go in
        the order the nodes have them. A node takes its colour from ``color``,
        else from ``value``, else from ``group``; a node with a missing
        ``value`` is grey, with an "NA" entry under the colour bar. An infinite
        ``value`` is drawn the same way, with a warning. With a ``value``
        column the colour bar takes the place of the legend of the groups, and
        with a ``color`` column and no ``value`` column there is no legend.
    edges:
        A ``DataFrame`` or mapping with ``source`` and ``target`` columns of
        node ids, an optional numeric ``weight`` column and an optional
        ``color`` column giving a per-edge colour (edges without one take
        ``default_edge_color``). Edge width follows the absolute weight, scaled
        over the weights in the graph to 1.7-6 px, and the layout pulls nodes
        together by the absolute weight, so a negative weight (as in a
        correlation network) counts by its size.
    layout:
        ``"forceatlas2"`` (run a layout when coordinates are missing) or
        ``"precomputed"`` (require and use ``x``/``y`` from ``nodes``).
    iterations:
        Number of ForceAtlas2 iterations (bounded internally).
    default_node_color:
        Fallback node colour for nodes without a group.
    default_edge_color:
        Colour of an edge with no colour of its own. ``None`` (the default)
        takes the theme background with a fifth of the theme foreground mixed
        in, so edges stay quieter than the nodes and the labels on a light and
        on a dark background.
    label_threshold:
        Minimum node size (px) on screen for its label to render. At the
        default of 4, nodes of the default size are labelled at the starting
        zoom, and the renderer's label grid keeps the labels from crowding.
        Where the letters of two labels would run into each other, the label
        of the smaller node is left out.
    default_node_size:
        Node radius (px) used when ``size`` is absent.
    directed:
        Draw the graph as directed, with arrowheads. When ``True``, ``A -> B``
        and ``B -> A`` are kept as distinct edges; when ``False`` (the default)
        the graph is undirected and a reciprocal pair collapses to one line.
    palette:
        Optional list of hex colours that replaces the default categorical
        palette.
    show_legend:
        Draw a legend of the node groups, where ``legend_position`` puts it,
        when ``nodes`` has a ``group`` column.
    bounded_view:
        Keep pan and zoom inside the graph: zooming out stops at the view that
        shows all of it, a pan stops at its edges, and zooming in stops at
        1/10,000 of its range. ``False`` lets the view move freely. Either way,
        a double-click or the reset button in the top right corner of the plot
        goes back to the view of the whole graph.
    theme:
        Optional dict of theme overrides, such as colours and fonts, merged
        over the defaults of the plot in the browser. ``None`` uses the default
        theme. Its ``padding`` entry is the space in px between the edge of the
        widget and the plot: one number for every side, or a dict with any of
        the keys ``top``, ``right``, ``bottom`` and ``left``. A side left out
        keeps the default of 10.
        Its ``categorical`` entry is an ordered palette: a list of colours that
        go to the node groups in order. Colours are not matched by name.
        A colour given as a CSS custom property, such as
        ``"background": "var(--bg)"``, takes the value the page gives it when
        the plot draws. When the page later changes the property, the parts
        drawn on a canvas keep the old colour until the plot draws again. To
        update them, resize the widget or display it again.
    height:
        Initial widget height in CSS pixels.
    colormap:
        Colour scale of the ``value`` column of ``nodes``: ``"viridis"`` (the
        default) or ``"ltc"``, or the diverging ``"rdbu"`` and ``"ltcdiv"``,
        whose neutral middle sits at ``vcenter``. Without a ``value`` column
        it changes nothing.
    vmin, vmax:
        Low and high ends of the colour range of ``value``. ``None`` (the
        default) takes the range of the values, and with a diverging colormap
        a range symmetric about ``vcenter``. A value past an end takes the
        colour of that end.
    vcenter:
        The value a diverging colormap puts at its neutral middle. The
        automatic range is symmetric about it, and a ``vmin`` or ``vmax``
        given alone is mirrored about it. ``None`` (the default) is 0.
    legend_title:
        Title of the legend: of the colour bar of ``value``, ``"value"`` when
        ``None`` (the default), or of the legend of the groups, none when
        ``None``. The tooltip names the value of a node by it too.
    select_labels:
        Optional list of node ids whose labels always show, such as the hubs
        of a gene network: at any zoom and whatever ``label_threshold``,
        while the node is on screen. Each label sits next to its node, or a
        little away from it with a leader line, clear of the other labels.
        Meant for a few dozen nodes.
    size_by:
        Optional name of a numeric column of ``nodes`` that sets the size of
        each node, such as its number of partners, with a key of the sizes
        where ``legend_position`` puts the legend: under the colour bar or
        the legend at the right, or beside it above or under the graph. The
        area of a node grows linearly with the value: the lowest value gets
        the smaller radius of ``size_range`` and the highest the larger. The
        key names round values between them. A missing value takes
        ``default_node_size``, and an infinite one too, with a warning. Give
        ``size_by`` or a ``size`` column, not both.
    size_range:
        The radius in px of the node with the lowest and of the node with the
        highest ``size_by`` value, at the view of the whole graph: two
        numbers above 0, 3 and 12 by default. Nodes grow as the view zooms
        in.
    size_title:
        Title of the size key: a single string. ``None`` (the default) takes
        the name of the ``size_by`` column.
    link_group:
        Name of a link group: a selection or hover in this plot then shows in
        the other plots of the group, as :func:`~plotomics.link_plots`
        describes. A click on a node selects it, and a click on the empty
        canvas clears the selection. ``None`` (the default) links the plot to
        none.
    link_key:
        Name of the column of ``nodes`` whose values match marks across
        linked plots, such as gene symbols. ``None`` (the default) takes the
        node ``id``.

    legend_position:
        Where the legend of the node groups goes: ``"right"``, the default, in
        a column right of the graph; ``"top"``, in a row above it;
        ``"bottom"``, in a row under it; or ``"none"``, which draws no legend,
        as ``show_legend=False`` does. Hovering a legend entry fades the
        nodes, edges and labels of the other groups. A click keeps one group
        picked out until a second click on it or a click on empty space.
    title, subtitle, caption:
        Optional text around the plot, each a single string. The title goes
        at the top left in semibold, and the subtitle under it in a muted
        colour, on up to two lines. The caption goes at the bottom left in a
        smaller muted font, such as for the source of the data. The plot
        takes the height they leave, and the PNG and SVG exports keep them.
        ``None``, the default, draws none.
    Notes
    -----
    Clicking a node sets ``widget.selected`` to the clicked node id (a
    string); clicking the empty canvas sets it to ``None``, which is also its
    value before the first click. Observe it with
    ``widget.observe(fn, names="selected")``. A selection the plot takes
    from its link group fades the other nodes and leaves ``selected`` as it
    is.

    A group or a label that is a whole number given as a float, as pandas
    makes an integer column with a missing value, is sent without its
    ".0": ``1.0`` reads "1".

    Examples
    --------
    >>> import numpy as np, pandas as pd
    >>> nodes = pd.DataFrame({"id": [f"N{i}" for i in range(500)],
    ...                       "group": np.random.choice(list("ABCD"), 500)})
    >>> src = np.random.randint(0, 500, 1500)
    >>> tgt = np.random.randint(0, 500, 1500)
    >>> edges = pd.DataFrame({"source": [f"N{i}" for i in src],
    ...                       "target": [f"N{i}" for i in tgt]})
    >>> Network(nodes, edges)  # doctest: +SKIP
    """

    _esm = STATIC / "network.js"

    # A click selects one node, so no click yet is None, as a click on the
    # empty canvas makes it, not an empty list.
    selected = traitlets.Any(default_value=None, allow_none=True).tag(sync=True)
    """The id of the clicked node (a string), or None."""

    def __init__(
        self,
        nodes: Any,
        edges: Any,
        *,
        layout: str = "forceatlas2",
        iterations: int = 200,
        default_node_color: str = "#7c8598",
        default_edge_color: str | None = None,
        label_threshold: float = 4.0,
        default_node_size: float = 4.0,
        directed: bool = False,
        palette: list[str] | None = None,
        show_legend: bool = True,
        bounded_view: bool = True,
        theme: dict | None = None,
        height: int = 480,
        colormap: Literal["viridis", "rdbu", "ltc", "ltcdiv"] = "viridis",
        vmin: float | None = None,
        vmax: float | None = None,
        vcenter: float | None = None,
        legend_title: str | None = None,
        select_labels: Any = None,
        size_by: str | None = None,
        size_range: Any = (3, 12),
        size_title: str | None = None,
        link_group: str | None = None,
        link_key: str | None = None,
        legend_position: str = "right",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        bounded_view = _require_flag(bounded_view, "bounded_view")
        _check_choice(colormap, "colormap", ("viridis", "rdbu", "ltc", "ltcdiv"))
        limits = {
            "vmin": _optional_number(vmin, "vmin"),
            "vmax": _optional_number(vmax, "vmax"),
            "vcenter": _optional_number(vcenter, "vcenter"),
        }
        if legend_title is not None and not isinstance(legend_title, str):
            raise ValueError("`legend_title` has to be a single string, or None.")
        group_name = _link_group(link_group)
        if not isinstance(legend_position, str) or legend_position not in (
            "top",
            "bottom",
            "right",
            "none",
        ):
            raise ValueError(
                '`legend_position` has to be one of "top", "bottom", "right" or "none".'
            )
        node_id = _column(nodes, "id")
        if node_id is None:
            raise ValueError("`nodes` has to have an `id` column.")
        source = _column(edges, "source")
        target = _column(edges, "target")
        if source is None or target is None:
            raise ValueError("`edges` has to have the columns `source` and `target`.")
        if layout not in ("forceatlas2", "precomputed"):
            raise ValueError("`layout` has to be 'forceatlas2' or 'precomputed'.")

        # String columns go through the JSON side-channel.
        id_list = [str(v) for v in node_id]
        source_list = [str(v) for v in source]
        target_list = [str(v) for v in target]
        n_nodes = len(id_list)
        n_edges = len(source_list)

        # Structural integrity.
        if n_nodes == 0:
            raise ValueError("`nodes` has to hold at least one row.")
        if len(target_list) != n_edges:
            raise ValueError(
                "`source` and `target` have to be the same length; got "
                f"`source` ({n_edges}), `target` ({len(target_list)})."
            )
        dupes = sorted({i for i, c in Counter(id_list).items() if c > 1})
        if dupes:
            raise ValueError("`nodes` has duplicate ids: " + ", ".join(dupes) + ".")
        id_set = set(id_list)
        dangling = sorted({e for e in (*source_list, *target_list) if e not in id_set})
        if dangling:
            raise ValueError(
                "Some edge endpoints are not found among node ids: "
                + ", ".join(dangling)
                + "."
            )

        json_columns: dict[str, list] = {
            "id": id_list,
            "source": source_list,
            "target": target_list,
        }
        edge_color = _column(edges, "color")
        if edge_color is not None:
            # A missing colour goes as null, and the edge takes the default
            # colour; str() would send "None" or "nan".
            color_list = _text_or_none(edge_color)
            if len(color_list) != n_edges:
                raise ValueError(
                    "`color` has to have one entry per edge; got "
                    f"{len(color_list)} for {n_edges} edges."
                )
            json_columns["color"] = color_list
        keys = _link_key_column(nodes, link_key, n_nodes)
        if keys is not None:
            json_columns["key"] = keys

        # Numeric columns go through the packed binary buffer. Node columns
        # (x/y/size) and the per-edge weight can differ in length, so
        # equal-length checking is done per group here, not across the buffer.
        numeric: dict[str, Any] = {}
        x = _column(nodes, "x")
        y = _column(nodes, "y")
        if layout == "precomputed" and (x is None or y is None):
            raise ValueError(
                'The "precomputed" layout needs the columns `x` and `y` in '
                "`nodes`."
            )
        if x is not None and y is not None:
            numeric["x"] = _validate_len(_to_float32(x, "x"), n_nodes, "x")
            numeric["y"] = _validate_len(_to_float32(y, "y"), n_nodes, "y")
        size = _column(nodes, "size")
        size_key = None
        if size_by is not None:
            radii, size_key = _size_by(nodes, size_by, size_range, size_title)
            numeric["size"] = _validate_len(radii, n_nodes, size_by)
        elif size is not None:
            numeric["size"] = _validate_len(_to_float32(size, "size"), n_nodes, "size")
        weight = _column(edges, "weight")
        if weight is not None:
            numeric["weight"] = _validate_len(
                _to_float32(weight, "weight"), n_edges, "weight"
            )
        value = _column(nodes, "value")
        if value is not None:
            # A missing value crosses as NaN: the node is grey, with an "NA"
            # entry under the colour bar, and no warning. An infinite value
            # has no place on the bar and is drawn the same way, with a
            # warning. R words it the same.
            numeric["value"] = _validate_len(
                _to_float32(value, "value"), n_nodes, "value"
            )
            n_inf = int(np.count_nonzero(np.isinf(numeric["value"])))
            if n_inf:
                warnings.warn(
                    f"`value` has {n_inf} infinite value(s); those nodes are "
                    "drawn as missing.",
                    stacklevel=2,
                )

        if numeric:
            # A node with no `size_by` value has a NaN radius and takes the
            # default size; `_size_by` has warned for an infinite one.
            quiet = ("value", "size") if size_by is not None else ("value",)
            buffer, schema = pack_columns(numeric, equal_length=False, quiet=quiet)
        else:
            buffer, schema = b"", {"columns": []}

        meta: dict[str, Any] = {}
        label = _column(nodes, "label")
        # A missing label or group stays missing (JSON null), not "nan".
        if label is not None:
            meta["nodeLabels"] = _r_text(label)
        node_color = _column(nodes, "color")
        if node_color is not None:
            # A missing colour stays missing (JSON null): the node takes the
            # colour of its value or its group.
            meta["nodeColor"] = _text_or_none(node_color)
        group = _column(nodes, "group")
        if group is not None:
            meta["nodeGroup"] = _r_text(group)
            # A pandas Categorical states the order of its categories: the
            # legend and the colours follow it, as they follow R's levels.
            levels = _category_levels(group)
            if levels is not None:
                cats = getattr(getattr(group, "dtype", None), "categories", None)
                meta["nodeGroupLevels"] = (
                    _r_text(list(cats)) if cats is not None else levels
                )

        options: dict[str, Any] = {
            "layout": layout,
            "iterations": iterations,
            "defaultNodeColor": default_node_color,
            "labelThreshold": label_threshold,
            "defaultNodeSize": default_node_size,
            "directed": directed,
            "showLegend": show_legend,
            "boundedView": bounded_view,
            "legendPosition": legend_position,
            "colormap": colormap,
            **limits,
            "legendTitle": legend_title,
        }
        chosen = _node_labels(select_labels, id_list)
        if chosen is not None:
            options["selectLabels"] = chosen
        if size_key is not None:
            options["sizeKey"] = size_key
        if group_name is not None:
            options["linkGroup"] = group_name
        if keys is not None:
            options["linkKey"] = "key"
        if default_edge_color is not None:
            options["defaultEdgeColor"] = str(default_edge_color)
        if palette is not None:
            options["palette"] = list(palette)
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


def _size_by(
    nodes: Any, size_by: Any, size_range: Any, size_title: Any
) -> tuple[np.ndarray, dict[str, Any] | None]:
    """Node radii and a size key for the ``size_by`` column, as R finds them.

    The area of a node grows linearly with its value, from a radius of
    ``size_range[0]`` at the lowest value to ``size_range[1]`` at the
    highest, as ``nodeSizeScale()`` in JavaScript finds them. A missing or
    infinite value gets a NaN radius, which takes ``default_node_size``.
    """
    column = _column(nodes, size_by) if isinstance(size_by, str) else None
    if column is None:
        raise ValueError("`size_by` has to name a column of `nodes`.")
    if _column(nodes, "size") is not None:
        raise ValueError("Give `size_by` or a `size` column of `nodes`, not both.")
    message = "`size_range` has to be two numbers above 0."
    try:
        bounds = [float(r) for r in size_range]
    except (TypeError, ValueError):
        raise ValueError(message) from None
    if len(bounds) != 2 or not all(np.isfinite(r) and r > 0 for r in bounds):
        raise ValueError(message)
    if size_title is not None and not isinstance(size_title, str):
        raise ValueError("`size_title` has to be a single string, or None.")
    v = _to_float64(column, size_by)
    n_inf = int(np.count_nonzero(np.isinf(v)))
    if n_inf:
        warnings.warn(
            f"`{size_by}` has {n_inf} infinite value(s); those nodes take "
            "`default_node_size`.",
            stacklevel=3,
        )
    ok = np.isfinite(v)
    radii = np.full(v.shape, np.nan, dtype=np.float32)
    if not ok.any():
        return radii, None
    lo = float(v[ok].min())
    hi = float(v[ok].max())
    r0, r1 = bounds

    def radius(x: np.ndarray) -> np.ndarray:
        if hi > lo:
            return np.sqrt(r0**2 + (r1**2 - r0**2) * (x - lo) / (hi - lo))
        return np.full(np.shape(x), np.sqrt((r0**2 + r1**2) / 2))

    radii[ok] = radius(v[ok])
    breaks = _size_breaks(lo, hi)
    return radii, {
        "title": size_by if size_title is None else size_title,
        "values": breaks,
        "radii": [float(r) for r in radius(np.asarray(breaks, dtype=np.float64))],
    }


def _size_breaks(lo: float, hi: float, count: int = 4) -> list[float]:
    """Round values for a size key, as ``sizeBreaks()`` in JavaScript finds them.

    About four values of a step of 1, 2 or 5 times a power of ten, from
    ``lo`` to ``hi``; ``lo`` alone when ``hi`` is not above it.
    """
    if not hi > lo:
        return [lo]
    raw = (hi - lo) / count
    power = 10 ** math.floor(math.log10(raw))
    e = raw / power
    if e >= math.sqrt(50):
        step = power * 10
    elif e >= math.sqrt(10):
        step = power * 5
    elif e >= math.sqrt(2):
        step = power * 2
    else:
        step = power * 1
    first = math.ceil(lo / step - 1e-9)
    last = math.floor(hi / step + 1e-9)
    return [float(f"{k * step:.12g}") for k in range(first, last + 1)]


def _node_labels(select_labels: Any, ids: list[str]) -> list[str] | None:
    """The node ids ``select_labels`` gives, checked as R checks them.

    One string counts as one id. A missing entry (None, NaN) is dropped, and
    an id given twice is sent once. An id the nodes lack gives a warning, in
    the words R uses, and is left out.
    """
    if select_labels is None:
        return None
    if isinstance(select_labels, str):
        select_labels = [select_labels]
    message = "`select_labels` has to be a list of node ids."
    try:
        values = list(select_labels)
    except TypeError:
        raise ValueError(message) from None
    texts = _text_or_none(values)
    for v, text in zip(values, texts):
        if text is not None and not isinstance(v, str):
            raise ValueError(message)
    wanted = list(dict.fromkeys(t for t in texts if t is not None))
    known = set(ids)
    absent = [name for name in wanted if name not in known]
    if absent:
        warnings.warn(
            f"`select_labels` names {len(absent)} node(s) not in the `id` "
            f"column: {', '.join(absent[:10])}.",
            stacklevel=3,
        )
    return [name for name in wanted if name in known]


def _r_text(values: Any) -> list[str | None]:
    """As ``_text_or_none``, with a whole-number float as R writes it.

    pandas turns an integer column with a missing value into floats, so its
    group 1 would read "1.0"; R's ``as.character()`` gives "1".
    """
    out = _text_or_none(values)
    for i, v in enumerate(values):
        if (
            out[i] is not None
            and isinstance(v, (float, np.floating))
            and float(v).is_integer()
            and abs(float(v)) < 1e15
        ):
            out[i] = str(int(v))
    return out


def _validate_len(arr: Any, expected: int, name: str) -> Any:
    """Raise if a packed column's length does not match its group size."""
    if int(arr.size) != expected:
        raise ValueError(f"`{name}` has {int(arr.size)} entries; expected {expected}.")
    return arr
