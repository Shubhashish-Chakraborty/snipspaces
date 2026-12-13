/** Typed errors raised by the sync engine. Each carries user-facing, actionable text. */

export class ConflictError extends Error {
  override name = 'ConflictError';
  readonly gistId: string;
  readonly remoteUpdatedAt: string;
  /** Drafted files that also changed on GitHub. */
  readonly filenames: string[];
  constructor(gistId: string, remoteUpdatedAt: string, filenames: string[]) {
    super('This gist changed on GitHub since you started editing.');
    this.gistId = gistId;
    this.remoteUpdatedAt = remoteUpdatedAt;
    this.filenames = filenames;
  }
}

export class GistDeletedError extends Error {
  override name = 'GistDeletedError';
  readonly gistId: string;
  constructor(gistId: string) {
    super('This gist was deleted on GitHub. You can keep your changes as a local draft.');
    this.gistId = gistId;
  }
}

export class EmptyFileError extends Error {
  override name = 'EmptyFileError';
  readonly filenames: string[];
  constructor(filenames: string[]) {
    super(
      `GitHub does not accept empty files: ${filenames.join(', ')}. Add some content, or delete the file.`,
    );
    this.filenames = filenames;
  }
}

export class ValidationError extends Error {
  override name = 'ValidationError';
}

export class FileTooLargeError extends Error {
  override name = 'FileTooLargeError';
  constructor() {
    super(
      'This file is larger than 10 MB. GitHub only serves it through git clone; open it on GitHub.',
    );
  }
}
