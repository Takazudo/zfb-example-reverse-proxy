// TypeScript 6+ reports TS2882 for side-effect CSS imports unless a module
// declaration exists. zfb pages import authored stylesheets this way.
declare module "*.css";
