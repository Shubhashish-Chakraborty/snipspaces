/**
 * Client-side secret scanner (spec section 9). It runs before anything is written to GitHub.
 *
 * It is a safety net, not a guarantee: it knows the common token formats plus one low-confidence
 * "password = '...'" rule. False positives are kept low on purpose, because a warning that cries
 * wolf gets clicked through. Every rule has positive and false-positive tests.
 *
 * Findings never carry the secret itself, only a masked preview and a hash-friendly `value` the
 * caller must not log or display.
 */

export type SecretConfidence = 'high' | 'low';

export interface SecretFinding {
  ruleId: string;
  label: string;
  confidence: SecretConfidence;
  /** 1-based. */
  line: number;
  column: number;
  /** Safe to show: the first few characters only. */
  preview: string;
  /** The matched secret. Hash it to remember a dismissal; never show or log it. */
  value: string;
}

interface Rule {
  id: string;
  label: string;
  confidence: SecretConfidence;
  /** Global regex. The secret is capture group 1 when present, else the whole match. */
  pattern: RegExp;
  /** Extra check on the secret, to reject look-alikes. */
  accept?: (value: string) => boolean;
}

/** Documentation placeholders that are not secrets ("AKIA...EXAMPLE", "xxxxxxxx"). */
function isPlaceholder(value: string): boolean {
  return (
    /example|placeholder|redacted|dummy|your[_-]?|changeme|change[_-]me/i.test(value) ||
    /(.)\1{7,}/.test(value)
  );
}

const hasDigitAndLetter = (value: string) => /\d/.test(value) && /[A-Za-z]/.test(value);

const GENERIC_PLACEHOLDER =
  /^(\$\{.*\}|\$\(.*\)|\$[A-Za-z_]\w*|%\w+%|\{\{.*\}\}|<.*>|\*+|\.+|password|passwd|secret|token|changeme|null|none|undefined|true|false)$/i;

/** For the generic rule: skip references to variables, templates and obvious stand-ins. */
function looksLikeRealValue(value: string): boolean {
  if (isPlaceholder(value) || GENERIC_PLACEHOLDER.test(value)) return false;
  if (/\s/.test(value)) return false; // prose, not a secret (passphrases with spaces are missed)
  if (/^(process\.env|os\.environ|import\.meta|env\.|config\.|req\.|this\.)/i.test(value))
    return false;
  if (/^(https?:\/\/|\/|\.\/|\.\.\/)/.test(value)) return false; // URLs and paths
  // Two character classes at least: "required" or "my-token-name" are not secrets.
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9_-]/].filter((c) => c.test(value)).length;
  return classes >= 2 && /\d|[^A-Za-z0-9_-]/.test(value);
}

