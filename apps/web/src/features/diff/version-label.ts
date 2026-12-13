/** Short name of a compared version: a revision's first seven characters, "current", or nothing. */
export const versionLabel = (ref: string | null): string =>
  ref === null ? 'nothing' : ref === 'current' ? 'current' : ref.slice(0, 7);
