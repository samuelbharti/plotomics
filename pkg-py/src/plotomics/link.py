"""Linked plots: a selection, hover or zoom in one plot shows in the others."""

from __future__ import annotations

import itertools
import uuid
from collections.abc import Iterator, Sequence
from typing import Any

from ._base import PlotomicsWidget, _column, _text_or_none

LINK_CHANNELS = ("select", "hover", "view")
"""The channels a link group shares: the selection, the hover and the view."""

_groups = itertools.count(1)


def _link_group(value: Any, name: str = "link_group") -> str | None:
    """A link group name: None, or a string that is not empty."""
    if value is None:
        return None
    if not isinstance(value, str) or not value:
        raise ValueError(
            f"`{name}` has to be a single string that is not empty, or None."
        )
    return value


def _link_key_column(data: Any, link_key: Any, n: int) -> list[str | None] | None:
    """The link keys of the rows, from the column ``link_key`` names.

    Each key is text, as R sends it; a missing value is None, a row with no
    key.
    """
    if link_key is None:
        return None
    if not isinstance(link_key, str) or not link_key:
        raise ValueError(
            "`link_key` has to be the name of a column of `data`, or None."
        )
    column = _column(data, link_key)
    if column is None:
        raise ValueError(
            f"`link_key` names the column {link_key!r}, which `data` does not have."
        )
    keys = _text_or_none(column)
    if len(keys) != n:
        raise ValueError(
            f"`link_key` column {link_key!r} has {len(keys)} entries; expected {n}."
        )
    return keys


def _link_scatter(
    options: dict[str, Any],
    columns: dict[str, Any],
    data: Any,
    link_group: Any,
    link_key: Any,
    n: int,
) -> None:
    """Add the link group and the key column of a scatter widget, checked."""
    group = _link_group(link_group)
    if group is not None:
        options["linkGroup"] = group
    keys = _link_key_column(data, link_key, n)
    if keys is not None:
        columns["key"] = keys
        options["linkKey"] = "key"


def _heatmap_link_key(value: Any) -> str | None:
    """The link key of a heatmap: None, ``"row"`` or ``"column"``."""
    if value is None:
        return None
    if value not in ("row", "column"):
        raise ValueError(
            f"`link_key` has to be 'row' or 'column', or None; got {value!r}."
        )
    return value


def _link_channels(channels: Any) -> list[str]:
    """The channels given, each once, in order, checked against the known ones."""
    if isinstance(channels, str):
        channels = [channels]
    try:
        given = list(channels)
    except TypeError:
        given = []
    if not given or not all(isinstance(c, str) and c in LINK_CHANNELS for c in given):
        raise ValueError(
            "`channels` has to name one or more of 'select', 'hover' and 'view'; "
            f"got {channels!r}."
        )
    return list(dict.fromkeys(given))


class LinkedPlots:
    """Plots in one link group, as :func:`link_plots` returns them.

    Iterate over it, index it or take ``widgets`` to place the plots in a
    layout of your own. Displayed in a notebook, it shows the plots one
    under the other.
    """

    def __init__(
        self, widgets: Sequence[PlotomicsWidget], group: str, channels: list[str]
    ) -> None:
        self.widgets: tuple[PlotomicsWidget, ...] = tuple(widgets)
        """The linked widgets, in the order given."""
        self.group: str = group
        """The name of the link group."""
        self.channels: tuple[str, ...] = tuple(channels)
        """What the plots share: ``"select"``, ``"hover"`` and ``"view"``."""
        # The stamp of the last message passed on, per channel: an older
        # one, or the same one again, goes no further.
        self._last: dict[str, float] = {}
        self._observers: list[tuple[PlotomicsWidget, Any]] = []
        self._box: Any = None
        for w in self.widgets:
            w.options = {
                **w.options,
                "linkGroup": group,
                "linkChannels": list(channels),
            }
            forward = self._forwarder(w)
            w.observe(forward, names="_link_out")
            self._observers.append((w, forward))

    def _forwarder(self, source: PlotomicsWidget) -> Any:
        def forward(change: dict[str, Any]) -> None:
            message = change["new"]
            if not isinstance(message, dict) or message.get("group") != self.group:
                return
            channel = message.get("channel")
            stamp = message.get("stamp")
            if channel not in self.channels or isinstance(stamp, bool):
                return
            if not isinstance(stamp, (int, float)):
                return
            if stamp <= self._last.get(channel, float("-inf")):
                return
            self._last[channel] = stamp
            # The plots that take it show it and send nothing back. A widget
            # shown only in the page the message comes from has had it there
            # already, so it does not go through the kernel again: a
            # selection of many keys crosses once.
            page = message.get("page")
            for w in self.widgets:
                if w is source:
                    continue
                pages = set(w._link_pages)
                if page is not None and pages and pages <= {page}:
                    continue
                w._link_in = message

        return forward

    def unlink(self) -> None:
        """Take the plots out of the link group."""
        for w, forward in self._observers:
            w.unobserve(forward, names="_link_out")
            options = {k: v for k, v in w.options.items() if k != "linkChannels"}
            options["linkGroup"] = None
            w.options = options
        self._observers = []

    def __iter__(self) -> Iterator[PlotomicsWidget]:
        return iter(self.widgets)

    def __len__(self) -> int:
        return len(self.widgets)

    def __getitem__(self, i: int) -> PlotomicsWidget:
        return self.widgets[i]

    def __repr__(self) -> str:
        names = ", ".join(type(w).__name__ for w in self.widgets)
        return f"LinkedPlots({names}; group={self.group!r})"

    def _repr_mimebundle_(self, **kwargs: Any) -> Any:
        if self._box is None:
            import ipywidgets

            self._box = ipywidgets.VBox(list(self.widgets))
        return self._box._repr_mimebundle_(**kwargs)