const RULES: readonly Rule[] = [
  {
    id: 'private-key',
    label: 'Private key',
    confidence: 'high',
    pattern: /-----BEGIN (?:(?:RSA|EC|DSA|OPENSSH|PGP|ENCRYPTED) )?PRIVATE KEY(?: BLOCK)?-----/g,
  },
  {
    id: 'github-token',
    label: 'GitHub token',
    confidence: 'high',
    pattern:
      /\b(gh[pour]_[A-Za-z0-9]{36,255}|ghs_[A-Za-z0-9._-]{36,600}|github_pat_[A-Za-z0-9_]{22,255})/g,
    accept: (v) => !isPlaceholder(v),
  },
  {
    id: 'aws-access-key-id',
    label: 'AWS access key ID',
    confidence: 'high',
    pattern: /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g,
    accept: (v) => !isPlaceholder(v),
  },
  {
    id: 'aws-secret-access-key',
    label: 'AWS secret access key',
    confidence: 'high',
    pattern:
      /aws_?secret_?(?:access_?)?key["']?\s{0,5}(?:[:=]|=>)\s{0,5}["']?([A-Za-z0-9/+]{40})(?![A-Za-z0-9/+])/gi,
    accept: (v) => !isPlaceholder(v),
  },
  {
    id: 'slack-token',
    label: 'Slack token',
    confidence: 'high',
    pattern: /\b(xox[abeoprs]-[A-Za-z0-9-]{10,250}|xapp-\d-[A-Z0-9]+-\d+-[a-f0-9]{32,})/g,
    accept: (v) => !isPlaceholder(v) && /\d/.test(v),
  },
  {
    id: 'slack-webhook',
    label: 'Slack webhook URL',
    confidence: 'high',
    pattern: /(https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]{20,})/g,
    accept: (v) => !isPlaceholder(v),
  },
  {
    id: 'stripe-live-key',
    label: 'Stripe live key',
    confidence: 'high',
    pattern: /\b((?:sk|rk)_live_[A-Za-z0-9]{24,247})/g,
    accept: (v) => !isPlaceholder(v),
  },
  {
    id: 'google-api-key',
    label: 'Google API key',
    confidence: 'high',
    pattern: /\b(AIza[A-Za-z0-9_-]{35})(?![A-Za-z0-9_-])/g,
    accept: (v) => !isPlaceholder(v),
  },
  {
    id: 'openai-style-key',
    label: 'API key (OpenAI style, "sk-…")',
    confidence: 'high',
    pattern:
      /(?<![A-Za-z0-9_-])(sk-(?:proj-|svcacct-|admin-|ant-[a-z0-9]{2,10}-)?[A-Za-z0-9_-]{32,250})(?![A-Za-z0-9_-])/g,
    // Real keys are random: letters and digits mixed. CSS class names like "sk-circle-…" are not.
    accept: (v) => hasDigitAndLetter(v.slice(3)) && /[A-Za-z0-9]{16,}/.test(v) && !isPlaceholder(v),
  },
  {
    id: 'jwt',
    label: 'JSON Web Token',
    confidence: 'high',
    pattern: /\b(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{16,})/g,
    accept: (v) => !isPlaceholder(v),
  },
  {
    id: 'generic-assignment',
    label: 'Possible password or secret',
    confidence: 'low',
    pattern:
      /(?:api[_-]?key|client[_-]?secret|secret[_-]?key|access[_-]?token|auth[_-]?token|secret|token|passwd|password|pwd)["']?\s{0,5}(?::|=|=>|:=)\s{0,5}(?:"([^"\r\n]{8,200})"|'([^'\r\n]{8,200})')/gi,
    accept: looksLikeRealValue,
  },
];

function mask(value: string): string {
  if (value.startsWith('-----')) return value;
  return `${value.slice(0, 4)}…`;
}

/** Offsets of each line start, for turning a match index into line and column. */
function lineStarts(content: string): number[] {
  const starts = [0];
  for (let i = content.indexOf('\n'); i !== -1; i = content.indexOf('\n', i + 1))
    starts.push(i + 1);
  return starts;
}

function position(starts: number[], index: number): { line: number; column: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if ((starts[mid] ?? 0) <= index) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: index - (starts[low] ?? 0) + 1 };
}

/** Every likely secret in `content`, in document order. One finding per matched text position. */
export function scanForSecrets(content: string): SecretFinding[] {
  const starts = lineStarts(content);
  const found: (SecretFinding & { start: number; end: number })[] = [];
  for (const rule of RULES) {
    for (const match of content.matchAll(rule.pattern)) {
      // Unmatched groups are undefined at run time, whatever the type says.
      const groups = match.slice(1) as (string | undefined)[];
      const value = groups.find((group) => group !== undefined) ?? match[0];
      if (rule.accept && !rule.accept(value)) continue;
      const start = match.index + match[0].indexOf(value);
      const end = start + value.length;
      // Specific rules run first: do not report the same text twice as a generic secret.
      if (found.some((f) => start < f.end && end > f.start)) continue;
      found.push({
        ruleId: rule.id,
        label: rule.label,
        confidence: rule.confidence,
        ...position(starts, start),
        preview: mask(value),
        value,
        start,
        end,
      });
    }
  }
  return found
    .sort((a, b) => a.start - b.start)
    .map(({ start: _start, end: _end, ...finding }) => finding);
}
