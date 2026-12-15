import { useMemo, useState } from "react";
import { useShinyInput, useShinyOutput } from "@posit/shiny-react";
import { darkTheme, type PlotomicsData } from "plotomics/core";
import Embedding from "./Embedding";

/**
 * The columns the R server sends with `render_json()` as `embedding_data`.
 * shiny-react writes an R data frame or named list column by column, the
 * shape `PlotomicsData.columns` takes, so the app only wraps it in
 * `{ columns }`.
 */
type Cols = {
  x: number[];
  y: number[];
  // Categorical (labels) or continuous (values). A plotomics `Column` holds
  // one kind, never a mixed `(string | number)[]`.
  color?: string[] | number[];
  label?: string[];
};

export default function EmbeddingApp() {
  // The data, from a Shiny output.
  const [cols] = useShinyOutput<Cols | undefined>("embedding_data", undefined);
  // The lasso selection, to a Shiny input (0-based indices, debounced).
  const [, setSelected] = useShinyInput<number[]>("embedding_selected", []);
  // The count of selected points, which the server sends back.
  const [nSelected] = useShinyOutput<number>("n_selected", 0);
  // Whether a drag pans the view or draws a lasso.
  const [lasso, setLasso] = useState(false);

  const data: PlotomicsData = useMemo(
    () => (cols ? { columns: cols } : { columns: { x: [], y: [] } }),
    [cols],
  );

  // Memoized, so the options effect of <Embedding> runs only when the drag
  // mode changes. A new object on each render would call setOptions on every
  // render (for example after each selection count) and reset the zoom.
  const options = useMemo(
    () => ({
      colorMode: "categorical" as const,
      pointSize: 4,
      opacity: 0.9,
      theme: darkTheme,
      mouseMode: lasso ? ("lasso" as const) : ("panZoom" as const),
    }),
    [lasso],
  );

  return (
    <div className="app">
      <header className="app-head">
        <div className="titles">
          <h1>plotomics embedding · shiny-react</h1>
          <p className="hint">
            A UMAP/t-SNE viewer from <code>plotomics</code>, driven
            through Shiny hooks. Selection is sent to the R server.
          </p>
        </div>
        <div className="toolbar">
          <button
            type="button"
            className={`tool ${lasso ? "on" : ""}`}
            onClick={() => setLasso((v) => !v)}
            title="Toggle between panning and lasso selection"
          >
            {lasso ? "Lasso on: drag to select" : "Lasso off: drag to pan"}
          </button>
          <span className="status">
            <b>{nSelected}</b> selected
          </span>
        </div>
      </header>
      <div className="viz">
        <Embedding data={data} options={options} onSelect={setSelected} />
      </div>
    </div>
  );
}
