import { useEffect, useRef } from "react";
import {
  createEmbedding,
  type EmbeddingOptions,
} from "plotomics/embedding";
import type { PlotomicsData } from "plotomics/core";

type Instance = ReturnType<typeof createEmbedding>;

export interface EmbeddingProps {
  data: PlotomicsData;
  options?: Partial<EmbeddingOptions>;
  onSelect?: (indices: number[]) => void;
  /** CSS height. Defaults to "100%" so it fills a sized flex parent. */
  height?: number | string;
}

/**
 * React wrapper around the headless `plotomics` embedding factory.
 *
 * The factory owns the GPU canvas (regl-scatterplot) and the SVG legend
 * overlay. React manages the container and passes prop changes to the
 * factory's `setData` and `setOptions`, so the canvas is created once and
 * kept. The wrapper does not use Shiny, so it works in any React app.
 */
export default function Embedding({
  data,
  options,
  onSelect,
  height = "100%",
}: EmbeddingProps) {
  const elRef = useRef<HTMLDivElement>(null);
  const instRef = useRef<Instance | null>(null);

  // Read onSelect through a ref so a changing callback identity does not tear
  // down and recreate the GPU instance.
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Create the GPU instance once, on mount. data and options are left out of
  // the dependency array: the effects below pass their changes to the
  // instance, which stays alive.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on mount only
  useEffect(() => {
    if (!elRef.current) return;
    instRef.current = createEmbedding(elRef.current, {
      data,
      options: { ...options, onSelect: (idx) => onSelectRef.current?.(idx) },
    });
    return () => {
      instRef.current?.destroy();
      instRef.current = null;
    };
  }, []);

  useEffect(() => {
    instRef.current?.setData(data);
  }, [data]);

  useEffect(() => {
    if (options) instRef.current?.setOptions(options);
  }, [options]);

  return <div ref={elRef} style={{ width: "100%", height }} />;
}
