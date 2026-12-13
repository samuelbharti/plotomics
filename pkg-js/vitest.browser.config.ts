import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";

// Tests that need a real DOM, a canvas and WebGL, igv.js among them, run
// in headless Chromium. The Node run in vitest.config.ts skips them.
//
// Run with `pnpm test:browser`. The first run needs the browser:
//   pnpm exec playwright install chromium
export default defineConfig({
  test: {
    root: ".",
    include: ["test/browser/**/*.test.ts"],
    // Each test waits up to 30 s for a component to come up. The default
    // limit for a browser test is 15 s, which would cut that wait short.
    testTimeout: 60_000,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
      // A desktop-sized page. The default is 414 px wide, and regl-scatterplot
      // draws through one shared canvas sized to the window, so a plot wider
      // than the page is clipped at the page edge.
      viewport: { width: 1280, height: 1024 },
    },
  },
});
