/** Every folder path in use, parents included, for suggestions. */
export function folderPaths(gists: { parsed: { folders: string[] } }[]): string[] {
  const paths = gists.flatMap((g) =>
    g.parsed.folders.map((_, i) => g.parsed.folders.slice(0, i + 1).join('/')),
  );
  return [...new Set(paths)].sort((a, b) => a.localeCompare(b));
}
