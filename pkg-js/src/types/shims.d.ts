// regl-scatterplot ships its own types in recent versions, but this declares a
// permissive module, so the build works across versions and the strict project
// tsconfig never fails on it. The factory code uses a narrow, documented slice
// of the API.
declare module "regl-scatterplot";
