import { makeAnywidget } from "../../lib/anywidget.js";
import { anywidgetStack } from "../../lib/stack-host.js";
import { createClustermap } from "../../components/clustermap.js";
import { createHeatmap } from "../../components/heatmap.js";
import { createHic } from "../../components/hic.js";
import { createLollipop } from "../../components/lollipop.js";
import { createTrack } from "../../components/track.js";

// The plots a Python stack can hold: those that line up on a shared axis.
export default makeAnywidget(
  anywidgetStack({
    clustermap: createClustermap,
    heatmap: createHeatmap,
    hic: createHic,
    lollipop: createLollipop,
    track: createTrack,
  }),
);
