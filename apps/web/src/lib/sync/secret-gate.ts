/**
 * The secret check every write passes through (spec section 9, "Safety UX").
 * The engine calls it before sending content to GitHub, so no code path can skip it.
 * Secrets themselves are never kept: only a masked preview and a SHA-256 to remember dismissals.
 */
import { scanForSecrets, type SecretConfidence } from '@snipspaces/shared/secrets';

export const DISMISSALS_KEY = 'secretDismissals';

export interface SecretReport {
  filename: string;
  ruleId: string;
  label: string;
  confidence: SecretConfidence;
  line: number;
  preview: string;
  /** Identifies (rule, secret, visibility): dismissing on a secret gist does not cover a public one. */
  hash: string;
}

export class SecretsFoundError extends Error {
  override name = 'SecretsFoundError';
  readonly isPublic: boolean;
  readonly findings: SecretReport[];
  constructor(isPublic: boolean, findings: SecretReport[]) {
    super('Possible secrets were found. Review them before saving.');
    this.isPublic = isPublic;
    this.findings = findings;
  }
}

async function findingHash(ruleId: string, value: string, isPublic: boolean): Promise<string> {
  const data = new TextEncoder().encode(
    `${ruleId}\u0000${isPublic ? 'public' : 'secret'}\u0000${value}`,
  );
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Findings in `files` (name → content) that the user has not already chosen to save anyway. */
export async function findNewSecrets(
  files: Record<string, string>,
  isPublic: boolean,
  dismissed: ReadonlySet<string>,
): Promise<SecretReport[]> {
  const reports: SecretReport[] = [];
  for (const [filename, content] of Object.entries(files)) {
    for (const finding of scanForSecrets(content)) {
      const hash = await findingHash(finding.ruleId, finding.value, isPublic);
      if (dismissed.has(hash)) continue;
      const { ruleId, label, confidence, line, preview } = finding;
      reports.push({ filename, ruleId, label, confidence, line, preview, hash });
    }
  }
  return reports;
}
