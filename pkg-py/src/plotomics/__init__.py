"""plotomics: high-performance bioinformatics visualization widgets.

Each component is an anywidget built on a shared JavaScript core, made to
render large biological datasets smoothly in Jupyter, JupyterLab, marimo,
Colab, VS Code, Shiny for Python and Streamlit.

Add new components here.
"""

from __future__ import annotations

from ._base import PlotomicsWidget, pack_columns
from .heatmap import Heatmap
from .network import Network
from .clustermap import Clustermap
from .dotplot import Dotplot
from .fishplot import Fishplot
from .genome import CopyNumber, CopyNumberHeatmap, Gistic, gistic_peaks
from .hic import HiC
from .igv import IGV
from .karyotype import Karyotype
from .km import Km
from .lollipop import Lollipop
from .manhattan import Manhattan, Rainfall, kataegis, manhattan_thin
from .oncoplot import Oncoplot
from .profile import Profile
from .spatial import Spatial
from .treemap import Treemap
from .upset import Upset, upset_intersections
from .violin import Violin, violin_density
from .volcano import Volcano
from .embedding import Embedding
from .link import LinkedPlots, link_plots
from .track import Track
from .stack import Stack, stack_plots

__all__ = [
    "PlotomicsWidget",
    "pack_columns",
    "Heatmap",
    "Network",
    "Clustermap",
    "Dotplot",
    "Fishplot",
    "CopyNumber",
    "CopyNumberHeatmap",
    "Gistic",
    "gistic_peaks",
    "HiC",
    "IGV",
    "Karyotype",
    "kataegis",
    "Km",
    "Lollipop",
    "Manhattan",
    "manhattan_thin",
    "Oncoplot",
    "Profile",
    "Rainfall",
    "Spatial",
    "Treemap",
    "Upset",
    "Violin",
    "upset_intersections",
    "violin_density",
    "Volcano",
    "Embedding",
    "LinkedPlots",
    "link_plots",
    "Track",
    "Stack",
    "stack_plots",
]

__version__ = "0.2.0"
