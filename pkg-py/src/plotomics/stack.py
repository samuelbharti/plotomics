"""Stacked plots: plots lined up on a shared axis, as one widget."""

from __future__ import annotations

import math
import numbers
from collections.abc import Sequence
from typing import Any, Literal

import numpy as np

from ._base import STATIC, PlotomicsWidget, _check_choice, _titles
from .clustermap import Clustermap
from .heatmap import Heatmap
from .hic import HiC
from .lollipop import Lollipop
from .track import Track

_DIRECTIONS = ("vertical", "horizontal")
_LEGEND_POSITIONS = ("right", "top", "bottom", "none")


class Stack(PlotomicsWidget):
    """Plots lined up on a shared axis, as one widget.

    Make one with `stack_plots`, which documents what a stack does. The
    stack holds a copy of each plot as it is when the stack is made: a
    change to a plot after that does not reach the stack.

    Parameters
    ----------
    plots:
        The plots: `Track`, `Heatmap`, `Clustermap`, `HiC` and `Lollipop`
        widgets, or stacks.
    direction, sizes, gap, legend_position, theme, height:
        As for `stack_plots`.
    title, subtitle, caption:
        Optional text around the whole stack, each a single string.
    """

    _esm = STATIC / "stack.js"

    def __init__(
        self,
        plots: Sequence[PlotomicsWidget],
        *,
        direction: Literal["vertical", "horizontal"] = "vertical",
        sizes: Sequence[float] | None = None,
        gap: float = 8,
        legend_position: Literal["right", "top", "bottom", "none"] = "right",
        theme: dict | None = None,
        height: int | None = None,
        title: str | None = None,
        subtitle: str | None = None,
        caption: str | None = None,
        **kwargs: Any,
    ) -> None:
        _check_choice(direction, "direction", _DIRECTIONS)
        _check_choice(legend_position, "legend_position", _LEGEND_POSITIONS)
        plots = list(plots)
        if not plots:
            raise ValueError("`stack_plots()` has to be given one or more plots.")
        children = [_child(w, i + 1) for i, w in enumerate(plots)]
        gap = _gap(gap)
        heights = [int(w._height) for w in plots]
        if sizes is not None:
            sizes = _sizes(sizes, len(plots))
        elif direction == "vertical":
            sizes = [float(h) for h in heights]
        if height is None:
            if direction == "vertical":
                height = int(round(sum(heights) + gap * (len(plots) - 1)))
            else:
                height = max(heights)

        options: dict[str, Any] = {
            "direction": direction,
            "gap": gap,
            "legendPosition": legend_position,
        }
        if sizes is not None:
            options["sizes"] = sizes
        if theme is not None:
            options["theme"] = theme
        super().__init__(
            data={"columns": {}, "meta": {"plots": children}},
            options=_titles(options, title, subtitle, caption),
            _height=height,
            **kwargs,
        )


