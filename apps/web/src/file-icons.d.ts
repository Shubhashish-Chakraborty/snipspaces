/** Provided by file-icons.plugin.ts. */
declare module 'virtual:file-icons' {
  type Table = Record<string, string>;
  const icons: {
    base: string;
    fallback: string;
    fileNames: Table;
    fileExtensions: Table;
    lightFileNames: Table;
    lightFileExtensions: Table;
  };
  export default icons;
}
