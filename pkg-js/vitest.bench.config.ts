import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

// The drawing benchmark: `pnpm bench`. It runs headless Chromium on the
// GPU of the machine; without these flags Chromium can draw WebGL in
// software (SwiftShader), which would time the CPU and not the GPU. The
// renderer WebGL names goes into bench/results.json with the numbers.
// The flags are for Windows (Direct3D 11); on Linux or macOS put
// --use-angle=vulkan, gl or metal in its place.
export default defineConfig({
  test: {
    root: ".",
    include: ["bench/**/*.bench.ts"],
    globalSetup: ["bench/setup.ts"],
    testTimeout: 600_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    browser: {
      enabled: true,
      headless: true,
      provider: playwright({
        launchOptions: {
          args: [
            "--enable-gpu",
            "--ignore-gpu-blocklist",
            "--use-angle=d3d11",
            "--force_high_performance_gpu",
          ],
        },
      }),
      instances: [{ browser: "chromium" }],
      viewport: { width: 1280, height: 1024 },
    },
  },
});
