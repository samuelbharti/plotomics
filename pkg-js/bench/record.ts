/** Writes the result of a case where the run gathers them, bench/.out. */
import { commands } from "vitest/browser";
import { type CaseResult, renderer } from "./harness.js";

/** The browser and its full version, such as "Chromium 159.0.8154.6". */
export async function browser(): Promise<string> {
  const ua = (
    navigator as {
      userAgentData?: {
        getHighEntropyValues(h: string[]): Promise<{
          fullVersionList?: { brand: string; version: string }[];
        }>;
      };
    }
  ).userAgentData;
  const list = ua
    ? (await ua.getHighEntropyValues(["fullVersionList"])).fullVersionList
    : undefined;
  const b = list?.find((x) => /Chrom/.test(x.brand));
  return b ? `${b.brand} ${b.version}` : navigator.userAgent;
}

/**
 * Keep the result of a case for the summary the run writes at its end;
 * `order` is its place in the table.
 */
export async function record(key: string, order: number, result: CaseResult) {
  const info = renderer();
  await commands.writeFile(
    `bench/.out/${key}.json`,
    JSON.stringify({
      key,
      order,
      ...result,
      renderer: info.renderer,
      browser: await browser(),
      userAgent: navigator.userAgent,
    }),
  );
}
