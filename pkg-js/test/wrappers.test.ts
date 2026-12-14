import { readFileSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Every component ships in all three languages: the build bundles it for
// htmlwidgets and for anywidget, the R package has its binding and its
// bundle, and a Python class loads its bundle.

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

/** The names of the files in `dir` that end in `ext`, without it, sorted. */
function names(dir: string, ext: string): string[] {
  return readdirSync(resolve(repo, dir))
    .filter((f) => f.endsWith(ext))
    .map((f) => f.slice(0, -ext.length))
    .sort();
}

const umd = names("pkg-js/src/entries/umd", ".ts");

describe("the components of each language", () => {
  it("are built for both wrappers", () => {
    // Seventeen components, and the stack that lines them up.
    expect(umd.length).toBe(18);
    expect(names("pkg-js/src/entries/anywidget", ".ts")).toEqual(umd);
  });

  it("each have an htmlwidgets binding and a bundle in the R package", () => {
    expect(names("pkg-r/inst/htmlwidgets", ".yaml")).toEqual(umd);
    expect(names("pkg-r/inst/htmlwidgets", ".js")).toEqual(umd);
    expect(names("pkg-r/inst/htmlwidgets/lib/plotomics", ".js")).toEqual(umd);
  });

  it("each have a Python class that loads its bundle", () => {
    const dir = resolve(repo, "pkg-py/src/plotomics");
    const loaded = readdirSync(dir)
      .filter((f) => f.endsWith(".py"))
      .flatMap((f) =>
        [
          ...readFileSync(resolve(dir, f), "utf8").matchAll(
            /STATIC \/ "(\w+)\.js"/g,
          ),
        ].map((m) => m[1] as string),
      )
      .sort();
    expect(loaded).toEqual(umd);
    expect(names("pkg-py/src/plotomics/static", ".js")).toEqual(umd);
  });
});
