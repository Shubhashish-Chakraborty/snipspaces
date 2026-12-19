export const isMarkdownFile = (filename: string): boolean =>
  /\.(md|markdown|mdown|mkdn)$/i.test(filename);
