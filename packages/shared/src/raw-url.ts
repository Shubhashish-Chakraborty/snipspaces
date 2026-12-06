/**
 * Strict validation of gist raw URLs, used by the /api/raw endpoint (SSRF guard) and by the
 * client to derive content cache keys.
 *
 * Verified shape (docs/API_NOTES.md):
 *   https://gist.githubusercontent.com/{owner}/{gistId}/raw/{blobSha}/{filename}
 * The sha is the git blob sha of the file content, so URLs with a sha are immutable.
 * The sha-less form /{owner}/{gistId}/raw/{filename} is accepted but never cached.
 */

export const RAW_HOST = 'gist.githubusercontent.com';

export interface ParsedRawUrl {
  owner: string;
  gistId: string;
  /** Git blob sha of the content; null for the sha-less (mutable) form. */
  sha: string | null;
  /** Decoded filename. */
  filename: string;
  /** Canonical URL rebuilt from the validated parts (what the server actually fetches). */
  canonical: string;
}

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const GIST_ID = /^[a-f0-9]{1,64}$/;
const BLOB_SHA = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const MAX_URL_LENGTH = 2048;
// eslint-disable-next-line no-control-regex -- rejecting control characters is the point
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function decodeFilename(segment: string): string | null {
  if (segment.length === 0) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return null;
  }
  if (decoded === '.' || decoded === '..') return null;
  if (decoded.includes('/') || decoded.includes('\\')) return null;
  if (CONTROL_CHARS.test(decoded)) return null;
  return decoded;
}

/** Returns the parsed URL, or null when the input is not a well-formed gist raw URL. */
export function parseRawUrl(input: string): ParsedRawUrl | null {
  if (typeof input !== 'string' || input.length === 0 || input.length > MAX_URL_LENGTH) return null;
  // Work on the raw string first: URL parsing normalizes away things we want to reject.
  if (!input.startsWith(`https://${RAW_HOST}/`)) return null;
  if (/[?#\\]/.test(input) || /\s/.test(input)) return null;

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== RAW_HOST) return null;
  if (url.port !== '' || url.username !== '' || url.password !== '') return null;
  // URL normalizes dot segments; if the path changed, the input contained traversal.
  if (url.pathname !== input.slice(`https://${RAW_HOST}`.length)) return null;

  const segments = url.pathname.slice(1).split('/');
  let owner: string | undefined;
  let gistId: string | undefined;
  let sha: string | null = null;
  let fileSegment: string | undefined;

  if (segments.length === 5 && segments[2] === 'raw') {
    [owner, gistId, , sha = null, fileSegment] = segments;
    if (sha === null || !BLOB_SHA.test(sha)) return null;
  } else if (segments.length === 4 && segments[2] === 'raw') {
    [owner, gistId, , fileSegment] = segments;
  } else {
    return null;
  }

  if (owner === undefined || !OWNER.test(owner)) return null;
  if (gistId === undefined || !GIST_ID.test(gistId)) return null;
  if (fileSegment === undefined) return null;
  const filename = decodeFilename(fileSegment);
  if (filename === null) return null;

  const canonicalPath = [owner, gistId, 'raw', ...(sha ? [sha] : []), encodeURIComponent(filename)];
  return {
    owner,
    gistId,
    sha,
    filename,
    canonical: `https://${RAW_HOST}/${canonicalPath.join('/')}`,
  };
}

/** Blob sha from a raw URL, used as the content cache key (DECISIONS.md D-008). */
export function blobShaFromRawUrl(input: string): string | null {
  return parseRawUrl(input)?.sha ?? null;
}