def stack_plots(
    *plots: PlotomicsWidget | Sequence[PlotomicsWidget],
    direction: Literal["vertical", "horizontal"] = "vertical",
    sizes: Sequence[float] | None = None,
    gap: float = 8,
    legend_position: Literal["right", "top", "bottom", "none"] = "right",
    theme: dict | None = None,
    height: int | None = None,
    title: str | None = None,
    subtitle: str | None = None,
    caption: str | None = None,
) -> Stack:
    """Stack plots on a shared axis, as one widget.

    The plots go one under the other, or side by side, lined up on the axis
    they share. In a vertical stack (the default) the plots share the x
    axis, so a `Track` over a heatmap puts one bar over each column. In a
    horizontal stack they share the y axis, so a vertical track beside a
    heatmap puts one bar beside each row.

    A zoom or a pan in a heatmap, a Hi-C map or a track moves the other
    plots of the stack, and a double-click in any of them shows all the
    data again. A track over a `Clustermap` follows its leaf order after
    clustering. A lollipop plot does not zoom, so a stack with one keeps
    its whole protein in view. The legends of tracks coloured by group show
    once, for the whole stack, and ``export("png")`` or ``export("svg")``
    gives one image of every plot.

    A stack goes in a stack. A track over the columns of a heatmap and a
    second one beside its rows make a vertical stack of the top track and a
    horizontal stack of the heatmap and the side track; see the examples.

    The stack is one widget, so it shows in Jupyter, JupyterLab, VS Code,
    Colab and marimo as a plot does. It holds a copy of each plot as it is
    when the stack is made, and the plots in it do not report a selection
    to Python.

    Parameters
    ----------
    *plots:
        `Track`, `Heatmap`, `Clustermap`, `HiC` and `Lollipop` widgets, or
        stacks made by `stack_plots`: the top one first in a vertical stack,
        the left one first in a horizontal one. A single list of plots works
        too.
    direction:
        ``"vertical"`` (the default) or ``"horizontal"``.
    sizes:
        Optional share of the stack each plot takes along ``direction``, as
        positive weights, one per plot: ``[1, 3]`` gives the second plot
        three times the room of the first. Titles and the padding at the two
        ends do not count in the shares. ``None`` (the default) gives each
        plot of a vertical stack a share by its own height, and the plots of
        a horizontal stack the same share.
    gap:
        Space between two plots in px, a number of 0 or more. 8 by default.
    legend_position:
        Where the legend of the stack goes: ``"right"`` (the default),
        ``"top"``, ``"bottom"`` or ``"none"``.
    theme:
        Optional dict of theme overrides for the stack: its background, the
        text of its legend and its titles. Its ``padding`` is the space in px
        around the stack; the stack sets the padding of each plot to line
        them up.
    height:
        Height of the widget in CSS px. ``None`` adds up the heights of the
        plots and the gaps in a vertical stack, and takes the tallest plot
        in a horizontal one.
    title, subtitle, caption:
        Optional text around the whole stack, each a single string, as for
        every plot. ``None``, the default, draws none.

    Returns
    -------
    Stack
        The stack, a widget.

    Examples
    --------
    >>> import numpy as np
    >>> from plotomics import Heatmap, Track, stack_plots
    >>> m = np.random.default_rng(1).normal(size=(20, 12))
    >>> s = stack_plots(Track(np.abs(m).sum(axis=0), y_label="total"),
    ...                 Heatmap(m), sizes=[1, 3])

    A second track beside the rows, as a stack in a stack:

    >>> s = stack_plots(
    ...     Track(np.abs(m).sum(axis=0)),
    ...     stack_plots(Heatmap(m), Track(m.mean(axis=1), orientation="vertical"),
    ...                 direction="horizontal", sizes=[4, 1]),
    ...     sizes=[1, 3],
    ... )
    """
    if len(plots) == 1 and isinstance(plots[0], (list, tuple)):
        plots = tuple(plots[0])
    return Stack(
        plots,  # type: ignore[arg-type]
        direction=direction,
        sizes=sizes,
        gap=gap,
        legend_position=legend_position,
        theme=theme,
        height=height,
        title=title,
        subtitle=subtitle,
        caption=caption,
    )


# The plots a stack holds, by the name of their component.
_KINDS: tuple[tuple[type, str], ...] = (
    (Track, "track"),
    (Heatmap, "heatmap"),
    (Clustermap, "clustermap"),
    (HiC, "hic"),
    (Lollipop, "lollipop"),
    (Stack, "stack"),
)


def _child(widget: Any, i: int) -> dict[str, Any]:
    """Plot ``i`` of a stack as the browser draws it, or a clear error."""
    for kind, name in _KINDS:
        if isinstance(widget, kind):
            child: dict[str, Any] = {
                "name": name,
                "data": widget.data,
                "options": widget.options,
            }
            if name != "stack":
                child["buffer"] = widget.buffer
                child["schema"] = widget.schema
            return child
    raise ValueError(
        "`stack_plots()` takes Track, Heatmap, Clustermap, HiC and Lollipop "
        f"widgets and stacks; plot {i} is a {type(widget).__name__}."
    )


def _gap(value: Any) -> float:
    """The gap between two plots: a number of 0 or more, or a clear error."""
    if isinstance(value, np.ndarray) and value.ndim == 0:
        value = value.item()
    ok = isinstance(value, numbers.Real) and not isinstance(value, (bool, np.bool_))
    if not ok or not math.isfinite(float(value)) or float(value) < 0:
        raise ValueError("`gap` has to be a single number of 0 or more.")
    return float(value)


def _sizes(value: Any, n: int) -> list[float]:
    """One positive weight per plot, or a clear error."""
    message = f"`sizes` has to be {n} positive numbers, one per plot."
    if isinstance(value, (str, bytes)):
        raise ValueError(message)
    try:
        out = [float(v) for v in value]
    except (TypeError, ValueError):
        raise ValueError(message) from None
    if len(out) != n or not all(math.isfinite(v) and v > 0 for v in out):
        raise ValueError(message)
    return out
