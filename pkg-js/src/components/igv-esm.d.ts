// The `main` field of the `igv` package is a UMD bundle without a `default`
// export, so the runtime value comes from its ESM build
// (`igv/dist/igv.esm.js`). That subpath ships no `.d.ts`, so this maps it to
// the typed default export of the package (the two are the same `IGV` object).
declare module "igv/dist/igv.esm.js" {
  import igv from "igv";
  export default igv;
}
