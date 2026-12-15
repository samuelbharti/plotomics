<!-- Thanks for contributing to plotomics! Keep the sections that apply; delete the rest. -->

## Summary

<!-- The change and the reason for it. Link related issues, e.g. "Closes #123". -->

## Type of change

- [ ] New component
- [ ] Fix / improvement to an existing component
- [ ] Core (`plotomics/core`) change
- [ ] Tooling / CI / docs

## New component checklist

<!-- Mirrors CONTRIBUTING.md. Delete this section for non-component PRs. -->

- [ ] **Factory**: `pkg-js/src/components/<name>.ts` exports `create<Name>` + `default<Name>Options`, with pure logic (scales/layout/classification) extracted as testable functions
- [ ] **Entries**: `src/entries/anywidget/<name>.ts` and `src/entries/umd/<name>.ts` (one line each)
- [ ] **Programmatic export**: appended to `pkg-js/src/lib/index.ts` (kept sorted)
- [ ] **Unit test**: `pkg-js/test/<name>.test.ts` covers the pure helpers
- [ ] **Dev demo**: `demos.<name>` in `pkg-js/dev/main.ts` with real data from `docs/data`, plus a scale test (>=100k where meaningful)
- [ ] **R wrapper**: `pkg-r/R/<name>.R` (+ `<name>Output()` / `render<Name>()` Shiny bindings), `inst/htmlwidgets/<name>.js` + `<name>.yaml`, `tests/testthat/test-<name>.R`; NAMESPACE + man/ regenerated via roxygen
- [ ] **Python wrapper**: `pkg-py/src/plotomics/<name>.py`, class appended to `__init__.py` (`__all__`, sorted), `pkg-py/tests/test_<name>.py`
- [ ] **Option parity**: option keys are camelCase and identical across JS options, the R `options` list, and the Python `options` dict, and every key in `default<Name>Options` is reachable from both wrappers
- [ ] **Docs**: added to the `README.md` component table, a gallery card in `docs/index.html` and `docs/landing/gallery.ts`, the `pkg-r/_pkgdown.yml` reference index, `CHANGELOG.md` under `[Unreleased]`, the `docs/architecture.md` rendering table, and (only if it needs a peer engine) the `pkg-js/README.md` engine table

## Verification

- [ ] `pnpm dist` (build + sync bundles into `pkg-r/` and `pkg-py/`) passes
- [ ] `pnpm -r test` passes
- [ ] `pnpm test:browser` passes (mounts the components, igv among them, in headless Chromium)
- [ ] `pnpm -r typecheck` passes
- [ ] `pnpm lint` passes (or surfaces only pre-existing findings)
- [ ] R touched → `devtools::test("pkg-r")` and `devtools::check("pkg-r", args = c("--no-manual", "--as-cran"))` pass
- [ ] Exported an R function → `pkgdown::build_site("pkg-r", install = FALSE, new_process = FALSE)` builds (CI does not check this)
- [ ] Python touched → `pytest` passes

## Notes

<!-- Screenshots / GIFs for visual changes, perf numbers for large-data paths, and any breaking-change callouts. -->
