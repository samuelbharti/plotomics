import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

/** docs/data, the data files of the demos. */
const docsData = fileURLToPath(new URL("../docs/data/", import.meta.url));
const TYPES: Record<string, string> = {
  ".json": "application/json",
  ".jpg": "image/jpeg",
};

/**
 * Serve docs/data at /data/, where the demos of the dev page look for it, as
 * they do on the landing page. Only the files in that folder are served,
 * and not its README.
 */
function demoData(): Plugin {
  return {
    name: "plotomics-demo-data",
    configureServer(server) {
      server.middlewares.use("/data", async (req, res, next) => {
        const name = path.basename(
          decodeURIComponent((req.url ?? "").split("?")[0] ?? ""),
        );
        if (!name || name.endsWith(".md")) return next();
        try {
          const body = await readFile(path.join(docsData, name));
          res.setHeader(
            "content-type",
            TYPES[path.extname(name)] ?? "application/octet-stream",
          );
          res.end(body);
        } catch {
          next();
        }
      });
    },
  };
}

// Dev harness only: `pnpm dev` opens a page that renders each component
// against the demo data, for visual checks.
export default defineConfig({
  root: "dev",
  server: { open: true, port: 5180 },
  plugins: [demoData()],
});
