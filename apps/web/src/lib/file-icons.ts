/** Which icon a file gets: by its exact name, else its longest known extension. */
import icons from 'virtual:file-icons';

/** Own keys only: a file may well be called "constructor". */
const lookup = (table: Record<string, string>, key: string) =>
  Object.hasOwn(table, key) ? table[key] : undefined;

export function fileIconName(filename: string, theme: 'dark' | 'light'): string {
  const name = filename.toLowerCase();
  const light = theme === 'light';
  const byName =
    (light ? lookup(icons.lightFileNames, name) : undefined) ?? lookup(icons.fileNames, name);
  if (byName !== undefined) return byName;
  // Longest first: "a.spec.ts" is a test file before it is a TypeScript file.
  for (let dot = name.indexOf('.'); dot !== -1; dot = name.indexOf('.', dot + 1)) {
    const extension = name.slice(dot + 1);
    const icon =
      (light ? lookup(icons.lightFileExtensions, extension) : undefined) ??
      lookup(icons.fileExtensions, extension);
    if (icon !== undefined) return icon;
  }
  return icons.fallback;
}

export function fileIconUrl(filename: string, theme: 'dark' | 'light'): string {
  return `${icons.base}${fileIconName(filename, theme)}.svg`;
}
