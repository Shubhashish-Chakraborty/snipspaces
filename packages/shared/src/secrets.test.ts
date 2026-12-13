/**
 * Sample secrets are assembled from pieces at runtime, so no secret-shaped literal is committed
 * (GitHub push protection would block it, and rightly).
 */
import { describe, expect, it } from 'vitest';
import { scanForSecrets } from './secrets.ts';

/** Deterministic "random" alphanumerics. */
function chars(length: number, seed = 7): string {
  const alphabet = 'aB3dE5fG7hJ9kL1mN2pQ4rS6tU8vW0xYzC';
  let out = '';
  for (let i = 0; i < length; i++)
    out += alphabet.charAt((seed * (i + 3) + i * i) % alphabet.length);
  return out;
}

const SAMPLES: [string, string, string][] = [
  ['github-token', 'classic personal token', ['ghp', chars(36)].join('_')],
  ['github-token', 'OAuth token', ['gho', chars(36, 11)].join('_')],
  ['github-token', 'user-to-server token', ['ghu', chars(36, 13)].join('_')],
  ['github-token', 'server token', ['ghs', chars(36, 17)].join('_')],
  ['github-token', 'refresh token', ['ghr', chars(76, 19)].join('_')],
  ['github-token', 'fine-grained token', ['github', 'pat', chars(22), chars(59, 5)].join('_')],
  ['aws-access-key-id', 'long-term key id', 'AKIA' + 'Q3F7ZK2M9PLT4WXB'],
  ['aws-access-key-id', 'temporary key id', 'ASIA' + 'Q3F7ZK2M9PLT4WXB'],
  ['slack-token', 'bot token', ['xoxb', '1234567890', '1234567890123', chars(24)].join('-')],
  ['slack-token', 'user token', ['xoxp', '1234567890', chars(24, 3)].join('-')],
  [
    'slack-webhook',
    'incoming webhook',
    `https://hooks.slack.com/services/T0AB12CD3/B0EF45GH6/${chars(24)}`,
  ],
  ['stripe-live-key', 'secret key', ['sk', 'live', chars(24)].join('_')],
  ['stripe-live-key', 'restricted key', ['rk', 'live', chars(24, 5)].join('_')],
  ['google-api-key', 'API key', 'AIza' + chars(35)],
  ['openai-style-key', 'project key', ['sk', 'proj', chars(48)].join('-')],
  ['openai-style-key', 'plain key', ['sk', chars(48, 23)].join('-')],
  ['openai-style-key', 'anthropic-style key', ['sk', 'ant', 'api03', chars(80, 9)].join('-')],
  ['jwt', 'JSON web token', ['eyJ' + chars(20), 'eyJ' + chars(30, 3), chars(43, 5)].join('.')],
];