def link_plots(
    *widgets: PlotomicsWidget,
    channels: Sequence[str] | str = ("select", "hover"),
    group: str | None = None,
) -> LinkedPlots:
    """Link plots so a selection or hover in one shows in the others.

    A lasso or click selection in one plot then selects the same marks in the
    others: the selected marks keep their colours and the rest fade. The mark
    under the pointer in one plot is outlined in the others. With ``"view"``
    in ``channels``, a pan or zoom in one :class:`~plotomics.Embedding` moves
    the other embeddings of the group, for two embeddings of the same
    coordinates. ``widget.selected`` of each plot follows its selection, also
    one it takes from the group.

    Plots match their marks by key. A plot names each mark by its
    ``link_key`` column, else by its ``label`` column, else by its row
    number. A heatmap names its rows by their labels, and a network its
    nodes by their ``id``. A click on a node of a network selects it, and
    the node of a key selected in another plot keeps its colour while the
    rest of the graph fades. Give ``link_key`` to each plot when the plots
    name their marks in different ways, such as cell barcodes in an
    embedding and a spatial map whose rows are in another order.

    The plots link in the browser, and also through the kernel, so plots
    shown in separate cells or outputs link too.

    Parameters
    ----------
    *widgets:
        :class:`~plotomics.Embedding`, :class:`~plotomics.Spatial`,
        :class:`~plotomics.Volcano`, :class:`~plotomics.Heatmap` and
        :class:`~plotomics.Network` widgets.
    channels:
        What the plots share: ``"select"`` (the selection), ``"hover"`` (the
        mark under the pointer) and ``"view"`` (pan and zoom).
    group:
        Name of the link group. ``None`` (the default) makes a new name.

    Returns
    -------
    LinkedPlots
        The plots, linked. Displayed, it shows them one under the other.

    Examples
    --------
    >>> import numpy as np, pandas as pd
    >>> from plotomics import Embedding, Spatial, link_plots
    >>> cells = pd.DataFrame({
    ...     "x": np.r_[np.random.randn(50), np.random.randn(50) + 4],
    ...     "y": np.random.randn(100),
    ...     "label": [f"cell{i}" for i in range(100)],
    ... })
    >>> spots = pd.DataFrame({
    ...     "x": np.random.uniform(0, 300, 100),
    ...     "y": np.random.uniform(0, 300, 100),
    ...     "label": [f"cell{i}" for i in reversed(range(100))],
    ... })
    >>> linked = link_plots(Embedding(cells), Spatial(spots))
    >>> linked  # doctest: +SKIP
    """
    from .embedding import Embedding
    from .heatmap import Heatmap
    from .network import Network
    from .spatial import Spatial
    from .volcano import Volcano

    if len(widgets) == 1 and isinstance(widgets[0], (list, tuple)):
        widgets = tuple(widgets[0])
    if not widgets:
        raise ValueError("`link_plots()` has to be given one or more widgets.")
    for i, w in enumerate(widgets, start=1):
        if not isinstance(w, (Embedding, Spatial, Volcano, Heatmap, Network)):
            raise TypeError(
                "`link_plots()` takes Embedding, Spatial, Volcano, Heatmap and "
                f"Network widgets; argument {i} is a {type(w).__name__}."
            )
    chosen = _link_channels(channels)
    if group is None:
        group = f"plotomics-py{next(_groups)}-{uuid.uuid4().hex[:8]}"
    else:
        group = _link_group(group, "group")
    return LinkedPlots(widgets, group, chosen)
