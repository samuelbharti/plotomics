"""Network graph widget."""

from __future__ import annotations

from collections import Counter
from typing import Any

import numpy as np
import traitlets

from ._base import (
    STATIC,
    PlotomicsWidget,
    _category_levels,
    _column,
    _require_flag,
    _text_or_none,
    _titles,
    _to_float32,
    pack_columns,
)


class Network(PlotomicsWidget):
    """GPU-accelerated node-link diagram for large interaction networks.

    Nodes and edges render with WebGL (sigma v3 over a graphology graph), so
    tens of thousands of elements stay interactive. When the nodes have no
    coordinates, a bounded ForceAtlas2 layout places them in the browser;
    otherwise the given ``x`` and ``y`` are used. Categorical node groups take
    the theme's palette: Paul Tol's bright palette (colour-blind safe) for up
    to 7 groups, and a 20-colour palette past 7. Hovering over a node fades
    the rest of the graph and keeps the node, its neighbors and their edges
    in full colour. When the nodes have groups, a legend of the groups sits
    where ``legend_position`` puts it. Node labels have a halo in the theme
    background colour, so they stay readable over edges and other nodes.

    Parameters
    ----------
    nodes:
        A pandas ``DataFrame`` or mapping of arrays describing the nodes, with
        an ``id`` column. Optional columns are ``x`` and ``y`` (precomputed
        coordinates), ``size`` (node radius in px), ``group`` (categorical,
        mapped to a palette color) and ``label`` (display name, the id by
        default). A pandas ``Categorical`` group fixes the order of the legend
        and the colours to its categories, and keeps unused ones in the legend.
        Other groups go in the order the nodes have them. R does the same with
        a factor.
    edges:
        A ``DataFrame`` or mapping with ``source`` and ``target`` columns of
        node ids, an optional numeric ``weight`` column and an optional
        ``color`` column giving a per-edge color (edges without one take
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
        Fallback node color for nodes without a group.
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
        Optional list of hex colors that replaces the default categorical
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
        Optional theme overrides, forwarded to the JS renderer.
        Its ``padding`` entry is the space in px between the edge of the widget
        and the plot: one number for every side, or a dict with any of the keys
        ``top``, ``right``, ``bottom`` and ``left``. A side left out keeps the
        default of 10.
        Its ``categorical`` entry is an ordered palette: a list of colours that
        go to the node groups in order. Colours are not matched by name.
        A colour given as a CSS custom property, such as
        ``"background": "var(--bg)"``, takes the value the page gives it when
        the plot draws. When the page later changes the property, the parts
        drawn on a canvas keep the old colour until the plot draws again. To
        update them, resize the widget or display it again.
    height:
        Initial widget height in CSS pixels.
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
    ``widget.observe(fn, names="selected")``.

    A group or a label that is a whole number given as a float, as pandas
    makes an integer column with a missing value, is sent without its
    ".0": ``1.0`` reads "1", as in R.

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
        legend_position: str = "right",
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        bounded_view = _require_flag(bounded_view, "bounded_view")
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
            raise ValueError("`nodes` must provide an `id` column.")
        source = _column(edges, "source")
        target = _column(edges, "target")
        if source is None or target is None:
            raise ValueError("`edges` must provide `source` and `target` columns.")
        if layout not in ("forceatlas2", "precomputed"):
            raise ValueError("`layout` must be 'forceatlas2' or 'precomputed'.")

        # String columns go through the JSON side-channel.
        id_list = [str(v) for v in node_id]
        source_list = [str(v) for v in source]
        target_list = [str(v) for v in target]
        n_nodes = len(id_list)
        n_edges = len(source_list)

        # Structural integrity.
        if n_nodes == 0:
            raise ValueError("`nodes` must contain at least one row.")
        if len(target_list) != n_edges:
            raise ValueError(
                "`source` and `target` must have the same length; "
                f"got source={n_edges}, target={len(target_list)}"
            )
        dupes = sorted({i for i, c in Counter(id_list).items() if c > 1})
        if dupes:
            raise ValueError("duplicate node id(s): " + ", ".join(dupes))
        id_set = set(id_list)
        dangling = sorted({e for e in (*source_list, *target_list) if e not in id_set})
        if dangling:
            raise ValueError(
                "edge source/target not found among node ids: " + ", ".join(dangling)
            )

        json_columns: dict[str, list] = {
            "id": id_list,
            "source": source_list,
            "target": target_list,
        }
        edge_color = _column(edges, "color")
        if edge_color is not None:
            # A missing colour crosses as null, as R sends NA, and the edge
            # takes the default colour; str() would send "None" or "nan".
            color_list = _text_or_none(edge_color)
            if len(color_list) != n_edges:
                raise ValueError(
                    "`color` must match the number of edges; "
                    f"got color={len(color_list)}, edges={n_edges}"
                )
            json_columns["color"] = color_list

        # Numeric columns go through the packed binary buffer. Node columns
        # (x/y/size) and the per-edge weight can differ in length, so
        # equal-length checking is done per group here, not across the buffer.
        numeric: dict[str, Any] = {}
        x = _column(nodes, "x")
        y = _column(nodes, "y")
        if layout == "precomputed" and (x is None or y is None):
            raise ValueError(
                "layout='precomputed' requires `x` and `y` columns in `nodes`."
            )
        if x is not None and y is not None:
            numeric["x"] = _validate_len(_to_float32(x, "x"), n_nodes, "x")
            numeric["y"] = _validate_len(_to_float32(y, "y"), n_nodes, "y")
        size = _column(nodes, "size")
        if size is not None:
            numeric["size"] = _validate_len(_to_float32(size, "size"), n_nodes, "size")
        weight = _column(edges, "weight")
        if weight is not None:
            numeric["weight"] = _validate_len(
                _to_float32(weight, "weight"), n_edges, "weight"
            )

        if numeric:
            buffer, schema = pack_columns(numeric, equal_length=False)
        else:
            buffer, schema = b"", {"columns": []}

        meta: dict[str, Any] = {}
        label = _column(nodes, "label")
        # A missing label or group stays missing (JSON null), not "nan".
        if label is not None:
            meta["nodeLabels"] = _r_text(label)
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
        }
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