describe('scanForSecrets: sample set', () => {
  it.each(SAMPLES)('%s: %s', (ruleId, _label, secret) => {
    const findings = scanForSecrets(`const value = "${secret}";\n`);
    expect(findings.map((f) => f.ruleId)).toEqual([ruleId]);
    expect(findings[0]?.value).toBe(secret);
    expect(findings[0]?.line).toBe(1);
    expect(findings[0]?.column).toBe('const value = "'.length + 1);
  });

  it.each([
    ['RSA', 'RSA '],
    ['OpenSSH', 'OPENSSH '],
    ['EC', 'EC '],
    ['PKCS#8', ''],
    ['encrypted', 'ENCRYPTED '],
  ])('private key block (%s)', (_name, kind) => {
    const content = `notes\n\n-----BEGIN ${kind}PRIVATE KEY-----\nMIIE...\n`;
    expect(scanForSecrets(content)).toMatchObject([{ ruleId: 'private-key', line: 3, column: 1 }]);
  });

  it('PGP private key block', () => {
    const content = ['-----BEGIN PGP PRIVATE KEY', 'BLOCK-----'].join(' ');
    expect(scanForSecrets(content).map((f) => f.ruleId)).toEqual(['private-key']);
  });

  it('AWS secret access key next to its name', () => {
    const secret = chars(40, 29);
    const findings = scanForSecrets(`[default]\naws_secret_access_key = ${secret}\n`);
    expect(findings).toMatchObject([{ ruleId: 'aws-secret-access-key', line: 2, value: secret }]);
  });

  it.each([
    `password = "Tr0ub4dor&3xyz"`,
    `"client_secret": "s3cr3t-Value-99"`,
    `API_KEY='abc123def456ghi'`,
    `db_password: "p@ssw0rd!2026"`,
  ])('generic low-confidence rule: %s', (line) => {
    expect(scanForSecrets(line)).toMatchObject([
      { ruleId: 'generic-assignment', confidence: 'low' },
    ]);
  });

  it('reports each secret once, even when the generic rule also matches', () => {
    const token = ['ghp', chars(36)].join('_');
    expect(scanForSecrets(`token = "${token}"`).map((f) => f.ruleId)).toEqual(['github-token']);
  });

  it('lists several findings in document order with positions', () => {
    const a = 'AKIA' + 'Q3F7ZK2M9PLT4WXB';
    const b = ['sk', 'live', chars(24)].join('_');
    const findings = scanForSecrets(`x\nkey=${b}\n  id: ${a}\n`);
    expect(findings.map((f) => [f.ruleId, f.line])).toEqual([
      ['stripe-live-key', 2],
      ['aws-access-key-id', 3],
    ]);
  });

  it('masks the preview', () => {
    const token = ['ghp', chars(36)].join('_');
    expect(scanForSecrets(token)[0]?.preview).toBe('ghp_…');
  });
});

describe('scanForSecrets: false-positive checks', () => {
  it.each([
    // Documentation placeholders
    'AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE',
    'aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    `token: ghp_${'x'.repeat(36)}`,
    'password = "<your-password>"',
    'password = "changeme"',
    'api_key: "YOUR_API_KEY_HERE"',
    'secret = "${SECRET}"',
    'token = "{{ vault_token }}"',
    'password: "********"',
    // References, not values
    'const password = req.body.password;',
    'apiKey: process.env.API_KEY,',
    'token = os.environ["GITHUB_TOKEN"]',
    'const token = getToken();',
    'client_secret: "process.env.CLIENT_SECRET"',
    'secret: "config.session.secret"',
    // Ordinary words and names
    'password = "required"',
    'token: "Bearer token goes here"',
    'secret = "my-secret-name"',
    'auth_token: "/var/run/secrets/token"',
    'token_url = "https://example.test/oauth/token"',
    'TOKEN: "csrf-token-header"',
    // Look-alikes
    '.sk-fading-circle-animation-wrapper-element-large { }',
    'commit 6cad326836d38bd3a7aedb9c55113504e46fa076',
    'id: 550e8400-e29b-41d4-a716-446655440000',
    'sk_test_' + 'aB3dE5fG7hJ9kL1mN2pQ4rS6',
    '-----BEGIN PUBLIC KEY-----\nMIIB\n-----END PUBLIC KEY-----',
    '-----BEGIN CERTIFICATE-----',
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ',
    'https://hooks.slack.com/services/',
    'const BASE64 = "QUtJQQ==";',
    'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKxq example@host',
  ])('ignores %s', (content) => {
    expect(scanForSecrets(content)).toEqual([]);
  });

  it('stays quiet on ordinary source code', () => {
    const code = `
      import { createHash } from 'node:crypto';
      export function tokenize(input: string): string[] {
        return input.split(/\\s+/).filter(Boolean);
      }
      const passwordPolicy = { minLength: 12, requireDigit: true };
      const secretSantaPairs = shuffle(people);
    `;
    expect(scanForSecrets(code)).toEqual([]);
  });

  it('handles large input quickly without catastrophic backtracking', () => {
    const content = `password = "${'a'.repeat(50_000)}\n${'eyJ.'.repeat(20_000)}\n${'sk-'.repeat(20_000)}`;
    const started = performance.now();
    scanForSecrets(content);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
