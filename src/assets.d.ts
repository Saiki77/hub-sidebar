// Pictures bundled by esbuild's dataurl loader: the import is a data: URL.
declare module "*.webp" {
  const src: string;
  export default src;
}
