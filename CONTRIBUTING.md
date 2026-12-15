# Contributing: adding a component

This is the recipe for a new component. The volcano plot is the reference
implementation, so follow its structure. With this pattern, adding a component
almost never edits a shared file, so several components can be built at the
same time without merge conflicts.

## Architecture in one paragraph

Every component is a headless, imperative factory in
`pkg-js/src/components/<name>.ts` that knows nothing about R or
Python. It implements the `PlotomicsFactory` / `PlotomicsInstance` interface
from `plotomics/core`. Two small generated adapters expose it: an anywidget ESM
entry (Python) and a UMD/IIFE entry (R/htmlwidgets). The build output is synced
into the `pkg-r/` and `pkg-py/` packages, which are thin wrappers.

```
JS factory (createX)  ──► entries/anywidget/x.ts ──► dist/anywidget/x.js ──► pkg-py/src/plotomics/static/x.js
                      └─► entries/umd/x.ts       ──► dist/umd/x.js       ──► pkg-r/inst/htmlwidgets/lib/plotomics/x.js
```

## Performance rules

These components target large datasets. The data layer renders on the GPU or a
canvas, never with one SVG or DOM element per datum:

- Points/large scatter → `regl-scatterplot` or a `regl`/WebGL layer.
- Matrices/heatmaps → WebGL or `canvas` with tiling; never one `<rect>` per cell.
- Networks → `sigma` v3 + `graphology` (WebGL).
- Genome tracks → `igv.js` (it streams and tiles internally).
- SVG is only for axes, legends, labels and guides (the overlay, which has few
  elements).
- Prefer typed arrays end to end; read numeric data from `data.columns` as
  `ArrayLike<number>` (may be a `TypedArray` or plain array, so support both).

## Step-by-step

1. **Factory**: `pkg-js/src/components/<name>.ts`
   - Export `create<Name>: PlotomicsFactory<<Name>Options>` and a
     `default<Name>Options`.
   - Extract pure logic (scales, classification, layout math) into exported
     functions so they can be unit-tested without a GPU.
   - Implement `setData`, `setOptions`, `resize`, `destroy`, and where feasible
     `exportSVG` / `exportPNG` (publication output).

2. **Entries** (one line each)
   - `src/entries/anywidget/<name>.ts`: `export default makeAnywidget(create<Name>);`
   - `src/entries/umd/<name>.ts`: `registerComponent("<name>", create<Name>);`

3. **Programmatic export**: append to `src/lib/index.ts` (sorted).

4. **Unit test**: `pkg-js/test/<name>.test.ts` for the pure helpers.

5. **Dev demo**: add a `demos.<name>` entry in `pkg-js/dev/main.ts`
   that draws real data from `docs/data`, with a title and a subtitle, and
   a `"<name> scale test"` entry at scale (≥100k where meaningful), sampled
   from that data with jitter, so both can be checked by eye via
   `pnpm --filter plotomics dev`.

6. **R wrapper**
   - `pkg-r/R/<name>.R`: exported `<name>()` constructor calling
     `plotomics_widget("<name>", columns, options=..., ...)`, plus
     `<name>Output()` / `render<Name>()` Shiny bindings. Use roxygen comments.
   - `pkg-r/inst/htmlwidgets/<name>.js`:
     `HTMLWidgets.widget(window.plotomics.htmlwidget("<name>"));`
   - `pkg-r/inst/htmlwidgets/<name>.yaml`: dependency on
     `htmlwidgets/lib/plotomics/<name>.js`, with `all_files: false`. Without
     it, a saved widget or a pkgdown page copies all bundles of the folder.
   - `pkg-r/tests/testthat/test-<name>.R`.

7. **Python wrapper**
   - `pkg-py/src/plotomics/<name>.py`: a `class <Name>(PlotomicsWidget)` with
     `_esm = STATIC / "<name>.js"`; pack numeric columns via `pack_columns`,
     put string columns in `data["columns"]`, scalars in `data["meta"]`.
   - Append the class to `pkg-py/src/plotomics/__init__.py` (`__all__`, sorted).
   - `pkg-py/tests/test_<name>.py`.

8. **Option parity**: keep option keys camelCase and identical across JS
   options, the R `options` list, and the Python `options` dict. Every option
   in `default<Name>Options` has to be reachable from both wrappers. The
   exception is a JS callback such as `onSelect`, which each host supplies
   itself (see "Option parity" in [docs/architecture.md](docs/architecture.md)).

9. **Docs**: add the component to each of these files.
   - `README.md` component table.
   - `docs/index.html`: a gallery card, and the `<meta name="description">`
     list. `docs/landing/gallery.ts` draws the image of the card, through
     `node scripts/landing-thumbnails.mjs`.
   - `pkg-r/_pkgdown.yml` `reference:` index. pkgdown stops with an error on a
     topic that is documented but not indexed, helpers such as
     `violin_density()` included.
   - `CHANGELOG.md` under `## [Unreleased]`.
   - `pkg-js/README.md` engine table, only if it needs a peer
     engine. If it does not, add its subpath to the "nothing extra" row.
   - `docs/architecture.md` rendering-strategy table.

## Verify locally before opening a PR

```bash
pnpm install
pnpm dist            # build all JS + sync bundles into pkg-r/ and pkg-py/
pnpm -r test         # JS unit tests
pnpm -r typecheck

# igv.js loads only in a browser. These tests mount it, and the other
# components, in headless Chromium. The install line is needed once per
# machine.
pnpm --filter plotomics exec playwright install --only-shell chromium
pnpm test:browser

Rscript -e 'roxygen2::roxygenise("pkg-r")'   # regenerate NAMESPACE + man/
Rscript -e 'devtools::test("pkg-r")'
Rscript -e 'devtools::check("pkg-r", args = c("--no-manual", "--as-cran"))'

# Catches an unindexed topic in _pkgdown.yml, which CI will not (the docs
# workflow is manual-dispatch only). Needs pandoc on PATH.
Rscript -e 'pkgdown::build_site("pkg-r", install = FALSE, new_process = FALSE)'

cd pkg-py && pip install -e ".[dev]" && pytest && cd ..
```

## Versions

Between releases, `main` carries a development version, so a build from
`main` never claims to be the release before it. Right after a release, each
package moves to the development version of the next patch:

| File | Released | Development |
|---|---|---|
| `pkg-r/DESCRIPTION` | `0.3.0` | `0.3.0.9000` |
| `pkg-py/pyproject.toml` and `pkg-py/src/plotomics/__init__.py` | `0.3.0` | `0.3.1.dev0` |
| `package.json` and `pkg-js/package.json` | `0.3.0` | `0.3.1-dev.0` |

`pkg-r/NEWS.md` starts with `# plotomics (development version)` and
`CHANGELOG.md` with `## [Unreleased]`, and new entries go under those headings.
To release, set the real version in all five files, rename both headings to
that version, set the date in `CHANGELOG.md` and `CITATION.cff`, and tag after
CRAN accepts the R package. `CITATION.cff` keeps the released version between
releases.

## The only shared files (append, don't rewrite, and keep sorted)

- `pkg-js/src/lib/index.ts`
- `pkg-py/src/plotomics/__init__.py`
- `pkg-js/dev/main.ts`
- `pkg-r/_pkgdown.yml`

The last one is easy to miss because nothing local fails without it: the docs
site is built by a manually-triggered workflow, so an unindexed topic goes
unnoticed until someone publishes. Run the pkgdown build yourself if you are
adding an exported function.

Everything else your component adds is brand-new files. If you find yourself
editing `plotomics/core`, prefer adding a new util over changing an existing
signature.
